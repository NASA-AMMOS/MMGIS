/**
 * NetCDF layer type - map renderer.
 *
 * Renders a NetCDF file as raster tiles served on the fly by the titiler-xarray
 * adjacent server (proxied at `{ROOT_PATH}/titilerxarray`). Two server
 * endpoints are supported, chosen by the layer's `netcdfEndpoint`:
 *   - 'standard': CF-compliant NetCDF via /xarray/tiles (variable/sel/bidx,
 *                 band-math expressions)
 *   - 'emit':     curvilinear / regular / regular lat-lon grids via
 *                 /netcdf/tiles (GLT orthorectification, bidx only)
 *
 * Frozen renderer interface:
 *   ctx = { evenIfOff, forceGeoJSON, isRefresh, mapContext, resolvedUrl }
 */
import $ from 'jquery'
import L_ from '@basics/Layers_/Layers_'
import MapRenderer from '@basics/Map_/MapRenderer'
import ToolController_ from '@basics/ToolController_/ToolController_'

function buildTileUrl(layerObj, fileUrl) {
    const basePath = window.mmgisglobal.ROOT_PATH || ''
    const origin = window.location.origin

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
        const bandParam =
            layerObj.netcdfBands && layerObj.netcdfBands[0] != null
                ? `&bidx=${layerObj.netcdfBands[0]}`
                : '&bidx=0'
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

async function make(layerObj, ctx = {}) {
    const mctx = MapRenderer.context(ctx.mapContext)

    const fileUrl = L_.getUrl(layerObj.type, layerObj.url, layerObj)
    const { url, useNetCDFEndpoint } = buildTileUrl(layerObj, fileUrl)

    // Cached for reuse (e.g. animations)
    layerObj._transformedUrl = url
    layerObj.tileformat = 'wmts'

    const layer = MapRenderer.addTile(
        layerObj,
        {
            url,
            tms: false,
            minZoom: parseInt(layerObj.minZoom),
            maxZoom: parseInt(layerObj.maxZoom),
            maxNativeZoom: parseInt(layerObj.maxNativeZoom),
            boundingBox: layerObj.hasOwnProperty('boundingBox')
                ? layerObj.boundingBox
                : null,
            engineOptions: {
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
            },
        },
        mctx
    )

    // Keep netcdf layers ordered with the other raster layers.
    layer.setZIndex(
        L_._layersOrdered.length + 1 - L_._layersOrdered.indexOf(layerObj.name)
    )

    // Spectral tool: clicking an enabled netcdf layer queries its spectrum.
    // make() runs again whenever the layer is rebuilt, so drop the previous
    // listener first or one click would plot the same point several times.
    if (layerObj._spectralClick) mctx.map.off('click', layerObj._spectralClick)
    layerObj._spectralClick = function (e) {
        const spectralToolActive = $('#toolButtonSpectral').hasClass(
            'toolButtonActive'
        )
        if (spectralToolActive && mctx.layerRegistry.on[layerObj.name]) {
            ToolController_.getTool('SpectralTool').use(
                {
                    url: L_.getUrl('netcdf', layerObj.url, layerObj),
                    variable: layerObj.netcdfVariable,
                    group: layerObj.netcdfGroup,
                },
                e.latlng.lng,
                e.latlng.lat
            )
        }
    }
    mctx.map.on('click', layerObj._spectralClick)
}

export default {
    make,
}
