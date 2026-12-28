/**
 * Zarr layer type — config surface.
 */
import { absoluteUrl } from './lib/url.js'

/**
 * Core hands back a mission-relative path for a store served by MMGIS itself,
 * but a store is opened with `new URL(...)`, which only takes absolute ones.
 */
function resolveUrl(url) {
    return absoluteUrl(url, window.location)
}

export default { resolveUrl }
