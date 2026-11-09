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

/** Where a layer searches: around the map centre as it moves ('pan'), or where the user clicks ('click'). */
export function searchMode(layerObj) {
    const mode = layerObj?._stacSearchMode ?? layerObj?.variables?.stacSearchMode
    return mode === 'click' ? 'click' : 'pan'
}

/** A point as the search wants it: longitude wrapped to -180..180, latitude clamped; null if unusable. */
export function normalisePoint(p) {
    if (!p || !Number.isFinite(p.lng) || !Number.isFinite(p.lat)) return null
    return {
        // only wrap what is outside the world, so a point in range is returned as given
        lng: p.lng >= -180 && p.lng <= 180 ? p.lng : ((((p.lng + 180) % 360) + 360) % 360) - 180,
        lat: Math.max(-90, Math.min(90, p.lat)),
    }
}

/** Did the click land on a feature (a footprint, a marker...) rather than on empty map? */
export function onInteractiveFeature(e) {
    return e?.originalEvent?.target?.closest?.('.leaflet-interactive') != null
}

/**
 * Should a map click search? Not when the layer is off, while the Spectral tool
 * is open (a click then reads a spectrum), when the click landed on a footprint
 * (that opens the scene), or while a tool that owns the map's clicks is active.
 */
export function shouldSearchOnClick({ layerOn, spectralOpen, fromFootprint, toolBlocks }) {
    return layerOn === true && spectralOpen !== true && fromFootprint !== true && toolBlocks !== true
}

/**
 * What a fetch should do: `{ point }` to search there, `{ keep: true }` to leave
 * the footprints alone, `{ empty: true }` when there is nothing to search around.
 *
 * Pan mode searches the map centre (see `shouldSearch`). Click mode searches only
 * the point the user clicked (`_stacClickPoint`, searched once per click via
 * `_stacSearchOnce`): nothing before the first click, a pan changes nothing, a
 * time change repeats the search at the clicked point, and a layer that has lost
 * its footprints (zoomed out and back) gets them again.
 */
export function searchPoint(layerObj, centre, trigger, hasFootprints) {
    if (searchMode(layerObj) === 'click') {
        const clicked = normalisePoint(layerObj?._stacClickPoint)
        if (clicked == null) return { keep: true }
        const once = layerObj._stacSearchOnce === true
        layerObj._stacSearchOnce = false
        return once || trigger === 'time' || !hasFootprints ? { point: clicked } : { keep: true }
    }
    const here = normalisePoint(centre)
    if (here == null) return { empty: true }
    return shouldSearch(layerObj, hasFootprints) ? { point: here } : { keep: true }
}
