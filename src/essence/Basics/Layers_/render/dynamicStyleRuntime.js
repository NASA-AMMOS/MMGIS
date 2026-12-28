/**
 * dynamicStyleRuntime — restyle a layer without remaking it.
 *
 * The dynamic style is compiled when a layer is made, but two things change it
 * while the layer is on the map: a viewer switching what it's coloured by, and
 * a domain stretched over the current view rather than the whole dataset, which
 * moves every time the map does. Both only change the resolver — the features,
 * their geometry and everything else about the layer are the same — so this
 * recompiles and repaints instead of re-acquiring the data.
 *
 * @module dynamicStyleRuntime
 */

import calls from '../../../../pre/calls'
import { asNumber, readProperty } from './dynamicStyle'
import {
    compileLayerDynamicStyle,
    getDomainMode,
    getDynamicStyle,
    overrideDynamicStyleRule,
    setDynamicStyleOverride,
} from './layerDynamicStyle'

/** How long the map has to be still before a current-view domain re-measures. */
const SETTLE_MS = 250

/** Fired when a layer's dynamic style has been recompiled and repainted. */
export const RESTYLED_EVENT = 'mmgis-dynamic-style-restyled'

/** Layers whose restyle is waiting for the map to settle, name → timeout id. */
const pending = {}

function L_() {
    // Required lazily: the singleton graph pulls in jQuery and the whole map,
    // and this module is imported by things that must stay unit-testable.
    return require('../Layers_').default
}

/**
 * The features a layer's domain is measured over: everything it has loaded, or
 * only what is in view when it is stretched over the current view.
 *
 * A geodataset with `dynamicExtent` has already been narrowed to the viewport
 * by the server, so for it the two are nearly the same — the difference is felt
 * by an ordinary layer holding a whole file.
 *
 * @param {object} layerObj
 * @returns {Array<object>} GeoJSON features.
 */
export function domainFeatures(layerObj) {
    const Layers = L_()
    const inViewOnly = getDomainMode(layerObj) === 'view'
    const bounds =
        inViewOnly && Layers.Map_?.map ? Layers.Map_.map.getBounds() : null

    const tiled = tiledLayerOf(layerObj)
    if (tiled != null) {
        const features = tiled.dynamicStyleFeatures(bounds)
        return features.length === 0 && bounds != null
            ? tiled.dynamicStyleFeatures(null)
            : features
    }

    const sublayers = loadedSublayers(layerObj)
    if (bounds == null) return sublayers.map((s) => s.feature)

    const features = sublayers
        .filter((s) => intersects(bounds, s))
        .map((s) => s.feature)
    // A domain measured over nothing is no styling at all, so a layer panned
    // entirely off screen falls back to everything it holds.
    return features.length === 0 ? sublayers.map((s) => s.feature) : features
}

/**
 * A layer drawn from tiles rather than from features it holds - a vector tile
 * layer. It says itself what it has drawn and how to repaint it, since there
 * is no feature per drawn shape to measure or reset.
 *
 * @param {object} layerObj
 * @returns {?object} its map layer, if it is one.
 */
function tiledLayerOf(layerObj) {
    const layer = L_().layers.layer[layerObj?.name]
    return typeof layer?.dynamicStyleFeatures === 'function' ? layer : null
}

/**
 * A layer's dynamic style, made comparable: what was compiled and what each
 * rule resolved to. A tiled layer draws each new tile with the current style
 * already, so it only needs repainting when this changes.
 *
 * @param {object} layerObj
 * @returns {string}
 */
export function dynamicStyleSignature(layerObj) {
    return JSON.stringify(
        (layerObj?._dynamicStyleRules || []).map((compiled) => [
            compiled.rule,
            compiled.domain,
            compiled.mappings,
        ])
    )
}

function intersects(bounds, sublayer) {
    if (typeof sublayer.getBounds === 'function')
        return bounds.intersects(sublayer.getBounds())
    if (typeof sublayer.getLatLng === 'function')
        return bounds.contains(sublayer.getLatLng())
    return true
}

/**
 * Recompile a layer's dynamic style over the features its domain should be
 * measured on, and repaint what is already drawn.
 *
 * @param {string|object} layer  A layer name or an `L_.layers.data` entry.
 * @returns {boolean} whether anything was restyled.
 */
