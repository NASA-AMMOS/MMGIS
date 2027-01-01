import chroma from 'chroma-js'

// Leaflet uses the stroke color when a polygon has no explicit fill color.
export function hasVisiblePolygonFill(options) {
    if (!options.fill || parseFloat(options.fillOpacity) === 0) return false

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
