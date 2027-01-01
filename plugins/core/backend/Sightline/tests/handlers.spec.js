import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';

const OPERATIONS = ['horizonprofile', 'visibility', 'sightmap', 'sightmap_batch'];

test.describe('mmgis-compute handlers with merged DEMs', { tag: '@unit' }, () => {
  let r;

  test.beforeAll(() => {
    test.setTimeout(180000);
    const probe = spawnSync('python', ['-c', 'import numpy, numba, spiceypy; from osgeo import gdal']);
    test.skip(probe.status !== 0, 'SKIP: python with GDAL, NumPy, Numba and SpiceyPy is not available');
    r = JSON.parse(
      execFileSync('python', [path.join(__dirname, 'handlers_cases.py')], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
    );
  });

  for (const op of OPERATIONS) {
    test(`${op}: same results and errors as the script`, () => {
      const { cases } = r[op];
      for (const name of Object.keys(cases)) {
        expect(cases[name].handler, name).toEqual(cases[name].script);
      }
      expect(cases.merged.handler).not.toEqual(cases.single.handler);
      expect([cases.noData.handler].flat()).toEqual([
        { error: true, message: expect.stringContaining('None of the selected DEMs') },
      ]);
    });

    test(`${op}: every merged DEM path is validated`, () => {
      const { rejected } = r[op];
      expect(rejected.outside).toBe('DEM path must be inside Missions/');
      expect(rejected.traversal).toBe('DEM path must be inside Missions/');
      expect(rejected.remote).toBe('Remote DEM path is not allowlisted');
      expect(rejected.vrt).toContain('not permitted');
      expect(rejected.disguised).toContain('not permitted');
      expect(rejected.tooMany).toBe('Invalid mergeDems');
      expect(rejected.notAList).toBe('Invalid mergeDems');
    });
  }

  test('the horizon script does not decode its DEM path again', () => {
    expect(r.encodedPath).not.toContain('horizonProfile');
  });
});
