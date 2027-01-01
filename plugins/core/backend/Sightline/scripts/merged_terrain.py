# merged_terrain.py
#
# Merges several DEMs of different resolution, extent, projection and nodata
# into one terrain.  The merge is a stack of grids that share a center; each
# following grid doubles the cell size, so angular detail stays constant with
# distance while memory stays small.
#
# MergedTerrain surrounds a single observer, for HorizonProfile.py and
# visibility.py.  Its grids are in an azimuthal equidistant projection:
# straight lines from the center are true azimuths and distances from it are
# true surface distances, whatever the DEMs' own projections are.  The first
# grid has the finest DEM's cell size.
#
# MergedView surrounds a map viewport, for sightmap.py.  Its first grid is the
# output grid plus a margin; the others extend it out to the shadow reach.
#
# Within a grid the finest DEM with data wins.  Its edges are blended into the
# next coarser DEM so small height differences don't form false cliffs.
# DEMs are assumed to share a vertical datum; height_warnings() reports those
# that disagree, and nothing is ever shifted.

import math
import os

import numpy as np
from osgeo import gdal, osr
from osgeo.gdalconst import GA_ReadOnly

gdal.UseExceptions()
osr.UseExceptions()

HALF_CELLS = 1024     # each grid is 2 * HALF_CELLS cells wide
MIN_MARGIN_CELLS = 128  # around a MergedView's viewport, however few cells it has
EDGE_CELLS = 2        # outermost cells left unused so interpolation stays inside
FEATHER_CELLS = 2.0   # blend width, in cells of the next coarser DEM...
MAX_FEATHER = 0.1     # ...but at most this fraction of the DEM's shorter side
MAX_RAYS_PER_CHUNK = 1024
WARN_OFFSET_M = 10.0
WARN_OFFSET_PER_CELL_M = 0.02


class TerrainError(RuntimeError):
    """A problem with the chosen DEMs; the message is safe to show to users."""


def _srs(ds):
    srs = osr.SpatialReference()
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    srs.ImportFromWkt(ds.GetProjection())
    return srs


def _geographic(srs):
    geographic = srs.CloneGeogCS()
    geographic.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    return geographic


def _cell_size_m(ds):
    gt = ds.GetGeoTransform()
    size = (math.hypot(gt[1], gt[4]) + math.hypot(gt[2], gt[5])) / 2.0
    srs = _srs(ds)
    if srs.IsProjected():
        return size * srs.GetLinearUnits()
    return size * srs.GetAngularUnits() * srs.GetSemiMajor()


def _feather_m(ds, coarser_cell_m):
    shorter_side = min(ds.RasterXSize, ds.RasterYSize) * _cell_size_m(ds)
    return min(FEATHER_CELLS * coarser_cell_m, MAX_FEATHER * shorter_side)


def _with_real_heights(ds):
    """Apply the band's scale/offset, which gdal.Warp ignores."""
    band = ds.GetRasterBand(1)
    if band.GetScale() in (None, 1.0) and band.GetOffset() in (None, 0.0):
        return ds
    return gdal.Translate('', ds, format='VRT', bandList=[1], unscale=True,
                          outputType=gdal.GDT_Float32)


def _open_dems(paths):
    """Open the DEMs as (cell size in meters, index in paths, dataset),
    finest first."""
    dems = []
    for index, path in enumerate(paths):
        name = os.path.basename(path)
        try:
            ds = gdal.Open(path, GA_ReadOnly)
        except RuntimeError:
            raise TerrainError("Could not open DEM: " + name) from None
        if not ds.GetProjection():
            raise TerrainError("DEM has no projection: " + name)
        dems.append((_cell_size_m(ds), index, _with_real_heights(ds)))
    return sorted(dems, key=lambda d: d[:2])


def _local_srs(dems, lat, lng):
    """Azimuthal equidistant projection centered on lat/lng."""
    local = osr.SpatialReference()
    local.CopyGeogCSFrom(_srs(dems[0][2]).CloneGeogCS())
    local.SetAE(lat, lng, 0.0, 0.0)
    return local


