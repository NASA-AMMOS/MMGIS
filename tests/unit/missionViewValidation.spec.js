import { test, expect } from '@playwright/test'
import { validateConfiguration } from '../../configure/src/core/validators'

const validate = require('../../plugins/core/backend/Config/validate')

test.describe('initial mission view', () => {
    for (const [name, msv, field] of [
        ['missing view', {}, 'msv.view'],
        ['non-array view', { view: '1,2,3' }, 'msv.view'],
        ['null latitude', { view: [null, 0, 2] }, 'msv.view.0'],
        ['empty longitude', { view: [0, '', 2] }, 'msv.view.1'],
        ['missing zoom', { view: [0, 0] }, 'msv.view.2'],
    ]) {
        test('reports the same field as Configure for ' + name, () => {
            const config = { msv, layers: [], tools: [] }
            expect(validateConfiguration(config).map(e => e.field)).toEqual([field])
            const result = validate(config)
            expect(result.valid).toBe(false)
            expect(result.errors.flatMap(e => e.invalidFields)).toEqual([field])
        })
    }

    test('accepts zeroes and numeric strings', () => {
        for (const view of [[0, 0, 0], ['-4.71', '137.39', '14']]) {
            const config = { msv: { view }, layers: [], tools: [] }
            expect(validateConfiguration(config)).toEqual([])
            expect(validate(config).valid).toBe(true)
        }
    })

    test('returns view and layer errors together', () => {
        const result = validate({ msv: { view: [] }, layers: [null], tools: [] })
        expect(result.errors.flatMap(e => e.invalidFields)).toEqual([
            'msv.view.0', 'msv.view.1', 'msv.view.2', 'layers',
        ])
    })
})

test('reuses saved views with the same defaults as the map', () => {
    for (const [view, expected] of [
        [[0, 0], [0, 0, 0]],
        [[null, '', '9'], [0, 0, '9']],
        [['1', 2, 3, 4], ['1', 2, 3, 4]],
    ]) {
        const config = { msv: { view: [...view] }, layers: [], tools: [] }
        const restored = validate.normalizeStoredView(config)
        expect(restored.msv.view).toEqual(expected)
        expect(validate(restored).valid).toBe(true)
        expect(config.msv.view).toEqual(view)
    }
    expect(validate.normalizeStoredView({ msv: {} })).toEqual({ msv: {} })
})
