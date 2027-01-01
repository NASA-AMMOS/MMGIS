# sightmap.py — Per-cell ray-march solar illumination / sightmap computation
#
# ============================================================================
# ALGORITHM DOCUMENTATION
# ============================================================================
#
# Overview
# --------
# Determines cast-shadow visibility for each cell of a Digital Elevation Model
# (DEM) with respect to a light/signal source (typically the Sun, but may be
# any SPICE-trackable body or a user-supplied custom azimuth/elevation).
#
# Method: Maximum Horizon Angle Ray-Casting
# ------------------------------------------
# For every DEM cell:
#   1. Compute the source azimuth and elevation at that cell.  For SPICE
#      bodies the position is computed via spiceypy; for custom sources the
#      az/el is supplied directly.  Because the DEM may span a large area,
#      az/el is interpolated on a coarse sub-grid (grid convergence correction)
#      to account for azimuthal projection distortions across the tile.
#   2. March along the DEM in the source's azimuth direction, sampling terrain
#      elevation at each step.
#   3. At each sample compute the elevation angle from the cell to the terrain:
#        el_angle = atan2(terrain_h - cell_h, dist_m)
#      Track the running maximum elevation angle (max_el_angle).
#   4. If max_el_angle >= source_elevation, the cell is in shadow (value 0).
#      Otherwise the cell is illuminated (value 1).  NoData cells are marked 9.
#
# Curvature Correction
# --------------------
# At distance d (meters) from the cell, terrain elevation is adjusted by
# subtracting the planetary curvature drop:
#   terrain_h -= d² / (2 * planet_radius)
# This accounts for the fact that on a spherical body distant terrain appears
# lower than on a flat plane.
#
# Sources below the local horizontal
# ----------------------------------
# A cell raised above the terrain toward the source can see it slightly below
# its local horizontal (horizon dip), so such cells are ray-marched too.
# Cells are skipped as shadowed only when the dip exceeds
# sqrt(2 * (cell_h - dem_min_h) / R), past which the ray must hit terrain.
# A below-horizontal ray that leaves the DEM unresolved is lit only if terrain
# as high as the DEM's maximum just past the edge could not block it.
#
# Optimizations
# -------------
# - Progressive log₂ stepping: step size scales as max(1, log₂(r+1)) × base,
#   where r is the current distance in pixels.  Near the observer (r < 2) every
#   pixel is sampled; at r = 1000 the step grows to ~10× base; at r = 25000
#   it reaches ~15× base.  This is combined with margin-based acceleration:
#   when the margin between source elevation and max_el_angle is large (>5°)
#   the log step is further multiplied by 3; when moderate (>2°) by 1.5.
#   The combined step is capped at MAX_STEP_MULT × base so distant, thin
#   occluders (ridge crests, crater rims) can't be skipped wholesale.
# - Terrain is bilinearly interpolated from the 4 surrounding DEM cells at
#   each sample (nearest-neighbor fallback on nodata) to reduce aliasing.
# - Early cutoff: the march is limited to MAX_TERRAIN_H / tan(source_el)
#   pixels, beyond which no terrain could possibly occlude the source.
# - Curvature-based pre-march cutoff: the max march distance is capped where
#   curvature drop exceeds MAX_TERRAIN_H.
# - In-march early termination: at each sample, checks if the best-case
#   terrain angle (MAX_TERRAIN_H minus curvature drop at current distance)
#   is below the source elevation — if so, no further terrain can block
#   and the ray stops immediately.  This is especially effective for high-
#   elevation sources where nearby terrain quickly rules out distant occlusion.
# - Configurable min/max distance: samples within minDistance (meters) are
#   skipped; the march stops beyond maxDistance (meters).
#
# Batch Mode
# ----------
# compute_sightmap_batch() processes multiple timestamps in a single call.
# DEM and SPICE kernels are loaded once; each timestamp only recomputes the
# sun vector and runs the ray-march kernel.
#
# Differences from ViewshedTool
# -----------------------------
# This module performs *cast shadow* analysis (is terrain shadowed by other
# terrain w.r.t. a distant source).  The separate ViewshedTool uses the
# reference-plane viewshed algorithm from Wang, Robinson, and White (2000)
# "Generating Viewsheds without Using Sightlines" for *observer viewshed*
# analysis (what terrain is visible from a point).
#
# Merged DEMs
# -----------
# With "mergeDems", rays march through the merged terrain of MergedView in
# merged_terrain.py instead of one DEM: a sharp grid around the viewport, then
# ever coarser grids out to the shadow reach.  A ray that leaves one grid
# without being blocked or cleared continues in the next.
#
# I/O
# ---
# Reads JSON from stdin.  Single-frame returns one JSON object; batch mode
# streams one NDJSON line per frame (newline-delimited JSON).
#
# Single-frame response:
# {
#   "gridB64z": "<base64(zlib(uint8[]))>",  grid as compressed binary
#   "az": <float>,          source azimuth at observer (degrees)
#   "el": <float>,          source elevation at observer (degrees)
#   "rows": <int>,
#   "cols": <int>,
#   "bounds": [west, south, east, north]   geographic degrees
#   "warnings": [...]       only with mergeDems: DEMs that disagree in height
# }
#
# Batch NDJSON — first line has "gridB64z" (full grid), subsequent lines
# have "deltaB64z" (XOR delta vs previous frame, zlib-compressed).
# Grid values: 0=shadow, 1=illuminated, 9=nodata (uint8).
# ============================================================================

import sys
import json
import math
import os
import zlib
import base64
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import numba
from osgeo import gdal, osr
from osgeo.gdalconst import GA_ReadOnly
from osgeo import __version__ as osgeoversion

import spiceypy

# Ensure PROJ can find its data files when running under a conda/mamba env
_prefix = os.path.dirname(os.path.dirname(sys.executable))
_proj_share = os.path.join(_prefix, "share", "proj")
if os.path.isdir(_proj_share) and "PROJ_DATA" not in os.environ:
    os.environ["PROJ_DATA"] = _proj_share

gdal.UseExceptions()

NODATA_SENTINEL = -1100101
# Cap the adaptive step so distant thin occluders aren't skipped, which
# otherwise makes shadow edges snap between frames instead of sliding.
MAX_STEP_MULT = 6.0
MARCH_CHUNKS = 64
UNRESOLVED = 2  # march result: neither blocked nor cleared by this terrain


# ---------------------------------------------------------------------------
# Binary grid encoding
# ---------------------------------------------------------------------------

def _encode_grid(grid_2d):
    """Encode a 2D list/array of int8 values as zlib-compressed base64.

    Values 0 (shadow), 1 (lit), 9 (nodata) are stored as uint8.
    Returns a base64 string.
    """
    arr = np.asarray(grid_2d, dtype=np.uint8)
    raw = arr.tobytes()
    compressed = zlib.compress(raw, level=6)
    return base64.b64encode(compressed).decode('ascii')


def _encode_grid_delta(prev_flat, cur_flat):
    """Encode the XOR delta between two flat uint8 arrays as zlib base64.

    Identical regions compress to near-zero.  Returns base64 string.
    """
    delta = np.bitwise_xor(prev_flat, cur_flat)
    compressed = zlib.compress(delta.tobytes(), level=6)
    return base64.b64encode(compressed).decode('ascii')


# ---------------------------------------------------------------------------
# SPICE helpers
# ---------------------------------------------------------------------------

def load_kernels(package_dir, obs_body, target, is_custom):
    """Load all SPICE kernels, return list of loaded paths."""
    PATH_TO_KERNELS = '../../../../../spice/kernels/'
    kernels = []

    for subdir in [
        PATH_TO_KERNELS,
        PATH_TO_KERNELS + obs_body + '/',
    ]:
        try:
            full = os.path.join(package_dir, subdir)
            for f in os.listdir(full):
                if f.endswith(('.bsp', '.tpc', '.tsc', '.tf', '.tls', '.bpc')):
                    kernels.append(subdir + f)
        except Exception:
            pass

    if is_custom != 'true':
        try:
            subdir = PATH_TO_KERNELS + obs_body + '/' + target + '/'
            full = os.path.join(package_dir, subdir)
            for f in os.listdir(full):
                if f.endswith(('.bsp', '.tpc', '.tsc', '.tf', '.tls', '.bpc')):
                    kernels.append(subdir + f)
        except Exception:
            pass

    for k in kernels:
        spiceypy.furnsh(os.path.join(package_dir, k))
    return kernels


def get_sun_vector_and_azel(lng, lat, height, target, time_str,
                            obs_ref_frame, obs_body):
    """Return (sun_body_vec, az_deg, el_deg) at the observer position."""
    method = "ELLIPSOID"
    abcorr = "NONE"
    azccw = False
    elplsz = True

    radii = spiceypy.bodvrd(obs_body, "RADII", 3)[1]
    flattening = (radii[0] - radii[2]) / radii[0]

    et = spiceypy.str2et(time_str)
    obspos = spiceypy.georec(
        lng * spiceypy.rpd(), lat * spiceypy.rpd(),
        height / 1000.0, radii[0], flattening
    )
    output = spiceypy.azlcpo(
        method, target, et, abcorr, azccw, elplsz,
        obspos, obs_body, obs_ref_frame
    )
    razel = output[0]
    az_deg = razel[1] * spiceypy.dpr()
    el_deg = razel[2] * spiceypy.dpr()

    # Sun position in body-fixed frame (km)
    state, _ = spiceypy.spkezr(target, et, obs_ref_frame, abcorr, obs_body)
    sun_vec = np.array(state[0:3])  # km, body-fixed

    return sun_vec, az_deg, el_deg, radii, flattening


# ---------------------------------------------------------------------------
# DEM / coordinate helpers
# ---------------------------------------------------------------------------

