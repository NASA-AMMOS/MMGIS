/**
 * legendInView — which of a class raster's legend entries are on screen.
 *
 * A class legend can run to dozens of entries when only a handful are in
 * front of the user. For a `stac-collection:` or `COG:` layer the pixel values
 * under the current view are read from TiTiler in one small request (the view,
 * sampled down to a thumbnail of raw values), and the legend is narrowed to
 * the entries those values belong to (a COG is asked for the entries
 * themselves, since TiTiler won't give up a paletted COG's raw values). A
 * vector layer's features are already
 * here, so the ones in view are simply asked what they are.
 *
 * A view is not always one lon/lat box: it can cross the antimeridian (two
 * boxes), and on a projected map (a polar one, say) its corners don't bound it
 * at all. viewBoxes() and boundsOfPoints() turn either into boxes to read.
 *
 * Kept free of the map and the DOM so it can be unit tested.
 *
 * @module legendInView
 */

import {
    parseExternalStacUrl,
    formatStacBidx,
} from '../../../../src/essence/Basics/Layers_/LayerUtils.js'
import { readProperty } from '../../../../src/essence/Basics/Layers_/render/dynamicStyle.js'
import { resolveEntryIndex, parseRange, toNumber } from './legendHighlight.js'

/** Longest side, in pixels, of the thumbnail the view is sampled to. */
export const SAMPLE_SIZE = 256

const TYPED_ARRAYS = {
    u1: Uint8Array,
    i1: Int8Array,
    u2: Uint16Array,
    i2: Int16Array,
    u4: Uint32Array,
    i4: Int32Array,
    f4: Float32Array,
    f8: Float64Array,
}

/**
 * Read a NumPy `.npy` file, as TiTiler writes them.
 *
 * @param {ArrayBuffer} buffer
 * @returns {{shape: Array<number>, data: object}|null} null if it isn't one
 *   this can read (big-endian, Fortran order, or an unsupported type).
 */
export function parseNpy(buffer) {
    if (!(buffer instanceof ArrayBuffer) || buffer.byteLength < 12) return null
    const bytes = new Uint8Array(buffer)
    // \x93NUMPY
    if (bytes[0] !== 0x93 || String.fromCharCode(...bytes.slice(1, 6)) !== 'NUMPY')
        return null

    const view = new DataView(buffer)
    const major = bytes[6]
    const headerLength = major >= 2 ? view.getUint32(8, true) : view.getUint16(8, true)
    const headerStart = major >= 2 ? 12 : 10
    const dataStart = headerStart + headerLength
    if (dataStart > buffer.byteLength) return null

    let header = ''
    for (let i = headerStart; i < dataStart; i++)
        header += String.fromCharCode(bytes[i])

    const descr = header.match(/'descr':\s*'([<>|=])?([a-z])(\d+)'/)
    const shapeMatch = header.match(/'shape':\s*\(([^)]*)\)/)
    if (descr == null || shapeMatch == null) return null
    if (descr[1] === '>') return null
    if (/'fortran_order':\s*True/.test(header)) return null

    const TypedArray = TYPED_ARRAYS[`${descr[2]}${descr[3]}`]
    if (TypedArray == null) return null

    const shape = shapeMatch[1]
        .split(',')
        .map((n) => n.trim())
        .filter((n) => n !== '')
        .map((n) => parseInt(n, 10))
    if (shape.some((n) => !isFinite(n) || n < 0)) return null

    const count = shape.reduce((total, n) => total * n, 1)
    if (dataStart + count * TypedArray.BYTES_PER_ELEMENT > buffer.byteLength)
        return null
    // Copied out, because the header leaves the data unaligned for its type.
    const data = new TypedArray(
        buffer.slice(
            dataStart,
            dataStart + count * TypedArray.BYTES_PER_ELEMENT
        )
    )
    return { shape, data }
}

/**
 * The distinct pixel values in a TiTiler `.npy` read: the first band's, where
 * the last band (TiTiler appends the mask) says there is data.
 *
 * @param {{shape: Array<number>, data: object}} npy - (bands, height, width)
 * @returns {Set<number>}
 */
export function distinctValues(npy) {
    const values = new Set()
    if (npy == null || !Array.isArray(npy.shape)) return values
    if (npy.shape.length !== 3) return values
    const [bands, height, width] = npy.shape
    const size = height * width
    if (bands < 1 || size === 0) return values

    const maskStart = bands > 1 ? (bands - 1) * size : -1
    for (let i = 0; i < size; i++) {
        if (maskStart >= 0 && npy.data[maskStart + i] === 0) continue
        const value = npy.data[i]
        if (!Number.isNaN(value)) values.add(value)
    }
    return values
}