export function restyleLayerDynamically(layer) {
    const Layers = L_()
    const layerObj =
        typeof layer === 'string'
            ? Layers.layers.data[Layers.asLayerUUID(layer)]
            : layer
    if (layerObj == null) return false
    // Switching the last rule off leaves nothing to compile, and that is
    // exactly when the layer has to be repainted - without a style now.
    const styled = getDynamicStyle(layerObj) != null
    if (!styled && layerObj._dynamicStyleResolver == null) return false

    // Nothing drawn is nothing to measure, and compiling over it would drop
    // the styling the layer already has.
    const features = domainFeatures(layerObj)
    if (styled && features.length === 0) return false

    compileLayerDynamicStyle(layerObj, features)

    // The style function reads the resolver off the layer, so resetting each
    // feature to it is the whole repaint.
    const leafletLayer = Layers.layers.layer[layerObj.name]
    const tiled = tiledLayerOf(layerObj)
    if (tiled != null) {
        // Tiles load and the view moves far more often than the scale
        // changes, and tiles drawn since the last change are already right.
        const signature = dynamicStyleSignature(layerObj)
        if (signature === layerObj._paintedStyleSignature) return false
        layerObj._paintedStyleSignature = signature
        tiled.repaintDynamicStyle()
    } else if (
        leafletLayer != null &&
        typeof leafletLayer.eachLayer === 'function'
    ) {
        leafletLayer.eachLayer((sublayer) => {
            if (sublayer?.feature == null) return
            try {
                leafletLayer.resetStyle(sublayer)
            } catch (err) {
                // A marker with an icon has no path style to reset; it keeps
                // the look it was made with until the layer is.
            }
        })
    }

    restyleGlobe(layerObj)
    announceRestyle(layerObj)
    return true
}

/**
 * Say that a layer's dynamic style is not what it was. The legend describes the
 * resolver that changed, and a pan, a time change or a late arrival of
 * statistics changes it with nobody having asked.
 *
 * @param {object} layerObj
 */
export function announceRestyle(layerObj) {
    if (layerObj?.name == null) return
    document.dispatchEvent(
        new CustomEvent(RESTYLED_EVENT, { detail: { layer: layerObj.name } })
    )
}

/**
 * The globe holds a styled copy of the GeoJSON rather than a live view of it,
 * so it is rebuilt from the new resolver. Only when the globe is up and the
 * layer is on it — otherwise it will be built with the new style anyway. While
 * the globe panel is closed the rebuild waits, so panning the map doesn't
 * remake a layer nobody can see.
 */
function restyleGlobe(layerObj) {
    const globe = L_().Globe_?.litho
    if (globe == null || typeof globe.hasLayer !== 'function') return
    if (!globe.hasLayer(layerObj.name)) return
    // A layer updated while the rebuild waits gets a new data entry.
    globe.whenVisible(`restyle:${layerObj.name}`, () => {
        const current = L_().layers.data[layerObj.name]
        if (current != null) rebuildOnGlobe(globe, current)
    })
}

function rebuildOnGlobe(globe, layerObj) {
    const Layers = L_()
    if (!globe.hasLayer(layerObj.name)) return
    // A layer switched off keeps its place on the globe, hidden. Adding it
    // again would show it; switching it back on adds it with the new style.
    if (Layers.layers?.on?.[layerObj.name] !== true) return
    // Adding a layer again reloads it in place under Cesium, so it is not
    // removed first - a rebuild that failed would leave the globe without it.
    if (globe.rendererType === 'lithosphere') globe.removeLayer(layerObj.name)
    const added = globe.addLayerFor(layerObj)
    if (added && typeof added.catch === 'function')
        added.catch((err) =>
            console.warn(
                `restyleLayerDynamically: globe redraw of '${layerObj.name}' failed.`,
                err
            )
        )
}

/**
 * Restyle once the map stops moving.
 *
 * A pan over a `dynamicExtent` geodataset moves the domain twice — the bounds
 * change and then new features arrive — and a drag fires continuously, so the
 * restyle is coalesced into one at the end rather than run per event.
 *
 * @param {string|object} layer
 */