def _corners(ds):
    gt = ds.GetGeoTransform()
    x1 = gt[0] + ds.RasterXSize * gt[1]
    y1 = gt[3] + ds.RasterYSize * gt[5]
    return min(gt[0], x1), min(gt[3], y1), max(gt[0], x1), max(gt[3], y1)


def _overlap(a, b):
    """Intersection of two (xmin, ymin, xmax, ymax) boxes, or None."""
    box = (max(a[0], b[0]), max(a[1], b[1]), min(a[2], b[2]), min(a[3], b[3]))
    return box if box[0] < box[2] and box[1] < box[3] else None


def _warp(ds, srs, bounds, cols, rows, resample):
    out = gdal.Warp('', ds, format='MEM',
                    dstSRS=srs.ExportToWkt(), outputBounds=bounds,
                    width=cols, height=rows,
                    srcBands=[1], resampleAlg=resample,
                    outputType=gdal.GDT_Float32,
                    dstNodata=float('nan'), multithread=True)
    return out.GetRasterBand(1).ReadAsArray()


def _merge(dems, srs, bounds, cols, rows, cell_m):
    """Merged heights on one grid; NaN where no DEM has data."""
    merged = None
    weight = None
    for i, (_, _, ds) in enumerate(dems):
        heights = _warp(ds, srs, bounds, cols, rows, 'bilinear')
        valid = np.isfinite(heights)
        if merged is None:
            merged = heights
        else:
            both = np.isfinite(merged) & valid
            merged = np.where(both, weight * merged + (1 - weight) * heights,
                              np.where(np.isfinite(merged), merged, heights))
        covered = np.isfinite(merged)
        if covered.all() and (weight is None or (weight >= 1).all()
                              or valid.all()):
            break
        if i + 1 < len(dems):
            feather = _feather_m(ds, dems[i + 1][0])
            weight = _edge_weight(covered, feather / cell_m)
    return merged


def _height_warnings(dems, lat, lng, max_radius_m):
    """DEMs whose median height difference near lat/lng from the next coarser
    DEM they overlap suggests another datum."""
    local = _local_srs(dems, lat, lng)
    warnings = []
    for i, (fine_cell, fine_i, fine) in enumerate(dems):
        fine_span = max(fine.RasterXSize, fine.RasterYSize) * fine_cell
        radius = min(max_radius_m, fine_span)
        for cell, coarse_i, coarse in dems[i + 1:]:
            sample_cell = max(radius / 128, cell)
            half = max(2, int(math.ceil(radius / sample_cell)))
            extent = half * sample_cell
            box = (-extent, -extent, extent, extent)
            diff = (_warp(fine, local, box, 2 * half, 2 * half, 'average')
                    - _warp(coarse, local, box, 2 * half, 2 * half, 'average'))
            diff = diff[np.isfinite(diff)]
            if diff.size == 0:
                continue
            offset = float(np.median(diff))
            if abs(offset) > WARN_OFFSET_M + WARN_OFFSET_PER_CELL_M * cell:
                warnings.append({"dem": fine_i, "otherDem": coarse_i,
                                 "medianDifference": round(offset, 1)})
            break
    return warnings


