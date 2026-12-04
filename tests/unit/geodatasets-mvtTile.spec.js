import { test, expect } from '@playwright/test'

const {
    mvtTileBounds,
    MERCATOR_HALF_EXTENT,
    MERCATOR_MAX_LAT,
    MERCATOR_PROJ,
    MERCATOR_WORLD,
} = require('../../plugins/core/backend/Geodatasets/lib/mvtTile.js')

/**
 * Geodataset vector tiles are encoded against their Web Mercator envelope,
 * because that is where VectorGrid and Cesium place a tile's rows.
 */

const near = (a, b, digits = 6) => expect(a).toBeCloseTo(b, digits)

test('the root tile is the whole Web Mercator plane', () => {
    const { mercator } = mvtTileBounds(0, 0, 0)
    expect(mercator).toEqual({
        xmin: -MERCATOR_HALF_EXTENT,
        xmax: MERCATOR_HALF_EXTENT,
        ymin: -MERCATOR_HALF_EXTENT,
        ymax: MERCATOR_HALF_EXTENT,
    })
})

test('tiles split the plane evenly, with y counted from the top', () => {
    const { mercator } = mvtTileBounds(3, 1, 2)
    const quarter = MERCATOR_HALF_EXTENT / 2
    near(mercator.xmin, quarter)
    near(mercator.xmax, MERCATOR_HALF_EXTENT)
    near(mercator.ymax, quarter)
    near(mercator.ymin, 0)
})

test('the selection box is the tile plus its buffer, in degrees', () => {
    // z1 x1 y0: the northeast quarter, 0-180 E and 0-85.05 N. A 256-unit
    // buffer on a 4096 extent is 1/16 of the tile's width each side.
    const { select } = mvtTileBounds(1, 0, 1)
    near(select.xmin, -180 / 16)
    near(select.xmax, 180 + 180 / 16)
    // Below the equator by 1/16 of the tile's Mercator height.
    const expectedYmin =
        (Math.atan(Math.exp((-MERCATOR_HALF_EXTENT / 16 / MERCATOR_HALF_EXTENT) * Math.PI)) * 360) /
            Math.PI -
        90
    near(select.ymin, expectedYmin)
    // Its top would pass Web Mercator's limit, so it stops there.
    expect(select.ymax).toBe(MERCATOR_MAX_LAT)
})

test('the selection box stays within Web Mercator latitudes', () => {
    for (const [x, y, z] of [
        [0, 0, 0],
        [0, 0, 1],
        [1, 1, 1],
        [5, 0, 3],
        [5, 7, 3],
    ]) {
        const { select } = mvtTileBounds(x, y, z)
        expect(select.ymax).toBeLessThanOrEqual(MERCATOR_MAX_LAT)
        expect(select.ymin).toBeGreaterThanOrEqual(-MERCATOR_MAX_LAT)
    }
})

test('a tile edge in degrees is where a Web Mercator client puts it', () => {
    // A tile's top edge in degrees, as Leaflet/Cesium compute it.
    const tileTopLat = (y, z) => {
        const n = Math.PI - (2 * Math.PI * y) / 2 ** z
        return (Math.atan(Math.sinh(n)) * 180) / Math.PI
    }
    const z = 6
    const y = 20
    // With no buffer, the selection box is exactly the tile.
    const { select } = mvtTileBounds(10, y, z, 4096, 0)
    near(select.ymax, tileTopLat(y, z), 9)
    near(select.ymin, tileTopLat(y + 1, z), 9)
})

test('every tile clips geometry to the same box, inside the poles', () => {
    expect(MERCATOR_WORLD.ymin).toBe(-MERCATOR_MAX_LAT)
    expect(MERCATOR_WORLD.ymax).toBe(MERCATOR_MAX_LAT)
})

test('the clip box leaves the antimeridian inside it, not on its edge', () => {
    // A segment on the clip box's edge is dropped, so ±180 must be interior.
    expect(MERCATOR_WORLD.xmin).toBeLessThan(-180)
    expect(MERCATOR_WORLD.xmax).toBeGreaterThan(180)
})

test('the transform to 3857 does not wrap longitudes past the antimeridian', () => {
    // Without +over, 181° becomes -179° and a line across the seam spans the world.
    expect(MERCATOR_PROJ.split(/\s+/)).toContain('+over')
    expect(MERCATOR_PROJ).toContain('+proj=merc')
    expect(MERCATOR_PROJ).toContain('+a=6378137 +b=6378137')
})
