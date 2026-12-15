/**
 * LayerUtils.js
 * Pure utility functions for layer URL transformations
 *
 * These functions are extracted for reusability and testability.
 * They have no side effects and don't depend on global state.
 */

/**
 * Parse external STAC URL in format: https://example.com/titilerpgstac/collections/collection
 *
 * @param {string} afterColon - URL portion after 'stac-collection:'
 * @returns {Object|null} { baseUrl, collectionName } or null if invalid
 *
 * @example
 * // Returns { baseUrl: 'https://example.com/titilerpgstac', collectionName: 'my_collection' }
 * parseExternalStacUrl('https://example.com/titilerpgstac/collections/my_collection')
 */
export function parseExternalStacUrl(afterColon) {
    // Validate protocol
    if (!afterColon.startsWith('http://') && !afterColon.startsWith('https://')) {
        console.error('External STAC URL must use http:// or https://')
        return null
    }

    // Find /collections/ in the URL
    const collectionsIndex = afterColon.indexOf('/collections/')

    if (collectionsIndex === -1) {
        console.error(
            'Invalid external STAC URL format - missing /collections/ path.',
            `Got: ${afterColon}`,
            'Expected format: stac-collection:https://example.com/titilerpgstac/collections/collection_name'
        )
        return null
    }

    // Split on /collections/
    const baseUrl = afterColon.substring(0, collectionsIndex).trim()
    const collectionPart = afterColon.substring(collectionsIndex + '/collections/'.length)

    // Parse collection name (strip query params and trailing slashes)
    const collectionName = collectionPart.split('?')[0].split('/')[0].trim()

    // Validate
    if (!baseUrl || !collectionName) {
        console.error('Invalid external STAC URL - empty base URL or collection name')
        return null
    }

    // Validate ends with /titilerpgstac
    if (!baseUrl.endsWith('/titilerpgstac')) {
        console.error(
            'External STAC URL base must end with /titilerpgstac.',
            `Got: ${baseUrl}`,
            'Expected format: stac-collection:https://example.com/titilerpgstac/collections/collection_name'
        )
        return null
    }

    return { baseUrl, collectionName }
}

/**
 * The base URL of this MMGIS for its own adjacent-server proxies
 * (/titilerpgstac, /titiler, /stac): the page's origin plus its path, with no
 * trailing slash. The same in development, where the webpack dev server
 * forwards these requests from its own origin to the API server.
 *
 * An embedding host that loads MMGIS from somewhere other than its server (a
 * mobile app's file:// page, whose origin is "null" or "file://") sets
 * window.__mmgisLocation = { origin, pathname } to name the real server. It is
 * consulted ONLY when the page itself is not on http(s), and only as a plain
 * object. Without it, every titiler/STAC url in such a host resolves to
 * `null/titiler/...` and the layer draws nothing, with no error.
 *
 * Why so narrow: an element with id="__mmgisLocation" is ALSO reachable as
 * window.__mmgisLocation (named-element access), and an <a> has a string
 * `origin`. safeHTML allows `a`, `id` and `href`, so a draw-file name like
 * `<a id="__mmgisLocation" href="https://elsewhere/">` would otherwise send
 * every desktop user's tile, DEM and STAC requests to that site. A served page
 * never needs the override, so it never reads it; an element is never a plain
 * object.
 *
 * @param {object} [location] - { origin, pathname }; defaults to
 *   window.location, else (file:// pages) window.__mmgisLocation
 * @returns {string|null} null when no location is available
 *
 * @example
 * getAppBaseUrl({ origin: 'https://host', pathname: '/MMGIS/' })
 * // => 'https://host/MMGIS'
 */
export function getAppBaseUrl(location = null) {
    // Only an http(s) origin can serve the titiler/STAC proxies. A file://
    // page reports its origin as "null" in some engines and "file://" in
    // others (WKWebView); either one, passed in as `window.location` by a
    // caller, must not win over __mmgisLocation.
    const usable = (l) =>
        l && typeof l.origin === 'string' && /^https?:\/\//i.test(l.origin)
            ? l
            : null
    const plain = (o) =>
        o != null &&
        typeof o === 'object' &&
        Object.getPrototypeOf(o) === Object.prototype
            ? o
            : null
    const loc =
        usable(location) ||
        (typeof window !== 'undefined'
            ? usable(window.location) ||
              usable(plain(window.__mmgisLocation)) ||
              window.location
            : null)
    if (!loc) return null
    return `${loc.origin || ''}${(loc.pathname || '').replace(/\/$/g, '')}`
}

