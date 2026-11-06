/**
 * Unit tests for the Spectral tool's multi-point data helpers: no-data
 * cleaning, colour assignment, and the merged CSV / clipboard tables.
 */
import { test, expect } from '@playwright/test'
import {
    PALETTE,
    BAD_BAND_COLOR,
    MAX_POINTS,
    badBandRanges,
    plotPoints,
    cleanValue,
    pickColor,
    queryLabel,
    doiForUrl,
    rowName,
    buildTable,
    csvCell,
    toCsv,
    toTsv,
} from '../../plugins/core/tools/Spectral/spectralData'

const fs = require('fs')
const path = require('path')

const q = (id, wavelengths, values, extra = {}) => ({
    id,
    color: PALETTE[id - 1],
    lat: -6.4,
    lon: -76.8,
    pixel: { x: 10, y: 20 },
    units: 'reflectance',
    wavelengths,
    values,
    ...extra,
})

test.describe('cleanValue', () => {
    test('turns the -9999 fill value into a gap', () => {
        expect(cleanValue(-9999)).toBeNull()
        expect(cleanValue(-9999.0001)).toBeNull()
    })

    test('turns missing and non-finite values into a gap', () => {
        expect(cleanValue(null)).toBeNull()
        expect(cleanValue(undefined)).toBeNull()
        expect(cleanValue(NaN)).toBeNull()
        expect(cleanValue(Infinity)).toBeNull()
    })

    test('keeps real values, including zero and small negatives', () => {
        expect(cleanValue(0.25)).toBe(0.25)
        expect(cleanValue(0)).toBe(0)
        expect(cleanValue(-0.01)).toBe(-0.01)
    })
})

test.describe('badBandRanges (shaded bands in the plot)', () => {
    // 380, 390, ... 470 nm; bands 3-4 and 8 flagged bad
    const wl = Array.from({ length: 10 }, (_, i) => 380 + 10 * i)
    const good = [1, 1, 1, 0, 0, 1, 1, 1, 0, 1]

    test('a run of bad bands is one range reaching halfway to the good neighbours', () => {
        expect(badBandRanges([q(1, wl, wl.map(() => 0.1), { goodWavelengths: good })])).toEqual([
            [405, 425],
            [455, 465],
        ])
    })

    test('a bad band at either end of the spectrum extends 4 nm past it', () => {
        const edge = [0, 1, 1, 1, 1, 1, 1, 1, 1, 0]
        expect(badBandRanges([q(1, wl, wl.map(() => 0.1), { goodWavelengths: edge })])).toEqual([
            [376, 385],
            [465, 474],
        ])
    })

    test('a spectrum that is all bad is one range over the whole of it', () => {
        expect(badBandRanges([q(1, [500, 510], [0.1, 0.1], { goodWavelengths: [0, 0] })])).toEqual([[496, 514]])
    })

    test('no flags, no bad bands, or flags that do not line up with the bands give no shading', () => {
        expect(badBandRanges([q(1, wl, wl.map(() => 0.1))])).toEqual([])
        expect(badBandRanges([q(1, wl, wl.map(() => 0.1), { goodWavelengths: wl.map(() => 1) })])).toEqual([])
        expect(badBandRanges([q(1, wl, wl.map(() => 0.1), { goodWavelengths: [0, 0, 0] })])).toEqual([])
        expect(badBandRanges([])).toEqual([])
        expect(badBandRanges(undefined)).toEqual([])
    })

    test('only an explicit 0 is bad: missing, null and other values are not shaded', () => {
        expect(badBandRanges([q(1, [1, 2, 3], [0, 0, 0], { goodWavelengths: [null, undefined, 1] })])).toEqual([])
    })

    test('points that flag different bands are shaded where any of them flags it, merged where they overlap', () => {
        const a = q(1, wl, wl.map(() => 0.1), { goodWavelengths: [1, 1, 1, 0, 0, 1, 1, 1, 1, 1] })
        const b = q(2, wl, wl.map(() => 0.1), { goodWavelengths: [1, 1, 1, 1, 0, 0, 1, 1, 1, 1] })
        expect(badBandRanges([a, b])).toEqual([[405, 435]])
        const c = q(3, wl, wl.map(() => 0.1), { goodWavelengths: [1, 1, 1, 1, 1, 1, 1, 1, 0, 1] })
        expect(badBandRanges([a, c])).toEqual([[405, 425], [455, 465]])
    })

    test('the shade is faint so the lines stay readable, and works with the plot background colours', () => {
        expect(BAD_BAND_COLOR).toMatch(/^rgba\(157, 170, 178, 0\.\d+\)$/)
    })

    test('does not change the points it reads', () => {
        const point = q(1, wl, wl.map(() => 0.1), { goodWavelengths: good })
        const before = JSON.stringify(point)
        badBandRanges([point])
        expect(JSON.stringify(point)).toBe(before)
    })
})

