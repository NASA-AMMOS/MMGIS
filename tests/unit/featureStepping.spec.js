import { test, expect } from '@playwright/test'
import {
    compareValues,
    findStep,
    getFieldValue,
} from '../../src/essence/Basics/UserInterface_/components/Description/featureStepping.js'

const step = require('../../plugins/core/backend/Geodatasets/lib/step')
const {
    parseFilters,
    parseSpatialFilter,
    buildFilters,
} = require('../../plugins/core/backend/Geodatasets/lib/filters')

// Newest id first, as geodatasets load
const features = [
    { id: 5, score: 2, type: 'Point' },
    { id: 4, score: 9, type: 'LineString' },
    { id: 3, score: 10, type: 'Point' },
    { id: 2, score: 2, type: 'Point' },
    { id: 1, type: 'Point' },
].map(({ type, ...properties }) => ({ geometry: { type }, properties }))

const all = () => true
const points = (f) => f.geometry.type === 'Point'
const DIRECTIONS = { previous: -1, next: 1, first: 'first', last: 'last' }

test.describe('Feature stepping', () => {
    test('steps in feature order by default and stops at the ends', () => {
        expect(findStep(features, 1, 'next', null, all)).toBe(2)
        expect(findStep(features, 1, 'previous', null, all)).toBe(0)
        expect(findStep(features, 4, 'next', null, all)).toBe(null)
        expect(findStep(features, 0, 'previous', null, all)).toBe(null)
        expect(findStep(features, 0, 'first', null, all)).toBe(null)
        expect(findStep(features, 0, 'last', null, all)).toBe(4)
    })

    test('orders numerically with ties in feature order and missing last', () => {
        const order = [0]
        for (let i = 0; i < 4; i++)
            order.push(findStep(features, order[i], 'next', 'score', all))
        expect(order).toEqual([0, 3, 1, 2, 4])
    })

    test('reads nested properties and property names with dots', () => {
        const feature = { properties: { a: { b: 1 }, 'c.d': 2 } }
        expect(getFieldValue(feature, 'a.b')).toBe(1)
        expect(getFieldValue(feature, 'c.d')).toBe(2)
        expect(getFieldValue(feature, 'e.f')).toBe(null)
    })

    test('skips restricted features, even from a restricted one', () => {
        expect(findStep(features, 0, 'next', null, points)).toBe(2)
        expect(findStep(features, 1, 'next', null, points)).toBe(2)
        expect(findStep(features, 1, 'previous', null, points)).toBe(0)
    })

    test('geodataset steps match the steps between loaded features', () => {
        for (const field of [null, 'score'])
            for (const isAllowed of [all, points])
                for (const [direction, offset] of Object.entries(DIRECTIONS))
                    features.forEach((feature, idx) => {
                        const rows = features
                            .filter((f) => f === feature || isAllowed(f))
                            .map((f) => ({
                                id: f.properties.id,
                                value: field ? f.properties[field] : null,
                                allowed: isAllowed(f),
                            }))
                        const { id } = feature.properties
                        const found = step.findStepId(rows, id, offset)
                        const local = findStep(
                            features,
                            idx,
                            direction,
                            field,
                            isAllowed
                        )
                        expect(found === id ? null : found).toBe(
                            features[local]?.properties.id ?? null
                        )
                    })
    })

    test('the browser and the server order mixed values the same way', () => {
        const values = [null, 'b', 10, 'B', 9, '10', undefined, true, 'a', -1]
        const sorted = [-1, 9, 10, '10', 'a', 'b', 'B', true, null]
        for (const compare of [compareValues, step.compareValues])
            expect(
                values.filter((v) => v !== undefined).sort(compare)
            ).toEqual(sorted)
    })

    test('layer filters become conditions with their values kept apart', () => {
        const { conditions, replacements } = buildFilters(
            parseFilters("OR,a+=+string+x' y,b.c+>+number+2,NOT_AND,d+in+string+1$2"),
            parseSpatialFilter('1,2,3')
        )
        expect(conditions.slice(0, 2)).toEqual([
            "(properties->>:filter_key_1 = :filter_value_1 OR (properties->'b'->>'c')::FLOAT > :filter_value_2)",
            'NOT COALESCE((properties->>:filter_key_4 IN (:filter_value_4_0,:filter_value_4_1)), FALSE)',
        ])
        expect(conditions[2]).toContain('ST_MakePoint(2, 1)')
        expect(replacements).toMatchObject({
            filter_key_1: 'a',
            filter_value_1: "x' y",
            filter_value_2: '2',
            filter_value_4_0: '1',
            filter_value_4_1: '2',
        })
        expect(buildFilters(null, null).conditions).toEqual([])

        expect(
            buildFilters(parseFilters('a+contains+string+50%_\\'), null)
                .replacements.filter_value_0
        ).toBe('%50\\%\\_\\\\%')

        const groups = buildFilters(
            parseFilters('OR,a+=+string+1,b+=+string+2,OR,a+=+string+3,NOT_OR,b+=+string+4'),
            null
        ).conditions
        expect(groups).toHaveLength(3)
        expect(groups[0]).toContain(' OR ')
        expect(groups[2]).toMatch(/^NOT COALESCE\(/)
    })
})
