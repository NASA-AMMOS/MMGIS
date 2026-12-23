/**
 * Zarr layer type — unit tests.
 *
 * Run with `npm run test:plugins:unit`. `map.js` and `zarr-layer.js` need a
 * browser, so these cover the manifest and the modules that don't.
 */
import { test, expect } from '@playwright/test'
import {
    manifestOf,
    unresolvedModules,
} from '../../../../../tests/helpers/plugin-contract.js'
import { CachingStore } from '../lib/caching-store.js'
import { colorsFor } from '../lib/colors.js'
import {
    getSlices,
    nearestIndex,
    parseTime,
    resolveSlicesUrl,
} from '../lib/slices.js'
import { absoluteUrl } from '../lib/url.js'
import { readPacking } from '../lib/packing.js'

const validate = require('../../../backend/Config/validate')

const manifest = manifestOf(__dirname)

test.describe('manifest @unit', () => {
    test('is a core layertype named for its data', () => {
        expect(manifest.type).toBe('layertype')
        expect(manifest.typeId).toBe('zarr')
        expect(unresolvedModules(__dirname, manifest)).toEqual([])
    })

    test('is ordered with the other rasters, under vectors', () => {
        expect(manifest.capabilities.map.stacking).toBe('raster')
    })
})

test.describe('no-data and packing @unit', () => {
    test('_FillValue wins over the array fill_value', () => {
        expect(readPacking({ _FillValue: -9999 }, {}, 0).fillValue).toBe(-9999)
        expect(readPacking({}, {}, -32768).fillValue).toBe(-32768)
    })

    test('an array fill_value of 0 is not no-data, an explicit one is', () => {
        expect(readPacking({}, {}, 0).fillValue).toBe(null)
        expect(readPacking({ _FillValue: 0 }, {}, 0).fillValue).toBe(0)
    })

    test('reads the base64 fill values xarray writes to Zarr v3', () => {
        const encode = (value) => {
            const buffer = Buffer.alloc(8)
            buffer.writeDoubleLE(value)
            return buffer.toString('base64')
        }
        const fillOf = (_FillValue) => readPacking({ _FillValue }).fillValue
        expect(fillOf(encode(-9999))).toBe(-9999)
        expect(fillOf(encode(NaN))).toBe(null)
        expect(fillOf('NaN')).toBe(null)
    })

    test('actual_range, which is in unpacked units, does not limit the data', () => {
        const packing = readPacking({
            actual_range: [271.1, 305.2],
            scale_factor: 0.001,
        })
        expect(packing.noDataMin).toBe(-Infinity)
        expect(packing.noDataMax).toBe(Infinity)
    })

    test('reads either form of the CF valid range', () => {
        const range = readPacking({ valid_range: [-5, 5] })
        expect([range.noDataMin, range.noDataMax]).toEqual([-5, 5])
        const limits = readPacking({ valid_min: 0, valid_max: 9 })
        expect([limits.noDataMin, limits.noDataMax]).toEqual([0, 9])
    })
})