test.describe('plotPoints (lines break at bad bands)', () => {
    const wl = [400, 410, 420, 430, 440]

    test('each band is [wavelength, plotted, reading, bad]', () => {
        const pts = plotPoints(q(1, wl, [0.1, 0.2, 0.3, 0.4, 0.5], { goodWavelengths: [1, 1, 1, 1, 1] }))
        expect(pts).toEqual([
            [400, 0.1, 0.1, false],
            [410, 0.2, 0.2, false],
            [420, 0.3, 0.3, false],
            [430, 0.4, 0.4, false],
            [440, 0.5, 0.5, false],
        ])
    })

    test('a bad band is not plotted, so the line breaks there, but its reading is kept', () => {
        const pts = plotPoints(q(1, wl, [0.1, 0.2, 0.9, 0.4, 0.5], { goodWavelengths: [1, 1, 0, 1, 1] }))
        expect(pts[2]).toEqual([420, null, 0.9, true])
        expect(pts.map((p) => p[1])).toEqual([0.1, 0.2, null, 0.4, 0.5])
    })

    test('a run of bad bands is a run of gaps, so the y-axis never sees their values', () => {
        const pts = plotPoints(q(1, wl, [0.1, -50, 50, -50, 0.5], { goodWavelengths: [1, 0, 0, 0, 1] }))
        const plotted = pts.map((p) => p[1]).filter((v) => v !== null)
        expect(plotted).toEqual([0.1, 0.5])
    })

    test('no-data stays a gap whether or not the band is bad', () => {
        const pts = plotPoints(q(1, wl, [0.1, null, 0.3, null, 0.5], { goodWavelengths: [1, 1, 1, 0, 1] }))
        expect(pts[1]).toEqual([410, null, null, false])
        expect(pts[3]).toEqual([430, null, null, true])
    })

    test('without flags, or flags that do not line up, every band is plotted', () => {
        const values = [0.1, 0.2, 0.3, 0.4, 0.5]
        for (const extra of [{}, { goodWavelengths: [0, 0, 0] }, { goodWavelengths: null }]) {
            const pts = plotPoints(q(1, wl, values, extra))
            expect(pts.map((p) => p[1])).toEqual(values)
            expect(pts.every((p) => p[3] === false)).toBe(true)
        }
    })

    test('only an explicit 0 is a bad band', () => {
        const pts = plotPoints(q(1, wl, [0.1, 0.2, 0.3, 0.4, 0.5], { goodWavelengths: [1, null, undefined, 2, 0] }))
        expect(pts.map((p) => p[3])).toEqual([false, false, false, false, true])
    })

    test('the shaded ranges and the broken line cover the same bands', () => {
        const goodFlags = [1, 0, 0, 1, 1]
        const point = q(1, wl, [0.1, 0.2, 0.3, 0.4, 0.5], { goodWavelengths: goodFlags })
        const gaps = plotPoints(point).filter((p) => p[1] === null).map((p) => p[0])
        const [[from, to]] = badBandRanges([point])
        expect(gaps).toEqual([410, 420])
        expect(gaps.every((w) => w >= from && w <= to)).toBe(true)
        expect([400, 430, 440].some((w) => w >= from && w <= to)).toBe(false)
    })

    test('does not change the point it reads', () => {
        const point = q(1, wl, [0.1, 0.2, 0.9, 0.4, 0.5], { goodWavelengths: [1, 1, 0, 1, 1] })
        const before = JSON.stringify(point)
        plotPoints(point)
        expect(JSON.stringify(point)).toBe(before)
    })
})