export function restyleLayerWhenSettled(layer) {
    const Layers = L_()
    const name = typeof layer === 'string' ? layer : layer?.name
    if (name == null) return
    if (pending[name] != null) clearTimeout(pending[name])
    pending[name] = setTimeout(() => {
        delete pending[name]
        restyleLayerDynamically(Layers.layers.data[name] || layer)
    }, SETTLE_MS)
}

/**
 * Every on layer whose domain follows the current view. What a map movement
 * has to restyle, and nothing else.
 *
 * @returns {Array<object>}
 */
export function layersFollowingTheView() {
    const Layers = L_()
    const following = []
    for (const name in Layers.layers.data) {
        const layerObj = Layers.layers.data[name]
        if (!Layers.layers.on[name]) continue
        if (getDynamicStyle(layerObj) == null) continue
        if (getDomainMode(layerObj) !== 'view') continue
        following.push(layerObj)
    }
    return following
}

/** Restyle everything stretched over the current view, once the map settles. */
export function restyleViewFollowingLayers() {
    layersFollowingTheView().forEach(restyleLayerWhenSettled)
}

/**
 * Restyle a layer just built, if its domain is the current view: it was
 * compiled over everything it holds, there being no drawn layer to measure in
 * view until now.
 *
 * Every other layer was compiled over the features it was built with, so it is
 * already styled correctly — but those features are new (a time change, a
 * refresh), so its scale is announced as changed.
 *
 * @param {object} layerObj
 * @returns {boolean} whether it was restyled.
 */
export function restyleIfFollowingTheView(layerObj) {
    if (layerObj == null || getDynamicStyle(layerObj) == null) return false
    if (getDomainMode(layerObj) !== 'view') {
        announceRestyle(layerObj)
        return false
    }
    return restyleLayerDynamically(layerObj)
}

/** Geodataset layers whose statistics are being or have been fetched. */
const askedForFieldStats = {}

/**
 * The geodataset a layer draws, if it draws one. The scheme is written however
 * an admin typed it, as it is everywhere else it is read.
 *
 * @param {object} layerObj
 * @returns {string|null}
 */
export function geodatasetOf(layerObj) {
    const parts = (layerObj?.url || '').split(':')
    if ((parts[0] || '').toLowerCase() !== 'geodatasets') return null
    return parts[1] || null
}

/** Forget which layers have been asked, so a remade layer asks again. */
export function forgetFieldStatsRequests() {
    for (const name in askedForFieldStats) delete askedForFieldStats[name]
}

/**
 * A geodataset knows the min, max and spread of every numeric field over all
 * of its features, including the ones this view never loaded — the only way a
 * `dynamicExtent` layer's colours can mean the same thing wherever you are. It
 * is fetched once per layer and the layer restyled with it.
 *
 * A layer that isn't a geodataset needs nothing: its whole-dataset domain is
 * measured over the features it holds, which are all of them.
 *
 * @param {object} layerObj
 */
export function ensureFieldStats(layerObj) {
    if (layerObj == null || getDynamicStyle(layerObj) == null) return
    if (askedForFieldStats[layerObj.name]) return
    const geodataset = geodatasetOf(layerObj)
    if (!geodataset) return

    askedForFieldStats[layerObj.name] = true
    calls.api(
        'geodatasets_schema',
        { layers: geodataset },
        (data) => {
            const stats = data?.field_stats?.[geodataset]
            // Nothing stored for it: asking again on a remake is the only way
            // it can pick up statistics written after this page was loaded.
            if (stats == null) {
                delete askedForFieldStats[layerObj.name]
                return
            }
            layerObj._fieldStats = stats
            restyleLayerDynamically(layerObj)
        },
        (err) => {
            // A layer that failed to ask keeps colouring itself over what it
            // holds; it may ask again when it is next made.
            delete askedForFieldStats[layerObj.name]
            console.warn(
                `Dynamic style: '${layerObj.name}' has no dataset-wide statistics to stretch its scale over.`,
                err?.message
            )
        }
    )
}

/**
 * Change how a layer is styled for this session and repaint it.
 *
 * @param {string|object} layer
 * @param {object} override  See `setDynamicStyleOverride`.
 * @returns {boolean} whether anything was restyled.
 */
