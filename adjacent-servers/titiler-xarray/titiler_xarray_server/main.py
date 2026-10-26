"""
TiTiler-XArray Application
Serves NetCDF and Zarr datasets as map tiles
With EMIT NetCDF geolocation support
"""
from fastapi import FastAPI, HTTPException
from starlette.middleware.cors import CORSMiddleware
import xarray as xr
import rioxarray
from typing import Any, Dict, Callable
from urllib.parse import urlparse, unquote
import os
import logging
import numpy as np
import morecantile

logger = logging.getLogger(__name__)

# Import titiler components
from titiler.xarray import io as titiler_io
from titiler.xarray.io import Reader
from titiler.xarray.factory import TilerFactory
import attr

# Create custom curvilinear-aware dataset opener
def curvilinear_aware_opener(src_path: str, *args, **kwargs):
    """Custom opener that handles NetCDF files with curvilinear grids (2D lat/lon geolocation)"""
    logger.info(f"curvilinear_aware_opener called with: {src_path}")

    # Call the original titiler function
    dataset = titiler_io.xarray_open_dataset(src_path, *args, **kwargs)

    # Check if this is a curvilinear grid file
    is_curvilinear = ('downtrack' in dataset.dims and 'crosstrack' in dataset.dims)

    if is_curvilinear:
        logger.info(f"Detected NetCDF with curvilinear grid (downtrack/crosstrack dimensions)")

        # Convert URL to filepath if needed
        filepath = src_path
        if isinstance(src_path, str):
            if src_path.startswith('http://localhost') or src_path.startswith('http://127.0.0.1'):
                parsed = urlparse(src_path)
                url_path = unquote(parsed.path)
                if url_path.startswith('/Missions'):
                    cwd = os.getcwd()
                    mmgis_root = os.path.abspath(os.path.join(cwd, '..', '..'))
                    filepath = os.path.join(mmgis_root, url_path.lstrip('/'))

        try:
            logger.info(f"Opening location group from: {filepath}")
            location_ds = xr.open_dataset(filepath, group='location', engine='h5netcdf')

            if 'lat' in location_ds.variables and 'lon' in location_ds.variables:
                logger.info("Applying curvilinear grid geolocation preprocessing")

                lat = location_ds['lat'].values
                lon = location_ds['lon'].values

                # Rename dimensions to y/x first
                dataset = dataset.rename({'downtrack': 'y', 'crosstrack': 'x'})

                # Compute bounds from actual lat/lon data
                min_lat, max_lat = float(np.nanmin(lat)), float(np.nanmax(lat))
                min_lon, max_lon = float(np.nanmin(lon)), float(np.nanmax(lon))

                # Create coordinate arrays that span the geographic extent
                # This maps pixel space to geographic space
                y_coords = np.linspace(max_lat, min_lat, dataset.sizes['y'])  # latitude decreases with y
                x_coords = np.linspace(min_lon, max_lon, dataset.sizes['x'])  # longitude increases with x

                # Add 1D coordinate arrays for y and x dimensions (geographic coordinates)
                dataset = dataset.assign_coords({
                    'y': y_coords,
                    'x': x_coords,
                    'latitude': (['y', 'x'], lat),
                    'longitude': (['y', 'x'], lon)
                })

                # Add CF metadata
                dataset['y'].attrs.update({
                    'standard_name': 'projection_y_coordinate',
                    'long_name': 'y coordinate of projection',
                    'units': 'degrees_north',
                    'axis': 'Y'
                })
                dataset['x'].attrs.update({
                    'standard_name': 'projection_x_coordinate',
                    'long_name': 'x coordinate of projection',
                    'units': 'degrees_east',
                    'axis': 'X'
                })
                dataset['latitude'].attrs.update({
                    'standard_name': 'latitude',
                    'long_name': 'latitude',
                    'units': 'degrees_north'
                })
                dataset['longitude'].attrs.update({
                    'standard_name': 'longitude',
                    'long_name': 'longitude',
                    'units': 'degrees_east'
                })

                # Write CRS
                dataset.rio.write_crs("EPSG:4326", inplace=True)

                logger.info(f"Curvilinear grid preprocessing complete - bounds: ({min_lon}, {min_lat}, {max_lon}, {max_lat})")

            location_ds.close()

        except Exception as e:
            logger.warning(f"Could not apply curvilinear grid preprocessing: {e}", exc_info=True)

    return dataset

