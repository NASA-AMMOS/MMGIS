/**
 * The bounds a geodataset's vector tile is cut and encoded with.
 *
 * Vector tile clients (VectorGrid on the map, Cesium on the globe) place a
 * tile's rows in Web Mercator, so the tile is encoded against its Web Mercator
 * envelope (EPSG:3857) from geometry transformed to match. Encoding WGS84
 * geometry against a WGS84 envelope instead spaces the rows evenly in latitude,
 * and features land between the right tile edges at the wrong latitudes.
 *
 * Geometry is clipped to the same box for every tile, Web Mercator's latitudes,
 * before it is transformed; ST_AsMVTGeom then cuts each tile from it in 3857.
 * Clipping per tile in degrees instead would give a long edge different new
 * endpoints in neighboring tiles, and after the transform the two pieces
 * would cross their shared border at different places.
 */

/** Half the width of the Web Mercator plane, in meters. */
const MERCATOR_HALF_EXTENT = 20037508.342789244

/** The furthest latitude Web Mercator reaches; beyond it y is infinite. */
const MERCATOR_MAX_LAT = 85.0511287798066

/**
 * The box every geometry is clipped to before the transform to 3857, which
 * can't take a pole. The same for every tile, so tiles cut the same geometry.
 *
 * Only latitude needs cutting. Longitude reaches well past ±180 because
 * clipping drops a segment lying on the box's edge: a line along the
 * antimeridian that runs past the cap would vanish entirely.
 */
const MERCATOR_WORLD = {
    xmin: -360,
    ymin: -MERCATOR_MAX_LAT,
    xmax: 360,
    ymax: MERCATOR_MAX_LAT,
}

/**
 * EPSG:3857 as a PROJ definition with `+over`, for ST_Transform. Plain 3857
 * wraps longitudes into ±180, so a line from 179° to 181° would come out
 * running from the east edge to the west edge, across the whole world.
 * With `+over`, 181° lands just past the east edge and the tile cuts it off
 * there, and longitudes within ±180 project exactly as they do in 3857.
 */
const MERCATOR_PROJ =
    '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 ' +
    '+k=1 +units=m +nadgrids=@null +wktext +over +no_defs'

/**
 * Tile x/y/z to the envelopes its query uses.
 *
 * @param {number} x
 * @param {number} y  Counted from the top (XYZ, not TMS).
 * @param {number} z
 * @param {number} [extent=4096]  Tile extent in tile units.
 * @param {number} [buffer=256]   Buffer around the tile, in tile units.
 * @returns {{mercator: {xmin, ymin, xmax, ymax}, select: {xmin, ymin, xmax, ymax}}}
 *   `mercator` is the tile's envelope in EPSG:3857, which ST_AsMVTGeom encodes
 *   and clips against. `select` is that envelope plus the buffer, in EPSG:4326
 *   and inside Web Mercator's latitudes, for choosing rows by bounding box.
 *   It does not cut geometry (see {@link MERCATOR_WORLD}).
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
    const select = {
        xmin: mercatorXToLng(mercator.xmin - margin),
        xmax: mercatorXToLng(mercator.xmax + margin),
        ymin: clampLat(mercatorYToLat(mercator.ymin - margin)),
        ymax: clampLat(mercatorYToLat(mercator.ymax + margin)),
    }
    return { mercator, select }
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
    MERCATOR_PROJ,
    MERCATOR_WORLD,
}