def _is_cog(ds):
    """Check if a GDAL dataset is a Cloud Optimized GeoTIFF."""
    driver = ds.GetDriver()
    if driver is None or driver.ShortName != 'GTiff':
        return False
    md = ds.GetMetadata('IMAGE_STRUCTURE') or {}
    layout = md.get('LAYOUT', '').upper()
    if layout == 'COG':
        return True
    # Also accept tiled TIFFs with overviews (effectively COG-like)
    band = ds.GetRasterBand(1)
    block_w, block_h = band.GetBlockSize()
    has_tiling = (block_w < ds.RasterXSize or block_h < ds.RasterYSize)
    has_overviews = band.GetOverviewCount() > 0
    return has_tiling and has_overviews


def _proj_bounds_to_pixel_window(gt, native_cols, native_rows, viewport_bounds):
    """Convert projected viewport bounds [xmin,ymin,xmax,ymax] to pixel window.

    Returns (xoff, yoff, win_cols, win_rows) clipped to the DEM extent,
    or None if the viewport doesn't overlap the DEM.
    """
    xmin, ymin, xmax, ymax = viewport_bounds
    # Inverse geotransform: pixel = (proj - origin) / pixel_size
    # gt[2] and gt[4] are typically 0 for north-up rasters
    col_min = (xmin - gt[0]) / gt[1]
    col_max = (xmax - gt[0]) / gt[1]
    if gt[5] < 0:
        row_min = (ymax - gt[3]) / gt[5]  # ymax → smaller row
        row_max = (ymin - gt[3]) / gt[5]
    else:
        row_min = (ymin - gt[3]) / gt[5]
        row_max = (ymax - gt[3]) / gt[5]
    # Ensure min < max
    if col_min > col_max:
        col_min, col_max = col_max, col_min
    if row_min > row_max:
        row_min, row_max = row_max, row_min
    # Clamp to raster extent
    col_min = max(0, int(math.floor(col_min)))
    col_max = min(native_cols, int(math.ceil(col_max)))
    row_min = max(0, int(math.floor(row_min)))
    row_max = min(native_rows, int(math.ceil(row_max)))
    win_cols = col_max - col_min
    win_rows = row_max - row_min
    if win_cols <= 0 or win_rows <= 0:
        return None
    return (col_min, row_min, win_cols, win_rows)


def open_dem(dem_path, max_working_dim=None, viewport_bounds=None):
    """Open DEM and return (ds, band_array, nodata, geotransform, srs).

    If *viewport_bounds* is [xmin,ymin,xmax,ymax] in projected coords,
    only the intersecting region is read (at native resolution, capped
    at max_working_dim).

    If *max_working_dim* is given and the region exceeds it, the raster
    is decimated using GDAL overview bands (requires COG).

    Raises RuntimeError if the DEM is not a COG and decimation is needed.
    Small DEMs that don't need decimation are read directly regardless of format.
    """
    ds = gdal.Open(dem_path, GA_ReadOnly)
    if ds is None:
        raise RuntimeError("Could not open DEM: " + dem_path)
    band = ds.GetRasterBand(1)
    nodata = band.GetNoDataValue()
    gt = list(ds.GetGeoTransform())
    srs = osr.SpatialReference()
    if int(osgeoversion[0]) >= 3:
        srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    srs.ImportFromWkt(ds.GetProjection())

    native_cols = ds.RasterXSize
    native_rows = ds.RasterYSize

    # Determine pixel window from viewport bounds
    win = None
    if viewport_bounds is not None:
        win = _proj_bounds_to_pixel_window(gt, native_cols, native_rows,
                                           viewport_bounds)

    if win is not None:
        xoff, yoff, win_cols, win_rows = win
        max_win = max(win_rows, win_cols)
        # Adjust geotransform origin to window top-left
        gt[0] = gt[0] + xoff * gt[1] + yoff * gt[2]
        gt[3] = gt[3] + xoff * gt[4] + yoff * gt[5]

        if max_working_dim is not None and max_win > max_working_dim:
            if not _is_cog(ds):
                raise RuntimeError(
                    "DEM is not a Cloud Optimized GeoTIFF (COG)."
                )
            scale = max_working_dim / max_win
            buf_cols = max(1, int(round(win_cols * scale)))
            buf_rows = max(1, int(round(win_rows * scale)))
            arr = band.ReadAsArray(xoff=xoff, yoff=yoff,
                                   win_xsize=win_cols, win_ysize=win_rows,
                                   buf_xsize=buf_cols, buf_ysize=buf_rows)
            gt[1] = gt[1] * win_cols / buf_cols
            gt[5] = gt[5] * win_rows / buf_rows
        else:
            arr = band.ReadAsArray(xoff=xoff, yoff=yoff,
                                   win_xsize=win_cols, win_ysize=win_rows)
        gt = tuple(gt)
    else:
        max_native = max(native_rows, native_cols)
        if max_working_dim is not None and max_native > max_working_dim:
            if not _is_cog(ds):
                raise RuntimeError(
                    "DEM is not a Cloud Optimized GeoTIFF (COG)."
                )
            arr = _read_via_overview(band, native_cols, native_rows,
                                     max_working_dim)
            if arr is not None:
                buf_rows, buf_cols = arr.shape
            else:
                scale = max_working_dim / max_native
                buf_cols = max(1, int(round(native_cols * scale)))
                buf_rows = max(1, int(round(native_rows * scale)))
                arr = band.ReadAsArray(buf_xsize=buf_cols, buf_ysize=buf_rows)
            gt[1] = gt[1] * native_cols / buf_cols
            gt[5] = gt[5] * native_rows / buf_rows
            gt = tuple(gt)
        else:
            arr = band.ReadAsArray()
            gt = tuple(gt)

    return arr, nodata, gt, srs


def open_dem_composite(dem_path, max_working_dim, viewport_bounds,
                       shadow_reach_m):
    """Read the padded (viewport + shadow reach) DEM at a single resolution.

    The composite is the *padded* region read at a resolution that keeps
    the viewport portion at roughly max_working_dim pixels on its longest
    side.  This avoids the OOM problem of building a huge array at viewport
    pixel scale — the entire composite (including border) is one
    moderately-sized array.

    Returns (dem, nodata, gt, srs, vp_offset_row, vp_offset_col,
             vp_rows, vp_cols, vp_bounds).  *gt* covers the full composite.
    vp_offset_row/col locate the viewport sub-window so the output grid
    can be restricted to the viewport portion.  vp_bounds are the projected
    bounds of that sub-window, which is smaller than the viewport where the
    DEM ends inside it.
    """
    xmin, ymin, xmax, ymax = viewport_bounds
    pad_bounds = [
        xmin - shadow_reach_m,
        ymin - shadow_reach_m,
        xmax + shadow_reach_m,
        ymax + shadow_reach_m,
    ]

    # Choose a working dim that keeps the composite manageable.
    # The viewport extent / padded extent ratio tells us how much of
    # the composite is viewport vs border.  We scale up working dim
    # so that the viewport portion still gets ~max_working_dim pixels.
    vp_extent = max(abs(xmax - xmin), abs(ymax - ymin))
    pad_extent = max(abs(pad_bounds[2] - pad_bounds[0]),
                     abs(pad_bounds[3] - pad_bounds[1]))
    if vp_extent > 0 and pad_extent > 0:
        ratio = pad_extent / vp_extent
        # Scale up so viewport portion ≈ max_working_dim, but cap total
        composite_working_dim = min(int(max_working_dim * ratio),
                                    max_working_dim * 4)
        composite_working_dim = max(composite_working_dim, max_working_dim)
    else:
        composite_working_dim = max_working_dim

    # Read the padded extent as one DEM
    dem, nodata, gt, srs = open_dem(
        dem_path, max_working_dim=composite_working_dim,
        viewport_bounds=pad_bounds)
    dem_rows, dem_cols = dem.shape

    # The composite starts at the DEM's edge where the padding passes it, so
    # locate the viewport from the composite's own origin.
    win = _proj_bounds_to_pixel_window(gt, dem_cols, dem_rows, viewport_bounds)
    if win is None:
        win = (0, 0, dem_cols, dem_rows)
    vp_off_col, vp_off_row, vp_cols, vp_rows = win

    x0 = gt[0] + vp_off_col * gt[1]
    y0 = gt[3] + vp_off_row * gt[5]
    x1 = x0 + vp_cols * gt[1]
    y1 = y0 + vp_rows * gt[5]
    vp_bounds = [min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)]

    return (dem, nodata, gt, srs,
            vp_off_row, vp_off_col, vp_rows, vp_cols, vp_bounds)


def _read_via_overview(band, native_cols, native_rows, max_working_dim):
    """Read from the best GDAL overview band near max_working_dim.

    Returns the decimated numpy array, or None if no suitable overview exists.
    """
    n_overviews = band.GetOverviewCount()
    if n_overviews == 0:
        return None

    best_ovr = None
    best_dim = None

    for i in range(n_overviews):
        ovr = band.GetOverview(i)
        ovr_max = max(ovr.XSize, ovr.YSize)
        if best_ovr is None:
            best_ovr, best_dim = ovr, ovr_max
        elif ovr_max >= max_working_dim:
            if best_dim < max_working_dim or ovr_max < best_dim:
                best_ovr, best_dim = ovr, ovr_max
        elif ovr_max > best_dim:
            best_ovr, best_dim = ovr, ovr_max

    if best_ovr is None:
        return None

    ovr_cols, ovr_rows = best_ovr.XSize, best_ovr.YSize
    ovr_max = max(ovr_rows, ovr_cols)
    if ovr_max > max_working_dim * 1.5:
        scale = max_working_dim / ovr_max
        buf_cols = max(1, int(round(ovr_cols * scale)))
        buf_rows = max(1, int(round(ovr_rows * scale)))
        return best_ovr.ReadAsArray(buf_xsize=buf_cols, buf_ysize=buf_rows)
    else:
        return best_ovr.ReadAsArray()


def pixel_to_geo(gt, srs, px, py):
    """Convert pixel (col, row) to geographic (lng, lat) degrees."""
    proj_x = gt[0] + px * gt[1] + py * gt[2]
    proj_y = gt[3] + px * gt[4] + py * gt[5]

    if srs.IsProjected():
        srs_geo = srs.CloneGeogCS()
        ct = osr.CoordinateTransformation(srs, srs_geo)
        lng, lat, _ = ct.TransformPoint(proj_x, proj_y)
    else:
        lng, lat = proj_x, proj_y
    return lng, lat