# Create group-aware opener for standard endpoint
def group_aware_opener(src_path: str, *args, **kwargs):
    """
    Custom opener that flattens NetCDF group structure
    Makes variables from all groups accessible at root level
    """
    logger.info(f"group_aware_opener called with: {src_path}")

    # Convert URL to filepath if needed
    filepath = src_path
    if isinstance(src_path, str):
        if src_path.startswith('http://localhost') or src_path.startswith('http://127.0.0.1'):
            parsed = urlparse(src_path)
            url_path = unquote(parsed.path)
            if url_path.startswith('/Missions'):
                cwd = os.getcwd()
                mmgis_root = os.path.abspath(os.path.join(cwd, '..', '..'))
                filepath = os.path.join(mmgis_root, url_path.lstrip('/'))

    # Open root dataset first
    dataset = titiler_io.xarray_open_dataset(src_path, *args, **kwargs)

    # Option 1: Identify root CRS variable before flattening groups
    # This preserves the grid_mapping reference for grouped variables
    root_crs_var = None
    root_crs_var_name = None
    for var_name in dataset.data_vars:
        if 'grid_mapping_name' in dataset[var_name].attrs:
            root_crs_var = dataset[var_name]
            root_crs_var_name = var_name
            logger.info(f"Found root CRS variable: {var_name} (grid_mapping_name={root_crs_var.attrs['grid_mapping_name']})")
            break

    # Try to flatten groups if this is an HDF5/NetCDF4 file
    try:
        import h5py

        with h5py.File(filepath, 'r') as f:
            logger.info(f"Scanning for groups in: {filepath}")

            # Find all groups with datasets
            for group_name in f.keys():
                if isinstance(f[group_name], h5py.Group):
                    logger.info(f"Found group: {group_name}")

                    try:
                        # Open this group as an xarray dataset
                        group_ds = xr.open_dataset(filepath, group=group_name, engine='h5netcdf')

                        # Add variables from this group to the main dataset
                        for var_name in group_ds.data_vars:
                            var_data = group_ds[var_name]

                            # Check if variable has dimensions that match root coordinates
                            # and assign coordinates from root dataset if available
                            new_coords = {}
                            for dim in var_data.dims:
                                if dim in dataset.coords:
                                    new_coords[dim] = dataset.coords[dim]
                                elif dim in group_ds.coords:
                                    new_coords[dim] = group_ds.coords[dim]

                            # Preserve original attributes including grid_mapping
                            preserved_attrs = var_data.attrs.copy()

                            # Option 1: If variable has grid_mapping attribute, verify CRS variable exists
                            if 'grid_mapping' in preserved_attrs:
                                grid_mapping_ref = preserved_attrs['grid_mapping']
                                logger.info(f"Variable {group_name}/{var_name} references grid_mapping: {grid_mapping_ref}")

                                # Ensure the referenced CRS variable is available in root dataset
                                if grid_mapping_ref not in dataset.data_vars and root_crs_var_name:
                                    logger.info(f"CRS variable '{grid_mapping_ref}' not in dataset, but found '{root_crs_var_name}'")

                            # Update coordinates if needed (without forcing data load)
                            if new_coords:
                                # Assign new coordinates without calling .values (lazy loading)
                                var_data = var_data.assign_coords(new_coords)

                            # Update attributes
                            var_data.attrs.update(preserved_attrs)

                            # Use group_name/var_name format if collision
                            if var_name in dataset.data_vars:
                                new_name = f"{group_name}_{var_name}"
                                logger.info(f"Variable collision: renaming {group_name}/{var_name} to {new_name}")
                                dataset[new_name] = var_data
                            else:
                                logger.info(f"Adding variable from group: {group_name}/{var_name} with dims {var_data.dims}")
                                dataset[var_name] = var_data

                        group_ds.close()
                    except Exception as e:
                        logger.warning(f"Could not open group {group_name}: {e}")
    except Exception as e:
        logger.info(f"Group flattening not applied (may not be HDF5/NetCDF4): {e}")

    # Rename dimensions to standard names (y/x) if needed
    try:
        rename_map = {}
        if 'northing' in dataset.dims:
            rename_map['northing'] = 'y'
        if 'easting' in dataset.dims:
            rename_map['easting'] = 'x'

        if rename_map:
            logger.info(f"Renaming dimensions: {rename_map}")
            dataset = dataset.rename(rename_map)

    except Exception as e:
        logger.warning(f"Could not rename dimensions: {e}")

    # Apply CRS information if dataset has x/y coordinates
    try:
        # Check for various coordinate name patterns
        x_coord = None
        y_coord = None

        if 'x' in dataset.coords and 'y' in dataset.coords:
            x_coord, y_coord = 'x', 'y'

        if x_coord and y_coord:
            # Look for CRS variable (like transverse_mercator)
            crs_var = None
            for var_name in dataset.data_vars:
                if 'grid_mapping_name' in dataset[var_name].attrs or 'crs' in var_name.lower():
                    crs_var = var_name
                    break

            # Set CRS using rioxarray
            if crs_var:
                # Try to get WKT string from crs_wkt or spatial_ref attribute
                wkt = dataset[crs_var].attrs.get('crs_wkt') or dataset[crs_var].attrs.get('spatial_ref')

                if wkt:
                    # Decode bytes to string if needed
                    if isinstance(wkt, bytes):
                        wkt = wkt.decode('utf-8')

                    logger.info(f"Setting CRS from WKT: {wkt[:100]}...")

                    # Option 2: Detect UTM zones and convert to explicit EPSG codes
                    import re
                    utm_match = re.search(r'UTM zone (\d+)([NS])', wkt)
                    if utm_match:
                        zone = int(utm_match.group(1))
                        hemisphere = utm_match.group(2)
                        # EPSG codes: 32601-32660 for UTM North, 32701-32760 for UTM South
                        epsg_code = (32600 + zone) if hemisphere == 'N' else (32700 + zone)
                        logger.info(f"Detected UTM Zone {zone}{hemisphere} → EPSG:{epsg_code}")
                        dataset.rio.write_crs(f"EPSG:{epsg_code}", inplace=True)
                    else:
                        # Not UTM or couldn't parse - use WKT directly
                        dataset.rio.write_crs(wkt, inplace=True)

                    # Parse and set GeoTransform if available
                    geotransform_str = dataset[crs_var].attrs.get('GeoTransform')
                    if geotransform_str:
                        if isinstance(geotransform_str, bytes):
                            geotransform_str = geotransform_str.decode('utf-8')

                        # Parse GeoTransform: [x_origin, pixel_width, x_rotation, y_origin, y_rotation, pixel_height]
                        parts = [float(x) for x in geotransform_str.split()]

                        # Import Affine for transform
                        from affine import Affine
                        transform = Affine(parts[1], parts[2], parts[0], parts[4], parts[5], parts[3])

                        logger.info(f"Setting transform from GeoTransform: {transform}")
                        dataset.rio.write_transform(transform, inplace=True)

                    # Set spatial dimensions after CRS and transform
                    dataset = dataset.rio.set_spatial_dims(x_dim=x_coord, y_dim=y_coord)

                    # Validation logging
                    bounds = dataset.rio.bounds()
                    logger.info(f"✓ CRS configured successfully:")
                    logger.info(f"  CRS: {dataset.rio.crs}")
                    logger.info(f"  Bounds: {bounds}")
                    logger.info(f"  Transform: {dataset.rio.transform()}")
                    logger.info(f"  Shape: {dataset.rio.shape}")
                else:
                    logger.warning(f"CRS variable {crs_var} found but no WKT string available")
                    # Fall back to assuming WGS84
                    dataset.rio.write_crs("EPSG:4326", inplace=True)
                    dataset = dataset.rio.set_spatial_dims(x_dim=x_coord, y_dim=y_coord)
            else:
                # No CRS variable found, assume lat/lon
                logger.info("No CRS variable found, assuming EPSG:4326 (WGS84)")
                dataset.rio.write_crs("EPSG:4326", inplace=True)
                dataset = dataset.rio.set_spatial_dims(x_dim=x_coord, y_dim=y_coord)

    except Exception as e:
        logger.warning(f"Could not set CRS information: {e}", exc_info=True)

    logger.info(f"Final dataset variables: {list(dataset.data_vars.keys())}")
    return dataset

