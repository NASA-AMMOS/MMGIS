/**
 * The bookkeeping for scenes a user has clicked open, with nothing from
 * `src/essence` imported so it is unit tested in Node. `sceneTiles.js` is the
 * thin adapter that does the Leaflet / registry work this module decides on.
 *
 * Scenes are keyed by granule id and kept oldest-first, so the last one added is
 * drawn on top and the first to go when the cap is reached.
 */

import { DEFAULT_RANGE, gammaForLayer, rgbForLayer } from './presets'

// Every open scene keeps issuing tile requests; the streamer caps spectra at 8.
export const MAX_SCENES = 8

export class SceneSet {
    constructor(limit = MAX_SCENES) {
        this.limit = limit
        this.scenes = new Map() // id -> { id, acquired, cloud, handle }
    }

    has(id) {
        return this.scenes.has(id)
    }

    get size() {
        return this.scenes.size
    }

    list() {
        return [...this.scenes.values()]
    }

    /**
     * Add a scene. Returns what the caller must do about it:
     *   { added: false }                  already open, nothing to do
     *   { added: true, evicted: [scene] } open; `evicted` must be torn down
     */
    add(scene) {
        if (this.scenes.has(scene.id)) return { added: false, evicted: [] }
        const evicted = []
        while (this.scenes.size >= this.limit) {
            const oldest = this.scenes.keys().next().value
            evicted.push(this.scenes.get(oldest))
            this.scenes.delete(oldest)
        }
        this.scenes.set(scene.id, scene)
        return { added: true, evicted }
    }

    remove(id) {
        const scene = this.scenes.get(id)
        this.scenes.delete(id)
        return scene || null
    }

    /** Empty the set, returning everything that was open. */
    clear() {
        const all = this.list()
        this.scenes.clear()
        return all
    }
}

function inRing(ring, lng, lat) {
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i]
        const [xj, yj] = ring[j]
        if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi)
            inside = !inside
    }
    return inside
}

/**
 * Is a point inside a GeoJSON Polygon or MultiPolygon (lng/lat)? Rings after the
 * first are holes, which the even-odd rule handles with the outer ring.
 */
export function pointInGeometry(geometry, lng, lat) {
    const polygons =
        geometry?.type === 'Polygon'
            ? [geometry.coordinates]
            : geometry?.type === 'MultiPolygon'
              ? geometry.coordinates
              : []
    return polygons.some((rings) => {
        let inside = false
        for (const ring of rings || []) if (inRing(ring, lng, lat)) inside = !inside
        return inside
    })
}

/**
 * The scene a click at lng/lat should query: the topmost open scene (the last
 * one opened is drawn above the rest) whose footprint contains the point.
 * `scenes` is oldest first, as SceneSet.list() returns it.
 */
export function sceneAt(scenes, lng, lat) {
    for (let i = (scenes || []).length - 1; i >= 0; i--)
        if (pointInGeometry(scenes[i].geometry, lng, lat)) return scenes[i]
    return null
}

/** The Spectral tool's layer config for one open scene. */
export function spectralLayerConfig(scene) {
    return { url: scene.dataUrl, variable: scene.variable }
}

/**
 * The layer-like object titiler-xarray tiles are built from, for one scene and
 * one stac layer's "Scene tiles" settings. The 'emit' endpoint handles the L3
 * lat/lon grid; reflectance values need an explicit range or the server scans
 * the whole variable on every cold tile.
 */
export function sceneLayerObj(stacLayer, id, dataUrl) {
    const v = stacLayer.variables || {}
    const band = Number.isFinite(Number(v.stacBand)) ? Number(v.stacBand) : 50
    const rgb = rgbForLayer(v)
    const [defaultMin, defaultMax] = rgb ? DEFAULT_RANGE.rgb : DEFAULT_RANGE.single
    return {
        name: `${stacLayer.name} scene ${id}`,
        type: 'netcdf',
        url: dataUrl,
        netcdfEndpoint: 'emit',
        netcdfVariable: v.stacVariable || 'reflectance',
        netcdfBands: [band],
        // null for one grey band; otherwise how the server picks red, green and blue
        netcdfRgb: rgb,
        netcdfGamma: gammaForLayer(v),
        netcdfRescale: true,
        netcdfRescaleMin: Number.isFinite(Number(v.stacRescaleMin)) ? Number(v.stacRescaleMin) : defaultMin,
        netcdfRescaleMax: Number.isFinite(Number(v.stacRescaleMax)) ? Number(v.stacRescaleMax) : defaultMax,
        minZoom: stacLayer.minZoom,
        maxZoom: stacLayer.maxZoom,
        maxNativeZoom: stacLayer.maxNativeZoom,
        tileformat: 'wmts',
    }
}
