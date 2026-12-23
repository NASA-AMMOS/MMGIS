# merged_terrain.py
#
# Merges several DEMs of different resolution, extent, projection and nodata
# into one terrain around a single observer, for HorizonProfile.py and
# visibility.py.
#
# The merge is a stack of square grids centered on the observer, in an
# azimuthal equidistant projection: straight lines from the center are true
# azimuths and distances from it are true surface distances, whatever the
# DEMs' own projections are.  The first grid has the finest DEM's cell size;
# each following grid doubles the cell size and the radius, so angular detail
# stays constant out to max_radius_m while memory stays small.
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
EDGE_CELLS = 2        # outermost cells left unused so interpolation stays inside
FEATHER_CELLS = 2.0   # blend width, in cells of the next coarser DEM...
MAX_FEATHER = 0.1     # ...but at most this fraction of the DEM's shorter side
MAX_RAYS_PER_CHUNK = 1024
WARN_OFFSET_M = 10.0
WARN_OFFSET_PER_CELL_M = 0.02


def _srs(ds):
    srs = osr.SpatialReference()
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    srs.ImportFromWkt(ds.GetProjection())
    return srs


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


class MergedTerrain:
    def __init__(self, paths, lat, lng, max_radius_m):
        dems = []
        for index, path in enumerate(paths):
            name = os.path.basename(path)
            try:
                ds = gdal.Open(path, GA_ReadOnly)
            except RuntimeError:
                raise RuntimeError("Could not open DEM: " + name) from None
            if not ds.GetProjection():
                raise RuntimeError("DEM has no projection: " + name)
            dems.append((_cell_size_m(ds), index, _with_real_heights(ds)))
        self.dems = sorted(dems, key=lambda d: d[:2])
        self.max_radius_m = max_radius_m

        srs = _srs(self.dems[0][2]).CloneGeogCS()
        local = osr.SpatialReference()
        local.CopyGeogCSFrom(srs)
        local.SetAE(lat, lng, 0.0, 0.0)
        self.local_wkt = local.ExportToWkt()

        self.grids = []
        cell = self.dems[0][0]
        while True:
            self.grids.append((cell, self._merge(cell)))
            if (HALF_CELLS - EDGE_CELLS) * cell >= max_radius_m:
                break
            cell *= 2.0

        center = np.array([[0.0]])
        self.ground_m = float(self._sample(0, center, center)[0, 0])
        if not math.isfinite(self.ground_m):
            raise RuntimeError(
                "None of the selected DEMs has data at this location.")

    def _warp(self, ds, cell, half_cells, resample):
        extent = half_cells * cell
        out = gdal.Warp('', ds, format='MEM', dstSRS=self.local_wkt,
                        outputBounds=(-extent, -extent, extent, extent),
                        width=2 * half_cells, height=2 * half_cells,
                        srcBands=[1], resampleAlg=resample,
                        outputType=gdal.GDT_Float32,
                        dstNodata=float('nan'), multithread=True)
        return out.GetRasterBand(1).ReadAsArray()

    def _merge(self, cell):
        merged = None
        weight = None
        for i, (_, _, ds) in enumerate(self.dems):
            heights = self._warp(ds, cell, HALF_CELLS, 'bilinear')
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
            if i + 1 < len(self.dems):
                feather = _feather_m(ds, self.dems[i + 1][0])
                weight = _edge_weight(covered, feather / cell)
        return merged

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
        """DEM pairs whose median height difference suggests another datum."""
        warnings = []
        for (_, fine_i, fine), (cell, coarse_i, coarse) in zip(
                self.dems, self.dems[1:]):
            gt = fine.GetGeoTransform()
            fine_span = max(fine.RasterXSize, fine.RasterYSize) * _cell_size_m(fine)
            radius = min(self.max_radius_m, fine_span)
            half = 128
            sample_cell = max(radius / half, cell)
            half = max(2, int(math.ceil(radius / sample_cell)))
            diff = (self._warp(fine, sample_cell, half, 'average')
                    - self._warp(coarse, sample_cell, half, 'average'))
            diff = diff[np.isfinite(diff)]
            if diff.size == 0:
                continue
            offset = float(np.median(diff))
            if abs(offset) > WARN_OFFSET_M + WARN_OFFSET_PER_CELL_M * cell:
                warnings.append({"dem": fine_i, "otherDem": coarse_i,
                                 "medianDifference": round(offset, 1)})
        return warnings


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