test.describe('pickColor', () => {
    test('uses the first palette colour when nothing is plotted', () => {
        expect(pickColor([])).toBe(PALETTE[0])
    })

    test('skips colours already in use', () => {
        expect(pickColor([{ color: PALETTE[0] }])).toBe(PALETTE[1])
    })

    test('reuses a colour freed by removing a point', () => {
        const remaining = [{ color: PALETTE[0] }, { color: PALETTE[2] }]
        expect(pickColor(remaining)).toBe(PALETTE[1])
    })

    test('always returns a palette colour once every one is used', () => {
        const all = PALETTE.map((color) => ({ color }))
        expect(PALETTE).toContain(pickColor(all))
        expect(MAX_POINTS).toBe(PALETTE.length)
    })
})

test('queryLabel formats id and rounded coordinates', () => {
    expect(queryLabel(q(3, [], [], { lat: -45.20391, lon: -71.63204 }))).toBe(
        '#3 -45.2039°, -71.6320°'
    )
})

test.describe('doiForUrl', () => {
    test('recognises the EMIT reflectance products from the file name', () => {
        expect(
            doiForUrl('s3://b/p/EMIT_L3_RFL_002_20260826T155240.nc')
        ).toBe('https://doi.org/10.5067/EMIT/EMITL3RFL.002')
        expect(
            doiForUrl('https://h/x/EMIT_L2A_RFL_001_20260831T011802_2624301_054.nc?a=1')
        ).toBe('https://doi.org/10.5067/EMIT/EMITL2ARFL.001')
    })

    test('returns empty for anything else', () => {
        expect(doiForUrl('https://h/AV3_L2A.nc')).toBe('')
        expect(doiForUrl('')).toBe('')
        expect(doiForUrl(undefined)).toBe('')
    })
})

test.describe('buildTable (one row per point)', () => {
    const wl = [400, 500]

    test('header is name,x,y,lat,lon then the wavelengths to 2 decimals', () => {
        const [header] = buildTable([q(1, [380.8539, 388.2], [0.1, 0.2])])
        expect(header).toEqual(['name', 'x', 'y', 'lat', 'lon', '380.85', '388.20'])
    })

    test('each point is a row named rfl_<id> with its pixel and values', () => {
        const rows = buildTable([
            q(1, wl, [0.1, 0.2], { pixel: { x: 5, y: 6 } }),
            q(2, wl, [0.3, 0.4], { pixel: { x: 7, y: 8 } }),
        ])
        expect(rows).toHaveLength(3)
        expect(rows[1].slice(0, 3)).toEqual(['rfl_1', 5, 6])
        expect(rows[2].slice(0, 3)).toEqual(['rfl_2', 7, 8])
        expect(rows[1].slice(5)).toEqual(['0.10000', '0.20000'])
        expect(rowName({ id: 12 })).toBe('rfl_12')
    })

    test('reports the pixel centre rather than the click position when known', () => {
        const rows = buildTable([
            q(1, wl, [0.1, 0.2], {
                lat: -6.4,
                lon: -76.8,
                pixelLat: -6.401234,
                pixelLon: -76.805678,
            }),
        ])
        expect(rows[1].slice(3, 5)).toEqual(['-6.401234', '-76.805678'])
    })

    test('falls back to the click position, at 6 decimals', () => {
        const rows = buildTable([q(1, wl, [0.1, 0.2], { lat: -6.4, lon: -76.8 })])
        expect(rows[1].slice(3, 5)).toEqual(['-6.400000', '-76.800000'])
    })

    test('adds fwhm_nm and good_wavelength rows when the data has them', () => {
        const rows = buildTable([
            q(1, wl, [0.1, 0.2], { fwhm: [8.41, 8.5], goodWavelengths: [1, 0] }),
        ])
        expect(rows.map((r) => r[0])).toEqual([
            'name',
            'fwhm_nm',
            'good_wavelength',
            'rfl_1',
        ])
        expect(rows[1]).toEqual(['fwhm_nm', '', '', '', '', '8.41', '8.50'])
        expect(rows[2]).toEqual(['good_wavelength', '', '', '', '', 1, 0])
    })

    test('omits the metadata rows when the data does not carry them', () => {
        const rows = buildTable([q(1, wl, [0.1, 0.2])])
        expect(rows.map((r) => r[0])).toEqual(['name', 'rfl_1'])
    })

    test('appends a padded DOI row only when given a DOI', () => {
        const withDoi = buildTable([q(1, wl, [0.1, 0.2])], { doi: 'https://doi.org/x' })
        const last = withDoi[withDoi.length - 1]
        expect(last.slice(0, 2)).toEqual(['Dataset DOI', 'https://doi.org/x'])
        expect(last).toHaveLength(withDoi[0].length)
        expect(buildTable([q(1, wl, [0.1, 0.2])]).some((r) => r[0] === 'Dataset DOI')).toBe(false)
    })

    test('every row has the same number of cells', () => {
        const rows = buildTable(
            [q(1, wl, [0.1, 0.2], { fwhm: [8, 9], goodWavelengths: [1, 1] })],
            { doi: 'd' }
        )
        expect(new Set(rows.map((r) => r.length)).size).toBe(1)
    })

    test('merges differing wavelengths into one column set, blanks elsewhere', () => {
        const rows = buildTable([
            q(1, [400, 500], [0.1, 0.2]),
            q(2, [450, 500], [0.3, 0.4]),
        ])
        expect(rows[0].slice(5)).toEqual(['400.00', '450.00', '500.00'])
        expect(rows[1].slice(5)).toEqual(['0.10000', '', '0.20000'])
        expect(rows[2].slice(5)).toEqual(['', '0.30000', '0.40000'])
    })

    test('a no-data gap is an empty cell and a real zero is kept', () => {
        const rows = buildTable([q(1, [400, 500, 600], [null, 0, 0.5])])
        expect(rows[1].slice(5)).toEqual(['', '0.00000', '0.50000'])
    })
})

