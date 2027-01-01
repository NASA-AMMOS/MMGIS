"""Runs the mmgis-compute handlers and the scripts on the same requests, in a
throwaway copy of the folder layout. Prints one JSON object of results."""
import json
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np
from osgeo import gdal, osr

root = os.path.realpath(tempfile.mkdtemp())
plugin = os.path.join('plugins', 'core', 'backend', 'Sightline', 'scripts')
scripts = os.path.join(root, plugin)
shutil.copytree(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                             '..', 'scripts'), scripts,
                ignore=shutil.ignore_patterns('__pycache__'))
missions = os.path.join(root, 'Missions', 'Test')
kernels = os.path.join(root, 'spice', 'kernels')
os.makedirs(missions)
os.makedirs(kernels)
with open(os.path.join(kernels, 'radii.tpc'), 'w') as f:
    f.write('KPL/PCK\n\\begindata\nBODY499_RADII = ( 3396.19 3396.19 3396.19 )\n'
            '\\begintext\n')

sys.path.insert(0, scripts)
import handlers  # noqa: E402

R = 3396190.0
PROJ = '+proj=stere +lat_0=10 +lon_0=20 +R=%f +units=m +no_defs' % R


def write(name, heights, half, cell):
    path = os.path.join(missions, name)
    ds = gdal.GetDriverByName('MEM').Create('', *heights.shape[::-1], 1,
                                            gdal.GDT_Float32)
    srs = osr.SpatialReference()
    srs.ImportFromProj4(PROJ)
    ds.SetProjection(srs.ExportToWkt())
    ds.SetGeoTransform((-half, cell, 0, half, 0, -cell))
    ds.GetRasterBand(1).SetNoDataValue(-9999)
    ds.GetRasterBand(1).WriteArray(heights)
    gdal.Translate(path, ds, format='COG')
    return path


fine = write('fine.tif', np.full((200, 200), 100, np.float32), 1000, 10.0)
ridge = np.full((400, 400), 150, np.float32)
ridge[:, 290:310] = 2100
coarse = write('coarse.tif', ridge, 40000, 200.0)
vrt = os.path.join(missions, 'indirect.vrt')
gdal.Translate(vrt, fine, format='VRT')
disguised = os.path.join(missions, 'disguised.tif')
shutil.copy(vrt, disguised)
outside = os.path.join(root, 'outside.tif')
shutil.copy(fine, outside)

in_degrees = os.path.join(missions, 'degrees.tif')
gdal.Warp(in_degrees, coarse, format='COG', dstSRS='+proj=longlat +R=%f +no_defs' % R)

place = {'lat': 10.0, 'lng': 20.0, 'planetRadius': R}
source = {'target': 'SUN', 'obsBody': 'MARS', 'obsRefFrame': 'IAU_MARS',
          'isCustom': 'true', 'customAz': 90, 'customEl': 3}
times = {'startTime': '2027-01-01T00:00:00Z',
         'endTime': '2027-01-01T02:00:00Z', 'stepSeconds': 3600}
view = {'maxOutputDim': 50, 'shadowReach': 30,
        'viewportBounds': '-500,-500,500,500'}
degrees = {**view, 'viewportGeoBounds': '19.99,9.99,20.01,10.01'}
del degrees['viewportBounds']

REQUESTS = {
    'horizonprofile': {'path': fine, **place, 'observerHeight': 2,
                       'numAzimuths': 8, 'maxRadius': 30000},
    'visibility': {'dem': fine, **place, **source, **times, 'height': 2,
                   'maxRadius': 30000},
    'sightmap': {'dem': fine, **place, **source, **view, 'height': 2,
                 'time': '2027-01-01 00:00:00 UTC'},
    'sightmap_batch': {'dem': fine, **place, **source, **times, **view,
                       'height': 2},
}


def handled(op, payload):
    result = handlers.HANDLERS[op](payload)
    if op == 'sightmap_batch':
        return [json.loads(line) for line in result]
    return json.loads(json.dumps(result))


def scripted(op, payload):
    script = {'horizonprofile': 'HorizonProfile.py',
              'visibility': 'visibility.py'}.get(op, 'sightmap.py')
    args = [sys.executable, os.path.join(scripts, script)]
    stdin = json.dumps(payload)
    if op == 'horizonprofile':
        args += [str(payload[k]) for k in (
            'path', 'lat', 'lng', 'observerHeight', 'numAzimuths',
            'maxRadius')] + ['0', str(payload['planetRadius']),
                             json.dumps(payload.get('mergeDems', []))]
        stdin = None
    out = subprocess.run(args, input=stdin, capture_output=True,
                         text=True).stdout
    lines = [json.loads(line) for line in out.splitlines()]
    return lines if op == 'sightmap_batch' else lines[0]


def rejection(op, payload):
    try:
        return handled(op, payload)
    except ValueError as e:
        return str(e)


results = {}
for op, payload in REQUESTS.items():
    cases = {'merged': {**payload, 'mergeDems': [coarse]}, 'single': payload}
    if op.startswith('sightmap'):
        cases['degrees'] = {**{k: v for k, v in payload.items()
                               if k != 'viewportBounds'},
                            **degrees, 'mergeDems': [coarse]}
    main = 'path' if op == 'horizonprofile' else 'dem'
    in_deg = {**{k: v for k, v in payload.items() if k != 'viewportBounds'},
              main: in_degrees}
    cases['singleInDegrees'] = in_deg
    cases['mergedInDegrees'] = {**in_deg, 'mergeDems': [fine]}
    far = ({'viewportBounds': '900000,900000,910000,910000'}
           if op.startswith('sightmap') else {'lat': -60.0})
    cases['noData'] = {**payload, 'mergeDems': [coarse], **far}
    results[op] = {
        'cases': {name: {'handler': handled(op, p), 'script': scripted(op, p)}
                  for name, p in cases.items()},
        'rejected': {name: rejection(op, {**payload, 'mergeDems': merge})
                     for name, merge in {
                         'outside': [coarse, outside],
                         'traversal': [coarse,
                                       missions + '/../../outside.tif'],
                         'remote': [coarse, '/vsicurl/https://a.b/c.tif'],
                         'vrt': [coarse, vrt],
                         'disguised': [coarse, disguised],
                         'tooMany': [coarse] * 9,
                         'notAList': coarse,
                     }.items()},
    }

# The access check sees this path as written, so the script must not decode it.
encoded = subprocess.run(
    [sys.executable, os.path.join(scripts, 'HorizonProfile.py'),
     os.path.join(root, 'Missions', 'Other', '%2e%2e', 'Test', 'fine.tif'),
     '10', '20', '2'], capture_output=True, text=True)
results['encodedPath'] = encoded.stdout

shutil.rmtree(root)
print(json.dumps(results))
