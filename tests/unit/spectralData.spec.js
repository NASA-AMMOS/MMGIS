/**
 * Unit tests for the Spectral tool's multi-point data helpers: no-data
 * cleaning, colour assignment, and the merged CSV / clipboard tables.
 */
import { test, expect } from '@playwright/test'
import {
    PALETTE,
    MAX_POINTS,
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

// The reference export the format was modelled on (optional: only checked when
// the file is present on this machine).
const REFERENCE = '/Users/achung/Downloads/EMIT_L3_RFL_002_20230115T175342_spectra.csv'

test('matches the structure of the reference export file', () => {
    test.skip(!fs.existsSync(REFERENCE), 'reference CSV not on this machine')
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
