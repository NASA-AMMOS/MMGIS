/**
 * The Draw template `photo` and `track_ref` fields.
 *
 * WHAT BREAKS IF THIS REGRESSES: nothing throws. A stored photo list or track
 * link that is not read back opens empty, and saving the form then writes the
 * empty value over it. The shapes here are already in use by field-collected
 * data, so they must not change.
 */
import { test, expect } from '@playwright/test'
import {
    lineCandidates,
    photoHeading,
    photoList,
    photoRecord,
    photoRoom,
    trackRefValue,
} from '../../plugins/core/tools/Draw/formMediaLogic.js'

test.describe('photo field', () => {
    test('a stored list reads back, junk dropped', () => {
        const stored = [
            { id: 'p1', name: 'Canopy 1', coords: [-118.1, 34.2], capturedAt: 't', heading: 90 },
            null,
            'x',
            { name: 'no id' },
        ]
        expect(photoList(stored)).toEqual([stored[0]])
        expect(photoList(undefined)).toEqual([])
        expect(photoList({ id: 'p1' })).toEqual([])
    })

    test('the limit is maxPhotos, and none means no limit', () => {
        expect(photoRoom({ maxPhotos: 2 }, [{}, {}])).toBe(false)
        expect(photoRoom({ maxPhotos: 2 }, [{}])).toBe(true)
        expect(photoRoom({}, new Array(50).fill({}))).toBe(true)
        expect(photoRoom({ maxPhotos: 0 }, [{}])).toBe(true)
    })

    test('a new photo is named after the question, numbered', () => {
        const t = { field: 'canopy_photo', label: 'Canopy' }
        expect(
            photoRecord(t, [{}], { id: 'p2', coords: [1, 2], capturedAt: 'c', heading: 0 })
        ).toEqual({ id: 'p2', name: 'Canopy 2', coords: [1, 2], capturedAt: 'c', heading: 0 })
        // A url is kept once there is one; a heading of 0 is a heading.
        expect(photoRecord({ field: 'f' }, [], { id: 'p', url: 'https://h/p.jpg' })).toEqual({
            id: 'p',
            name: 'f 1',
            coords: null,
            capturedAt: null,
            heading: null,
            url: 'https://h/p.jpg',
        })
    })
})

test.describe('photo heading', () => {
    test('a heading is degrees from north, 0 included; none is null', () => {
        expect(photoHeading({ heading: 0 })).toBe(0)
        expect(photoHeading({ heading: 313.3 })).toBeCloseTo(313.3)
        expect(photoHeading({ heading: -90 })).toBe(270)
        expect(photoHeading({ heading: '45' })).toBe(45)
        expect(photoHeading({ heading: null })).toBeNull()
        expect(photoHeading({})).toBeNull()
        expect(photoHeading({ heading: 'x' })).toBeNull()
        expect(photoHeading(null)).toBeNull()
    })
})

test.describe('track_ref field', () => {
    const files = [
        {
            id: 7,
            file_name: 'Transects',
            features: [
                { geometry: { type: 'Point' }, properties: { name: 'a point' } },
                {
                    geometry: { type: 'LineString' },
                    properties: { name: 'Old', _: { id: 3 }, created_at: '2026-01-01', _distance_m: 120 },
                },
                {
                    geometry: { type: 'MultiLineString' },
                    properties: { _: { id: 4 }, created_at: '2026-02-01', start_time: 's', end_time: 'e' },
                },
            ],
        },
    ]

    test('only line features are offered, newest first', () => {
        const c = lineCandidates(files)
        expect(c.map((x) => x.name)).toEqual(['Unnamed track', 'Old'])
        expect(c[1]).toMatchObject({ fileId: 7, fileName: 'Transects', featureId: 3, distanceMeters: 120 })
    })

    test('the stored link carries its description, ids only as a local hint', () => {
        expect(trackRefValue(lineCandidates(files)[1])).toEqual({
            name: 'Old',
            distance_m: 120,
            start_time: null,
            end_time: null,
            local_hint: { file_id: 7, feature_id: 3 },
        })
    })
})