/**
 * Which of a legend's entries the values on screen belong to.
 *
 * @param {Array<{label: string, propertyValue: *}>} entries
 * @param {Set<number>} values
 * @returns {Set<number>} indexes into `entries`
 */
export function entriesInView(entries, values) {
    const inView = new Set()
    if (!Array.isArray(entries) || values == null) return inView
    values.forEach((value) => {
        // A category is its entry's recorded value exactly, whatever its label.
        const recorded = entries.findIndex(
            (entry) =>
                entry.propertyValue != null &&
                entry.propertyValue !== '' &&
                String(entry.propertyValue) === String(value)
        )
        const index =
            recorded >= 0 ? recorded : resolveEntryIndex(entries, value, false)
        if (index >= 0) inView.add(index)
    })
    return inView
}

/**
 * Which of a vector legend's entries stand for a value features in view hold.
 *
 * Every entry is asked on its own, so two rules on one property (a color and
 * a radius, say) each keep their row for a category. A category is its
 * recorded value exactly: no ranges, and no falling back to the label.
 *
 * @param {Array<{propertyValue: *}>} entries
 * @param {Set<*>} values - what the features in view hold for the property
 * @returns {Set<number>} indexes into `entries`
 */
export function categoriesInView(entries, values) {
    const inView = new Set()
    if (!Array.isArray(entries) || values == null) return inView
    const held = new Set()
    values.forEach((value) => held.add(String(value)))
    entries.forEach((entry, i) => {
        const recorded = entry?.propertyValue
        if (recorded == null || recorded === '') return
        if (held.has(String(recorded))) inView.add(i)
    })
    return inView
}

/**
 * The distinct values a set of features holds for each of some properties.
 *
 * @param {Array<object>} features - GeoJSON features
 * @param {Array<string>} properties - property paths, dot-notated
 * @returns {Map<string, Set<*>>}
 */
export function distinctPropertyValues(features, properties) {
    const valuesByProperty = new Map()
    ;(properties || []).forEach((property) => {
        if (typeof property === 'string' && property !== '')
            valuesByProperty.set(property, new Set())
    })
    if (!Array.isArray(features)) return valuesByProperty
    features.forEach((feature) => {
        valuesByProperty.forEach((values, property) => {
            const value = readProperty(feature?.properties, property)
            if (value != null && value !== '') values.add(value)
        })
    })
    return valuesByProperty
}

/**
 * A view as the lon/lat boxes that cover it: one, or two when it crosses the
 * antimeridian. Leaflet's bounds run past ±180 on a wrapped map (a view of
 * 175 to 185 shows -179 at 181), so the part past the seam is read where the
 * data actually is. A view a whole world wide or more is the world once.
 *
 * @param {{west: number, south: number, east: number, north: number}} bounds
 * @returns {Array<{west: number, south: number, east: number, north: number}>}
 */
export function viewBoxes(bounds) {
    if (bounds == null) return []
    const { west, east } = bounds
    const south = Math.max(-90, Math.min(90, bounds.south))
    const north = Math.max(-90, Math.min(90, bounds.north))
    if (![west, east, south, north].every((n) => isFinite(n))) return []
    const span = east - west
    if (span <= 0 || north <= south) return []
    if (span >= 360) return [{ west: -180, south, east: 180, north }]

    // A view already inside the world is left exactly as it is.
    const inside = west >= -180 && west < 180
    const start = inside ? west : ((((west + 180) % 360) + 360) % 360) - 180
    const end = inside ? east : start + span
    if (end <= 180) return [{ west: start, south, east: end, north }]
    return [
        { west: start, south, east: 180, north },
        { west: -180, south, east: end - 360, north },
    ].filter((box) => box.east > box.west)
}

/**
 * The lon/lat bounds of points spread over a view, for a map whose projection
 * makes its corners useless as bounds (a polar stereographic view's corners
 * can all sit at one latitude with the pole in the middle).
 *
 * Longitudes are bounded by the shortest arc holding them all, so a view over
 * the antimeridian comes back with `east` past 180 for viewBoxes() to split.
 * With a pole on screen every longitude is in view, down or up to that pole.
 *
 * @param {Array<{lat: number, lng: number}>} points
 * @param {'north'|'south'|null} [pole] - the pole inside the view, if one is
 * @returns {{west: number, south: number, east: number, north: number}|null}
 */
