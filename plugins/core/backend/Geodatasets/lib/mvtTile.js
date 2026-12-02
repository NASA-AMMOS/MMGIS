/**
 * The bounds a geodataset's vector tile is cut and encoded with.
 *
 * Vector tile clients (VectorGrid on the map, Cesium on the globe) place a
 * tile's rows in Web Mercator, so the tile is encoded against its Web Mercator
 * envelope (EPSG:3857) from geometry transformed to match. Encoding WGS84
 * geometry against a WGS84 envelope instead spaces the rows evenly in latitude,
 * and features land between the right tile edges at the wrong latitudes.
 */

/** Half the width of the Web Mercator plane, in meters. */
const MERCATOR_HALF_EXTENT = 20037508.342789244

/** The furthest latitude Web Mercator reaches; beyond it y is infinite. */
const MERCATOR_MAX_LAT = 85.0511287798066

/**
 * Tile x/y/z to the envelopes its query uses.
 *
 * @param {number} x
 * @param {number} y  Counted from the top (XYZ, not TMS).
 * @param {number} z
 * @param {number} [extent=4096]  Tile extent in tile units.
 * @param {number} [buffer=256]   Buffer around the tile, in tile units.
 * @returns {{mercator: {xmin, ymin, xmax, ymax}, clip: {xmin, ymin, xmax, ymax}}}
 *   `mercator` is the tile's envelope in EPSG:3857, which ST_AsMVTGeom encodes
 *   against. `clip` is that envelope plus the buffer, in EPSG:4326 and inside
 *   Web Mercator's latitudes: it both selects the rows and clips their geometry
 *   before the transform, which can't take a pole.
 */
function mvtTileBounds(x, y, z, extent = 4096, buffer = 256) {
    const size = (2 * MERCATOR_HALF_EXTENT) / 2 ** z
    const mercator = {
        xmin: -MERCATOR_HALF_EXTENT + x * size,
        xmax: -MERCATOR_HALF_EXTENT + (x + 1) * size,
        ymax: MERCATOR_HALF_EXTENT - y * size,
        ymin: MERCATOR_HALF_EXTENT - (y + 1) * size,
    }

    const margin = (size * buffer) / extent
    const clampLat = (lat) =>
        Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat))
    const clip = {
        xmin: mercatorXToLng(mercator.xmin - margin),
        xmax: mercatorXToLng(mercator.xmax + margin),
        ymin: clampLat(mercatorYToLat(mercator.ymin - margin)),
        ymax: clampLat(mercatorYToLat(mercator.ymax + margin)),
    }
    return { mercator, clip }
}

function mercatorXToLng(mx) {
    return (mx / MERCATOR_HALF_EXTENT) * 180
}

function mercatorYToLat(my) {
    return (
        (Math.atan(Math.exp((my / MERCATOR_HALF_EXTENT) * Math.PI)) * 360) /
            Math.PI -
        90
    )
}

module.exports = {
    mvtTileBounds,
    MERCATOR_HALF_EXTENT,
    MERCATOR_MAX_LAT,
}