def get_pixel_scale(gt, srs):
    """Return approximate meters per pixel (north-south for a geographic CRS)."""
    pw = abs(gt[1])
    ph = abs(gt[5])
    if srs.IsProjected():
        linear_unit = srs.GetLinearUnits()
        return ((pw + ph) / 2.0) * linear_unit
    else:
        return ((pw + ph) / 2.0) * math.radians(srs.GetSemiMajor())


# ---------------------------------------------------------------------------
# Vectorized helpers (numpy)
# ---------------------------------------------------------------------------

COARSE_AZEL_STEP = 50  # compute Sun az/el every N output cells


def _vectorized_is_nodata(values, nodata):
    """Check which DEM values are nodata (vectorized)."""
    mask = np.zeros(values.shape, dtype=bool)
    if nodata is not None:
        nd = float(nodata)
        dec = 10.0 if abs(nd) > 1e9 else 1.0
        abs_vals = np.abs(values)
        mask |= (abs_vals >= abs(nd / dec)) & (abs_vals <= abs(nd * dec))
    mask |= (values > 35000) | (values < -35000)
    mask |= (values == 1010101)
    return mask


def _pixels_to_geo_batch(gt, srs, px_arr, py_arr):
    """Convert 2D arrays of pixel (col, row) to geographic (lng, lat)."""
    proj_x = gt[0] + px_arr * gt[1] + py_arr * gt[2]
    proj_y = gt[3] + px_arr * gt[4] + py_arr * gt[5]
    if srs.IsProjected():
        srs_geo = srs.CloneGeogCS()
        ct = osr.CoordinateTransformation(srs, srs_geo)
        shape = proj_x.shape
        pts = list(zip(proj_x.ravel().tolist(),
                       proj_y.ravel().tolist(),
                       [0.0] * int(proj_x.size)))
        out = np.array(ct.TransformPoints(pts))
        return out[:, 0].reshape(shape), out[:, 1].reshape(shape)
    return proj_x.copy(), proj_y.copy()


def _sun_azel_batch(lat_arr, lng_arr, sun_vec_km, radii_km, flattening):
    """Vectorized Sun az/el for 2D arrays of lat/lng (degrees)."""
    rpd = math.pi / 180.0
    a, c = float(radii_km[0]), float(radii_km[2])
    e2 = 1.0 - (c / a) ** 2

    lat_r = lat_arr * rpd
    lng_r = lng_arr * rpd
    cos_lat = np.cos(lat_r)
    sin_lat = np.sin(lat_r)
    cos_lng = np.cos(lng_r)
    sin_lng = np.sin(lng_r)

    # Cell position on ellipsoid (km) — vectorized georec
    N = a / np.sqrt(1.0 - e2 * sin_lat ** 2)
    cx = N * cos_lat * cos_lng
    cy = N * cos_lat * sin_lng
    cz = N * (1.0 - e2) * sin_lat

    # Direction from cell to Sun
    tx = sun_vec_km[0] - cx
    ty = sun_vec_km[1] - cy
    tz = sun_vec_km[2] - cz
    t_len = np.maximum(np.sqrt(tx ** 2 + ty ** 2 + tz ** 2), 1e-12)
    tx /= t_len; ty /= t_len; tz /= t_len

    # Surface normal (ellipsoid gradient)
    a2, c2 = a ** 2, c ** 2
    nx = cx / a2; ny = cy / a2; nz = cz / c2
    n_len = np.maximum(np.sqrt(nx ** 2 + ny ** 2 + nz ** 2), 1e-12)
    nx /= n_len; ny /= n_len; nz /= n_len

    # Elevation = arcsin(dot(to_sun, normal))
    sin_el = np.clip(tx * nx + ty * ny + tz * nz, -1.0, 1.0)
    el = np.degrees(np.arcsin(sin_el))

    # North direction in body-fixed — d(georec)/d(lat)
    nnx = -a * sin_lat * cos_lng
    nny = -a * sin_lat * sin_lng
    nnz = c * cos_lat
    # Project onto tangent plane
    dot = nnx * nx + nny * ny + nnz * nz
    nnx -= dot * nx; nny -= dot * ny; nnz -= dot * nz
    nn_len = np.sqrt(nnx ** 2 + nny ** 2 + nnz ** 2)
    safe = nn_len > 1e-12
    nn_len = np.maximum(nn_len, 1e-12)
    nnx /= nn_len; nny /= nn_len; nnz /= nn_len

    # East = north × normal  (right-hand rule: N×Up = E, CW azimuth)
    ex = nny * nz - nnz * ny
    ey = nnz * nx - nnx * nz
    ez = nnx * ny - nny * nx
    e_len = np.maximum(np.sqrt(ex ** 2 + ey ** 2 + ez ** 2), 1e-12)
    ex /= e_len; ey /= e_len; ez /= e_len

    # Azimuth = atan2(dot(to_sun, east), dot(to_sun, north))
    sun_n = tx * nnx + ty * nny + tz * nnz
    sun_e = tx * ex + ty * ey + tz * ez
    az = np.degrees(np.arctan2(sun_e, sun_n))
    az = np.where(az < 0, az + 360.0, az)
    az = np.where(safe, az, 0.0)

    return az, el


def _bilinear_interp_2d(coarse_data, coarse_rows, coarse_cols,
                         out_rows, out_cols):
    """Pure-numpy 2D bilinear interpolation on a non-uniform coarse grid."""
    weights = _bilinear_weights(coarse_rows, coarse_cols, out_rows, out_cols)
    return _bilinear_apply(coarse_data, weights)


def _bilinear_weights(coarse_rows, coarse_cols, out_rows, out_cols):
    """Pre-compute interpolation indices and weights (frame-invariant)."""
    fy = np.arange(out_rows, dtype=np.float64)
    fx = np.arange(out_cols, dtype=np.float64)
    cr = coarse_rows.astype(np.float64)
    cc = coarse_cols.astype(np.float64)

    iy = np.clip(np.searchsorted(cr, fy, side='right') - 1, 0, len(cr) - 2)
    ix = np.clip(np.searchsorted(cc, fx, side='right') - 1, 0, len(cc) - 2)

    y0 = cr[iy]; y1 = cr[iy + 1]
    x0 = cc[ix]; x1 = cc[ix + 1]
    ty = np.where(y1 != y0, (fy - y0) / (y1 - y0), 0.0)
    tx = np.where(x1 != x0, (fx - x0) / (x1 - x0), 0.0)

    TY, TX = np.meshgrid(ty, tx, indexing='ij')
    IY, IX = np.meshgrid(iy, ix, indexing='ij')

    return {
        'IY': IY, 'IX': IX,
        'w00': (1 - TY) * (1 - TX),
        'w10': TY * (1 - TX),
        'w01': (1 - TY) * TX,
        'w11': TY * TX,
    }


def _bilinear_apply(coarse_data, weights):
    """Apply pre-computed bilinear weights to coarse data."""
    IY = weights['IY']; IX = weights['IX']
    return (coarse_data[IY, IX] * weights['w00'] +
            coarse_data[IY + 1, IX] * weights['w10'] +
            coarse_data[IY, IX + 1] * weights['w01'] +
            coarse_data[IY + 1, IX + 1] * weights['w11'])


# ---------------------------------------------------------------------------
# Numba JIT march kernel
# ---------------------------------------------------------------------------

@numba.njit(cache=True)
def _peak_el_beyond(dist_m, rel_h, planet_radius):
    """Highest elevation angle (deg) of terrain *rel_h* above the cell at any
    distance >= *dist_m*, after curvature drop: max of (rel_h - d²/2R) / d."""
    d = dist_m
    if rel_h < 0.0:
        d = max(dist_m, math.sqrt(-2.0 * planet_radius * rel_h))
    return math.degrees(math.atan2(rel_h - d * d / (2.0 * planet_radius), d))


