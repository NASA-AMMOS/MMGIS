"""Synthetic-DEM cases for merged_terrain.py and sightmap.py. Prints one JSON object of results."""
import json
import math
import os
import sys
import tempfile

import numpy as np
from osgeo import gdal, osr

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                '..', 'scripts'))
from merged_terrain import MergedTerrain, MergedView  # noqa: E402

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
apart = write('apart.tif', np.full((100, 100), 100, np.float32), LOCAL,
              3000, 500, 10.0, -9999)
results['datumPastGap'] = run([other_datum, apart, coarse])
results['outsideFine'] = run([level, coarse], lng=LNG + 0.5)
try:
    run([level, coarse], lng=LNG + 50)
    results['noData'] = None
except RuntimeError as e:
    results['noData'] = str(e)



def sightmap_cases():
    """Fraction of the viewport lit by a source 3 degrees high."""
    from sightmap import _merged_marcher, open_dem_composite

    def lit(paths, bounds, geographic=False, reach=40000.0, az=90.0):
        march, rows, cols, info = _merged_marcher(
            paths, bounds, geographic, reach, 100, 2.0, 0.0,
            [R / 1000.0] * 3, 0.0)
        grid = march(None, az, 3.0)
        return {'lit': float((grid == 1).mean()),
                'nodata': float((grid == 9).mean()), 'shape': [rows, cols],
                'bounds': info['projBounds'] or info['bounds'],
                'warnings': info['warnings']}

    view = [-500.0, -500.0, 500.0, 500.0]
    half = 500.0 / M_PER_DEG
    degrees = [LNG - half, LAT - half, LNG + half, LAT + half]
    west = [LNG - 360 - half, LAT - half, LNG - 360 + half, LAT + half]
    found = {
        'fineOnly': lit([level], view),
        'towardRidge': lit([level, coarse], view),
        'awayFromRidge': lit([level, coarse], view, az=270.0),
        'noReach': lit([level, coarse], view, reach=0.0),
        'overEdge': lit([level, coarse], [500.0, -500.0, 1500.0, 500.0],
                        az=270.0),
        'degrees': lit([level, coarse], degrees, geographic=True),
        'coarseFirst': lit([coarse, level], degrees, geographic=True),
        'otherWrap': lit([coarse, level], west, geographic=True),
        'datum': lit([level, other_datum], view),
    }
    try:
        lit([level, coarse], [9e5, 9e5, 9.1e5, 9.1e5])
    except RuntimeError as e:
        found['noOverlap'] = str(e)

    # Heights equal to the latitude show which rows a polar viewport gets.
    lats = np.tile((90 - (np.arange(200) + 0.5) * 0.1)[:, None], (1, 400))
    north = write('north.tif', lats.astype(np.float32), GEOGRAPHIC,
                  0, 90, 0.1, -9999)
    south = write('south.tif', -lats[::-1].astype(np.float32), GEOGRAPHIC,
                  0, -70, 0.1, -9999)
    for name, path, box in (('northPole', north, [5, 83.33, 25, 90]),
                            ('southPole', south, [5, -90, 25, -83.33])):
        view = MergedView([path], box, True, 50000.0, 97)
        rows = view.levels[0].heights[view.off_row:, view.off_col + 3]
        found[name] = [float(rows[0]), float(rows[view.rows - 1])]

    # Heights equal to the easting show where a composite really is.
    n = 400
    eastings = np.tile(-1000 + (np.arange(n) + 0.5) * 5.0, (n, 1))
    slope = write('slope.tif', eastings.astype(np.float32), LOCAL,
                  -1000, 1000, 5.0, -9999)
    for name, box in (('pastEdge', [-900, -200, -500, 200]),
                      ('viewPastEdge', [-1200, -200, -800, 200])):
        dem, _, _, _, row, col, rows, cols, bounds = open_dem_composite(
            slope, 256, box, 300.0)
        part = dem[row:row + rows, col:col + cols]
        found[name] = {'bounds': bounds, 'west': float(part[0, 0]),
                       'east': float(part[0, -1])}
    return found


try:
    import numba  # noqa: F401
    import spiceypy  # noqa: F401
except ImportError:
    results['sightmap'] = None
else:
    results['sightmap'] = sightmap_cases()

print(json.dumps(results))
