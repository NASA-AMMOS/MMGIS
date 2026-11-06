/**
 * Pure helpers for the Spectral tool's multi-point state: series colours,
 * no-data cleaning, and the CSV / clipboard tables. No DOM or chart code here
 * so it can be unit tested on its own.
 *
 * A "query" is one plotted point:
 *   { id, color, lat, lon, pixel: { x, y }, wavelengths, values, units,
 *     fwhm?, goodWavelengths?, pixelLat?, pixelLon? }
 *   lat/lon is where the user clicked; pixelLat/pixelLon is the centre of the
 *   pixel that was actually read (what the export reports).
 */

export const PALETTE = [
    '#4a90d9',
    '#e0a43c',
    '#6dbb7a',
    '#c8734f',
    '#a9d8ef',
    '#e8cf4a',
    '#5f9ea0',
    '#e0a98f',
    '#b07fd6',
    '#e06c9f',
    '#8bc34a',
    '#ff8a65',
]

// One colour per plotted point; adding past this drops the oldest point.
export const MAX_POINTS = PALETTE.length

// EMIT products mark no-data pixels with this fill value. Plotted as-is it
// would blow up the y-axis, so it is treated as a gap instead.
const NO_DATA = -9999

export function cleanValue(v) {
    if (v == null || !Number.isFinite(v)) return null
    return Math.abs(v - NO_DATA) < 1 ? null : v
}

// Bands the product flags as unusable (water-vapour absorption). Same shade as
// the emit-data-streamer's plot, where they are a faint grey behind the lines.
export const BAD_BAND_COLOR = 'rgba(157, 170, 178, 0.12)'

/**
 * Wavelength ranges [from, to] (nm) to shade for the bands a point's
 * `goodWavelengths` flags as bad (0). A run of consecutive bad bands is one
 * range, reaching halfway to the neighbouring good bands (the streamer's rule),
 * or 4 nm past the first/last band of the spectrum.
 *
 * Several plotted points can come from files with different flags, so a band is
 * shaded when ANY plotted point flags it; overlapping ranges are merged.
 */
export function badBandRanges(queries) {
    const ranges = []
    for (const q of queries || []) {
        const wl = q?.wavelengths
        const good = q?.goodWavelengths
        if (!Array.isArray(wl) || !Array.isArray(good) || good.length !== wl.length) continue
        for (let i = 0; i < wl.length; i++) {
            if (good[i] !== 0) continue
            let j = i
            while (j + 1 < wl.length && good[j + 1] === 0) j++
            ranges.push([
                i > 0 ? (wl[i - 1] + wl[i]) / 2 : wl[i] - 4,
                j < wl.length - 1 ? (wl[j] + wl[j + 1]) / 2 : wl[j] + 4,
            ])
            i = j
        }
    }
    ranges.sort((a, b) => a[0] - b[0])
    const merged = []
    for (const r of ranges) {
        const last = merged[merged.length - 1]
        if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
        else merged.push([r[0], r[1]])
    }
    return merged
}

/**
 * One plotted point's chart data, one entry per band: `[wavelength, plotted,
 * value, bad]`.
 *
 * `plotted` is what the line is drawn from: null for a band the product flags
 * as bad (so the line breaks there and the y-axis ignores it, as in the
 * emit-data-streamer) and for no-data. `value` is the reading itself, kept so
 * the tooltip can still show it, labelled as a bad band.
 */
export function plotPoints(q) {
    const flags = q?.goodWavelengths
    const flagged = Array.isArray(flags) && flags.length === q.wavelengths.length
    return q.wavelengths.map((wl, i) => {
        const bad = flagged && flags[i] === 0
        const value = q.values[i] ?? null
        return [wl, bad ? null : value, value, bad]
    })
}

/** First palette colour not already used by a plotted point. */
export function pickColor(queries) {
    const used = new Set(queries.map((q) => q.color))
    return (
        PALETTE.find((c) => !used.has(c)) ||
        PALETTE[queries.length % PALETTE.length]
    )
}

