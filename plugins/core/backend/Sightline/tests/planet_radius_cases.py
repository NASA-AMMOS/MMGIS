"""Scenes for planet-radius.spec.js: a 1 km wall due east or north of the
observer in a DEM stored in degrees, on bodies of different sizes. Prints JSON."""
import json
import math
import os
import sys

import numpy as np
from osgeo import gdal, osr

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
import HorizonProfile
import sightmap
import visibility

RADII = {'earth': 6378137.0, 'mars': 3396190.0, 'moon': 1737400.0}
CELL = 0.001  # degrees
SIZE = 401
OBS = SIZE // 2
WALL = 100  # cells between the observer and the wall
LAT = 45.0


def write_tif(name, radius, heights, geotransform):
    srs = osr.SpatialReference()
    srs.ImportFromProj4('+proj=longlat +R=%f +no_defs' % radius)
    rows, cols = heights.shape
    path = '/vsimem/%s.tif' % name
    ds = gdal.GetDriverByName('GTiff').Create(path, cols, rows, 1, gdal.GDT_Float32)
    ds.SetProjection(srs.ExportToWkt())
    ds.SetGeoTransform(geotransform)
    ds.GetRasterBand(1).WriteArray(heights)
    ds = None
    return path


def write_dem(name, radius, side):
    heights = np.zeros((SIZE, SIZE), dtype=np.float32)
    if side == 'east':
        heights[:, OBS + WALL:] = 1000.0
    else:
        heights[:OBS - WALL + 1, :] = 1000.0
    return write_tif('%s_%s' % (name, side), radius, heights,
                     [-(OBS + 0.5) * CELL, CELL, 0,
                      LAT + (OBS + 0.5) * CELL, 0, -CELL])


def is_lit(path, radius, az, el):
    """Whether the sightmap marks the observer's cell as lit."""
    dem, nodata, gt, srs = sightmap.open_dem(path, max_working_dim=SIZE)
    grid, _, _ = sightmap._ray_march_grid(
        dem, nodata, gt, srs, sightmap.get_pixel_scale(gt, srs), SIZE, SIZE,
        1, SIZE, SIZE, 0, None, az, el, None, 0, radius)
    return int(grid[OBS, OBS]) == 1


