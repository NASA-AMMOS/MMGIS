/**
 * The Leaflet / registry side of "click a scene polygon to load its tiles".
 * What to add, evict or skip is decided by `scenes.js`; this applies it.
 *
 * A scene's tiles are a plain NetCDF tile layer owned by the stac layer rather
 * than a layer of their own in the mission, so they never appear in
 * `L_.layers.data`. Pan-driven polygon replacement does not touch them.
 */
import $ from 'jquery'
import L_ from '@basics/Layers_/Layers_'
import MapRenderer from '@basics/Map_/MapRenderer'
import ToolController_ from '@basics/ToolController_/ToolController_'
import Toast from '@design/components/Toast/Toast'

import { buildTileUrl, tileEngineOptions } from '../NetCDF/tileUrl'
import { assetForAccess, filterArray, sceneId } from './search'
import { SceneSet, sceneAt, sceneLayerObj, spectralLayerConfig } from './scenes'

// stac layer name -> its open scenes. Kept per layer so two stac layers do not
// evict each other's scenes.
const byLayer = new Map()

function setFor(layerName) {
    if (!byLayer.has(layerName)) byLayer.set(layerName, new SceneSet())
    return byLayer.get(layerName)
}

/**
 * Take one scene's tile layer off the map. addTile marked it as loading under
 * its name and only the layer's own `load` event clears that, so a scene
 * removed mid-load would leave the global loading spinner on for good.
 */
function teardown(map, scene) {
    if (!scene) return
    if (scene.handle && map.hasLayer(scene.handle)) map.removeLayer(scene.handle)
    if (scene.layerName) L_.setGlobalLoaded(scene.layerName)
}

/** The scenes open on a stac layer, oldest first (for a list in the UI). */
export function openScenes(layerName) {
    return byLayer.get(layerName)?.list() || []
}

export function removeScene(Map_, layerName, id) {
    const scene = byLayer.get(layerName)?.remove(id)
    teardown(Map_.map, scene)
    return scene
}

export function removeAllScenes(Map_, layerName) {
    const set = byLayer.get(layerName)
    if (!set) return
    set.clear().forEach((scene) => teardown(Map_.map, scene))
}

export function setSceneOpacity(layerName, id, opacity) {
    byLayer.get(layerName)?.scenes.get(id)?.handle?.setOpacity(opacity)
}

/** The Layers tool's Opacity slider reaches every scene opened on the layer. */
export function setAllSceneOpacity(layerName, opacity) {
    openScenes(layerName).forEach((scene) => scene.handle?.setOpacity?.(opacity))
}

/** The Layers tool's Blend dropdown (any layer filter) reaches every open scene. */
export function setAllSceneFilters(layerName, filters) {
    const list = filterArray(filters)
    openScenes(layerName).forEach((scene) => scene.handle?.updateFilter?.(list))
}

// Per stac layer, once: remove its scenes when it is switched off, and let the
// Spectral tool query the scenes it has open.
const watching = new Set()
function watchToggle(Map_, layerName) {
    if (watching.has(layerName)) return
    watching.add(layerName)
    L_.subscribeOnSpecificLayerToggle(
        `stacscenes_${layerName}`,
        layerName,
        () => {
            if (L_.layers.on[layerName] !== true) removeAllScenes(Map_, layerName)
        }
    )

    // The same gesture as clicking a visible netcdf layer with the Spectral tool
    // open (NetCDF/map.js), aimed at the topmost open scene under the click.
    Map_.map.on('click', (e) => {
        const spectralToolActive = $('#toolButtonSpectral').hasClass(
            'toolButtonActive'
        )
        if (!spectralToolActive || L_.layers.on[layerName] !== true) return
        const scene = sceneAt(openScenes(layerName), e.latlng.lng, e.latlng.lat)
        if (scene == null) return
        ToolController_.getTool('SpectralTool')?.use(
            spectralLayerConfig(scene),
            e.latlng.lng,
            e.latlng.lat
        )
    })
}

/**
 * Open the clicked scene's tiles on the map. Returns 'added', 'exists' or
 * 'error' (an error is also shown to the user).
 */
export function addScene(Map_, stacLayer, properties, geometry) {
    const id = sceneId(properties)
    if (!id) return 'error'

    const set = setFor(stacLayer.name)
    if (set.has(id)) return 'exists'

    const access = stacLayer.variables?.stacTileAccess || 'https'
    const { url: dataUrl, error } = assetForAccess(properties, access)
    if (error) {
        Toast.error(error, 8000)
        return 'error'
    }

    const layerObj = sceneLayerObj(stacLayer, id, dataUrl)
    const { url, useNetCDFEndpoint } = buildTileUrl(layerObj, dataUrl)

    // A non-default context makes addTile put the layer on the map for us.
    const mctx = { ...MapRenderer.context(), default: false }
    const handle = MapRenderer.addTile(
        layerObj,
        {
            url,
            tms: false,
            minZoom: parseInt(layerObj.minZoom),
            maxZoom: parseInt(layerObj.maxZoom),
            maxNativeZoom: parseInt(layerObj.maxNativeZoom),
            // A scene opened later looks like the ones already open: it starts
            // at the layer's current opacity and blend.
            opacity: L_.layers.opacity[stacLayer.name],
            engineOptions: {
                ...tileEngineOptions(layerObj, useNetCDFEndpoint),
                filter: filterArray(L_.layers.filters?.[stacLayer.name]),
            },
        },
        mctx
    )

    // addTile registers the layer under its name for mission layers; this one
    // is not a mission layer, so don't leave registry entries behind.
    delete L_.layers.layer[layerObj.name]
    delete L_.layers.opacity[layerObj.name]

    // Above the stac polygons' tiles and above scenes opened before it.
    const z = L_._layersOrdered.length + 1 + set.size
    if (typeof handle.setZIndex === 'function') handle.setZIndex(z)

    const { evicted } = set.add({
        id,
        layerName: layerObj.name,
        acquired: properties.acquired,
        cloud: properties.cloud,
        // for the Spectral tool: which scene is under a click, and what to query
        geometry,
        dataUrl,
        variable: layerObj.netcdfVariable,
        handle,
    })
    evicted.forEach((scene) => teardown(Map_.map, scene))
    if (evicted.length)
        Toast.info(
            `Scene limit reached: removed ${evicted.map((s) => s.id).join(', ')}.`,
            6000
        )

    watchToggle(Map_, stacLayer.name)
    return 'added'
}
