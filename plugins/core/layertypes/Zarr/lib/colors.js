/**
 * The RGB triples of a js-colormaps colormap, `_r` reversing it.
 *
 * Matched without regard to case: Configure offers TiTiler's lower case names
 * (`rdbu_r`) while js-colormaps keys are matplotlib's (`RdBu`).
 */
export function colorsFor(name, colormapData) {
    let wanted = String(name || 'viridis').toLowerCase()
    const reverse = wanted.endsWith('_r')
    if (reverse) wanted = wanted.slice(0, -2)

    const key = Object.keys(colormapData).find(
        (k) => k.toLowerCase() === wanted
    )
    if (key == null)
        console.warn(`Zarr: unknown colormap "${name}", using viridis`)

    const colors = (colormapData[key] || colormapData.viridis).colors
    return reverse ? [...colors].reverse() : colors
}
