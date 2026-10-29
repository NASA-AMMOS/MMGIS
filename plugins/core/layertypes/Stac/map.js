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
import L_ from '@basics/Layers_/Layers_'

import { footprintsHidden } from './panSearch'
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

export default {
    setOpacity: { after: setOpacity },
    setStyle: { after: setStyle },
}
