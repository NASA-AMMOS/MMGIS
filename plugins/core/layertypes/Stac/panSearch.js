/**
 * Runtime switches of a stac layer that the Layers tool flips on the layer's
 * data (`_stacPanSearch`, `_stacHideFootprints`; runtime-only, like core's own
 * `_` fields), so the tool and this plugin share plain flags and nothing else.
 * Each starts from the layer's config (`variables.*`) until the user changes it.
 */

/** Footprints are drawn unless the user (or the layer's config) hid them. */
export function footprintsHidden(layerObj) {
    if (layerObj?._stacHideFootprints != null) return layerObj._stacHideFootprints === true
    return layerObj?.variables?.stacHideFootprints === true
}


/** A search adds to the footprints on the map instead of replacing them. */
export function keepFootprints(layerObj) {
    if (layerObj?._stacKeepFootprints != null) return layerObj._stacKeepFootprints === true
    return layerObj?.variables?.stacKeepFootprints === true
}

/** Searching on pan is on unless the user (or the layer's config) turned it off. */
export function panSearchOn(layerObj) {
    if (layerObj?._stacPanSearch != null) return layerObj._stacPanSearch !== false
    return layerObj?.variables?.stacSearchOnPan !== false
}

/**
 * Should this fetch search? A paused layer keeps the footprints it has; it still
 * searches once when it has none yet (first load, or switched on empty) and when
 * the user asked for a single search ("Search here"), which is consumed.
 */
export function shouldSearch(layerObj, hasFootprints) {
    if (panSearchOn(layerObj)) {
        layerObj._stacSearchOnce = false
        return true
    }
    if (layerObj?._stacSearchOnce === true) {
        layerObj._stacSearchOnce = false
        return true
    }
    return !hasFootprints
}