# Create custom Reader class with our opener
@attr.s
class NetCDFReader(Reader):
    """Custom Reader for NetCDF files with curvilinear grids"""
    opener: Callable[..., xr.Dataset] = attr.ib(default=curvilinear_aware_opener)

@attr.s
class GroupAwareReader(Reader):
    """Custom Reader that flattens NetCDF groups"""
    opener: Callable[..., xr.Dataset] = attr.ib(default=group_aware_opener)


# Create FastAPI application
app = FastAPI(
    title="TiTiler-XArray",
    description="A lightweight STAC tile server for NetCDF/Zarr datasets",
    version="0.1.0",
)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Create XArray Tiler Factory with GROUP-AWARE reader (flattens NetCDF groups)
tiler = TilerFactory(reader=GroupAwareReader)

# Register the tiler router with /xarray prefix
app.include_router(tiler.router, prefix="/xarray", tags=["XArray"])


@app.get("/")
def root():
    """Root endpoint"""
    return {
        "title": "TiTiler-XArray",
        "description": "A lightweight tile server for NetCDF/Zarr datasets",
        "documentation": "/docs",
    }


@app.get("/healthz")
def healthcheck():
    """Health check endpoint"""
    return {"status": "ok"}


# NetCDF tile endpoint for curvilinear and regular grids
from fastapi import HTTPException
from fastapi.responses import Response
from .netcdf_tiler import NetCDFTiler
from functools import lru_cache