export function boundsOfPoints(points, pole = null) {
    const usable = (Array.isArray(points) ? points : []).filter(
        (p) => p != null && isFinite(p.lat) && isFinite(p.lng)
    )
    if (usable.length === 0) return null
    let south = Math.min(...usable.map((p) => p.lat))
    let north = Math.max(...usable.map((p) => p.lat))
    if (pole === 'north') north = 90
    if (pole === 'south') south = -90
    if (pole === 'north' || pole === 'south')
        return { west: -180, south, east: 180, north }

    const lngs = [
        ...new Set(usable.map((p) => ((((p.lng + 180) % 360) + 360) % 360) - 180)),
    ].sort((a, b) => a - b)
    // The widest empty stretch of longitude is what the view leaves out.
    let widest = lngs[0] + 360 - lngs[lngs.length - 1]
    let west = lngs[0]
    let east = lngs[lngs.length - 1]
    for (let i = 1; i < lngs.length; i++) {
        const gap = lngs[i] - lngs[i - 1]
        if (gap > widest) {
            widest = gap
            west = lngs[i]
            east = lngs[i - 1] + 360
        }
    }
    return { west, south, east, north }
}

// A box as TiTiler can be asked for it, or null if it isn't one.
function clampBounds(bounds) {
    if (bounds == null) return null
    const west = Math.max(-180, Math.min(180, bounds.west))
    const east = Math.max(-180, Math.min(180, bounds.east))
    const south = Math.max(-90, Math.min(90, bounds.south))
    const north = Math.max(-90, Math.min(90, bounds.north))
    if (![west, east, south, north].every((n) => isFinite(n))) return null
    if (east <= west || north <= south) return null
    return { west, south, east, north }
}

/**
 * The size to sample a view at: its own proportions, longest side SAMPLE_SIZE.
 *
 * @param {{x: number, y: number}} [mapSize] - the map's size in pixels
 * @returns {{width: number, height: number}}
 */
export function sampleSize(mapSize) {
    const x = mapSize?.x > 0 ? mapSize.x : 1
    const y = mapSize?.y > 0 ? mapSize.y : 1
    const scale = SAMPLE_SIZE / Math.max(x, y)
    return {
        width: Math.max(1, Math.round(x * scale)),
        height: Math.max(1, Math.round(y * scale)),
    }
}

/**
 * The request that reads a layer's raw pixel values under a view, or null if
 * the layer isn't one this can narrow: only a `stac-collection:` layer drawn
 * from its bands as they are (an expression or a rescale makes the drawn
 * values something other than the legend's).
 *
 * It asks for the same items the map tiles mosaic, so it sees what is drawn.
 *
 * @param {object} layerObj
 * @param {{west: number, south: number, east: number, north: number}} bounds
 * @param {object} [options]
 * @param {{x: number, y: number}} [options.mapSize]
 * @param {{origin: string, pathname: string}} [options.location]
 * @param {object} [options.stac] - mmgisglobal.options.stac mosaic limits
 * @returns {string|null}
 */
export function viewValuesUrl(layerObj, bounds, options = {}) {
    const url = layerObj?.url
    if (typeof url !== 'string') return null
    if (!url.toLowerCase().startsWith('stac-collection:')) return null
    if (layerObj.cogTransform === true) return null
    const expression = layerObj.currentCogExpression || layerObj.cogExpression
    if (typeof expression === 'string' && expression.trim() !== '') return null

    const box = clampBounds(bounds)
    if (box == null) return null

    const afterColon = url.substring(url.indexOf(':') + 1)
    let baseUrl, collectionName
    if (afterColon.includes('://')) {
        const parsed = parseExternalStacUrl(afterColon)
        if (parsed == null) return null
        baseUrl = parsed.baseUrl
        collectionName = parsed.collectionName
    } else {
        collectionName = afterColon.split('?')[0].trim()
        const loc =
            options.location ||
            (typeof window !== 'undefined' ? window.location : null)
        if (collectionName === '' || loc == null) return null
        baseUrl = `${loc.origin}${(loc.pathname || '').replace(
            /\/$/g,
            ''
        )}/titilerpgstac`
    }

    const { width, height } = sampleSize(options.mapSize)
    const round = (n) => Math.round(n * 1e6) / 1e6

    let assets = 'assets=asset'
    const bands = formatStacBidx(layerObj.cogBands)
    if (bands) assets += `|bidx=${bands}`

    // Nearest, so a sampled pixel is a class that is there and never a blend.
    const params = [assets, 'resampling=nearest', 'reproject=nearest']
    const stac = options.stac || {}
    params.push(`items_limit=${stac.mosaicItemLimit ?? 100}`)
    if (stac.mosaicScanLimit != null)
        params.push(`scan_limit=${stac.mosaicScanLimit}`)
    if (stac.mosaicTimeLimit != null)
        params.push(`time_limit=${stac.mosaicTimeLimit}`)
    if (layerObj.time?.enabled === true && layerObj.time.end != null)
        params.push(
            `datetime=${
                layerObj.time.start != null ? layerObj.time.start : '..'
            }/${layerObj.time.end}`
        )

    // A collection id may come already escaped (an external URL is used as it
    // is written); escaping it again would ask for a different collection.
    let collectionId = collectionName
    try {
        collectionId = decodeURIComponent(collectionName)
    } catch (e) {
        // Not an escape sequence: a literal '%' in the id.
    }

    return `${baseUrl}/collections/${encodeURIComponent(
        collectionId
    )}/bbox/${round(
        box.west
    )},${round(box.south)},${round(box.east)},${round(
        box.north
    )}/${width}x${height}.npy?${params.join('&')}`
}

