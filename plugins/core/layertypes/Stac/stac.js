/**
 * stac layer type (extends vector): the polygons come from a STAC collection,
 * searched at the centre of the map.
 *
 * Core does the hard parts of a viewport-driven layer for us (the settle, the
 * zoom gate, aborting the last request, discarding a stale answer, clearing the
 * old features); this module only supplies "given the map centre, the scenes".
 */
import {
    DEFAULT_MAX_SCENES,
    KEEP_LIMIT,
    Lru,
    applyStyle,
    featureCollection,
    mergeKept,
    cacheKey,
    clampScenes,
    cmrSearchUrl,
    cmrToFeatureCollection,
    conceptIdFromCollection,
    normalizeCollectionUrl,
    stacItemsUrl,
    stacToFeatureCollection,
} from './search'
import L_ from '@basics/Layers_/Layers_'
import map from './map'
import { keepFootprints, shouldSearch } from './panSearch'

// collection url -> CMR concept id (or '' when the collection has none)
const conceptIds = new Map()
// searches already made, so panning back over an area does not repeat them
const results = new Lru(100)
// layer name -> scene id -> footprint, for layers that keep footprints while panning
const kept = new Map()

/** Test hook: forget everything cached. */
export function resetCaches() {
    conceptIds.clear()
    results.clear()
    kept.clear()
}

async function getJson(url, signal) {
    const res = await window.fetch(url, {
        signal,
        headers: { Accept: 'application/json' },
    })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} (${url})`)
    return res.json()
}

/** The CMR concept id for a STAC collection url, read once; '' if it has none. */
async function resolveConceptId(collectionUrl, signal) {
    if (conceptIds.has(collectionUrl)) return conceptIds.get(collectionUrl)
    let id = ''
    try {
        id = conceptIdFromCollection(await getJson(collectionUrl, signal)) || ''
    } catch (e) {
        if (e?.name === 'AbortError') throw e
        // The collection document is only used to find CMR; fall back to STAC.
        console.warn('stac layer: could not read the collection document', e)
    }
    conceptIds.set(collectionUrl, id)
    return id
}

/** Scenes touching one point, newest per the server's order. */
async function searchAt(collectionUrl, lng, lat, maxScenes, signal) {
    const conceptId = await resolveConceptId(collectionUrl, signal)
    const source = conceptId || collectionUrl
    const key = cacheKey(source, lng, lat, maxScenes)
    const hit = results.get(key)
    if (hit) return hit

    const fc = conceptId
        ? cmrToFeatureCollection(
              await getJson(cmrSearchUrl(conceptId, lng, lat, maxScenes), signal)
          )
        : stacToFeatureCollection(
              await getJson(stacItemsUrl(collectionUrl, lng, lat, maxScenes), signal)
          )
    results.set(key, fc)
    return fc
}

/**
 * The scenes to draw: this search's alone, or - when the layer keeps footprints
 * while panning - added to those already on the map. Turning keeping off forgets
 * them, so the next search replaces the map as usual. The first search after
 * turning it on starts from what is on the map now.
 */
function withKept(layerObj, scenes) {
    const name = layerObj.name
    if (!keepFootprints(layerObj)) {
        kept.delete(name)
        layerObj._stacClearKept = false
        return scenes
    }
    // "Clear footprints" in the Layers tool: start the set afresh from this search.
    if (layerObj._stacClearKept === true) {
        layerObj._stacClearKept = false
        kept.set(name, new Map())
    } else if (!kept.has(name)) {
        const onMap = L_.layers.layer[name]?.getLayers?.() || []
        kept.set(name, mergeKept(new Map(), onMap.map((l) => l.feature), KEEP_LIMIT))
    }
    mergeKept(kept.get(name), scenes.features, KEEP_LIMIT)
    return featureCollection([...kept.get(name).values()])
}

/** `source.fetch`: the scenes at the centre of the map. */
async function fetch(layerObj, ctx) {
    const collectionUrl = normalizeCollectionUrl(layerObj.url || ctx.url)
    if (!collectionUrl) return null

    // No view means the layer was not set up as dynamic extent; nothing to centre on.
    const centre = ctx.view?.center
    if (!centre || !Number.isFinite(centre.lng) || !Number.isFinite(centre.lat))
        return { type: 'FeatureCollection', features: [] }

    // Paused from the Layers tool: keep the footprints already on the map.
    // Asked of the live layer, since core also clears it (e.g. out of zoom range).
    const onMap = L_.layers.layer[layerObj.name]?.getLayers?.().length > 0
    if (!shouldSearch(layerObj, onMap)) return null

    // Leaflet can report a longitude outside -180..180 after panning around the world.
    const lng = ((((centre.lng + 180) % 360) + 360) % 360) - 180
    const lat = Math.max(-90, Math.min(90, centre.lat))

    try {
        const scenes = await searchAt(
            collectionUrl,
            lng,
            lat,
            clampScenes(layerObj.variables?.stacMaxScenes ?? DEFAULT_MAX_SCENES),
            ctx.signal
        )
        return applyStyle(withKept(layerObj, scenes), layerObj.style)
    } catch (e) {
        if (e?.name === 'AbortError') throw e
        console.error('stac layer: search failed', e)
        return null // keep the last good set of polygons
    }
}

/**
 * A stac layer is a viewport-driven layer: default that on (the README asks a
 * source-backed viewport type to), and show the three scene fields on hover.
 * Both are only defaults; the layer's own settings win.
 */
function normalize(layerObj, inherited) {
    // Vector's own defaults (kind, radius) must still apply.
    if (typeof inherited === 'function') inherited()
    layerObj.variables = layerObj.variables || {}
    const v = layerObj.variables
    if (v.dynamicExtent == null) v.dynamicExtent = true
    // Re-search on every settled move; the threshold would skip small pans.
    if (v.dynamicExtentMoveThreshold == null) v.dynamicExtentMoveThreshold = 0
    if (!Array.isArray(v.useKeyAsName) || v.useKeyAsName.length === 0)
        v.useKeyAsName = ['scene', 'acquired', 'cloud_cover']
    return layerObj
}

/**
 * The inherited vector `expand` crawls any `stac:` / `stac-collection:` url
 * into sublayers. A stac layer's url is one collection searched at the map
 * centre, so it is left exactly as configured.
 */
function expand(layerObj) {
    return layerObj
}

export default {
    config: { normalize, expand },
    source: { fetch },
    map,
}