@lru_cache(maxsize=10)
def get_netcdf_tiler(filepath: str) -> NetCDFTiler:
    """Cached NetCDF tiler instances"""
    return NetCDFTiler(filepath)

@app.get("/netcdf/info")
def netcdf_info(url: str):
    """
    Get metadata and bounds for NetCDF file with curvilinear or regular grid

    Args:
        url: URL or path to NetCDF file

    Returns:
        JSON with bounds, variables, grid type, etc.
    """
    try:
        # Convert URL to filepath if needed
        filepath = url
        if url.startswith('http://localhost') or url.startswith('http://127.0.0.1'):
            parsed = urlparse(url)
            url_path = unquote(parsed.path)
            if url_path.startswith('/Missions'):
                cwd = os.getcwd()
                mmgis_root = os.path.abspath(os.path.join(cwd, '..', '..'))
                filepath = os.path.join(mmgis_root, url_path.lstrip('/'))

        # Get tiler instance
        tiler = get_netcdf_tiler(filepath)

        # Get bounds in WGS84
        if tiler.grid_type == 'curvilinear':
            bounds = tiler.get_bounds()  # Returns (min_lon, min_lat, max_lon, max_lat)
        elif tiler.grid_type == 'regular':
            # Transform UTM bounds to WGS84
            from pyproj import Transformer
            transformer = Transformer.from_crs(tiler.crs, 'EPSG:4326', always_xy=True)

            min_e, max_e = float(tiler.easting.min()), float(tiler.easting.max())
            min_n, max_n = float(tiler.northing.min()), float(tiler.northing.max())

            sw_lon, sw_lat = transformer.transform(min_e, min_n)
            ne_lon, ne_lat = transformer.transform(max_e, max_n)

            bounds = (sw_lon, sw_lat, ne_lon, ne_lat)

        # Get available variables
        variables = list(tiler.dataset.data_vars.keys())

        response = {
            "grid_type": tiler.grid_type,
            "crs": tiler.crs if tiler.grid_type == 'regular' else 'EPSG:4326',
            "bounds": bounds,  # [min_lon, min_lat, max_lon, max_lat] in WGS84
            "variables": variables,
            "dimensions": dict(tiler.dataset.dims),
            "has_glt": getattr(tiler, 'has_glt', False),
        }

        # Add wavelength metadata if available
        if tiler.wavelengths is not None:
            response["wavelengths"] = tiler.wavelengths.tolist()
            response["num_bands"] = len(tiler.wavelengths)
        if tiler.fwhm is not None:
            response["fwhm"] = tiler.fwhm.tolist()

        # Add elevation info if available
        if tiler.elev is not None:
            response["has_elevation"] = True

        return response

    except Exception as e:
        logger.error(f"Error getting NetCDF info: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/netcdf/point")