export function overrideDynamicStyle(layer, override) {
    const Layers = L_()
    const layerObj =
        typeof layer === 'string'
            ? Layers.layers.data[Layers.asLayerUUID(layer)]
            : layer
    if (layerObj == null) return false
    setDynamicStyleOverride(layerObj, override)
    return restyleLayerDynamically(layerObj)
}

/**
 * What a layer knows about the numbers a property takes, over whatever its
 * domain is measured on: a geodataset's stored statistics for the whole
 * dataset, the features in view, or the features in hand.
 *
 * @param {object} layerObj
 * @param {string} property
 * @returns {?{min: number, max: number, avg: number, stddev: number,
 *             count: number, nullCount: number, scope: string}}
 */
export function propertyStats(layerObj, property) {
    // Following the view means these numbers move with it, so they are measured
    // over the same features the scale is rather than the whole dataset.
    const inView = getDomainMode(layerObj) === 'view'
    const stored = inView ? null : layerObj?._fieldStats?.[property]
    if (stored != null && asNumber(stored.min) != null)
        return {
            min: asNumber(stored.min),
            max: asNumber(stored.max),
            avg: asNumber(stored.avg),
            stddev: asNumber(stored.stddev),
            count: asNumber(stored.count),
            nullCount: asNumber(stored.nullCount),
            scope: 'dataset',
        }

    const summary = summarizeProperty(
        inView ? domainFeatures(layerObj) : loadedFeatures(layerObj),
        property
    )
    if (summary == null) return null
    return Object.assign(summary, { scope: inView ? 'view' : 'loaded' })
}

/**
 * Measure a property over features in hand.
 *
 * @param {Array<object>} features
 * @param {string} property
 * @returns {?{min: number, max: number, avg: number, stddev: number,
 *             count: number, nullCount: number}}
 */
export function summarizeProperty(features, property) {
    if (!Array.isArray(features) || features.length === 0) return null

    let min = Infinity
    let max = -Infinity
    let sum = 0
    let sumsq = 0
    let count = 0
    for (const feature of features) {
        const value = asNumber(readProperty(feature?.properties, property))
        if (value == null) continue
        if (value < min) min = value
        if (value > max) max = value
        sum += value
        sumsq += value * value
        count += 1
    }
    if (count === 0) return null

    const avg = sum / count
    return {
        min,
        max,
        avg,
        stddev: Math.sqrt(Math.max(0, sumsq / count - avg * avg)),
        count,
        nullCount: features.length - count,
    }
}

/** Every feature a layer holds, whatever its domain is measured over. */
function loadedFeatures(layerObj) {
    const tiled = tiledLayerOf(layerObj)
    if (tiled != null) return tiled.dynamicStyleFeatures(null)
    return loadedSublayers(layerObj).map((sublayer) => sublayer.feature)
}

/** The layer's drawn sublayers that carry a feature. */
function loadedSublayers(layerObj) {
    const leafletLayer = L_().layers.layer[layerObj?.name]
    if (leafletLayer == null || typeof leafletLayer.eachLayer !== 'function')
        return []
    const sublayers = []
    leafletLayer.eachLayer((sublayer) => {
        if (sublayer?.feature != null) sublayers.push(sublayer)
    })
    return sublayers
}

/**
 * Change one of a layer's rules for this session and repaint it.
 *
 * @param {string|object} layer
 * @param {number} index
 * @param {object} patch
 * @returns {boolean}
 */
export function overrideDynamicStyleRuleOf(layer, index, patch) {
    return withLayer(layer, (layerObj) => {
        overrideDynamicStyleRule(layerObj, index, patch)
    })
}

function withLayer(layer, change) {
    const Layers = L_()
    const layerObj =
        typeof layer === 'string'
            ? Layers.layers.data[Layers.asLayerUUID(layer)]
            : layer
    if (layerObj == null) return false
    change(layerObj)
    return restyleLayerDynamically(layerObj)
}

const DynamicStyleRuntime = {
    RESTYLED_EVENT,
    announceRestyle,
    domainFeatures,
    dynamicStyleSignature,
    overrideDynamicStyleRuleOf,
    propertyStats,
    summarizeProperty,
    ensureFieldStats,
    forgetFieldStatsRequests,
    layersFollowingTheView,
    overrideDynamicStyle,
    restyleLayerDynamically,
    restyleLayerWhenSettled,
    restyleViewFollowingLayers,
}

export default DynamicStyleRuntime