@numba.njit(cache=True, nogil=True)
def _numba_march_kernel(result_flat, dem, px_flat, py_flat, dx_flat, dy_flat,
                        heights_flat, el_flat, nodata_flat,
                        dem_rows, dem_cols, step_m_flat,
                        planet_radius, march_step, max_march,
                        nd_lo, nd_hi, has_nd,
                        min_distance_m, max_distance_m,
                        dem_min_h, dem_max_h, more_terrain, max_step_mult):
    """
    Numba-JIT compiled per-cell ray-march kernel.
    Includes adaptive stepping, elevation-based early cutoff,
    and configurable min/max distance limits.

    *step_m_flat* is the ground distance (meters) each ray covers per pixel.

    *dem_min_h* / *dem_max_h* are the lowest / highest valid DEM heights.
    They bound which cells can see a source below their local horizontal.

    With *more_terrain*, cells this DEM neither blocks nor clears are marked
    UNRESOLVED for a following DEM to decide.

    *max_step_mult* caps the adaptive step, in march steps.
    """
    DEG2RAD = 0.017453292519943295
    RAD2DEG = 57.29577951308232
    MAX_TERRAIN_H = 10000.0  # conservative max terrain relief (meters)
    n = result_flat.shape[0]

    for i in range(n):
        if nodata_flat[i]:
            result_flat[i] = 9
            continue

        cell_el = el_flat[i]
        cell_h = heights_flat[i]

        # A source below the local horizontal is still visible from a cell
        # raised above the terrain toward it (horizon dip).  The ray dips at
        # most R*tan²(dip)/2 below the cell before curvature lifts it clear,
        # so cells whose dip exceeds sqrt(2*(cell_h - dem_min_h)/R) are
        # always shadowed and need no march.
        if cell_el <= 0.0:
            rise = cell_h - dem_min_h
            if planet_radius <= 0.0 or rise <= 0.0:
                result_flat[i] = 0
                continue
            tan_dip = math.tan(-cell_el * DEG2RAD)
            if tan_dip * tan_dip * planet_radius >= 2.0 * rise:
                result_flat[i] = 0
                continue
        cpx = px_flat[i]
        cpy = py_flat[i]
        cdx = dx_flat[i]
        cdy = dy_flat[i]
        step_m = step_m_flat[i]

        # Convert distance limits from meters to pixels
        min_march_px = min_distance_m / step_m if min_distance_m > 0.0 else 0.0
        max_march_px = max_distance_m / step_m if max_distance_m > 0.0 else max_march

        # Early cutoff: shadow cannot extend beyond MAX_TERRAIN_H / tan(el)
        el_rad = cell_el * DEG2RAD
        tan_el = math.tan(el_rad)
        if tan_el > 0.001:
            cutoff = min(max_march_px, MAX_TERRAIN_H / (tan_el * step_m) + 10.0)
        else:
            cutoff = max_march_px

        # Curvature-based early termination: beyond a certain distance,
        # curvature drop exceeds possible terrain height advantage
        if planet_radius > 0.0 and tan_el > 0.001:
            # At distance d, curvature drops terrain by d²/(2R).
            # If curvature_drop > MAX_TERRAIN_H, no terrain can occlude.
            max_curv_dist = math.sqrt(2.0 * planet_radius * MAX_TERRAIN_H)
            curv_cutoff = max_curv_dist / step_m
            if curv_cutoff < cutoff:
                cutoff = curv_cutoff

        max_el_angle = -90.0
        if min_march_px > 0.0:
            r = max(march_step, min_march_px)
        elif cell_el <= 0.0:
            # Any higher neighbour blocks a below-horizontal source.
            r = 1.0
        else:
            r = march_step
        last_r = r
        edge_fine = False
        blocked = False
        cleared = False

        while r < cutoff:
            sx = cpx + cdx * r
            sy = cpy + cdy * r
            ix = int(sx + 0.5) if sx >= 0 else int(sx - 0.5)
            iy = int(sy + 0.5) if sy >= 0 else int(sy - 0.5)

            if ix < 0 or ix >= dem_cols or iy < 0 or iy >= dem_rows:
                # Below-horizontal rays step back to 1 px so terrain the
                # last stride skipped before the edge is still sampled.
                if cell_el <= 0.0 and r > last_r + 1.0:
                    r = last_r + 1.0
                    edge_fine = True
                    continue
                break
            last_r = r

            sample = float(dem[iy, ix])

            abs_s = abs(sample)
            if has_nd and abs_s >= nd_lo and abs_s <= nd_hi:
                r += march_step
                continue
            if abs_s > 35000.0 or sample == 1010101.0:
                r += march_step
                continue

            # Bilinear-interpolate terrain height when the 4 surrounding
            # samples are all valid; fall back to nearest otherwise.
            terrain_h = sample
            x0 = int(math.floor(sx))
            y0 = int(math.floor(sy))
            if x0 >= 0 and y0 >= 0 and x0 + 1 < dem_cols and y0 + 1 < dem_rows:
                v00 = float(dem[y0, x0])
                v01 = float(dem[y0, x0 + 1])
                v10 = float(dem[y0 + 1, x0])
                v11 = float(dem[y0 + 1, x0 + 1])
                ok = True
                if has_nd:
                    if ((abs(v00) >= nd_lo and abs(v00) <= nd_hi) or
                            (abs(v01) >= nd_lo and abs(v01) <= nd_hi) or
                            (abs(v10) >= nd_lo and abs(v10) <= nd_hi) or
                            (abs(v11) >= nd_lo and abs(v11) <= nd_hi)):
                        ok = False
                if ok and (abs(v00) > 35000.0 or abs(v01) > 35000.0 or
                           abs(v10) > 35000.0 or abs(v11) > 35000.0):
                    ok = False
                if ok and (v00 == 1010101.0 or v01 == 1010101.0 or
                           v10 == 1010101.0 or v11 == 1010101.0):
                    ok = False
                if ok:
                    wx = sx - x0
                    wy = sy - y0
                    top = v00 * (1.0 - wx) + v01 * wx
                    bot = v10 * (1.0 - wx) + v11 * wx
                    terrain_h = top * (1.0 - wy) + bot * wy

            dist_m = r * step_m
            if planet_radius > 0.0:
                terrain_h -= (dist_m * dist_m) / (2.0 * planet_radius)

            dh = terrain_h - cell_h
            el_angle = math.atan2(dh, dist_m) * RAD2DEG

            if el_angle > max_el_angle:
                max_el_angle = el_angle

            if max_el_angle >= cell_el:
                blocked = True
                break

            # Early termination: if no terrain beyond this distance
            # could possibly reach the source elevation, cell is lit.
            # Best-case angle from distance r: atan2(MAX_H - curv_drop, dist)
            # Below-horizontal rays use the exact DEM maximum instead.
            if cell_el <= 0.0:
                if _peak_el_beyond(dist_m, dem_max_h - cell_h,
                                   planet_radius) < cell_el:
                    cleared = True
                    break
            else:
                if planet_radius > 0.0:
                    curv_drop = (dist_m * dist_m) / (2.0 * planet_radius)
                    best_h = MAX_TERRAIN_H - curv_drop
                else:
                    best_h = MAX_TERRAIN_H
                if best_h > 0.0:
                    best_angle = math.atan2(best_h - cell_h, dist_m) * RAD2DEG
                    if best_angle < cell_el:
                        cleared = True
                        break

            # Progressive step: combine distance-based log scaling with
            # margin-based acceleration.  Near the observer every pixel
            # matters; far away, terrain must be very tall to matter.
            # log2(r+1) grows from 1 at r=1 to ~11 at r=1000 to ~15 at r=25000
            log_step = march_step * max(1.0, math.log2(r + 1.0))
            margin = cell_el - max_el_angle
            if margin > 5.0:
                cur_step = log_step * 3.0
            elif margin > 2.0:
                cur_step = log_step * 1.5
            else:
                cur_step = log_step

            max_step = march_step * max_step_mult
            if cur_step > max_step:
                cur_step = max_step

            r += 1.0 if edge_fine else cur_step

        if more_terrain and not blocked and not cleared:
            result_flat[i] = UNRESOLVED
            continue

        # A below-horizontal ray that leaves the DEM unresolved is lit only
        # if terrain as high as dem_max_h past the edge could not block it;
        # otherwise every cell near a sun-facing viewport edge would light up.
        if not blocked and not cleared and cell_el <= 0.0:
            if _peak_el_beyond(max(r, 1.0) * step_m,
                               dem_max_h - cell_h, planet_radius) >= cell_el:
                blocked = True

        if blocked:
            result_flat[i] = 0
        elif cell_el > max_el_angle:
            result_flat[i] = 1
        else:
            result_flat[i] = 0


# Warm up Numba JIT so the compilation happens at module load, not during
# the first real sightmap call.  Uses a tiny 2×2 dummy array.
_warmup_dem = np.zeros((2, 2), dtype=np.float64)
_warmup_res = np.zeros(1, dtype=np.int8)
_numba_march_kernel(
    _warmup_res, _warmup_dem,
    np.array([0.0]), np.array([0.0]),
    np.array([1.0]), np.array([0.0]),
    np.array([0.0]), np.array([10.0]),
    np.array([False]),
    2, 2, np.array([100.0]), 1737400.0, 1.0, 3.0,
    0.0, 0.0, False,
    0.0, 0.0,
    0.0, 0.0, False, MAX_STEP_MULT,
)
del _warmup_dem, _warmup_res


# ---------------------------------------------------------------------------
# Core sightmap algorithm (numpy pre-compute + Numba march)
# ---------------------------------------------------------------------------

def _precompute_grid_arrays(dem, nodata, gt, srs, pixel_scale, dem_rows,
                            dem_cols, step, out_rows, out_cols, obs_height,
                            output_offset_row=0, output_offset_col=0):
    """Pre-compute shared arrays that don't depend on the timestamp.

    When *output_offset_row/col* are non-zero the output grid is a
    sub-window of the full DEM (e.g. viewport inside a composite DEM).
    """
    oy_arr = np.arange(out_rows)
    ox_arr = np.arange(out_cols)
    oy_grid, ox_grid = np.meshgrid(oy_arr, ox_arr, indexing='ij')
    py_grid = np.minimum(oy_grid * step + output_offset_row, dem_rows - 1).astype(np.float64)
    px_grid = np.minimum(ox_grid * step + output_offset_col, dem_cols - 1).astype(np.float64)

    cell_vals = dem[py_grid.astype(int), px_grid.astype(int)].astype(np.float64)
    nodata_mask = _vectorized_is_nodata(cell_vals, nodata)
    cell_heights = cell_vals + obs_height

    if nodata is not None:
        nd = float(nodata)
        dec = 10.0 if abs(nd) > 1e9 else 1.0
        nd_lo = abs(nd / dec)
        nd_hi = abs(nd * dec)
        has_nd = True
    else:
        nd_lo, nd_hi, has_nd = 0.0, 0.0, False

    return (px_grid, py_grid, cell_heights, nodata_mask, nd_lo, nd_hi, has_nd)


def _dem_height_range(dem, nd_lo, nd_hi, has_nd):
    """Min/max of the DEM samples the march kernel treats as valid."""
    abs_dem = np.abs(dem)
    valid = (abs_dem <= 35000.0) & (dem != 1010101.0)
    if has_nd:
        valid &= ~((abs_dem >= nd_lo) & (abs_dem <= nd_hi))
    if not valid.any():
        return 0.0, 0.0
    vals = dem[valid]
    return float(vals.min()), float(vals.max())


def _cos_lat(lat, gt):
    """cos(latitude), kept at least half a pixel away from the poles."""
    return np.maximum(np.cos(np.radians(lat)),
                      math.sin(math.radians(abs(gt[5]) / 2.0)))


