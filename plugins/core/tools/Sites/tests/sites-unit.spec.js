import { test, expect } from '@playwright/test'
import {
    addExternalLinkAttrs,
    decodeToolState,
    encodeToolState,
    filterSites,
    formatCoordinates,
    formatTimeSpec,
    normalizeSites,
    resolveAssetUrl,
    resolveStopTime,
    splitHighlightParts,
} from '../helpers.js'

test.describe('SitesTool helpers @unit', () => {
    test('normalizeSites applies coordinate fallbacks, time normalization, and deduplicates codes', () => {
        const normalized = normalizeSites(
            [
                {
                    name: 'San Francisco Bay Highlights',
                    code: 'sf-bay-highlights',
                    lat: 37.81,
                    lng: -122.44,
                    zoom: 12,
                    time: '2024-01-05T12:00:00Z',
                    subsites: [
                        {
                            name: 'Golden Gate Bridge',
                            code: 'golden-gate',
                            lat: 37.8199,
                            lng: -122.4783,
                            zoom: 15,
                            startTime: '2024-01-08T00:00:00Z',
                            endTime: '2024-01-12T00:00:00Z',
                        },
                        {
                            name: 'Inherited Coords Stop',
                            lat: '',
                            lng: '   ',
                            zoom: null,
                            time: 'not-a-date',
                        },
                    ],
                },
                {
                    name: 'Duplicate Code',
                    code: 'sf-bay-highlights',
                },
            ],
            [10, 20, 5]
        )

        expect(normalized).toHaveLength(2)
        expect(normalized[0].code).toBe('sf-bay-highlights')
        expect(normalized[0].time).toBe('2024-01-05T12:00:00Z')
        expect(normalized[0].subsites).toHaveLength(2)
        expect(normalized[0].subsites[0].startTime).toBe('2024-01-08T00:00:00Z')
        expect(normalized[0].subsites[0].endTime).toBe('2024-01-12T00:00:00Z')
        expect(normalized[0].subsites[1].lat).toBe(37.81)
        expect(normalized[0].subsites[1].lng).toBe(-122.44)
        expect(normalized[0].subsites[1].zoom).toBe(12)
        expect(normalized[0].subsites[1].time).toBe('')
        expect(normalized[1].code).toBe('sf-bay-highlights-2')
        expect(normalized[1].lat).toBe(10)
        expect(normalized[1].lng).toBe(20)
        expect(normalized[1].zoom).toBe(5)
    })

    test('resolveStopTime & formatTimeSpec handle single timestamps, ranges, and site fallback', () => {
        const siteWithTime = {
            time: '2024-01-05T12:00:00Z',
            startTime: '',
            endTime: '',
        }
        const stopWithRange = {
            time: '',
            startTime: '2024-01-08T00:00:00Z',
            endTime: '2024-01-12T00:00:00Z',
        }
        const stopNoTime = { time: '', startTime: '', endTime: '' }

        const rangeSpec = resolveStopTime(siteWithTime, stopWithRange)
        expect(rangeSpec).toEqual({
            startTime: '2024-01-08T00:00:00Z',
            endTime: '2024-01-12T00:00:00Z',
            currentTime: '2024-01-12T00:00:00Z',
            isRange: true,
        })
        expect(formatTimeSpec(rangeSpec)).toBe('2024-01-08 → 2024-01-12')

        const inheritedSpec = resolveStopTime(siteWithTime, stopNoTime)
        expect(inheritedSpec).toEqual({
            startTime: '2024-01-05T12:00:00Z',
            endTime: '2024-01-05T12:00:00Z',
            currentTime: '2024-01-05T12:00:00Z',
            isRange: false,
        })
        expect(formatTimeSpec(inheritedSpec)).toBe('2024-01-05 12:00 UTC')

        expect(resolveStopTime(stopNoTime, stopNoTime)).toBeNull()
    })

    test('filterSites searches across site names, subsites, and filter modes', () => {
        const sites = normalizeSites([
            {
                name: 'Bay Tour',
                code: 'bay',
                subtitle: 'California',
                subsites: [
                    { name: 'Alcatraz Island', code: 'alcatraz', description: 'Historic island' },
                ],
            },
            {
                name: 'Single Overlook',
                code: 'overlook',
                subtitle: 'Point',
                description: 'Scenic view',
            },
        ])

        expect(filterSites(sites, '', 'all')).toHaveLength(2)
        expect(filterSites(sites, '', 'multi')).toHaveLength(1)
        expect(filterSites(sites, '', 'single')).toHaveLength(1)

        const subMatch = filterSites(sites, 'alcatraz', 'all')
        expect(subMatch).toHaveLength(1)
        expect(subMatch[0].site.code).toBe('bay')
        expect(subMatch[0].matchedSubsiteName).toBe('Alcatraz Island')
    })

    test('resolveAssetUrl allows safe http/https/relative paths and rejects dangerous schemes', () => {
        expect(resolveAssetUrl('Data/images/PerseveranceTopDown.png', 'Missions/Reference-Mission/')).toBe(
            'Missions/Reference-Mission/Data/images/PerseveranceTopDown.png'
        )
        expect(resolveAssetUrl('https://example.com/a.jpg', 'Missions/Mars/')).toBe(
            'https://example.com/a.jpg'
        )
        expect(resolveAssetUrl('/public/img.png', 'Missions/Mars/')).toBe('/public/img.png')
        // eslint-disable-next-line no-script-url
        expect(resolveAssetUrl('javascript:alert(1)', 'Missions/Mars/')).toBeNull()
        expect(resolveAssetUrl('data:image/svg+xml,<svg/>', 'Missions/Mars/')).toBeNull()
        expect(resolveAssetUrl('//evil.example/x.png', 'Missions/Mars/')).toBeNull()
    })

    test('encodeToolState and decodeToolState round-trip site and subsite deep links', () => {
        const sites = normalizeSites([
            {
                name: 'Bay Tour',
                code: 'sf-bay-highlights',
                subsites: [
                    { name: 'Golden Gate', code: 'golden-gate' },
                    { name: 'Alcatraz', code: 'alcatraz' },
                ],
            },
        ])

        const token = encodeToolState('sf-bay-highlights', 'alcatraz')
        expect(token).toBe('sf-bay-highlights~alcatraz')
        expect(decodeToolState(token, sites)).toEqual({
            siteCode: 'sf-bay-highlights',
            stopIndex: 1,
        })
        expect(decodeToolState('sf-bay-highlights~0', sites)).toEqual({
            siteCode: 'sf-bay-highlights',
            stopIndex: 0,
        })
        expect(decodeToolState('unknown-site', sites)).toBeNull()
    })

    test('formatCoordinates and splitHighlightParts format output cleanly', () => {
        expect(formatCoordinates(37.8199, -122.4783, 15)).toBe(
            '37.8199° N, 122.4783° W · z15'
        )
        expect(splitHighlightParts('Golden Gate Bridge', 'gate')).toEqual([
            { text: 'Golden ', match: false },
            { text: 'Gate', match: true },
            { text: ' Bridge', match: false },
        ])
    })

    test('addExternalLinkAttrs sets target="_blank" and rel="noopener noreferrer" on links', () => {
        expect(
            addExternalLinkAttrs('<p><a href="https://nasa.gov">NASA</a></p>')
        ).toBe(
            '<p><a href="https://nasa.gov" target="_blank" rel="noopener noreferrer">NASA</a></p>'
        )
        expect(
            addExternalLinkAttrs(
                '<a href="https://nasa.gov" target="_self" rel="nofollow">NASA</a>'
            )
        ).toBe(
            '<a href="https://nasa.gov" target="_blank" rel="noopener noreferrer">NASA</a>'
        )
        expect(addExternalLinkAttrs('<a id="anchor">Top</a>')).toBe(
            '<a id="anchor">Top</a>'
        )
    })
})
