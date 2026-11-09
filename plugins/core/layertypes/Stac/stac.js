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
    applyStyle,
    featureCollection,
    mergeKept,
    clampScenes,
    cmrSearchUrl,
    cmrToFeatureCollection,
    conceptIdFromCollection,
    normalizeCollectionUrl,
    normalizeTimeWindow,
    stacItemsUrl,
    stacToFeatureCollection,
} from './search'
import L_ from '@basics/Layers_/Layers_'
import TimeUI from '@basics/TimeControl_/TimeUI'
import map from './map'
import { SearchCache } from './searchCache'
import { keepFootprints, shouldSearch } from './panSearch'
import { availability } from './time'

// collection url -> CMR concept id (or '' when the collection has none)
const conceptIds = new Map()
// searches already made, so panning back over an area or narrowing the time window does not repeat them
const results = new SearchCache(100)
// layer name -> scene id -> footprint, for layers that keep footprints while panning
const kept = new Map()
// layer name -> the time window its kept footprints were found in (see withKept)
const keptWindow = new Map()

/** Test hook: forget everything cached. */
export function resetCaches() {
    conceptIds.clear()
    results.clear()
    kept.clear()
    keptWindow.clear()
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

/** Scenes touching one point, newest per the server's order, inside `time` if given. */
async function searchAt(collectionUrl, lng, lat, maxScenes, signal, time = null) {
    const conceptId = await resolveConceptId(collectionUrl, signal)
    const source = conceptId || collectionUrl
    const hit = results.get(source, lng, lat, maxScenes, time)
    if (hit) return hit

    let fc
    let complete = false
    if (conceptId) {
        const body = await getJson(cmrSearchUrl(conceptId, lng, lat, maxScenes, time), signal)
        fc = cmrToFeatureCollection(body)
        // A page that is not full means CMR had no more scenes for this window.
        complete = (body?.feed?.entry || []).length < clampScenes(maxScenes)
    } else {
        // A STAC server may cap `limit` below what was asked, so a short page proves nothing.
        fc = stacToFeatureCollection(
            await getJson(stacItemsUrl(collectionUrl, lng, lat, maxScenes, time), signal)
        )
    }
    results.set(source, lng, lat, maxScenes, time, fc, complete)
    return fc
}

/**
 * The scenes to draw: this search's alone, or - when the layer keeps footprints
 * while panning - added to those already on the map. Turning keeping off forgets
 * them, so the next search replaces the map as usual. The first search after
 * turning it on starts from what is on the map now.
 */
function withKept(layerObj, scenes, time = null) {
    const name = layerObj.name
    if (!keepFootprints(layerObj)) {
        kept.delete(name)
        keptWindow.delete(name)
        layerObj._stacClearKept = false
        return scenes
    }
    // The kept set is "scenes found so far in this time window": a different
    // window starts it again, or footprints from the old window would linger.
    const windowKey = time ? `${time.start}/${time.end}` : ''
    if (keptWindow.get(name) !== windowKey) {
        keptWindow.set(name, windowKey)
        kept.delete(name)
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

// The time bar's histogram is of the scenes at the map centre, so it is stale
// once the map has moved; core only redraws it when the time window changes.
// Ask for one redraw after the search a move caused has settled (the bar
// debounces further, so a run of pans is one request).
function refreshTimeBar(layerObj, time) {
    if (layerObj.time?.enabled !== true || time == null) return
    try {
        TimeUI._refreshHistogramDebounced(1500)
    } catch (e) {
        console.warn('stac layer: could not refresh the time bar', e)
    }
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

    // The time bar's window, only for a time-enabled layer that asks for it
    // (time type 'requery'); an empty or unusable window is no filter.
    const time = ctx.time?.requery ? normalizeTimeWindow(ctx.time) : null

    try {
        const scenes = await searchAt(
            collectionUrl,
            lng,
            lat,
            clampScenes(layerObj.variables?.stacMaxScenes ?? DEFAULT_MAX_SCENES),
            ctx.signal,
            time
        )
        const drawn = applyStyle(withKept(layerObj, scenes, time), layerObj.style)
        // Only a pan changes what the histogram would show; a time change already
        // makes the bar redraw itself.
        if (ctx.trigger !== 'time') refreshTimeBar(layerObj, time)
        return drawn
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

// The pieces `time.availability` shares with the search: the map centre it
// asks about, the CMR concept id, and the same JSON request.
const availabilitySearch = {
    centre: () => {
        const c = L_.Map_?.map?.getCenter?.()
        return c && Number.isFinite(c.lng) && Number.isFinite(c.lat)
            ? { lng: ((((c.lng + 180) % 360) + 360) % 360) - 180, lat: Math.max(-90, Math.min(90, c.lat)) }
            : null
    },
    conceptId: (collectionUrl) => resolveConceptId(collectionUrl),
    getJson: (url) => getJson(url),
    // scenes a footprint search already holds for this point and window, or null
    held: async (collectionUrl, lng, lat, maxScenes, window) => {
        const conceptId = await resolveConceptId(collectionUrl)
        return results.get(conceptId || collectionUrl, lng, lat, maxScenes, window, true)
    },
}

export default {
    config: { normalize, expand },
    source: { fetch },
    time: { availability: (layerObj, ctx) => availability(layerObj, ctx, availabilitySearch) },
    map,
}
