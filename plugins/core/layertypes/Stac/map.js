/**
 * The Layers tool's Opacity slider and Blend dropdown for a stac layer. Both
 * run after core's own handling (a vector layer's opacity, a layer filter), so
 * only what core cannot do for this type is added here:
 *
 * - opacity also scales each footprint's own style (core's restyle would set
 *   every footprint to the same values), reaches the scenes opened on the
 *   layer, and is where hiding the footprints is applied: core re-applies a
 *   layer's opacity every time its footprints are redrawn on a pan;
 * - blend only means something for the scene tiles.
 */
import $ from 'jquery'
import L_ from '@basics/Layers_/Layers_'
import ToolController_ from '@basics/ToolController_/ToolController_'

import { footprintsHidden, normalisePoint, onInteractiveFeature, searchMode, shouldSearchOnClick } from './panSearch'
import { footprintVisibility, scaledFootprintStyle } from './search'
import { setAllSceneFilters, setAllSceneOpacity } from './sceneTiles'

function setOpacity(layerObj, ctx) {
    const opacity = ctx?.opacity
    const hidden = footprintsHidden(layerObj)
    const visibility = footprintVisibility(hidden)
    const group = L_.layers.layer[layerObj.name]
    if (typeof group?.eachLayer === 'function')
        group.eachLayer((footprint) => {
            const style = footprint.feature?.properties?.style
            if (style && typeof footprint.setStyle === 'function')
                footprint.setStyle({
                    ...scaledFootprintStyle(style, opacity),
                    ...visibility,
                })
            if (footprint._path)
                footprint._path.style.pointerEvents = hidden ? 'none' : ''
        })
    setAllSceneOpacity(layerObj.name, opacity)
}

function setStyle(layerObj, ctx) {
    if (ctx?.filter == null) return
    setAllSceneFilters(layerObj.name, ctx.filters)
}

/**
 * Click mode: a click on the map searches the point that was clicked. The listener
 * is installed in every mode (the Layers tool can switch a layer into click mode
 * while it is running) and does nothing unless the layer is in click mode and on.
 * `make` runs again whenever the layer is rebuilt, so the previous listener is
 * dropped first or one click would search several times.
 */
function make_after(layerObj) {
    const map = L_.Map_?.map
    if (!map) return
    const name = layerObj.name
    const live = () => L_.layers.data[L_.asLayerUUID(name)]

    if (layerObj._stacMapClick) map.off('click', layerObj._stacMapClick)
    if (layerObj._stacMapMove) map.off('mousemove', layerObj._stacMapMove)

    layerObj._stacMapClick = function (e) {
        const layerData = live()
        if (layerData == null || searchMode(layerData) !== 'click') return
        const search = shouldSearchOnClick({
            layerOn: L_.layers.on[name] === true,
            spectralOpen: $('#toolButtonSpectral').hasClass('toolButtonActive'),
            // a click on a footprint (or any other feature) opens that, it is not a search
            fromFootprint: onInteractiveFeature(e),
            toolBlocks: ToolController_.activeTool?.disableLayerInteractions === true,
        })
        const point = normalisePoint(e.latlng)
        if (!search || point == null) return
        layerData._stacClickPoint = point
        layerData._stacSearchOnce = true
        L_.Map_.refreshLayer(layerData)
    }
    map.on('click', layerObj._stacMapClick)

    // A crosshair while the layer waits for a click, so the mode can be seen.
    let crosshair = false
    layerObj._stacMapMove = function () {
        const layerData = live()
        const want = layerData != null && searchMode(layerData) === 'click' && L_.layers.on[name] === true
        if (want === crosshair) return
        crosshair = want
        map.getContainer().style.cursor = want ? 'crosshair' : ''
    }
    map.on('mousemove', layerObj._stacMapMove)
}

export default {
    make: { after: make_after },
    setOpacity: { after: setOpacity },
    setStyle: { after: setStyle },
}
