/**
 * Shared by the NetCDF layer type and anything else that serves NetCDF tiles
 * through the titiler-xarray adjacent server (proxied at
 * `{ROOT_PATH}/titilerxarray`). No imports from `src/essence`, so it can be
 * unit tested in Node.
 */

/** Where the app is served from; defaults to the browser's window. */
function defaultEnv() {
    return {
        origin: window.location.origin,
        basePath: window.mmgisglobal.ROOT_PATH || '',
    }
}

/**
 * The RGB part of an emit-endpoint tile URL, or '' for a single band.
 * `rgb` is `{ bands: [r, g, b] }` (band indices) or `{ nm: [r, g, b] }`
 * (wavelengths, resolved to the nearest good band by the server). Only for
 * regular lat/lon files such as EMIT L3; the server refuses it for others.
 */
export function rgbParam(rgb, gamma) {
    const three = (list) =>
        Array.isArray(list) && list.length === 3 && list.every((v) => Number.isFinite(Number(v)))
            ? list.map(Number).join(',')
            : null
    const bands = three(rgb?.bands)
    const nm = bands == null ? three(rgb?.nm) : null
    if (bands == null && nm == null) return ''
    const g = Number(gamma)
    return (
        (bands != null ? `&rgb_bands=${bands}` : `&rgb_nm=${nm}`) +
        (Number.isFinite(g) && g !== 1 && g > 0 ? `&gamma=${g}` : '')
    )
}

/**
 * The tile URL template for a NetCDF layer-like object, and whether it uses
 * the 'emit' (/netcdf/tiles) endpoint rather than the generic xarray one.
 *
 * @param {object} layerObj  netcdfVariable, netcdfBands, netcdfEndpoint, ...
 * @param {string} fileUrl   absolute http(s):// or s3:// url, or a Missions path
 * @param {{origin: string, basePath: string}} [env]
 */
export function buildTileUrl(layerObj, fileUrl, env = defaultEnv()) {
    const { origin, basePath } = env

    // titiler-xarray needs an absolute URL; local Missions paths arrive as
    // "../../Missions/..." (dev) or "/Missions/..." (docker).
    let netcdfFileUrl = fileUrl
    if (netcdfFileUrl.startsWith('../../')) {
        netcdfFileUrl = `${origin}${basePath}/${netcdfFileUrl.substring(6)}`
    } else if (netcdfFileUrl.startsWith('/')) {
        netcdfFileUrl = `${origin}${basePath}${netcdfFileUrl}`
    }
    const encodedFileUrl = encodeURIComponent(netcdfFileUrl)

    let variableParam = ''
    if (layerObj.netcdfVariable) {
        variableParam = `&variable=${encodeURIComponent(
            layerObj.netcdfVariable
        )}`
    } else {
        console.warn(
            `NetCDF layer "${layerObj.name}" has no variable specified. titiler-xarray requires one.`
        )
    }

    const tms = layerObj.tileMatrixSet || 'WebMercatorQuad'
    const netcdfEndpoint = layerObj.netcdfEndpoint || 'standard'
    const useNetCDFEndpoint =
        netcdfEndpoint === 'netcdf' || netcdfEndpoint === 'emit' // 'netcdf' kept for older configs

    let url
    if (useNetCDFEndpoint) {
        if (layerObj.netcdfExpression?.trim()) {
            console.warn(
                'NetCDF band math is not supported by the emit endpoint; the expression is ignored.'
            )
        }
        const bandParam = rgbParam(layerObj.netcdfRgb, layerObj.netcdfGamma) ||
            (layerObj.netcdfBands && layerObj.netcdfBands[0] != null
                ? `&bidx=${layerObj.netcdfBands[0]}`
                : '&bidx=0')
        url = `${origin}${basePath}/titilerxarray/netcdf/tiles/${tms}/{z}/{x}/{y}.png?url=${encodedFileUrl}${variableParam}${bandParam}`
    } else {
        let selParams = ''
        if (layerObj.netcdfTimeDimension && layerObj.netcdfTimeIndex != null) {
            selParams = `&sel=${encodeURIComponent(
                layerObj.netcdfTimeDimension
            )}=${layerObj.netcdfTimeIndex}`
        }
        let bandsParam = ''
        const bands = layerObj.netcdfBands || layerObj.cogBands
        if (bands != null) {
            bands.forEach((band) => {
                if (band != null) bandsParam += `&bidx=${band}`
            })
        }
        const resamplingParam = layerObj.cogResampling
            ? `&reproject=${layerObj.cogResampling}`
            : ''
        url = `${origin}${basePath}/titilerxarray/xarray/tiles/${tms}/{z}/{x}/{y}.png?url=${encodedFileUrl}${variableParam}${selParams}${bandsParam}${resamplingParam}`
    }

    return { url, useNetCDFEndpoint }
}

/**
 * The options the Leaflet tile layer needs so the tile middleware appends the
 * right rescale / expression parameters for a NetCDF layer.
 */
export function tileEngineOptions(layerObj, useNetCDFEndpoint) {
    return {
        tileFormat: 'wmts',
        splitColonType: 'netcdf',
        continuousWorld: true,
        reuseTiles: true,
        useNetCDFEndpoint,
        netcdfRescale: layerObj.netcdfRescale,
        netcdfRescaleMin: layerObj.netcdfRescaleMin,
        currentNetcdfRescaleMin: layerObj.currentNetcdfRescaleMin,
        netcdfRescaleMax: layerObj.netcdfRescaleMax,
        currentNetcdfRescaleMax: layerObj.currentNetcdfRescaleMax,
        cogTransform: layerObj.cogTransform,
        cogMin: layerObj.cogMin,
        currentCogMin: layerObj.currentCogMin,
        cogMax: layerObj.cogMax,
        currentCogMax: layerObj.currentCogMax,
        cogColormap: layerObj.cogColormap,
        netcdfExpression: layerObj.netcdfExpression,
        currentNetcdfExpression: layerObj.currentNetcdfExpression,
        variables: layerObj.variables || {},
    }
}
