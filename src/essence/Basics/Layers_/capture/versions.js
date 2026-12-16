/**
 * "Show all versions" for a geodataset layer that keeps only the newest.
 *
 * A layer with `variables.noDuplicates: true` asks for one feature per group
 * (the geodataset's group_id, newest row wins). That is the right default for
 * data re-sent as new versions — a field app publishing an edited feature
 * again under the same id — but the older versions are still in the table and
 * sometimes they are exactly what someone wants to see.
 *
 * So such a layer offers a switch in its Display settings. It is per browser
 * session and per layer, and it never changes the mission's configuration:
 * reload the page and the layer is back to newest-only.
 *
 * WHAT IT LOOKS LIKE WHEN THIS BREAKS: the switch is missing on a layer that
 * has `noDuplicates` (offersVersionToggle), or it flips but the map does not
 * change (a request path still reads `variables.noDuplicates` directly instead
 * of newestOnly).
 */

const showingAll = new Set()

/** Does this layer keep only the newest version, so a switch makes sense? */
export function offersVersionToggle(layerData) {
    return (
        layerData != null &&
        layerData.variables?.noDuplicates === true &&
        typeof layerData.url === 'string' &&
        layerData.url.startsWith('geodatasets:')
    )
}

/** Should this request ask for one feature per group? */
export function newestOnly(layerData) {
    return (
        layerData?.variables?.noDuplicates === true &&
        !showingAll.has(layerData?.name)
    )
}

export function isShowingAllVersions(layerName) {
    return showingAll.has(layerName)
}

export function setShowAllVersions(layerName, on) {
    if (on) showingAll.add(layerName)
    else showingAll.delete(layerName)
}
