/**
 * stac layer type (extends vector): the polygons are the scenes of a NASA CMR
 * collection (named by the layer's `collectionId`) at the centre of the map.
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
    collectionKey,
    normalizeTimeWindow,
    parseCollectionId,
} from './search'
import L_ from '@basics/Layers_/Layers_'
import TimeUI from '@basics/TimeControl_/TimeUI'
import map from './map'
import { CollectionCheck, makeSearchAt } from './collectionSearch'
import { SearchCache } from './searchCache'
import { keepFootprints, normalisePoint, searchMode, searchPoint } from './panSearch'
import { availability } from './time'

// Asks CMR whether a collection exists, only after a search found no scenes (see collectionSearch.js)
const check = new CollectionCheck({
    fetch: (url, init) => window.fetch(url, init),
    log: console,
})
// searches already made, so panning back over an area or narrowing the time window does not repeat them
const results = new SearchCache(100)
// layer name -> scene id -> footprint, for layers that keep footprints while panning
const kept = new Map()
// layer name -> the time window its kept footprints were found in (see withKept)
const keptWindow = new Map()

/** Test hook: forget everything cached. */
export function resetCaches() {
    check.clear()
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

const searchAt = makeSearchAt({ getJson, results, check })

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
    const parsed = parseCollectionId(layerObj.collectionId)
    if (parsed.kind === 'invalid') {
        if (layerObj._stacReportedInvalid !== layerObj.collectionId) {
            layerObj._stacReportedInvalid = layerObj.collectionId
            console.error(`stac layer: ${parsed.reason}`)
        }
        return null
    }

    // Paused from the Layers tool: keep the footprints already on the map.
    // Asked of the live layer, since core also clears it (e.g. out of zoom range).
    const onMap = L_.layers.layer[layerObj.name]?.getLayers?.().length > 0
    // The map centre, or - in click mode - the point the user last clicked.
    const target = searchPoint(layerObj, ctx.view?.center, ctx.trigger, onMap)
    // No view means the layer was not set up as dynamic extent; nothing to centre on.
    if (target.empty) return { type: 'FeatureCollection', features: [] }
    if (target.keep) return null
    const { lng, lat } = target.point

    // The time bar's window, only for a time-enabled layer that asks for it
    // (time type 'requery'); an empty or unusable window is no filter.
    const time = ctx.time?.requery ? normalizeTimeWindow(ctx.time) : null

    try {
        const scenes = await searchAt(
            parsed,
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
 * into sublayers. A stac layer has no url (it names a collection with
 * `collectionId`), so it is left exactly as configured.
 */
function expand(layerObj) {
    return layerObj
}

// The pieces `time.availability` shares with the search: the map centre it
// asks about, the same JSON request, and the scenes the search already holds.
const availabilitySearch = {
    centre: (layerObj) =>
        normalisePoint(
            searchMode(layerObj) === 'click' ? layerObj._stacClickPoint : L_.Map_?.map?.getCenter?.()
        ),
    getJson: (url) => getJson(url),
    // scenes a footprint search already holds for this point and window, or null
    held: async (parsed, lng, lat, maxScenes, window) =>
        results.get(collectionKey(parsed), lng, lat, maxScenes, window, true),
}

export default {
    config: { normalize, expand },
    source: { fetch },
    time: { availability: (layerObj, ctx) => availability(layerObj, ctx, availabilitySearch) },
    map,
}