class MergedTerrain:
    def __init__(self, paths, lat, lng, max_radius_m):
        self.dems = _open_dems(paths)
        self.lat = lat
        self.lng = lng
        self.max_radius_m = max_radius_m

        local = _local_srs(self.dems, lat, lng)
        self.grids = []
        cell = self.dems[0][0]
        while True:
            extent = HALF_CELLS * cell
            heights = _merge(self.dems, local,
                             (-extent, -extent, extent, extent),
                             2 * HALF_CELLS, 2 * HALF_CELLS, cell)
            self.grids.append((cell, heights))
            if (HALF_CELLS - EDGE_CELLS) * cell >= max_radius_m:
                break
            cell *= 2.0

        center = np.array([[0.0]])
        self.ground_m = float(self._sample(0, center, center)[0, 0])
        if not math.isfinite(self.ground_m):
            raise TerrainError(
                "None of the selected DEMs has data at this location.")

    def _sample(self, grid_index, x_m, y_m):
        """Bilinear height at local east/north meters; nearest beside nodata."""
        cell, heights = self.grids[grid_index]
        col = x_m / cell + HALF_CELLS - 0.5
        row = HALF_CELLS - 0.5 - y_m / cell
        c0 = np.floor(col).astype(np.intp)
        r0 = np.floor(row).astype(np.intp)
        wc = col - c0
        wr = row - r0
        top = heights[r0, c0] * (1 - wc) + heights[r0, c0 + 1] * wc
        bottom = heights[r0 + 1, c0] * (1 - wc) + heights[r0 + 1, c0 + 1] * wc
        result = top * (1 - wr) + bottom * wr
        nearest = heights[np.rint(row).astype(np.intp),
                          np.rint(col).astype(np.intp)]
        return np.where(np.isfinite(result), result, nearest)

    def horizon(self, azimuths_deg, observer_height, min_radius_m=0.0,
                planet_radius=0.0):
        """Return (elevation_deg, distance_m) of the horizon per azimuth."""
        azimuths = np.radians(np.asarray(azimuths_deg, dtype=np.float64))
        elevations = np.full(azimuths.shape, -90.0)
        distances = np.zeros(azimuths.shape)
        for start in range(0, azimuths.size, MAX_RAYS_PER_CHUNK):
            chunk = slice(start, start + MAX_RAYS_PER_CHUNK)
            elevations[chunk], distances[chunk] = self._march(
                azimuths[chunk], self.ground_m + observer_height,
                min_radius_m, planet_radius)
        return elevations, distances

    def _march(self, azimuths, eye_m, min_radius_m, planet_radius):
        rays = np.arange(azimuths.size)
        best = np.full(azimuths.shape, -90.0)
        best_dist = np.zeros(azimuths.shape)
        start = max(min_radius_m, self.grids[0][0])
        for i, (cell, _) in enumerate(self.grids):
            reach = (HALF_CELLS - EDGE_CELLS) * cell
            stop = min(reach, self.max_radius_m)
            dist = np.arange(start, stop, cell)
            if dist.size == 0:
                continue
            heights = self._sample(i, np.outer(np.sin(azimuths), dist),
                                   np.outer(np.cos(azimuths), dist))
            if planet_radius > 0:
                heights = heights - dist ** 2 / (2.0 * planet_radius)
            angles = np.degrees(np.arctan2(heights - eye_m, dist))
            angles = np.where(np.isfinite(angles), angles, -90.0)
            peak = angles.argmax(axis=1)
            peak_angle = angles[rays, peak]
            higher = peak_angle > best
            best[higher] = peak_angle[higher]
            best_dist[higher] = dist[peak][higher]
            start = dist[-1] + cell
        return best, best_dist

    def height_warnings(self):
        return _height_warnings(self.dems, self.lat, self.lng,
                                self.max_radius_m)


class ViewLevel:
    """One grid of a MergedView: heights (NaN = nodata), geotransform, cell
    size, and the margin around the viewport that earlier grids cover."""

    def __init__(self, heights, gt, cell_m, start_m):
        self.heights = heights
        self.gt = gt
        self.cell_m = cell_m
        self.start_m = start_m