def run(body, radius, side):
    path = write_dem(body, radius, side)
    az = 90 if side == 'east' else 0
    shrink = math.cos(math.radians(LAT)) if side == 'east' else 1
    dist = WALL * CELL * math.radians(radius) * shrink
    wall_angle = math.degrees(math.atan2(1000, dist))
    ds = gdal.Open(path)

    def horizon(max_dist):
        profile = HorizonProfile.computeHorizonProfile(
            ds, ds.GetRasterBand(1), OBS, OBS, 0, 4, max_dist)
        return profile[az // 90]

    def sweep(max_dist):
        res = visibility.compute_visibility_batch(
            path, LAT, 0.0, 0, 'SUN', ['t'], ['t'], 'IAU_MARS', 'MARS', 0,
            max_dist, 0, 'true', az, 10)
        return res['results'][0]['horizonAngle']

    return {
        'expectedDist': dist,
        'dist': horizon(50000)[2],
        'el': horizon(50000)[1],
        'sweepEl': sweep(50000),
        'elOutOfRange': horizon(dist * 0.9)[1],
        'sweepElOutOfRange': sweep(dist * 0.9),
        'litBelowWall': is_lit(path, radius, az, wall_angle * 0.8),
        'litAboveWall': is_lit(path, radius, az, wall_angle * 1.1),
    }


def run_merged(body, radius, side):
    """Like run(), but the wall is only in the coarser of two merged DEMs."""
    half, cell = 20, CELL / 2
    fine = write_tif('%s_%s_fine' % (body, side), radius,
                     np.zeros((4 * half, 4 * half), dtype=np.float32),
                     [-half * CELL, cell, 0, LAT + half * CELL, 0, -cell])
    paths = [fine, write_dem(body, radius, side)]
    az = 90 if side == 'east' else 0
    shrink = math.cos(math.radians(LAT)) if side == 'east' else 1
    dist = (WALL - 0.5) * CELL * math.radians(radius) * shrink
    wall_angle = math.degrees(math.atan2(1000, dist))
    profile = HorizonProfile.computeMergedHorizonProfile(
        paths, LAT, 0.0, 0, 4, 50000, 0, 0)['horizonProfile'][az // 90]
    sweep = visibility.compute_merged_visibility_batch(
        paths, LAT, 0.0, 0, 'SUN', ['t'], ['t'], 'IAU_MARS', 'MARS', 0,
        50000, 0, 'true', az, 10)['results'][0]['horizonAngle']

    def is_lit(el):
        march, rows, cols, _ = sightmap._merged_marcher(
            paths, [-CELL, LAT - CELL, CELL, LAT + CELL], True, 50000, 50,
            0, 0, [radius / 1000.0] * 3, 0.0)
        grid = march(None, az, el).reshape(rows, cols)
        return int(grid[rows // 2, cols // 2]) == 1

    return {'expectedDist': dist, 'dist': profile[2], 'el': profile[1],
            'sweepEl': sweep, 'litBelowWall': is_lit(wall_angle * 0.8),
            'litAboveWall': is_lit(wall_angle * 1.1)}


def tall_dem():
    """Observer far north of the DEM's middle latitude, wall 90 km to the east."""
    lat, cell, cols, rows = 60.0, 0.1, 101, 801
    m_per_px = cell * math.radians(RADII['mars']) * math.cos(math.radians(lat))
    heights = np.zeros((rows, cols), dtype=np.float32)
    heights[:, 50 + round(90000 / m_per_px):] = 5000.0
    path = write_tif('tall', RADII['mars'], heights,
                     [-50.5 * cell, cell, 0, 80 + cell / 2, 0, -cell])
    ds = gdal.Open(path)
    profile = HorizonProfile.computeHorizonProfile(
        ds, ds.GetRasterBand(1), 50, 200, 0, 4, 100000)
    sweep = visibility.compute_visibility_batch(
        path, lat, 0.0, 0, 'SUN', ['t'], ['t'], 'IAU_MARS', 'MARS', 0,
        100000, 0, 'true', 90, 10)
    return {'el': profile[1][1], 'sweepEl': sweep['results'][0]['horizonAngle']}


def lit_around_wall(lat, cell_x, cell_y, side, wall, height):
    """Sightmap result for a source just below and just above a wall."""
    heights = np.zeros((SIZE, SIZE), dtype=np.float32)
    if side == 'east':
        heights[:, OBS + wall:] = height
    else:
        heights[:OBS - wall + 1, :] = height
    path = write_tif('wall', RADII['moon'], heights,
                     [-(OBS + 0.5) * cell_x, cell_x, 0,
                      lat + OBS * cell_y, 0, -cell_y])
    m_per_deg = math.radians(RADII['moon'])
    dist = wall * (cell_x * m_per_deg * math.cos(math.radians(lat))
                   if side == 'east' else cell_y * m_per_deg)
    angle = math.degrees(math.atan2(height, dist))
    az = 90 if side == 'east' else 0
    return {'below': is_lit(path, RADII['moon'], az, angle * 0.8),
            'above': is_lit(path, RADII['moon'], az, angle * 1.1)}


def horizon_near_pole():
    """Global DEM, observer at 89.5 degrees north, wall 10 km to the east."""
    cell, row = 0.01, 50
    m_per_deg = math.radians(RADII['moon'])
    wall = round(10000 / (cell * m_per_deg * math.cos(math.radians(89.5))))
    heights = np.zeros((300, 36000), dtype=np.float32)
    heights[:, 18000 + wall:] = 1000.0
    heights[row, 18000] = 500.0  # only the observer's own cell
    heights[0, :] = 0.0
    heights[0, 18100:] = 1.0
    path = write_tif('pole', RADII['moon'], heights, [-180, cell, 0, 90, 0, -cell])
    ds = gdal.Open(path)
    band = ds.GetRasterBand(1)
    sizes = []

    class Band:
        def ReadAsArray(self, *args, **kwargs):
            data = band.ReadAsArray(*args, **kwargs)
            sizes.append(data.size)
            return data

        def GetNoDataValue(self):
            return None

    def horizon(px, py):
        return HorizonProfile.computeHorizonProfile(
            ds, Band(), px, py, 0, 4, 50000)

    profile = horizon(18000, row)
    cells_read = sum(sizes)
    return {'cellsRead': cells_read, 'cellsInWindow': heights.shape[1] * (row + 166),
            'dist': profile[1][2], 'el': profile[1][1],
            'expectedEl': math.degrees(math.atan2(500, 10000)),
            'outside': [horizon(px, py) for px, py in
                        ((-1, row), (36000, row), (18000, -1), (18000, 300))],
            'elAtPole': horizon(18000, 0)[1][1]}


def main():
    out = {body: {side: run(body, radius, side) for side in ('east', 'north')}
           for body, radius in RADII.items()}
    out['merged'] = {body: {side: run_merged(body, radius, side)
                            for side in ('east', 'north')}
                     for body, radius in RADII.items()}
    out['tall'] = tall_dem()
    out['wide pixels, wall to the east'] = lit_around_wall(45, 0.002, 0.001, 'east', 100, 1000)
    out['wide pixels, wall to the north'] = lit_around_wall(45, 0.002, 0.001, 'north', 100, 1000)
    out['tall pixels, wall to the north'] = lit_around_wall(45, 0.001, 0.002, 'north', 100, 1000)
    out['89.9 degrees north, wall to the east'] = lit_around_wall(89.9, 0.1, 0.0001, 'east', 100, 100)
    out['89.9 degrees north, square pixels, wall to the east'] = lit_around_wall(89.9, 0.0004, 0.0004, 'east', 100, 1)
    out['pole'] = horizon_near_pole()
    return out


if __name__ == '__main__':
    print(json.dumps(main()))
