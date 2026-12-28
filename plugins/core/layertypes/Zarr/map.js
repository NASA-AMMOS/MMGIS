/**
 * Zarr layer type — map renderer.
 *
 * Reads a Zarr or Icechunk store in the browser and draws one of its variables
 * with ZarrLayer (./lib/zarr-layer.js): a Leaflet layer with a single WebGL2
 * canvas, one texture per tile, reprojected in the fragment shader.
 *
 * Core adds the layer to the map, orders it and applies its opacity.
 */
import L_ from '@basics/Layers_/Layers_'
import MapRenderer from '@basics/Map_/MapRenderer'
import { data as colormapData } from '@external/js-colormaps/js-colormaps.js'

import { ZarrLayer } from './lib/zarr-layer.js'
import { colorsFor } from './lib/colors.js'
import { getSlices, nearestIndex } from './lib/slices.js'

function parseSelectors(layerObj) {
    const selectors = layerObj.variables?.zarr?.selectors
    if (!selectors) return {}
    if (typeof selectors === 'object') return selectors
    try {
        return JSON.parse(selectors)
    } catch (err) {
        console.warn(
            `Zarr: ignoring the selectors of layer "${layerObj.display_name}", which are not valid JSON`,
            err
        )
        return {}
    }
}

function numberOr(value, fallback) {
    const number = parseFloat(value)
    return Number.isNaN(number) ? fallback : number
}

function make(layerObj, ctx = {}) {
    const { layerRegistry, default: isMainMap } = MapRenderer.context(
        ctx.mapContext
    )
    const v = layerObj.variables?.zarr || {}
    const url = L_.getUrl(layerObj.type, layerObj.url, layerObj)

    const layer = new ZarrLayer({
        url,
        variable: v.variable,
        selectors: parseSelectors(layerObj),
        colors: colorsFor(v.colormap, colormapData),
        clim: [numberOr(v.climMin, 0), numberOr(v.climMax, 1)],
        logScale: v.logScale === true,
        geographic: v.geographic !== false,
        opacity: layerRegistry.opacity?.[layerObj.name] ?? 1,
    })
    layer.readyPromise.catch((err) => {
        console.warn(
            `Zarr: failed to load layer "${layerObj.display_name}" from ${url}`,
            err
        )
    })

    layerRegistry.layer[layerObj.name] = layer
    showTime(layerObj, layer)

    // The layer draws itself once its store's metadata arrives. Waiting for
    // that here would hold up the whole mission on a slow store.
    if (isMainMap) {
        L_._layersLoaded[L_._layersOrdered.indexOf(layerObj.name)] = true
        L_.Map_.allLayersLoaded()
    }
}

/** Point the layer at the slice nearest `time`, in place. */
async function showTime(layerObj, layer, time = layerObj.time?.end) {
    if (layerObj.time?.enabled !== true || !layer) return
    const v = layerObj.variables?.zarr || {}
    const url = L_.getUrl(layerObj.type, layerObj.url, layerObj)

    const index = nearestIndex(await getSlices(url, v.slicesUrl), time)
    if (index != null)
        layer.updateSelectors({ [v.timeSelectorKey || 'time']: index })
}

function timeChange(layerObj, ctx = {}) {
    return showTime(
        layerObj,
        L_.layers.layer[layerObj.name],
        ctx.currentTime || layerObj.time?.end
    )
}

export default {
    make,
    timeChange,
}