class MergedView:
    """Merged terrain for the cells of a map viewport.

    *bounds* are the viewport in the first DEM's projection or, when
    *geographic*, west, south, east, north in degrees; None means the first
    DEM's extent.  Grids for a viewport in degrees are equirectangular around
    its center: even steps in longitude and latitude, whatever longitude range
    the DEMs use.  The viewport is about *dim* cells long, but its cells are
    never smaller than those of the finest DEM in it.
    """

    def __init__(self, paths, bounds, geographic, reach_m, dim):
        self.dems = _open_dems(paths)
        first = next(ds for _, index, ds in self.dems if index == 0)
        self.srs = _srs(first)
        self._degrees = None
        if geographic or not self.srs.IsProjected():
            view = self._use_degrees(bounds or _box_in(_geographic(self.srs),
                                                       first))
        else:
            view = bounds or _corners(first)
        box, finest_m = self._covered_box(view)

        self._unit = self.srs.GetLinearUnits()
        span = max(box[2] - box[0], box[3] - box[1]) * self._unit
        cell = max(span / dim, finest_m)
        self.cols = _cells((box[2] - box[0]) * self._unit, cell)
        self.rows = _cells((box[3] - box[1]) * self._unit, cell)
        self.center = ((box[0] + box[2]) / 2.0, (box[1] + box[3]) / 2.0)
        self._radius_m = span / 2.0 + reach_m

        margin = min(max(span / 2.0, MIN_MARGIN_CELLS * cell), reach_m)
        pad = _cells(margin, cell, 0)
        cols, rows = self.cols + 2 * pad, self.rows + 2 * pad
        width, height = self.cols * cell, self.rows * cell
        self.levels = [self._level(cols, rows, cell, 0.0)]
        while margin < reach_m:
            start = max(0.0, margin - 2 * cell)
            cell *= 2.0
            margin = min(margin * 2.0, reach_m)
            self.levels.append(self._level(_cells(width + 2 * margin, cell),
                                           _cells(height + 2 * margin, cell),
                                           cell, start))

        # The viewport's cells within the first level.
        gt = self.levels[0].gt
        top = self.center[1] - self.rows * gt[5] / 2.0
        self.off_row = int(round((top - gt[3]) / gt[5]))
        self.off_col = pad

    def _use_degrees(self, bounds):
        """Switch to an equirectangular projection around *bounds* in degrees;
        return them in it."""
        west, south, east, north = bounds
        if not (-90.0 <= south < north <= 90.0 and west < east):
            raise TerrainError("The first DEM must use the map's projection.")
        lng, lat = (west + east) / 2.0, (south + north) / 2.0
        geographic = _geographic(self.srs)
        self.srs = osr.SpatialReference()
        self.srs.CopyGeogCSFrom(geographic)
        self.srs.SetEquirectangular2(0.0, lng, min(max(lat, -89.0), 89.0),
                                     0.0, 0.0)
        to_grid = osr.CoordinateTransformation(geographic, self.srs)
        per_degree = to_grid.TransformPoint(lng + 1.0, lat)[0]
        half = min((east - west) / 2.0, 180.0) * per_degree
        self._degrees = (lng, per_degree, to_grid.TransformPoint(lng, -90.0)[1],
                         to_grid.TransformPoint(lng, 90.0)[1])
        return (-half, to_grid.TransformPoint(lng, south)[1],
                half, to_grid.TransformPoint(lng, north)[1])

    def _covered_box(self, view):
        """The part of *view* the DEMs span, and the finest cell size there."""
        parts = []
        cells = []
        for cell, _, ds in self.dems:
            part = _overlap(view, _box_in(self.srs, ds) or view)
            if part:
                parts.append(part)
                cells.append(cell)
        if not parts:
            raise TerrainError(
                "None of the selected DEMs covers the map view.")
        lows = np.min(parts, axis=0)
        highs = np.max(parts, axis=0)
        return (float(lows[0]), float(lows[1]),
                float(highs[2]), float(highs[3])), min(cells)

    def _level(self, cols, rows, cell, start_m):
        size = cell / self._unit
        x0 = self.center[0] - cols * size / 2.0
        y1 = self.center[1] + rows * size / 2.0
        if self._degrees:
            _, _, south_pole, north_pole = self._degrees
            # Rows centered past a pole are dropped; the viewport has none.
            above = max(0, math.ceil((y1 - north_pole) / size - 0.5))
            below = max(0, math.ceil(
                (south_pole - (y1 - rows * size)) / size - 0.5))
            y1 -= above * size
            rows -= above + below
        bounds = (x0, y1 - rows * size, x0 + cols * size, y1)
        heights = _merge(self.dems, self.srs, bounds, cols, rows, cell)
        return ViewLevel(heights, (x0, size, 0.0, y1, 0.0, -size),
                         cell, start_m)

    def to_lng_lat(self, x, y):
        """Longitudes and latitudes (degrees) of arrays of grid positions."""
        return _transform(self.srs, _geographic(self.srs), x, y)

    def meter_steps(self, lng, lat):
        """How far one meter east and one meter north move in the grid's own
        meters, at arrays of positions: (east_x, east_y, north_x, north_y).

        Accounts for grid convergence and scale in any projection."""
        geographic = _geographic(self.srs)
        degree_m = math.radians(self.srs.GetSemiMajor())
        delta = 1.0 / degree_m
        toward_equator = np.where(lat > 0, -delta, delta)
        turn = delta / np.maximum(np.cos(np.radians(lat)), 1e-6)
        x, y = _transform(geographic, self.srs, lng, lat)
        north = _transform(geographic, self.srs, lng, lat + toward_equator)
        east = _transform(geographic, self.srs, lng + turn, lat)
        sign = np.sign(toward_equator)
        return tuple(self._unit * d for d in (
            east[0] - x, east[1] - y,
            (north[0] - x) * sign, (north[1] - y) * sign))

    def lng_lat_bounds(self, x0, y0, x1, y1):
        """[west, south, east, north] of a box, for a viewport in degrees;
        None for a projected one."""
        if not self._degrees:
            return None
        lng, per_degree, _, _ = self._degrees
        _, lats = self.to_lng_lat(np.zeros(2), np.array([y0, y1]))
        return [round(float(v), 6) for v in (
            lng + x0 / per_degree, lats[0], lng + x1 / per_degree, lats[1])]

    def height_warnings(self):
        lng, lat = self.to_lng_lat(*(np.array([v]) for v in self.center))
        return _height_warnings(self.dems, float(lat[0]), float(lng[0]),
                                self._radius_m)


