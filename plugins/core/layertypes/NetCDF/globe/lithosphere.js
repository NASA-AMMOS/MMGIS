/**
 * NetCDF layer type - LithoSphere globe renderer.
 *
 * NetCDF tiles are ordinary raster tiles to the globe, so this reuses the Tile
 * type's globe config and swaps in the NetCDF tile URL plus the parameters the
 * titiler-xarray endpoints need.
 */
import { toGlobeConfig } from '../../Tile/globe/layerConfig'

function make(layerObj, gctx) {
    const cfg = toGlobeConfig(layerObj)
    return gctx.renderer.addLayer('tile', {
        ...cfg,
        format: layerObj.tileformat || 'wmts',
        path: layerObj._transformedUrl || cfg.path,
        splitColonType: 'netcdf',
        netcdfVariable: layerObj.netcdfVariable,
        netcdfTimeDimension: layerObj.netcdfTimeDimension,
        netcdfTimeIndex: layerObj.netcdfTimeIndex,
        netcdfBands: layerObj.netcdfBands,
    })
}

export default {
    make,
}