def _compute_directions(gt, srs, cell_az, px_grid, py_grid):
    """Compute per-cell ray direction in pixel space.

    For azimuthal projected CRS (e.g. polar stereographic), geographic north
    at each cell is rotated from grid north by the grid convergence angle.
    For cylindrical projections (Equidistant Cylindrical, Mercator, etc.),
    grid north equals geographic north so convergence is 0.
    """
    is_proj = bool(srs.IsProjected())
    if is_proj:
        # Determine if the projection is azimuthal (stereo/gnomonic/etc.)
        # vs cylindrical where grid convergence = 0
        proj_name = (srs.GetAttrValue('PROJECTION', 0) or '').lower()
        is_azimuthal = ('stereo' in proj_name or 'azimuthal' in proj_name
                        or 'gnomonic' in proj_name)
        if is_azimuthal:
            # Projected (x, y) from the geotransform — pure numpy, no GDAL
            proj_x = gt[0] + px_grid * gt[1] + py_grid * gt[2]
            proj_y = gt[3] + px_grid * gt[4] + py_grid * gt[5]
            # Grid convergence = atan2(x - FE, sign*(y - FN))
            # For south-pole stereo: north is away from pole (+y), sign = +1
            # For north-pole stereo: north is toward -y, sign = -1
            fe = srs.GetProjParm('false_easting', 0.0)
            fn = srs.GetProjParm('false_northing', 0.0)
            lat_origin = srs.GetProjParm('latitude_of_origin', 0.0)
            north_sign = -1.0 if lat_origin > 0 else 1.0
            convergence = np.degrees(np.arctan2(proj_x - fe,
                                                north_sign * (proj_y - fn)))
            grid_az = cell_az + convergence
        else:
            # Cylindrical/conic projections: grid north = geographic north
            grid_az = cell_az
        az_rad = np.radians(grid_az)
        dx = np.sin(az_rad)
        dy = -np.cos(az_rad) if gt[5] < 0 else np.cos(az_rad)
    else:
        # Geographic CRS: geotransform gives lng/lat directly
        lat_all = gt[3] + px_grid * gt[4] + py_grid * gt[5]
        cos_lat = _cos_lat(lat_all, gt)
        az_rad = np.radians(cell_az)
        dx_geo = np.sin(az_rad) / (cos_lat * abs(gt[1]))
        dy_geo = np.cos(az_rad) / abs(gt[5])
        if gt[5] < 0:
            dy_geo = -dy_geo
        mag = np.maximum(np.sqrt(dx_geo ** 2 + dy_geo ** 2), 1e-12)
        dx = dx_geo / mag
        dy = dy_geo / mag
    return dx, dy


def _compute_step_m(gt, srs, pixel_scale, dx, dy, px_grid, py_grid):
    """Ground distance (meters) of a 1-pixel step along each cell's ray.

    In a geographic CRS a degree of longitude shrinks with latitude, so the
    distance depends on the ray's direction.
    """
    if srs.IsProjected():
        return np.full(dx.shape, pixel_scale)
    lat = gt[3] + px_grid * gt[4] + py_grid * gt[5]
    cos_lat = _cos_lat(lat, gt)
    return math.radians(srs.GetSemiMajor()) * np.sqrt(
        (dx * gt[1] * cos_lat) ** 2 + (dy * gt[5]) ** 2)


def _compute_sun_grid(sun_vec_km, obs_az, obs_el, radii_km, flattening,
                      gt, srs, step, out_rows, out_cols, dem_rows, dem_cols,
                      output_offset_row=0, output_offset_col=0):
    """Compute per-cell source az/el via coarse subgrid interpolation."""
    if sun_vec_km is not None:
        cs = COARSE_AZEL_STEP
        c_rows = np.arange(0, out_rows, cs)
        c_cols = np.arange(0, out_cols, cs)
        if c_rows[-1] != out_rows - 1:
            c_rows = np.append(c_rows, out_rows - 1)
        if c_cols[-1] != out_cols - 1:
            c_cols = np.append(c_cols, out_cols - 1)

        cr_g, cc_g = np.meshgrid(c_rows, c_cols, indexing='ij')
        c_py = np.minimum(cr_g * step + output_offset_row, dem_rows - 1).astype(np.float64)
        c_px = np.minimum(cc_g * step + output_offset_col, dem_cols - 1).astype(np.float64)
        c_lng, c_lat = _pixels_to_geo_batch(gt, srs, c_px, c_py)
        c_az, c_el = _sun_azel_batch(c_lat, c_lng, sun_vec_km, radii_km,
                                      flattening)
        # Interpolate az in sin/cos space to avoid 360°/0° wrap artifacts
        c_az_rad = np.radians(c_az)
        interp_sin = _bilinear_interp_2d(np.sin(c_az_rad), c_rows, c_cols,
                                         out_rows, out_cols)
        interp_cos = _bilinear_interp_2d(np.cos(c_az_rad), c_rows, c_cols,
                                         out_rows, out_cols)
        cell_az = np.degrees(np.arctan2(interp_sin, interp_cos))
        cell_az = np.where(cell_az < 0, cell_az + 360.0, cell_az)
        cell_el = _bilinear_interp_2d(c_el, c_rows, c_cols, out_rows, out_cols)
    else:
        cell_az = np.full((out_rows, out_cols), obs_az)
        cell_el = np.full((out_rows, out_cols), obs_el)
    return cell_az, cell_el


# ---------------------------------------------------------------------------
# Batch-optimized: pre-compute frame-invariant data once
# ---------------------------------------------------------------------------

def _precompute_batch_grid_context(gt, srs, step, out_rows, out_cols,
                                   dem_rows, dem_cols, radii_km, flattening,
                                   px_grid, py_grid,
                                   output_offset_row=0, output_offset_col=0):
    """Pre-compute everything that doesn't change between frames.

    Returns a context dict with cached coarse-grid lat/lng, bilinear
    interpolation weights, and direction-computation invariants.
    """
    ctx = {}

    # --- Coarse subgrid for az/el interpolation ---
    cs = COARSE_AZEL_STEP
    c_rows = np.arange(0, out_rows, cs)
    c_cols = np.arange(0, out_cols, cs)
    if c_rows[-1] != out_rows - 1:
        c_rows = np.append(c_rows, out_rows - 1)
    if c_cols[-1] != out_cols - 1:
        c_cols = np.append(c_cols, out_cols - 1)

    cr_g, cc_g = np.meshgrid(c_rows, c_cols, indexing='ij')
    c_py = np.minimum(cr_g * step + output_offset_row, dem_rows - 1).astype(np.float64)
    c_px = np.minimum(cc_g * step + output_offset_col, dem_cols - 1).astype(np.float64)

    # Coordinate transform — done ONCE instead of per-frame
    c_lng, c_lat = _pixels_to_geo_batch(gt, srs, c_px, c_py)

    ctx['c_rows'] = c_rows
    ctx['c_cols'] = c_cols
    ctx['c_lat'] = c_lat
    ctx['c_lng'] = c_lng
    ctx['radii_km'] = radii_km
    ctx['flattening'] = flattening

    # Pre-compute bilinear interpolation weights (same for sin, cos, el)
    ctx['bweights'] = _bilinear_weights(c_rows, c_cols, out_rows, out_cols)

    # --- Pre-compute _sun_azel_batch invariants (ellipsoid geometry) ---
    rpd = math.pi / 180.0
    a, c = float(radii_km[0]), float(radii_km[2])
    e2 = 1.0 - (c / a) ** 2

    lat_r = c_lat * rpd
    lng_r = c_lng * rpd
    cos_lat = np.cos(lat_r)
    sin_lat = np.sin(lat_r)
    cos_lng = np.cos(lng_r)
    sin_lng = np.sin(lng_r)

    N = a / np.sqrt(1.0 - e2 * sin_lat ** 2)
    cx_pos = N * cos_lat * cos_lng
    cy_pos = N * cos_lat * sin_lng
    cz_pos = N * (1.0 - e2) * sin_lat

    a2, c2 = a ** 2, c ** 2
    nx = cx_pos / a2; ny = cy_pos / a2; nz = cz_pos / c2
    n_len = np.maximum(np.sqrt(nx ** 2 + ny ** 2 + nz ** 2), 1e-12)
    nx /= n_len; ny /= n_len; nz /= n_len

    nnx = -a * sin_lat * cos_lng
    nny = -a * sin_lat * sin_lng
    nnz = c * cos_lat
    dot = nnx * nx + nny * ny + nnz * nz
    nnx -= dot * nx; nny -= dot * ny; nnz -= dot * nz
    nn_len = np.sqrt(nnx ** 2 + nny ** 2 + nnz ** 2)
    safe = nn_len > 1e-12
    nn_len = np.maximum(nn_len, 1e-12)
    nnx /= nn_len; nny /= nn_len; nnz /= nn_len

    ex = nny * nz - nnz * ny
    ey = nnz * nx - nnx * nz
    ez = nnx * ny - nny * nx
    e_len = np.maximum(np.sqrt(ex ** 2 + ey ** 2 + ez ** 2), 1e-12)
    ex /= e_len; ey /= e_len; ez /= e_len

    ctx['cell_pos'] = (cx_pos, cy_pos, cz_pos)
    ctx['normal'] = (nx, ny, nz)
    ctx['north'] = (nnx, nny, nnz, safe)
    ctx['east'] = (ex, ey, ez)

    # --- Pre-compute direction invariants ---
    is_proj = bool(srs.IsProjected())
    ctx['is_proj'] = is_proj
    ctx['gt'] = gt
    if is_proj:
        proj_name = (srs.GetAttrValue('PROJECTION', 0) or '').lower()
        is_azimuthal = ('stereo' in proj_name or 'azimuthal' in proj_name
                        or 'gnomonic' in proj_name)
        ctx['is_azimuthal'] = is_azimuthal
        if is_azimuthal:
            proj_x = gt[0] + px_grid * gt[1] + py_grid * gt[2]
            proj_y = gt[3] + px_grid * gt[4] + py_grid * gt[5]
            fe = srs.GetProjParm('false_easting', 0.0)
            fn = srs.GetProjParm('false_northing', 0.0)
            lat_origin = srs.GetProjParm('latitude_of_origin', 0.0)
            north_sign = -1.0 if lat_origin > 0 else 1.0
            conv_rad = np.arctan2(proj_x - fe,
                                  north_sign * (proj_y - fn))
            ctx['sin_conv'] = np.sin(conv_rad)
            ctx['cos_conv'] = np.cos(conv_rad)
    else:
        lat_all = gt[3] + px_grid * gt[4] + py_grid * gt[5]
        ctx['cos_lat_full'] = _cos_lat(lat_all, gt)

    return ctx