/**
 * A TiTiler color table that paints each pixel with the legend entry it
 * belongs to, or null if no entry names a number.
 *
 * TiTiler always colors a COG that carries its own palette, so its raw values
 * can't be read back - but a color table of our own replaces that palette.
 * Entry i is written as the color (i + 1 as two bytes, 0, opaque), so the
 * image that comes back says which entries are there. A pixel no entry covers
 * stays transparent.
 *
 * @param {Array<{label: string, propertyValue: *}>} entries
 * @returns {string|null} JSON for TiTiler's `colormap` parameter
 */
export function entryIndexColormap(entries) {
    const intervals = entryIndexIntervals(entries)
    if (intervals.length === 0) return null
    return JSON.stringify(paintOrder(intervals))
}

// One [[min, max], rgba] per entry that names a number, in entry order.
function entryIndexIntervals(entries) {
    const intervals = []
    if (!Array.isArray(entries)) return intervals
    entries.forEach((entry, i) => {
        if (i + 1 > 0xffff) return
        const recorded =
            entry?.propertyValue != null && entry.propertyValue !== ''
                ? entry.propertyValue
                : entry?.label
        let range = parseRange(recorded)
        if (range == null) {
            const n = toNumber(recorded)
            if (n == null) return
            range = [n, n]
        }
        // TiTiler's intervals stop short of their upper bound; an entry's
        // includes it.
        intervals.push([
            [range[0], range[1] + 1e-6],
            [(i + 1) >> 8, (i + 1) & 0xff, 0, 255],
        ])
    })
    return intervals
}

// A later interval paints over an earlier one, and a value on a seam belongs
// to the first entry that holds it.
function paintOrder(intervals) {
    return intervals.slice().reverse()
}

/**
 * Longest url a view read may be. A color table rides in the query string,
 * and a proxy in front of TiTiler refuses a request line much past 8 KB
 * (nginx's default), so a long legend is asked about in several reads.
 */
export const MAX_URL_LENGTH = 6000

// Split intervals into color tables that each fit `budget` characters once
// url-encoded. An entry in an earlier table that overlaps one in a later
// table is repeated there as transparent, so a value on their seam is still
// only ever counted for the first of them.
function colormapsWithin(intervals, budget) {
    const cost = (interval) =>
        encodeURIComponent(JSON.stringify(interval)).length + 3
    const overlaps = (a, b) => a[0][0] < b[0][1] && b[0][0] < a[0][1]
    const tables = []
    let start = 0
    while (start < intervals.length) {
        const chunk = []
        const masks = []
        let length = 6
        for (let i = start; i < intervals.length; i++) {
            const added = [intervals[i]]
            for (let j = 0; j < start; j++) {
                if (
                    overlaps(intervals[j], intervals[i]) &&
                    !masks.includes(j) &&
                    !added.includes(intervals[j])
                )
                    added.push(intervals[j])
            }
            const more = added.reduce((sum, a) => sum + cost(a), 0)
            if (chunk.length > 0 && length + more > budget) break
            length += more
            chunk.push(intervals[i])
            added.slice(1).forEach((a) => masks.push(intervals.indexOf(a)))
        }
        const masked = masks
            .sort((a, b) => a - b)
            .map((j) => [intervals[j][0], [0, 0, 0, 0]])
        tables.push(JSON.stringify(paintOrder(masked.concat(chunk))))
        start += chunk.length
    }
    return tables
}

/**
 * The legend entries present in an image painted with entryIndexColormap().
 *
 * @param {{shape: Array<number>, data: object}} npy - (4, height, width) RGBA
 * @returns {Set<number>} indexes into the entries the color table was made of
 */
