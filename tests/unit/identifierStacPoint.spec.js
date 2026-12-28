import { test, expect } from '@playwright/test'
import { stacPointRows } from '../../plugins/core/tools/Identifier/IdentifierStacPoint'

/**
 * The STAC hover readout reports what the mosaic draws: rio-tiler's
 * FirstMethod fills each band of a pixel from the first item (in search
 * order) with data in that band.
 */

const asset = (item, values, bandNames = values.map((_, i) => `b${i + 1}`)) => ({
    name: `forecast/${item}`,
    values,
    band_names: bandNames,
})

test.describe('stacPointRows', () => {
    test('a stack of single-band items gives one row, from the first with data', () => {
        const rows = stacPointRows({
            assets: [
                asset('run_20250107', [null]),
                asset('run_20250106', [99.63]),
                asset('run_20250105', [99.34]),
                asset('run_20250104', [99.23]),
            ],
        })
        expect(rows).toEqual([['run_20250106 - b1', [99.63], ['b1'], 0]])
    })

    test('each band comes from the first item with data in that band', () => {
        // Newer item masked in band 1; the mosaic draws [20, 51].
        const rows = stacPointRows({
            assets: [asset('newer', [null, 51]), asset('older', [20, 60])],
        })
        expect(rows).toEqual([
            ['older - b1', [20], ['b1'], 0],
            ['newer - b2', [51], ['b2'], 1],
        ])
    })

    test('NaN counts as no data, like null', () => {
        const rows = stacPointRows({
            assets: [asset('newer', [NaN]), asset('older', [7])],
        })
        expect(rows).toEqual([['older - b1', [7], ['b1'], 0]])
    })

    test('a band no item has data for keeps its row, as no data, in band order', () => {
        const rows = stacPointRows({
            assets: [asset('a', [null, 5]), asset('b', [null, 6])],
        })
        expect(rows).toEqual([
            ['a - b1', [null], ['b1'], 0],
            ['a - b2', [5], ['b2'], 1],
        ])
    })

    test('no item with data gives a lone "no data" row', () => {
        expect(
            stacPointRows({ assets: [asset('a', [null]), asset('b', [NaN])] })
        ).toEqual([['', [null], null]])
        expect(stacPointRows({ assets: [] })).toEqual([['', [null], null]])
    })

    test('a response that is not a STAC point reading gives null', () => {
        expect(stacPointRows(undefined)).toBeNull()
        expect(stacPointRows({ detail: 'error' })).toBeNull()
    })
})