def _fast_source_grid(source_vec_km, obs_az, obs_el, ctx):
    """Compute per-cell direction + elevation using cached context.

    Optimized to avoid arctan2/radians/sin/cos on the full output grid.
    Instead uses angle addition formula: sin(az+conv) = sin(az)*cos(conv) + cos(az)*sin(conv)
    to go directly from interpolated sin/cos to direction vectors.
    """
    bw = ctx['bweights']
    gt = ctx['gt']

    if source_vec_km is not None:
        # --- Fast az/el on coarse grid using pre-computed ellipsoid geometry ---
        cx_pos, cy_pos, cz_pos = ctx['cell_pos']
        nx, ny, nz = ctx['normal']
        nnx, nny, nnz, safe = ctx['north']
        ex, ey, ez = ctx['east']

        tx = source_vec_km[0] - cx_pos
        ty = source_vec_km[1] - cy_pos
        tz = source_vec_km[2] - cz_pos
        t_len = np.maximum(np.sqrt(tx ** 2 + ty ** 2 + tz ** 2), 1e-12)
        tx /= t_len; ty /= t_len; tz /= t_len

        sin_el = np.clip(tx * nx + ty * ny + tz * nz, -1.0, 1.0)
        c_el = np.degrees(np.arcsin(sin_el))

        # Coarse az as sin/cos components (skip degrees conversion)
        source_n = tx * nnx + ty * nny + tz * nnz
        source_e = tx * ex + ty * ey + tz * ez
        # Normalize to get sin(az), cos(az) on coarse grid
        coarse_mag = np.maximum(np.sqrt(source_e ** 2 + source_n ** 2), 1e-12)
        c_sin_az = np.where(safe, source_e / coarse_mag, 0.0)
        c_cos_az = np.where(safe, source_n / coarse_mag, 1.0)

        # --- Bilinear interpolation to full grid ---
        interp_sin = _bilinear_apply(c_sin_az, bw)
        interp_cos = _bilinear_apply(c_cos_az, bw)
        cell_el = _bilinear_apply(c_el, bw)

        # --- Direction vectors via angle addition (no arctan2/radians/sin/cos) ---
        if ctx['is_proj']:
            if ctx.get('is_azimuthal'):
                # sin(az + conv) = sin(az)*cos(conv) + cos(az)*sin(conv)
                # cos(az + conv) = cos(az)*cos(conv) - sin(az)*sin(conv)
                sin_conv = ctx['sin_conv']
                cos_conv = ctx['cos_conv']
                dx = interp_sin * cos_conv + interp_cos * sin_conv
                dy_raw = interp_cos * cos_conv - interp_sin * sin_conv
                dy = -dy_raw if gt[5] < 0 else dy_raw
            else:
                dx = interp_sin
                dy = -interp_cos if gt[5] < 0 else interp_cos
        else:
            cos_lat = ctx['cos_lat_full']
            dx_geo = interp_sin / (cos_lat * abs(gt[1]))
            dy_geo = interp_cos / abs(gt[5])
            if gt[5] < 0:
                dy_geo = -dy_geo
            mag = np.maximum(np.sqrt(dx_geo ** 2 + dy_geo ** 2), 1e-12)
            dx = dx_geo / mag
            dy = dy_geo / mag
    else:
        out_rows = bw['IY'].shape[0]
        out_cols = bw['IY'].shape[1]
        cell_el = np.full((out_rows, out_cols), obs_el)
        az_rad = math.radians(obs_az)
        if ctx['is_proj']:
            if ctx.get('is_azimuthal'):
                sin_conv = ctx['sin_conv']
                cos_conv = ctx['cos_conv']
                s_az = math.sin(az_rad)
                c_az = math.cos(az_rad)
                dx = s_az * cos_conv + c_az * sin_conv
                dy_raw = c_az * cos_conv - s_az * sin_conv
                dy = -dy_raw if gt[5] < 0 else dy_raw
            else:
                dx = np.full((out_rows, out_cols), math.sin(az_rad))
                dy_val = -math.cos(az_rad) if gt[5] < 0 else math.cos(az_rad)
                dy = np.full((out_rows, out_cols), dy_val)
        else:
            cos_lat = ctx['cos_lat_full']
            dx_geo = math.sin(az_rad) / (cos_lat * abs(gt[1]))
            c_val = math.cos(az_rad) / abs(gt[5])
            dy_geo = -c_val if gt[5] < 0 else c_val
            mag = np.maximum(np.sqrt(dx_geo ** 2 + dy_geo ** 2), 1e-12)
            dx = dx_geo / mag
            dy = np.full((out_rows, out_cols), dy_geo) / mag

    return cell_el, dx, dy


def _ray_march_grid(dem, nodata, gt, srs, pixel_scale, dem_rows, dem_cols,
                    step, out_rows, out_cols, obs_height, sun_vec_km,
                    obs_az, obs_el, radii_km, flattening, planet_radius,
                    output_offset_row=0, output_offset_col=0):
    """
    Compute visibility grid using Numba JIT march kernel with:
    - Coarse Sun az/el subgrid interpolation
    - Adaptive march step size
    - Elevation-based early cutoff

    When *output_offset_row/col* are non-zero, the output grid is a
    sub-window of the full DEM (e.g. viewport inside a composite).
    Rays still march through the entire DEM array.
    """
    march_step = max(2.0, float(step))
    max_march = max(dem_rows, dem_cols) * 1.5

    (px_grid, py_grid, cell_heights, nodata_mask,
     nd_lo, nd_hi, has_nd) = _precompute_grid_arrays(
        dem, nodata, gt, srs, pixel_scale, dem_rows, dem_cols,
        step, out_rows, out_cols, obs_height,
        output_offset_row=output_offset_row,
        output_offset_col=output_offset_col)

    cell_az, cell_el = _compute_sun_grid(
        sun_vec_km, obs_az, obs_el, radii_km, flattening,
        gt, srs, step, out_rows, out_cols, dem_rows, dem_cols,
        output_offset_row=output_offset_row,
        output_offset_col=output_offset_col)

    dx, dy = _compute_directions(gt, srs, cell_az, px_grid, py_grid)
    step_m = _compute_step_m(gt, srs, pixel_scale, dx, dy, px_grid, py_grid)

    dem_f64 = dem.astype(np.float64) if dem.dtype != np.float64 else dem
    dem_min_h, dem_max_h = _dem_height_range(dem_f64, nd_lo, nd_hi, has_nd)
    result_flat = np.zeros(out_rows * out_cols, dtype=np.int8)

    _numba_march_kernel(
        result_flat, dem_f64,
        px_grid.ravel().astype(np.float64),
        py_grid.ravel().astype(np.float64),
        dx.ravel().astype(np.float64),
        dy.ravel().astype(np.float64),
        cell_heights.ravel().astype(np.float64),
        cell_el.ravel().astype(np.float64),
        nodata_mask.ravel(),
        dem_rows, dem_cols, step_m.ravel(),
        planet_radius, march_step, max_march,
        nd_lo, nd_hi, has_nd,
        0.0, 0.0,
        dem_min_h, dem_max_h, False, MAX_STEP_MULT,
    )

    return result_flat.reshape(out_rows, out_cols), obs_az, obs_el