test.describe('csv and tsv', () => {
    test('csvCell quotes only when needed', () => {
        expect(csvCell('plain')).toBe('plain')
        expect(csvCell('a,b')).toBe('"a,b"')
        expect(csvCell('say "hi"')).toBe('"say ""hi"""')
        expect(csvCell(0.5)).toBe('0.5')
    })

    test('toCsv is one line per row, LF terminated, no comment lines', () => {
        const csv = toCsv([q(1, [400, 500], [0.1, 0.2]), q(2, [400, 500], [0.3, 0.4])])
        expect(csv.endsWith('\n')).toBe(true)
        expect(csv).not.toContain('\r')
        expect(csv).not.toMatch(/^#/m)
        expect(csv.trimEnd().split('\n')).toEqual([
            'name,x,y,lat,lon,400.00,500.00',
            'rfl_1,10,20,-6.400000,-76.800000,0.10000,0.20000',
            'rfl_2,10,20,-6.400000,-76.800000,0.30000,0.40000',
        ])
    })

    test('toTsv is tab separated', () => {
        const tsv = toTsv([q(1, [400], [0.1])])
        expect(tsv.split('\n')[0].split('\t')).toEqual(['name', 'x', 'y', 'lat', 'lon', '400.00'])
    })
})

// The reference export the format was modelled on: an emit-data-streamer
// spectra export for 8 points of EMIT_L3_RFL_002_20230115T175342. Kept in the
// repo so the test runs on any machine.
const REFERENCE = path.join(__dirname, '..', 'fixtures', 'EMIT_L3_RFL_002_20230115T175342_spectra.csv')

test('matches the structure of the reference export file', () => {
    const lines = fs.readFileSync(REFERENCE, 'utf8').trimEnd().split('\n')
    const cells = lines.map((l) => l.split(','))

    const wavelengths = cells[0].slice(5).map(Number)
    const fwhm = cells[1].slice(5).map(Number)
    const good = cells[2].slice(5).map(Number)
    const points = cells.filter((r) => r[0].startsWith('rfl_'))

    // rebuild the same export from the parsed reference, with the reference's
    // own 8-decimal-free precision, and compare the whole file
    const queries = points.map((r, i) => ({
        id: Number(r[0].slice(4)),
        color: PALETTE[i % PALETTE.length],
        lat: Number(r[3]),
        lon: Number(r[4]),
        pixel: { x: Number(r[1]), y: Number(r[2]) },
        units: 'reflectance',
        wavelengths,
        values: r.slice(5).map(Number),
        fwhm,
        goodWavelengths: good,
    }))
    const out = toCsv(queries, { doi: 'https://doi.org/10.5067/EMIT/EMITL3RFL.002' })

    expect(out.trimEnd().split('\n')).toEqual(lines)
})
