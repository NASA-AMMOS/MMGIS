"""Scenes for planet-radius.spec.js: a 1 km wall due east of the observer in a
DEM stored in degrees, on bodies of different sizes. Prints JSON."""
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
WALL = 100  # cells east of the observer
LAT = 45.0


def write_dem(name, radius):
    srs = osr.SpatialReference()
    srs.ImportFromProj4('+proj=longlat +R=%f +no_defs' % radius)
    heights = np.zeros((SIZE, SIZE), dtype=np.float32)
    heights[:, OBS + WALL:] = 1000.0
    path = '/vsimem/%s.tif' % name
    ds = gdal.GetDriverByName('GTiff').Create(path, SIZE, SIZE, 1, gdal.GDT_Float32)
    ds.SetProjection(srs.ExportToWkt())
    ds.SetGeoTransform([-(OBS + 0.5) * CELL, CELL, 0,
                        LAT + (OBS + 0.5) * CELL, 0, -CELL])
    ds.GetRasterBand(1).WriteArray(heights)
    ds = None
    return path


def main():
    out = {}
    for body, radius in RADII.items():
        path = write_dem(body, radius)
        ds = gdal.Open(path)
        profile = HorizonProfile.computeHorizonProfile(
            ds, ds.GetRasterBand(1), OBS, OBS, 0, 4, 50000)
        sweep = visibility.compute_visibility_batch(
            path, LAT, 0.0, 0, 'SUN', ['t'], ['t'], 'IAU_MARS', 'MARS', 0,
            50000, 0, 'true', 90, 10)
        dem, _, gt, srs = sightmap.open_dem(path, max_working_dim=SIZE)
        out[body] = {
            'expectedDist': WALL * CELL * math.radians(radius) * math.cos(math.radians(LAT)),
            'dist': profile[1][2],
            'el': profile[1][1],
            'sweepEl': sweep['results'][0]['horizonAngle'],
            'expectedPixelScale': CELL * math.radians(radius) * math.cos(math.radians(LAT)),
            'pixelScale': sightmap.get_pixel_scale(dem.shape[0], gt, srs),
        }
    return out


if __name__ == '__main__':
    print(json.dumps(main()))