/**
 * Transforms a STAC collection URL (stac-collection:name?params) into a proper HTTP URL
 * for TiTiler PgSTAC endpoints.
 *
 * @param {string} url - The URL to transform (may or may not be a stac-collection: URL)
 * @param {object} layerData - The layer configuration object
 * @param {string} endpoint - Which TiTiler endpoint to generate: 'tiles' (raster
 *   tiles), 'terrain' (elevation tiles) or 'preview' (a single image). The layer
 *   TYPE does not appear here — the caller (a layer type's renderer, or core via
 *   capabilities.map.stacEndpoint) says which endpoint it wants.
 * @param {object} location - Location object with origin and pathname (defaults to window.location)
 * @returns {string} - The transformed URL or the original URL if not a STAC URL
 *
 * @example
 * // Local STAC URL
 * transformStacUrl('stac-collection:my_collection', { cogBands: [1, 2, 3] }, 'tiles')
 * // => 'http://localhost:8888/MMGIS/titilerpgstac/collections/my_collection/tiles/...'
 *
 * @example
 * // External STAC URL
 * transformStacUrl('stac-collection:https://example.com/titilerpgstac:remote_collection', {}, 'tiles')
 * // => 'https://example.com/titilerpgstac/collections/remote_collection/tiles/...'
 */
export function transformStacUrl(
    url,
    layerData,
    endpoint = 'tiles',
    location = null
) {
    if (!url || typeof url !== 'string') return url

    // Check if this is a STAC collection URL
    const lowerUrl = url.toLowerCase()
    if (!lowerUrl.startsWith('stac-collection:')) return url

    const afterColon = url.substring(url.indexOf(':') + 1)
    let baseUrl, collectionName

    // Detect external URL format (contains ://)
    if (afterColon.includes('://')) {
        const result = parseExternalStacUrl(afterColon)
        if (!result) {
            console.error('Failed to parse external STAC URL:', url)
            return url
        }
        baseUrl = result.baseUrl
        collectionName = result.collectionName
    } else {
        // Local format (existing logic)
        const splitParams = afterColon.split('?')
        collectionName = splitParams[0]

        // Use provided location or default to window.location
        const appBase = getAppBaseUrl(location)
        if (appBase == null) {
            console.error('Cannot build local STAC URL: location not available')
            return url
        }
        baseUrl = `${appBase}/titilerpgstac`
    }

    // Band selection (only if no expression exists). titiler>=2 ignores a
    // top-level bidx for STAC assets; bands go inline as assets=asset|bidx=1,2,3
    let assetsValue = 'asset'
    if (
        layerData &&
        (!layerData.cogExpression || layerData.cogExpression.trim() === '')
    ) {
        const bands = formatStacBidx(layerData.cogBands)
        if (bands) assetsValue += `|bidx=${bands}`
    }
    // Encoded so the value's own '=' survives Cesium, which re-parses tile URLs
    // with queryToObject and keeps only the text between a param's first and
    // second '=' (assets=asset|bidx=1 would reach TiTiler as asset|bidx)
    const assetsParam = `assets=${encodeURIComponent(assetsValue)}`

    // Build resampling parameter
    let resamplingParam = ''
    if (layerData && layerData.cogResampling) {
        resamplingParam = `&resampling=${layerData.cogResampling}`
    }

    // Generate different endpoints based on the requested endpoint kind
    if (endpoint === 'tiles') {
        // Tile endpoint for raster tiles
        return `${baseUrl}/collections/${collectionName}/tiles/${
            (layerData && layerData.tileMatrixSet) || 'WebMercatorQuad'
        }/{z}/{x}/{y}?${assetsParam}${resamplingParam}`
    } else if (endpoint === 'terrain') {
        const tmsId = (layerData && layerData.tileMatrixSet) || 'WebMercatorQuad'
        const parser = layerData && layerData.demparser
        const tileBase = `${baseUrl}/collections/${collectionName}/tiles/${tmsId}`
        if (parser === 'terrarium') {
            return `${tileBase}/{z}/{x}/{y}.png?algorithm=terrarium&${assetsParam}${resamplingParam}`
        } else if (parser === 'terrainrgb') {
            return `${tileBase}/{z}/{x}/{y}.png?algorithm=terrainrgb&${assetsParam}${resamplingParam}`
        } else {
            // Default: npy — raw float32, no compression, fastest server-side processing
            return `${tileBase}/{z}/{x}/{y}.npy?${assetsParam}${resamplingParam}`
        }
    } else {
        // A single preview image rather than tiles
        if (layerData && layerData.name) {
            console.warn(
                `STAC layer "${layerData.name}" requested a 'preview' endpoint. ` +
                    `STAC collections work best served as tiles. ` +
                    `Attempting to use preview endpoint.`
            )
        }
        return `${baseUrl}/collections/${collectionName}/preview?${assetsParam}${resamplingParam}`
    }
}

