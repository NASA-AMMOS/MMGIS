/**
 * cmr layer type - time surface.
 *
 * The time bar's availability histogram: when this layer's scenes were acquired
 * at the centre of the map, inside the window the bar is drawing. It is a point,
 * not the whole collection, so it is a handful of marks, like the footprints.
 */
import {
    AVAILABILITY_LIMIT,
    availabilityTimes,
    DEFAULT_MAX_SCENES,
    clampScenes,
    cmrSearchUrl,
    normalizeTimeWindow,
    parseCollectionId,
} from './search'

/**
 * `time.availability` - `[{ t }]` for the layer's scenes at `centre` within
 * `ctx.startTime`..`ctx.endTime`, or `[]` when there is nothing to say (no map
 * centre yet, an unusable window, or a failed request - the time bar carries on
 * without this layer).
 *
 * `search` is the layer's own search helpers (cached JSON, results already held), so
 * both ask the same service the same way.
 */
export async function availability(layerObj, ctx, search) {
    const parsed = parseCollectionId(layerObj.collectionId)
    const centre = search.centre(layerObj)
    if (parsed.kind === 'invalid' || centre == null) return []
    const window = { start: ctx?.startTime, end: ctx?.endTime }

    try {
        // The footprint search may already hold these scenes (a complete result
        // for a window around this one): then the bar needs no request of its own.
        const normal = normalizeTimeWindow(window)
        if (normal && search.held) {
            const max = clampScenes(layerObj.variables?.cmrMaxScenes ?? DEFAULT_MAX_SCENES)
            const fc = await search.held(parsed, centre.lng, centre.lat, max, normal)
            if (fc) return fc.features.map((f) => f.properties.start).filter(Boolean).map((t) => ({ t }))
        }
        const url = cmrSearchUrl(parsed, centre.lng, centre.lat, AVAILABILITY_LIMIT, window, 'start_date', AVAILABILITY_LIMIT)
        return availabilityTimes(await search.getJson(url))
    } catch (e) {
        console.warn('cmr layer: availability failed', e)
        return []
    }
}