export function distinctEntryIndexes(npy) {
    const indexes = new Set()
    if (npy == null || !Array.isArray(npy.shape)) return indexes
    if (npy.shape.length !== 3 || npy.shape[0] < 4) return indexes
    const size = npy.shape[1] * npy.shape[2]
    for (let i = 0; i < size; i++) {
        if (npy.data[3 * size + i] === 0) continue
        const index = npy.data[i] * 256 + npy.data[size + i] - 1
        if (index >= 0) indexes.add(index)
    }
    return indexes
}

/**
 * The request that reads which legend entries of a `COG:` layer are under a
 * view, or null if the layer isn't one this can narrow.
 *
 * It is made from the layer's own tile url, which already says where the COG
 * is and which band is drawn, so the read can't disagree with the tiles. The
 * response is read with distinctEntryIndexes().
 *
 * @param {string} tileUrl - the layer's TiTiler tile template,
 *   `.../titiler/cog/tiles/{tms}/{z}/{x}/{y}.webp?url=...`
 * @param {object} layerObj
 * @param {{west: number, south: number, east: number, north: number}} bounds
 * @param {Array<{label: string, propertyValue: *}>} entries - the legend's
 * @param {object} [options]
 * @param {{x: number, y: number}} [options.mapSize]
 * @returns {string|null}
 */
export function cogViewEntriesUrl(
    tileUrl,
    layerObj,
    bounds,
    entries,
    options = {}
) {
    const urls = cogViewEntriesUrls(
        tileUrl,
        layerObj,
        bounds,
        entries,
        Object.assign({}, options, { maxUrlLength: Infinity })
    )
    return urls.length > 0 ? urls[0] : null
}

/**
 * cogViewEntriesUrl(), as however many requests keep each url under
 * MAX_URL_LENGTH: a legend of a few hundred classes makes a color table too
 * long for one. Every response is read with distinctEntryIndexes(), and the
 * entries in view are all of theirs together.
 *
 * @param {string} tileUrl
 * @param {object} layerObj
 * @param {{west: number, south: number, east: number, north: number}} bounds
 * @param {Array<{label: string, propertyValue: *}>} entries
 * @param {object} [options]
 * @param {{x: number, y: number}} [options.mapSize]
 * @param {number} [options.maxUrlLength] - defaults to MAX_URL_LENGTH
 * @returns {Array<string>} empty if the layer isn't one this can narrow
 */
export function cogViewEntriesUrls(
    tileUrl,
    layerObj,
    bounds,
    entries,
    options = {}
) {
    if (typeof tileUrl !== 'string') return []
    if (layerObj?.cogTransform === true) return []
    const expression = layerObj?.currentCogExpression || layerObj?.cogExpression
    if (typeof expression === 'string' && expression.trim() !== '') return []

    const match = tileUrl.match(
        /^(.*\/cog)\/tiles\/[^/?]+\/\{z\}\/\{x\}\/\{y\}(?:\.[a-z0-9]+)?\?(.*)$/i
    )
    if (match == null) return []
    const box = clampBounds(bounds)
    if (box == null) return []
    const intervals = entryIndexIntervals(entries)
    if (intervals.length === 0) return []

    // The tiles' own resampling may blend classes; a read must not.
    const query = match[2]
        .split('&')
        .filter(
            (param) =>
                param !== '' &&
                !/^(resampling|reproject|colormap|colormap_name|rescale)=/.test(
                    param
                )
        )
    if (!query.some((param) => param.startsWith('url='))) return []
    query.push('resampling=nearest', 'reproject=nearest')

    const { width, height } = sampleSize(options.mapSize)
    const round = (n) => Math.round(n * 1e6) / 1e6
    const base = `${match[1]}/bbox/${round(box.west)},${round(box.south)},${round(
        box.east
    )},${round(box.north)}/${width}x${height}.npy?${query.join('&')}&colormap=`
    const limit = options.maxUrlLength ?? MAX_URL_LENGTH
    return colormapsWithin(intervals, limit - base.length).map(
        (colormap) => `${base}${encodeURIComponent(colormap)}`
    )
}

const LegendInView = {
    SAMPLE_SIZE,
    MAX_URL_LENGTH,
    parseNpy,
    distinctValues,
    entriesInView,
    categoriesInView,
    distinctPropertyValues,
    viewBoxes,
    boundsOfPoints,
    sampleSize,
    viewValuesUrl,
    entryIndexColormap,
    distinctEntryIndexes,
    cogViewEntriesUrl,
    cogViewEntriesUrls,
}

export default LegendInView