export function queryLabel(q) {
    return `#${q.id} ${q.lat.toFixed(4)}°, ${q.lon.toFixed(4)}°`
}

// DOIs for the EMIT reflectance products, keyed by the product id that
// appears in the layer's file name (EMIT_L3_RFL_002_..., EMIT_L2A_RFL_001_...).
const DOIS = {
    EMITL3RFL: 'https://doi.org/10.5067/EMIT/EMITL3RFL.002',
    EMITL2ARFL: 'https://doi.org/10.5067/EMIT/EMITL2ARFL.001',
}

/** The DOI for a layer's NetCDF file, or '' when the product is not recognised. */
export function doiForUrl(url) {
    const name = String(url || '')
        .split(/[?#]/)[0]
        .split('/')
        .pop()
    if (/^EMIT_L3_RFL_/i.test(name)) return DOIS.EMITL3RFL
    if (/^EMIT_L2A_RFL_/i.test(name)) return DOIS.EMITL2ARFL
    return ''
}

// Wavelength column headers, e.g. "380.85" (2 decimals, as in NASA's examples).
function wavelengthHeader(wl) {
    return Number(wl).toFixed(2)
}

// Coordinates to 6 decimals and reflectance to 5, matching the reference file.
const fixed = (v, d) => (v == null || !Number.isFinite(v) ? '' : Number(v).toFixed(d))

/** `rfl_<id>`: the row name for a plotted point. */
export function rowName(q) {
    return `rfl_${q.id}`
}

/**
 * The export as a grid of cells. Each plotted point is one row; the wavelengths
 * are the columns, so a file with 285 bands has 285 numeric columns after the
 * five identifying ones. Two metadata rows (fwhm_nm, good_wavelength) follow
 * the header when the first point carries them.
 *
 * Points from different layers can have different wavelength sets, so the
 * columns are the sorted union and a point with no value at a wavelength gets
 * an empty cell (as does a no-data pixel).
 */
export function buildTable(queries, { doi = '' } = {}) {
    const wavelengths = [
        ...new Set(queries.flatMap((q) => q.wavelengths)),
    ].sort((a, b) => a - b)
    const width = 5 + wavelengths.length
    const pad = (cells) => [...cells, ...Array(width - cells.length).fill('')]

    const header = ['name', 'x', 'y', 'lat', 'lon', ...wavelengths.map(wavelengthHeader)]
    const rows = [header]

    // band metadata, looked up by wavelength so merged columns stay aligned
    const meta = (key) => {
        const src = queries.find((q) => Array.isArray(q[key]) && q[key].length)
        if (!src) return null
        const byWl = new Map(src.wavelengths.map((wl, i) => [wl, src[key][i]]))
        return wavelengths.map((wl) => (byWl.has(wl) ? byWl.get(wl) : ''))
    }
    const fwhm = meta('fwhm')
    if (fwhm) rows.push(pad(['fwhm_nm', '', '', '', '', ...fwhm.map((v) => fixed(v, 2))]))
    const good = meta('goodWavelengths')
    if (good) rows.push(pad(['good_wavelength', '', '', '', '', ...good]))

    for (const q of queries) {
        const byWl = new Map(q.wavelengths.map((wl, i) => [wl, q.values[i]]))
        rows.push([
            rowName(q),
            q.pixel.x,
            q.pixel.y,
            fixed(q.pixelLat != null ? q.pixelLat : q.lat, 6),
            fixed(q.pixelLon != null ? q.pixelLon : q.lon, 6),
            ...wavelengths.map((wl) => fixed(byWl.get(wl), 5)),
        ])
    }

    if (doi) rows.push(pad(['Dataset DOI', doi]))
    return rows
}

export function csvCell(v) {
    const s = String(v)
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(queries, options) {
    return (
        buildTable(queries, options)
            .map((r) => r.map(csvCell).join(','))
            .join('\n') + '\n'
    )
}

/** Same grid, tab separated, for pasting into a spreadsheet. */
export function toTsv(queries, options) {
    return (
        buildTable(queries, options)
            .map((r) => r.join('\t'))
            .join('\n') + '\n'
    )
}