test.describe('time slices @unit', () => {
    const slices = [
        { i: 4, time: '2025-11-01T00:00:00' },
        { i: 7, time: '2025-11-02T00:00:00' },
    ]

    test('a time without an offset is UTC in any browser timezone', () => {
        const utc = Date.UTC(2025, 10, 1, 9)
        expect(parseTime('2025-11-01T09:00:00')).toBe(utc)
        expect(parseTime('2025-11-01 09:00:00')).toBe(utc)
        expect(parseTime('2025-11-01T09:00:00Z')).toBe(utc)
        expect(parseTime('2025-11-01T10:00:00+01:00')).toBe(utc)
    })

    test('picks the nearest slice by its own index', () => {
        expect(nearestIndex(slices, '2025-11-01T11:00:00Z')).toBe(4)
        expect(nearestIndex(slices, '2025-11-01T13:00:00Z')).toBe(7)
        expect(nearestIndex(slices, undefined)).toBe(null)
        expect(nearestIndex([], '2025-11-01T00:00:00Z')).toBe(null)
        expect(nearestIndex(null, '2025-11-01T00:00:00Z')).toBe(null)
    })

    test('the index url is relative to the store', () => {
        const store = 'https://x.org/a/b.zarr'
        expect(resolveSlicesUrl(store)).toBe(`${store}/slices.json`)
        expect(resolveSlicesUrl(`${store}/`, 't.json')).toBe(`${store}/t.json`)
        expect(resolveSlicesUrl(store, 'https://y.org/t.json')).toBe(
            'https://y.org/t.json'
        )
        expect(resolveSlicesUrl(`${store}?sig=1`)).toBe(
            `${store}/slices.json?sig=1`
        )
    })

    test('a missing index is remembered, a passing failure is retried', async () => {
        const realFetch = global.fetch
        const realWarn = console.warn
        const calls = []
        console.warn = () => {}
        global.fetch = async (url) => {
            calls.push(url)
            const gone = url.includes('gone')
            if (gone || calls.length === 2)
                return { ok: false, status: gone ? 404 : 503 }
            return { ok: true, json: async () => slices }
        }
        try {
            expect(await getSlices('https://x.org/gone.zarr')).toBe(null)
            expect(await getSlices('https://x.org/busy.zarr')).toBe(null)
            expect(await getSlices('https://x.org/gone.zarr')).toBe(null)
            expect(calls.length).toBe(2)
            expect(await getSlices('https://x.org/busy.zarr')).toEqual(slices)
        } finally {
            global.fetch = realFetch
            console.warn = realWarn
        }
    })
})

test.describe('store urls and colormaps @unit', () => {
    test('a mission-relative store becomes absolute', () => {
        const at = (pathname) => ({ origin: 'https://x.org', pathname })
        const store = 'Missions/M/a.zarr'
        expect(absoluteUrl(store, at('/'))).toBe(`https://x.org/${store}`)
        expect(absoluteUrl(store, at('/mmgis'))).toBe(
            `https://x.org/mmgis/${store}`
        )
        expect(absoluteUrl('https://y.org/a.zarr', at('/'))).toBe(
            'https://y.org/a.zarr'
        )
    })

    test("finds a colormap by Configure's lower case names", () => {
        const data = {
            viridis: { colors: [[0, 0, 0]] },
            RdBu: {
                colors: [
                    [1, 0, 0],
                    [0, 0, 1],
                ],
            },
        }
        expect(colorsFor('rdbu', data)).toEqual(data.RdBu.colors)
        expect(colorsFor('rdbu_r', data)).toEqual([
            [0, 0, 1],
            [1, 0, 0],
        ])
        expect(colorsFor(undefined, data)).toEqual(data.viridis.colors)
    })
})

test.describe('store cache @unit', () => {
    test('counts only what it holds and keeps requests in flight', async () => {
        const pending = {}
        const cache = new CachingStore(
            { get: (key) => new Promise((resolve) => (pending[key] = resolve)) },
            { maxBytes: 10 }
        )
        const slow = cache.get('slow')
        const big = cache.get('big')
        pending.big(new Uint8Array(20))
        await big
        expect(cache.bytes).toBe(0)
        expect(cache.entries.has('slow')).toBe(true)

        pending.slow(new Uint8Array(4))
        await slow
        expect(cache.bytes).toBe(4)
    })
})

test('a layer needs a store and a variable to be saved @unit', () => {
    const check = (layer) =>
        validate({
            msv: {},
            tools: [],
            layers: [{ name: 'Z', type: 'zarr', ...layer }],
        })
    expect(check({}).errors.length).toBe(2)
    expect(
        check({ url: 'a.zarr', variables: { zarr: { variable: 'sst' } } }).valid
    ).toBe(true)
})
