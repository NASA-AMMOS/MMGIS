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

import { buildTileUrl, tileEngineOptions } from './tileUrl'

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
            engineOptions: tileEngineOptions(layerObj, useNetCDFEndpoint),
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