def _cells(length_m, cell_m, least=2):
    return max(least, int(math.ceil(length_m / cell_m - 1e-6)))


def _transform(source, target, x, y):
    ct = osr.CoordinateTransformation(source, target)
    points = np.column_stack((np.ravel(x), np.ravel(y))).tolist()
    out = np.array(ct.TransformPoints(points))
    return out[:, 0].reshape(np.shape(x)), out[:, 1].reshape(np.shape(x))


def _box_in(srs, ds):
    """The dataset's extent in *srs*, or None if it has no simple one there."""
    source = _srs(ds)
    if source.IsSame(srs):
        return _corners(ds)
    try:
        box = osr.CoordinateTransformation(source, srs).TransformBounds(
            *_corners(ds), 21)
    except RuntimeError:
        return None
    if not all(math.isfinite(v) for v in box) or box[0] >= box[2]:
        return None
    return box


def _edge_weight(covered, feather_cells):
    """0 at the edge of the covered cells, rising to 1 feather_cells inside."""
    if feather_cells <= 1 or covered.all():
        return covered.astype(np.float32)
    rows, cols = covered.shape
    mem = gdal.GetDriverByName('MEM')
    src = mem.Create('', cols, rows, 1, gdal.GDT_Byte)
    src.GetRasterBand(1).WriteArray(covered.astype(np.uint8))
    dst = mem.Create('', cols, rows, 1, gdal.GDT_Float32)
    gdal.ComputeProximity(src.GetRasterBand(1), dst.GetRasterBand(1),
                          ['VALUES=0', 'DISTUNITS=PIXEL',
                           'MAXDIST=%f' % feather_cells,
                           'NODATA=%f' % feather_cells])
    dist = dst.GetRasterBand(1).ReadAsArray()
    return np.clip(dist / feather_cells, 0.0, 1.0)