/**
 * Format a cogBands array as the comma list used in `assets=asset|bidx=1,2,3`
 * @param {Array} bands
 * @returns {string} e.g. '1,2,3' or '' when no bands are set
 */
export function formatStacBidx(bands) {
    if (!Array.isArray(bands)) return ''
    return bands.filter((b) => b != null).join(',')
}

/**
 * Normalize a user band-math expression for titiler>=2 / rio-tiler>=9, where bands
 * of the requested asset(s) are always named b1..bN. Accepts the legacy MMGIS
 * shorthand `asset_bN` / `asset_BN` and bare `bN` / `BN`, all mapped to `bN`.
 * @param {string} expression
 * @returns {string}
 */
export function normalizeTitilerExpression(expression) {
    if (!expression || typeof expression !== 'string') return expression
    return expression.replace(/(?<!\w)(?:asset_)?[bB](\d+)(?!\w)/g, 'b$1')
}

/**
 * Build TiTiler query parameters for COG and STAC collection layers
 * Extracted from leaflet-tilelayer-middleware.js for reusability in both Leaflet and Cesium
 *
 * @param {Object} options - Configuration options
 * @param {string} options.splitColonType - 'COG' or 'stac-collection'
 * @param {string} options.starttime - Start time for datetime parameter
 * @param {string} options.endtime - End time for datetime parameter
 * @param {boolean} options.cogTransform - Enable rescaling and coloring
 * @param {number} options.cogMin - Minimum value for rescaling
 * @param {number} options.cogMax - Maximum value for rescaling
 * @param {number} options.currentCogMin - Runtime minimum value (overrides cogMin)
 * @param {number} options.currentCogMax - Runtime maximum value (overrides cogMax)
 * @param {string} options.cogColormap - Colormap name (e.g., 'viridis', 'cividis')
 * @param {string} options.cogExpression - Band math expression
 * @param {string} options.currentCogExpression - Runtime expression (overrides cogExpression)
 * @returns {string} Query parameters string (without leading ? or &)
 *
 * @example
 * // Returns 'datetime=2026-02-18/2026-03-18&exitwhenfull=false&skipcovered=false&rescale=[0,300]&colormap_name=cividis'
 * buildTiTilerQueryParams({
 *   splitColonType: 'stac-collection',
 *   starttime: '2026-02-18',
 *   endtime: '2026-03-18',
 *   cogTransform: true,
 *   cogMin: 0,
 *   cogMax: 300,
 *   cogColormap: 'cividis'
 * })
 */
export function buildTiTilerQueryParams(options) {
    const params = []

    // datetime parameter
    if (options.endtime != null) {
        const datetime = options.starttime != null
            ? `${options.starttime}/${options.endtime}`
            : `../${options.endtime}`
        params.push(`datetime=${datetime}`)
    }

    // STAC-specific parameters
    if (options.splitColonType === 'stac-collection') {
        params.push('exitwhenfull=false&skipcovered=false')
    }

    // rescale parameter
    if (
        options.cogTransform === true &&
        options.cogMin != null &&
        options.cogMax != null
    ) {
        const min = options.currentCogMin != null ? options.currentCogMin : options.cogMin
        const max = options.currentCogMax != null ? options.currentCogMax : options.cogMax
        params.push(`rescale=[${min},${max}]`)

        // colormap parameter (only with rescale)
        if (options.cogColormap != null) {
            params.push(`colormap_name=${options.cogColormap.toLowerCase()}`)
        }
    }

    // expression parameter
    const expressionToUse = options.currentCogExpression || options.cogExpression
    if (expressionToUse && expressionToUse.trim() !== '') {
        params.push(
            `expression=${encodeURIComponent(
                normalizeTitilerExpression(expressionToUse)
            )}`
        )
    }

    // STAC mosaic limits from global config
    if (typeof mmgisglobal !== 'undefined' && mmgisglobal.options?.stac) {
        if (mmgisglobal.options.stac.mosaicItemLimit != null) {
            params.push(`items_limit=${mmgisglobal.options.stac.mosaicItemLimit}`)
        }
        if (mmgisglobal.options.stac.mosaicScanLimit != null) {
            params.push(`scan_limit=${mmgisglobal.options.stac.mosaicScanLimit}`)
        }
        if (mmgisglobal.options.stac.mosaicTimeLimit != null) {
            params.push(`time_limit=${mmgisglobal.options.stac.mosaicTimeLimit}`)
        }
    }

    return params.join('&')
}

export default {
    getAppBaseUrl,
    parseExternalStacUrl,
    transformStacUrl,
    formatStacBidx,
    normalizeTitilerExpression,
    buildTiTilerQueryParams
}
