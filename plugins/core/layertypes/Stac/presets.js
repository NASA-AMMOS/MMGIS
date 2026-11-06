/**
 * Scene colour choices for a stac layer's opened scenes, with nothing imported
 * from `src/essence` so it is unit tested in Node.
 *
 * The wavelengths are the emit-data-streamer's presets (`RGB_PRESETS`). The
 * server turns each into the nearest band the file flags as good, so a preset
 * stays right if a product's band layout differs.
 */

export const RGB_PRESETS = {
    true: [650, 560, 470],
    cir: [860, 650, 560],
    swir: [2200, 1650, 860],
}

export const SCENE_COLOUR = ['single', 'true', 'cir', 'swir', 'custom']
export const SCENE_COLOUR_LABELS = {
    single: 'Single band',
    true: 'True colour',
    cir: 'Colour infrared',
    swir: 'SWIR',
    custom: 'Custom bands',
}

// Reflectance range for each way of colouring a scene. A single band keeps the
// layer's long-standing 0-0.4; the streamer's colour default is 0-0.3.
export const DEFAULT_RANGE = { single: [0, 0.4], rgb: [0, 0.3] }

const isBand = (v) => v !== '' && v != null && Number.isInteger(Number(v)) && Number(v) >= 0

/**
 * How a layer's settings colour its scenes: null for one grey band, or
 * `{ nm: [r, g, b] }` (a preset, resolved by the server) or `{ bands: [r, g, b] }`
 * (custom). Custom with a missing or invalid band falls back to one grey band
 * rather than guessing.
 */
export function rgbForLayer(variables) {
    const mode = variables?.stacColour
    if (RGB_PRESETS[mode]) return { nm: [...RGB_PRESETS[mode]] }
    if (mode === 'custom') {
        const picked = [variables.stacBandR, variables.stacBandG, variables.stacBandB]
        if (picked.every(isBand)) return { bands: picked.map(Number) }
    }
    return null
}

/** Gamma from the settings: 0.2-3, or 1 (linear) when unset or out of range. */
export function gammaForLayer(variables) {
    const g = Number(variables?.stacGamma)
    return Number.isFinite(g) && g >= 0.2 && g <= 3 ? g : 1
}