def netcdf_point_query(url: str, lon: float, lat: float, variable: str, group: str = None):
    """
    Query spectral data at a specific lat/lon point from a NetCDF file.

    Args:
        url: URL or path to NetCDF file
        lon: Longitude in decimal degrees
        lat: Latitude in decimal degrees
        variable: Variable name to query (e.g., "reflectance", "radiance")
        group: Optional group name (not currently used, reserved for future)

    Returns:
        JSON with:
            - wavelengths: list of wavelengths (nm)
            - values: list of spectral values at this location
            - units: unit string (e.g., "reflectance", "radiance")
            - location: {"lon": lon, "lat": lat}
            - pixel: {"x": pixel_x, "y": pixel_y}
    """
    try:
        # Convert URL to filepath if needed
        filepath = url
        if url.startswith('http://localhost') or url.startswith('http://127.0.0.1'):
            parsed = urlparse(url)
            url_path = unquote(parsed.path)
            if url_path.startswith('/Missions'):
                cwd = os.getcwd()
                mmgis_root = os.path.abspath(os.path.join(cwd, '..', '..'))
                filepath = os.path.join(mmgis_root, url_path.lstrip('/'))

        logger.info(f"Point query: url={url}, lon={lon}, lat={lat}, variable={variable}")

        # Get tiler instance (cached)
        tiler = get_netcdf_tiler(filepath)

        # Query the point
        result = tiler.query_point(lon, lat, variable)

        return result

    except ValueError as e:
        logger.error(f"ValueError in point query: {e}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error querying NetCDF point: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/netcdf/tiles/{tileMatrixSetId}/{z}/{x}/{y}.png")
def netcdf_tile(
    tileMatrixSetId: str,
    z: int,
    x: int,
    y: int,
    url: str,
    variable: str,
    bidx: int = 0,
    rescale_min: float = None,
    rescale_max: float = None,
    buffer: int = 4,
):
    """
    Generate tiles for NetCDF files with curvilinear or regular grids

    Args:
        tileMatrixSetId: TileMatrixSet ID (e.g., "WebMercatorQuad", "WGS1984Quad")
        z: Zoom level
        x: Tile X coordinate
        y: Tile Y coordinate
        url: URL or path to NetCDF file
        variable: Variable name to render (required)
        bidx: Band index for 3D variables (default: 0)
        rescale_min: Minimum value for color scaling (optional, auto-computed if not provided)
        rescale_max: Maximum value for color scaling (optional, auto-computed if not provided)
        buffer: Buffer size in pixels to prevent tile seams (default: 4)
    """
    try:
        # Validate TileMatrixSet
        try:
            tms = morecantile.tms.get(tileMatrixSetId)
        except Exception:
            raise HTTPException(status_code=400, detail=f"Invalid TileMatrixSet: {tileMatrixSetId}")
        # Convert URL to filepath if needed
        filepath = url
        if url.startswith('http://localhost') or url.startswith('http://127.0.0.1'):
            parsed = urlparse(url)
            url_path = unquote(parsed.path)
            if url_path.startswith('/Missions'):
                cwd = os.getcwd()
                mmgis_root = os.path.abspath(os.path.join(cwd, '..', '..'))
                filepath = os.path.join(mmgis_root, url_path.lstrip('/'))

        logger.info(f"NetCDF tile request: z={z}, x={x}, y={y}, file={filepath}, var={variable}, band={bidx}, rescale=[{rescale_min}, {rescale_max}], buffer={buffer}")

        # Get tiler instance (cached)
        tiler = get_netcdf_tiler(filepath)

        # Auto-detect variable if the requested one doesn't exist
        if variable not in tiler.dataset.variables:
            # Find first spatial data variable
            spatial_vars = []
            for var_name in tiler.dataset.data_vars:
                var = tiler.dataset[var_name]
                if tiler.grid_type == 'regular':
                    if 'x' in var.dims and 'y' in var.dims:
                        spatial_vars.append(var_name)
                elif tiler.grid_type == 'curvilinear':
                    if 'downtrack' in var.dims and 'crosstrack' in var.dims:
                        spatial_vars.append(var_name)

            if spatial_vars:
                old_variable = variable
                variable = spatial_vars[0]
                logger.info(f"Variable auto-detected: '{variable}' (requested '{old_variable}' not found)")
            else:
                raise ValueError(f"Variable '{variable}' not found and no spatial variables available")

        # Generate tile
        tile_bytes = tiler.generate_tile(
            x, y, z, variable,
            band_idx=bidx,
            rescale_min=rescale_min,
            rescale_max=rescale_max,
            buffer_pixels=buffer,
            tileMatrixSetId=tileMatrixSetId
        )

        return Response(content=tile_bytes, media_type="image/png")

    except Exception as e:
        logger.error(f"Error generating NetCDF tile: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))
