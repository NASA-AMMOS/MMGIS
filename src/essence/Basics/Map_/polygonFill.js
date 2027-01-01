import chroma from 'chroma-js'

// Leaflet uses the stroke color when a polygon has no explicit fill color.
export function hasVisiblePolygonFill(options, svg = true) {
    if (!options.fill || parseFloat(options.fillOpacity) === 0) return false

    // The SVG renderer replaces the fill color with the pattern.
    if (svg && options.fillPattern) return true

    const color = options.fillColor || options.color
    if (typeof color !== 'string') return true
    if (color.trim().toLowerCase() === 'transparent') return false
    try {
        return chroma(color).alpha() !== 0
    } catch {
        // Keep the existing hit behavior for unresolved CSS colors.
        return true
    }
}

const trackedPolygons = new WeakSet()

// Leaflet chooses the event target before the map's click handler runs.
// Keep polygon outlines clickable without intercepting clicks through the fill.
export function trackPolygonFill(layer, leaflet) {
    if (!(layer instanceof leaflet.Polygon) || !layer.options.interactive) return

    if (trackedPolygons.has(layer)) return
    trackedPolygons.add(layer)

    function updateHitArea() {
        const path = layer.getElement()
        if (!path) return
        const style = layer.options
        path.style.pointerEvents = hasVisiblePolygonFill(style)
            ? ''
            : style.stroke && Number(style.opacity) > 0 && Number(style.weight) > 0
              ? 'visibleStroke'
              : 'none'
    }

    layer.on('add', updateHitArea)
    updateHitArea()
    const setStyle = layer.setStyle
    layer.setStyle = function (style) {
        const result = setStyle.call(this, style)
        updateHitArea()
        return result
    }

    // Canvas has no SVG path. Use Leaflet's closed-line hit test for the rim.
    const contains = layer._containsPoint
    layer._containsPoint = function (point) {
        if (hasVisiblePolygonFill(this.options, false)) return contains.call(this, point)
        return !!this.options.stroke && this.options.opacity > 0 && this.options.weight > 0 &&
            leaflet.Polyline.prototype._containsPoint.call(this, point, true)
    }
}