def _merged_marcher(dem_paths, viewport_bounds, geographic, shadow_reach,
                    max_output_dim, obs_height, planet_radius, radii_km,
                    flattening):
    """Prepare the merged terrain of several DEMs for ray-marching.

    Returns (march, out_rows, out_cols, info).  march(sun_vec_km, az, el)
    gives the flat result grid for one source position; info holds the bounds
    and height warnings to report.
    """
    from merged_terrain import MergedView

    view = MergedView(dem_paths, viewport_bounds, geographic, shadow_reach,
                      max(max_output_dim, 256))
    first = view.levels[0]
    gt = first.gt
    step = max(1, max(view.rows, view.cols) // max_output_dim)
    out_rows = (view.rows + step - 1) // step
    out_cols = (view.cols + step - 1) // step

    dems = [np.where(np.isfinite(level.heights), level.heights,
                     NODATA_SENTINEL).astype(np.float64)
            for level in view.levels]
    ranges = [_dem_height_range(dem, 0.0, 0.0, False) for dem in dems]
    dem_min_h = min(low for low, _ in ranges)
    dem_max_h = max(high for _, high in ranges)

    px, py, heights, nodata_mask, _, _, _ = _precompute_grid_arrays(
        dems[0], None, gt, view.srs, first.cell_m, *dems[0].shape,
        step, out_rows, out_cols, obs_height,
        output_offset_row=view.off_row, output_offset_col=view.off_col)
    heights = heights.ravel()
    nodata_mask = nodata_mask.ravel()

    # Cell centers in the grids' projection, then in each level's pixels.
    x = gt[0] + (px + 0.5) * gt[1]
    y = gt[3] + (py + 0.5) * gt[5]
    pixels = [((x.ravel() - level.gt[0]) / level.gt[1] - 0.5,
               (y.ravel() - level.gt[3]) / level.gt[5] - 0.5)
              for level in view.levels]

    # Source directions are worked out for every COARSE_AZEL_STEP-th cell.
    coarse_rows, coarse_cols = (
        np.unique(np.append(np.arange(0, n, COARSE_AZEL_STEP), n - 1))
        for n in (out_rows, out_cols))
    coarse = np.ix_(coarse_rows, coarse_cols)
    weights = _bilinear_weights(coarse_rows, coarse_cols, out_rows, out_cols)
    lng, lat = view.to_lng_lat(x[coarse], y[coarse])
    axes = view.meter_steps(lng, lat)
    all_axes = []
    pool = ThreadPoolExecutor()

    def directions(sun_vec_km, obs_az, obs_el):
        """Source elevation, and grid meters moved per meter toward it."""
        def step_toward(az, axes):
            east, north = np.sin(np.radians(az)), np.cos(np.radians(az))
            return (east * axes[0] + north * axes[2],
                    -(east * axes[1] + north * axes[3]))

        if sun_vec_km is not None:
            az, el = _sun_azel_batch(lat, lng, sun_vec_km, radii_km,
                                     flattening)
            return [_bilinear_apply(v, weights)
                    for v in (el, *step_toward(az, axes))]
        # One azimuth everywhere: near a pole its direction on the map
        # changes from cell to cell.
        if not all_axes:
            all_axes.extend(view.meter_steps(*view.to_lng_lat(x, y)))
        return (np.full(x.shape, obs_el), *step_toward(obs_az, all_axes))

    def march(sun_vec_km, obs_az, obs_el):
        cell_el, dx, dy = (
            v.ravel() for v in directions(sun_vec_km, obs_az, obs_el))
        # Grid meters per meter on the ground along each ray.
        stretch = np.hypot(dx, dy)
        dx, dy = dx / stretch, dy / stretch
        # The fastest ray leaves each level's margin that much sooner.
        speed = max(1.0, float(stretch.max()))

        result = np.where(nodata_mask, 9, UNRESOLVED).astype(np.int8)
        for i, (level, dem) in enumerate(zip(view.levels, dems)):
            cells = np.flatnonzero(result == UNRESOLVED)
            if cells.size == 0:
                break
            more = i + 1 < len(dems)
            start_m = level.start_m / speed
            stop_m = (view.levels[i + 1].start_m / speed + level.cell_m
                      if more else 0.0)
            # Beyond the first level, cells are already large for their
            # distance, so the stride stays at two of them.
            march_step = max(2.0, float(step)) if i == 0 else 2.0
            max_step_mult = MAX_STEP_MULT if i == 0 else 1.0

            def march_cells(cells):
                part = np.zeros(cells.size, dtype=np.int8)
                _numba_march_kernel(
                    part, dem, pixels[i][0][cells], pixels[i][1][cells],
                    dx[cells], dy[cells], heights[cells], cell_el[cells],
                    np.zeros(cells.size, dtype=bool),
                    *dem.shape, level.cell_m / stretch[cells],
                    planet_radius, march_step, max(dem.shape) * 1.5,
                    0.0, 0.0, False,
                    start_m, stop_m,
                    dem_min_h, dem_max_h, more, max_step_mult,
                )
                return part

            chunks = np.array_split(cells, MARCH_CHUNKS)
            result[cells] = np.concatenate(list(pool.map(march_cells, chunks)))
        return result

    x0 = gt[0] + view.off_col * gt[1]
    y1 = gt[3] + view.off_row * gt[5]
    box = [x0, y1 + out_rows * step * gt[5], x0 + out_cols * step * gt[1], y1]
    degrees = view.lng_lat_bounds(*box)
    info = ({"bounds": degrees, "projBounds": None, "isProjected": False}
            if degrees else _compute_bounds_from_viewport(box, view.srs))
    info["warnings"] = view.height_warnings()
    return march, out_rows, out_cols, info


def compute_sightmap(dem_path, obs_lat, obs_lng, obs_height,
                     target, time_str, obs_ref_frame, obs_body,
                     planet_radius, max_output_dim=400,
                     is_custom='false', custom_az=0, custom_el=0,
                     viewport_bounds=None, shadow_reach=0.0,
                     merge_paths=(), viewport_is_geographic=False):
    """
    Compute the sightmap grid for a single timestamp.

    If *viewport_bounds* is [xmin,ymin,xmax,ymax] in projected coords,
    only the visible DEM region is read — at native resolution when the
    window fits within max_output_dim, otherwise decimated.

    If *shadow_reach* > 0 (meters), the DEM is read as a composite:
    viewport at full resolution with a low-res border extending
    shadow_reach meters in all directions for distant shadow casting.

    With *merge_paths*, those DEMs are merged with *dem_path*, and
    *viewport_bounds* may instead be longitudes and latitudes.
    """
    package_dir = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
    kernels = load_kernels(package_dir, obs_body, target, is_custom)

    if is_custom == 'true':
        obs_az = float(custom_az)
        obs_el = float(custom_el)
        sun_vec_km = None
        radii_km = spiceypy.bodvrd(obs_body, "RADII", 3)[1]
        flattening = (radii_km[0] - radii_km[2]) / radii_km[0]
    else:
        sun_vec_km, obs_az, obs_el, radii_km, flattening = \
            get_sun_vector_and_azel(
                obs_lng, obs_lat, obs_height, target, time_str,
                obs_ref_frame, obs_body
            )

    if merge_paths:
        march, out_rows, out_cols, info = _merged_marcher(
            [dem_path, *merge_paths], viewport_bounds, viewport_is_geographic,
            shadow_reach, max_output_dim, obs_height, planet_radius,
            radii_km, flattening)
        result = march(sun_vec_km, obs_az, obs_el)
        return {
            "gridB64z": _encode_grid(result),
            "az": round(obs_az, 4),
            "el": round(obs_el, 4),
            "rows": out_rows,
            "cols": out_cols,
            **info,
        }

    # Working DEM: match output resolution — rays march through this array,
    # so smaller = fewer samples per ray.  The output grid step becomes 1.
    working_dim = max(max_output_dim, 256)
    vp_off_row = 0
    vp_off_col = 0
    if shadow_reach > 0 and viewport_bounds is not None:
        (dem, nodata, gt, srs,
         vp_off_row, vp_off_col, vp_rows, vp_cols, vp_bounds) = open_dem_composite(
            dem_path, working_dim, viewport_bounds, shadow_reach)
    else:
        dem, nodata, gt, srs = open_dem(dem_path,
                                        max_working_dim=working_dim,
                                        viewport_bounds=viewport_bounds)

    dem_rows, dem_cols = dem.shape
    pixel_scale = get_pixel_scale(gt, srs)

    # Output grid covers only the viewport portion
    if shadow_reach > 0 and viewport_bounds is not None:
        step = max(1, max(vp_rows, vp_cols) // max_output_dim)
        out_rows = (vp_rows + step - 1) // step
        out_cols = (vp_cols + step - 1) // step
    else:
        step = max(1, max(dem_rows, dem_cols) // max_output_dim)
        out_rows = (dem_rows + step - 1) // step
        out_cols = (dem_cols + step - 1) // step

    result, obs_az, obs_el = _ray_march_grid(
        dem, nodata, gt, srs, pixel_scale, dem_rows, dem_cols,
        step, out_rows, out_cols, obs_height, sun_vec_km,
        obs_az, obs_el, radii_km, flattening, planet_radius,
        output_offset_row=vp_off_row, output_offset_col=vp_off_col,
    )

    bounds_info = _compute_bounds(gt, srs, dem_rows, dem_cols)
    # When using composite, report viewport bounds instead
    if shadow_reach > 0 and viewport_bounds is not None:
        bounds_info = _compute_bounds_from_viewport(vp_bounds, srs)

    return {
        "gridB64z": _encode_grid(result),
        "az": round(obs_az, 4),
        "el": round(obs_el, 4),
        "rows": out_rows,
        "cols": out_cols,
        **bounds_info,
    }


def _single_dem_marcher(dem_path, viewport_bounds, shadow_reach,
                        max_output_dim, obs_height, planet_radius, radii_km,
                        flattening):
    """Like _merged_marcher, for one DEM."""
    working_dim = max(max_output_dim, 256)
    vp_off_row = 0
    vp_off_col = 0
    if shadow_reach > 0 and viewport_bounds is not None:
        (dem, nodata, gt, srs,
         vp_off_row, vp_off_col, vp_rows, vp_cols, vp_bounds) = open_dem_composite(
            dem_path, working_dim, viewport_bounds, shadow_reach)
    else:
        dem, nodata, gt, srs = open_dem(dem_path,
                                        max_working_dim=working_dim,
                                        viewport_bounds=viewport_bounds)

    dem_rows, dem_cols = dem.shape
    pixel_scale = get_pixel_scale(gt, srs)

    if shadow_reach > 0 and viewport_bounds is not None:
        step = max(1, max(vp_rows, vp_cols) // max_output_dim)
        out_rows = (vp_rows + step - 1) // step
        out_cols = (vp_cols + step - 1) // step
        bounds_info = _compute_bounds_from_viewport(vp_bounds, srs)
    else:
        step = max(1, max(dem_rows, dem_cols) // max_output_dim)
        out_rows = (dem_rows + step - 1) // step
        out_cols = (dem_cols + step - 1) // step
        bounds_info = _compute_bounds(gt, srs, dem_rows, dem_cols)

    march_step = max(2.0, float(step))
    max_march = max(dem_rows, dem_cols) * 1.5
    n_cells = out_rows * out_cols

    (px_grid, py_grid, cell_heights, nodata_mask,
     nd_lo, nd_hi, has_nd) = _precompute_grid_arrays(
        dem, nodata, gt, srs, pixel_scale, dem_rows, dem_cols,
        step, out_rows, out_cols, obs_height,
        output_offset_row=vp_off_row, output_offset_col=vp_off_col)

    dem_f64 = dem.astype(np.float64) if dem.dtype != np.float64 else dem
    dem_min_h, dem_max_h = _dem_height_range(dem_f64, nd_lo, nd_hi, has_nd)
    px_flat = px_grid.ravel().astype(np.float64)
    py_flat = py_grid.ravel().astype(np.float64)
    heights_flat = cell_heights.ravel().astype(np.float64)
    nodata_flat = nodata_mask.ravel()

    # Pre-compute frame-invariant data for fast per-frame source grid
    batch_ctx = _precompute_batch_grid_context(
        gt, srs, step, out_rows, out_cols, dem_rows, dem_cols,
        radii_km, flattening, px_grid, py_grid,
        output_offset_row=vp_off_row, output_offset_col=vp_off_col)

    def march(sun_vec_km, obs_az, obs_el):
        cell_el, dx, dy = _fast_source_grid(
            sun_vec_km, obs_az, obs_el, batch_ctx)
        step_m = _compute_step_m(gt, srs, pixel_scale, dx, dy,
                                 px_grid, py_grid)

        result_flat = np.zeros(n_cells, dtype=np.int8)
        _numba_march_kernel(
            result_flat, dem_f64,
            px_flat, py_flat,
            dx.ravel().astype(np.float64),
            dy.ravel().astype(np.float64),
            heights_flat,
            cell_el.ravel().astype(np.float64),
            nodata_flat,
            dem_rows, dem_cols, step_m.ravel(),
            planet_radius, march_step, max_march,
            nd_lo, nd_hi, has_nd,
            0.0, 0.0,
            dem_min_h, dem_max_h, False, MAX_STEP_MULT,
        )
        return result_flat

    return march, out_rows, out_cols, bounds_info


def compute_sightmap_batch(dem_path, obs_lat, obs_lng, obs_height,
                           target, times, obs_ref_frame, obs_body,
                           planet_radius, max_output_dim=400,
                           is_custom='false', custom_az=0, custom_el=0,
                           viewport_bounds=None, shadow_reach=0.0,
                           merge_paths=(), viewport_is_geographic=False):
    """
    Compute sightmap grids for multiple timestamps in one call.
    DEM and SPICE kernels loaded once; timestamps processed sequentially.
    """
    package_dir = os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
    kernels = load_kernels(package_dir, obs_body, target, is_custom)

    radii_km = spiceypy.bodvrd(obs_body, "RADII", 3)[1]
    flattening = (radii_km[0] - radii_km[2]) / radii_km[0]

    time_positions = []
    for t_str in times:
        if is_custom == 'true':
            time_positions.append({
                'sun_vec_km': None,
                'obs_az': float(custom_az),
                'obs_el': float(custom_el),
            })
        else:
            sun_vec_km, obs_az, obs_el, _, _ = get_sun_vector_and_azel(
                obs_lng, obs_lat, obs_height, target, t_str,
                obs_ref_frame, obs_body
            )
            time_positions.append({
                'sun_vec_km': sun_vec_km,
                'obs_az': obs_az,
                'obs_el': obs_el,
            })

    if merge_paths:
        march, out_rows, out_cols, info = _merged_marcher(
            [dem_path, *merge_paths], viewport_bounds, viewport_is_geographic,
            shadow_reach, max_output_dim, obs_height, planet_radius,
            radii_km, flattening)
    else:
        march, out_rows, out_cols, info = _single_dem_marcher(
            dem_path, viewport_bounds, shadow_reach, max_output_dim,
            obs_height, planet_radius, radii_km, flattening)
    warnings = info.pop("warnings", None)

    # Stream each frame as a separate NDJSON line to stdout.
    # First frame: full grid.  Subsequent frames: XOR delta vs previous.
    prev_flat = None
    for i, tp in enumerate(time_positions):
        cur_u8 = march(tp['sun_vec_km'], tp['obs_az'],
                       tp['obs_el']).astype(np.uint8)
        frame = {
            "az": round(tp['obs_az'], 4),
            "el": round(tp['obs_el'], 4),
            "rows": out_rows,
            "cols": out_cols,
            **info,
        }
        if prev_flat is None:
            if warnings:
                frame["warnings"] = warnings
            frame["gridB64z"] = _encode_grid(cur_u8.reshape(out_rows, out_cols))
        else:
            frame["deltaB64z"] = _encode_grid_delta(prev_flat, cur_u8)

        prev_flat = cur_u8.copy()

        # Stream this frame.  If the client aborted the request, Node closes
        # our stdout pipe; writing then raises BrokenPipeError.  Stop the
        # per-frame loop cleanly instead of dumping a traceback.
        try:
            sys.stdout.write(json.dumps(frame) + "\n")
            sys.stdout.flush()
        except (BrokenPipeError, IOError):
            break
        try:
            sys.stderr.write(json.dumps({"progress": i + 1, "total": len(times)}) + "\n")
            sys.stderr.flush()
        except (BrokenPipeError, IOError):
            break

    return None  # already streamed


def _compute_bounds(gt, srs, dem_rows, dem_cols):
    """Compute geographic and projected bounds from a DEM dataset."""
    is_projected = bool(srs.IsProjected())
    bounds_proj = None
    if is_projected:
        proj_x_min = gt[0]
        proj_y_max = gt[3]
        proj_x_max = gt[0] + gt[1] * dem_cols
        proj_y_min = gt[3] + gt[5] * dem_rows
        bounds_proj = [proj_x_min, proj_y_min, proj_x_max, proj_y_max]

    west, north = pixel_to_geo(gt, srs, 0, 0)
    east, south = pixel_to_geo(gt, srs, dem_cols - 1, dem_rows - 1)
    if west > east:
        west, east = east, west
    if south > north:
        south, north = north, south

    return {
        "bounds": [round(west, 6), round(south, 6),
                   round(east, 6), round(north, 6)],
        "projBounds": [round(v, 2) for v in bounds_proj] if bounds_proj else None,
        "isProjected": is_projected,
    }


def _compute_bounds_from_viewport(viewport_bounds, srs):
    """Compute geographic and projected bounds from viewport projected bounds."""
    is_projected = bool(srs.IsProjected())
    xmin, ymin, xmax, ymax = viewport_bounds
    bounds_proj = [xmin, ymin, xmax, ymax]

    if is_projected:
        ct = osr.CoordinateTransformation(srs, srs.CloneGeogCS())
        west_lng, south_lat, _ = ct.TransformPoint(xmin, ymin)
        east_lng, north_lat, _ = ct.TransformPoint(xmax, ymax)
        if west_lng > east_lng:
            west_lng, east_lng = east_lng, west_lng
        if south_lat > north_lat:
            south_lat, north_lat = north_lat, south_lat
        geo_bounds = [round(west_lng, 6), round(south_lat, 6),
                      round(east_lng, 6), round(north_lat, 6)]
    else:
        geo_bounds = [round(xmin, 6), round(ymin, 6),
                      round(xmax, 6), round(ymax, 6)]

    return {
        "bounds": geo_bounds,
        "projBounds": [round(v, 2) for v in bounds_proj] if is_projected else None,
        "isProjected": is_projected,
    }


# ---------------------------------------------------------------------------
# Entry point — reads JSON from stdin
# ---------------------------------------------------------------------------

if __name__ == '__main__':
    # Timeout is managed by the Node.js spawner (3 min single, scaled for batch).
    try:
        input_data = json.loads(sys.stdin.read())

        dem_path = input_data['dem']
        obs_lat = float(input_data['lat'])
        obs_lng = float(input_data['lng'])
        obs_height = float(input_data.get('height', 0))
        target = input_data['target']
        obs_ref_frame = input_data.get('obsRefFrame', 'IAU_MOON')
        obs_body = input_data.get('obsBody', 'MOON')
        planet_radius = float(input_data.get('planetRadius', 0))
        max_output_dim = int(input_data.get('maxOutputDim', 400))
        is_custom = input_data.get('isCustom', 'false')
        custom_az = float(input_data.get('customAz', 0))
        custom_el = float(input_data.get('customEl', 0))

        # Shadow reach (km → meters), clamped to planetary curvature limit
        shadow_reach = float(input_data.get('shadowReach', 0)) * 1000.0
        if shadow_reach > 0 and planet_radius > 0:
            # Max shadow distance = geometric horizon from a tall peak
            # √(2 * R * h_max) with h_max = 10 km (conservative terrain height)
            max_terrain_height = 10000.0  # meters
            curvature_limit = math.sqrt(2.0 * planet_radius * max_terrain_height)
            shadow_reach = min(shadow_reach, curvature_limit)

        # Parse optional viewport bounds (projected coords: xmin,ymin,xmax,ymax).
        # Merged DEMs also accept them as west,south,east,north degrees.
        merge_paths = input_data.get('mergeDems') or []
        vp_raw = input_data.get('viewportBounds', None)
        viewport_is_geographic = bool(
            merge_paths and not vp_raw and input_data.get('viewportGeoBounds'))
        if viewport_is_geographic:
            vp_raw = input_data['viewportGeoBounds']
        viewport_bounds = None
        if vp_raw:
            try:
                parts = [float(v) for v in str(vp_raw).split(',')]
                if len(parts) == 4:
                    viewport_bounds = parts
            except (ValueError, TypeError):
                pass

        # Batch mode: start/end/step → generate timestamps internally
        start_time = input_data.get('startTime', None)
        end_time = input_data.get('endTime', None)
        step_seconds = input_data.get('stepSeconds', None)
        if start_time and end_time and step_seconds:
            from datetime import datetime, timedelta, timezone
            # ISO format: "2026-06-11T19:53:00Z"
            st = str(start_time).replace('Z', '+00:00')
            et = str(end_time).replace('Z', '+00:00')
            dt_start = datetime.fromisoformat(st)
            dt_end = datetime.fromisoformat(et)
            step_td = timedelta(seconds=float(step_seconds))
            times = []
            dt = dt_start
            while dt <= dt_end:
                times.append(dt.strftime('%Y-%m-%d %H:%M:%S') + ' UTC')
                dt += step_td
            result = compute_sightmap_batch(
                dem_path, obs_lat, obs_lng, obs_height,
                target, times, obs_ref_frame, obs_body,
                planet_radius, max_output_dim,
                is_custom, custom_az, custom_el,
                viewport_bounds=viewport_bounds,
                shadow_reach=shadow_reach,
                merge_paths=merge_paths,
                viewport_is_geographic=viewport_is_geographic,
            )
        else:
            time_str = input_data['time']
            result = compute_sightmap(
                dem_path, obs_lat, obs_lng, obs_height,
                target, time_str, obs_ref_frame, obs_body,
                planet_radius, max_output_dim,
                is_custom, custom_az, custom_el,
                viewport_bounds=viewport_bounds,
                shadow_reach=shadow_reach,
                merge_paths=merge_paths,
                viewport_is_geographic=viewport_is_geographic,
            )
        # Single-frame result is printed here; batch already streamed NDJSON
        if result is not None:
            print(json.dumps(result))

    except Exception:
        import traceback
        traceback.print_exc(file=sys.stderr)
        print(json.dumps({
            "error": True,
            "message": str(sys.exc_info()[1]),
        }))
        sys.exit(1)
