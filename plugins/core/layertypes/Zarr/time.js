/**
 * Zarr layer type — time surface.
 *
 * Reports which times a store has, for the time bar's sparkline. Moving the
 * layer to a time is `timeChange` on the map surface (./map.js).
 */
import L_ from '@basics/Layers_/Layers_'

import { getSlices, sliceTime } from './lib/slices.js'

async function availability(layerObj) {
    const url = L_.getUrl(layerObj.type, layerObj.url, layerObj)
    const slices = await getSlices(url, layerObj.variables?.zarr?.slicesUrl)
    return (slices || [])
        .map(sliceTime)
        .filter((t) => !Number.isNaN(t))
        .map((t) => ({ t: new Date(t).toISOString() }))
}

export default { availability }
