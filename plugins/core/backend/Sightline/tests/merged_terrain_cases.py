"""Synthetic-DEM cases for merged_terrain.py. Prints one JSON object of results."""
import json
import math
import os
import sys
import tempfile

import numpy as np
from osgeo import gdal, osr

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                '..', 'scripts'))
from merged_terrain import MergedTerrain  # noqa: E402

R = 3396190.0
GEOGRAPHIC = '+proj=longlat +R=%f +no_defs' % R
LAT, LNG = 10.0, 200.0
LOCAL = '+proj=stere +lat_0=%f +lon_0=%f +R=%f +units=m +no_defs' % (LAT, LNG, R)
M_PER_DEG = math.pi / 180 * R
folder = tempfile.mkdtemp()


def write(name, heights, proj, x0, y0, cell, nodata, scale=None,
          dtype=gdal.GDT_Float32):
    path = os.path.join(folder, name)
    ds = gdal.GetDriverByName('GTiff').Create(
        path, heights.shape[1], heights.shape[0], 1, dtype)
    srs = osr.SpatialReference()
    srs.ImportFromProj4(proj)
    ds.SetProjection(srs.ExportToWkt())
    ds.SetGeoTransform((x0, cell, 0, y0, 0, -cell))
    band = ds.GetRasterBand(1)
    band.SetNoDataValue(nodata)
    if scale:
        band.SetScale(scale)
    band.WriteArray(heights)
    ds = None
    return path


def fine(name, height, half=1000, cell=5.0):
    n = int(2 * half / cell)
    return write(name, np.full((n, n), height, np.float32), LOCAL,
                 -half, half, cell, -3.4028226550889045e+38)


# Coarse DEM: 0-360 longitudes, Int16 with scale 0.5, flat at 100 m except a
# 2100 m north-south ridge about 20 km east of the observer.
cell = 0.01
cols = rows = 400
x0, y0 = LNG - 2.0, LAT + 2.0
lngs = x0 + (np.arange(cols) + 0.5) * cell
ridge_m = (lngs - LNG) * M_PER_DEG * math.cos(math.radians(LAT))
raw = np.full((rows, cols), 200, np.int16)
raw[:, (ridge_m > 19000) & (ridge_m < 21000)] = 4200
raw[:20, :] = -32768
coarse = write('coarse.tif', raw, GEOGRAPHIC, x0, y0, cell, -32768,
               scale=0.5, dtype=gdal.GDT_Int16)
level = fine('fine.tif', 100.0)
raised = fine('raised.tif', 103.0)
other_datum = fine('datum.tif', 1100.0)

results = {}


def run(paths, lng=LNG, lat=LAT):
    terrain = MergedTerrain(paths, lat, lng, 60000)
    el, dist = terrain.horizon([0, 90, 180, 270], 2.0, 1.0, 0.0)
    return {'ground': terrain.ground_m, 'el': el.tolist(),
            'dist': dist.tolist(), 'warnings': terrain.height_warnings(),
            'cells': [c for c, _ in terrain.grids]}


results['fineOnly'] = run([level])
results['merged'] = run([level, coarse])
results['reordered'] = run([coarse, level])
results['raised'] = run([raised, coarse], lng=LNG + 900 / M_PER_DEG)
results['datum'] = run([level, coarse, other_datum][1:])
results['outsideFine'] = run([level, coarse], lng=LNG + 0.5)
try:
    run([level, coarse], lng=LNG + 50)
    results['noData'] = None
except RuntimeError as e:
    results['noData'] = str(e)

print(json.dumps(results))
