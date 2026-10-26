import F_ from '@basics/Formulae_/Formulae_'

/**
 * `config.normalize` - NetCDF tiles come from the titiler-xarray adjacent
 * server, which is always addressed WMTS-style.
 */
function normalize(layerObj) {
    layerObj.tileformat = layerObj.tileformat == null ? 'wmts' : layerObj.tileformat
    return layerObj
}

/**
 * `config.resolveUrl` - core has already stripped the `netcdf:` prefix and made
 * mission-relative paths absolute. Local Missions files get the extra relative
 * prefix the tile server needs; absolute http(s):// and s3:// sources pass
 * through untouched.
 */
function resolveUrl(url) {
    if (F_.isUrlAbsolute(url)) return url
    return window.mmgisglobal.IS_DOCKER === 'true' ? `/${url}` : `../../${url}`
}

export default {
    normalize,
    resolveUrl,
}
