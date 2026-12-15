/**
 * mapFreeze — hold the map where it is.
 *
 * Freezing turns off the gestures that move a Leaflet map (drag, wheel,
 * double-click, pinch, box zoom, arrow keys), so a stray one while working
 * with layers or panels can't lose the view. Hovering and clicking the map
 * still work, and so does anything that moves it on purpose: the zoom
 * buttons, search, a tool's "go to".
 *
 * A gesture Leaflet no longer takes falls through to the browser, which would
 * pinch-zoom the whole page instead. So while frozen the map's container also
 * swallows those: they do nothing at all.
 *
 * @module mapFreeze
 */

/** The Leaflet interaction handlers that move the map. */
export const MOVING_HANDLERS = [
    'dragging',
    'scrollWheelZoom',
    'doubleClickZoom',
    'touchZoom',
    'boxZoom',
    'keyboard',
]

// Each frozen map's handlers that were on, to turn back on - and only those:
// a mission or a tool may have turned one off for its own reasons - and how to
// let go of its container.
const frozen = new WeakMap()

// Keep the browser from zooming the page with a gesture made over the map:
// a pinch (two touches; Safari's gesture events) or a trackpad pinch (which
// arrives as a ctrl+wheel). Returns a function that undoes it.
function swallowPageZoom(container) {
    if (container == null || typeof container.addEventListener !== 'function')
        return () => {}
    const stop = (e) => {
        if (e.cancelable !== false) e.preventDefault()
    }
    const onTouch = (e) => {
        if (e.touches != null && e.touches.length > 1) stop(e)
    }
    const onWheel = (e) => {
        if (e.ctrlKey === true) stop(e)
    }
    const listeners = [
        ['touchstart', onTouch],
        ['touchmove', onTouch],
        ['gesturestart', stop],
        ['gesturechange', stop],
        ['wheel', onWheel],
    ]
    listeners.forEach(([type, listener]) =>
        container.addEventListener(type, listener, { passive: false })
    )
    // Leaflet's own `touch-action: none` goes when its touch handlers do.
    const style = container.style
    const touchAction = style?.touchAction
    if (style != null) style.touchAction = 'none'
    return () => {
        listeners.forEach(([type, listener]) =>
            container.removeEventListener(type, listener)
        )
        if (style != null) style.touchAction = touchAction || ''
    }
}

/**
 * True if the map is frozen.
 *
 * @param {object} map - a Leaflet map
 * @returns {boolean}
 */
export function isMapFrozen(map) {
    return map != null && frozen.has(map)
}

/**
 * Freeze or unfreeze the map. Returns whether it is frozen afterwards.
 *
 * @param {object} map - a Leaflet map
 * @param {boolean} freeze
 * @returns {boolean}
 */
export function setMapFrozen(map, freeze) {
    if (map == null) return false
    if (freeze === true) {
        if (frozen.has(map)) return true
        const wasOn = MOVING_HANDLERS.filter(
            (name) => map[name]?.enabled?.() === true
        )
        wasOn.forEach((name) => map[name].disable())
        frozen.set(map, {
            wasOn,
            release: swallowPageZoom(map.getContainer?.()),
        })
        return true
    }
    const held = frozen.get(map)
    if (held == null) return false
    held.wasOn.forEach((name) => map[name]?.enable?.())
    held.release()
    frozen.delete(map)
    return false
}

const MapFreeze = { MOVING_HANDLERS, isMapFrozen, setMapFrozen }
export default MapFreeze
