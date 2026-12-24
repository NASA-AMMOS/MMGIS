import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';

const cases = path.join(__dirname, 'planet_radius_cases.py');

test.describe('DEMs stored in degrees', { tag: '@unit' }, () => {
  let results;

  test.beforeAll(() => {
    const probe = spawnSync('python', ['-c', 'import numpy, numba, spiceypy; from osgeo import gdal']);
    test.skip(probe.status !== 0, 'SKIP: python with GDAL, NumPy, Numba and SpiceyPy is not available');
    results = JSON.parse(execFileSync('python', [cases], { encoding: 'utf8' }));
  });

  for (const body of ['earth', 'mars', 'moon']) {
    test(`distances use the radius of the DEM's own body (${body})`, () => {
      const r = results[body];
      const wallAngle = (Math.atan2(1000, r.expectedDist) * 180) / Math.PI;
      // Rays skip cells as they go, so the wall is hit up to 6 cells late.
      expect(r.dist / r.expectedDist).toBeGreaterThan(0.99);
      expect(r.dist / r.expectedDist).toBeLessThan(1.07);
      expect(r.el / wallAngle).toBeGreaterThan(0.93);
      expect(r.el / wallAngle).toBeLessThan(1.01);
      expect(r.sweepEl / wallAngle).toBeGreaterThan(0.93);
      expect(r.sweepEl / wallAngle).toBeLessThan(1.01);
      expect(r.pixelScale / r.expectedPixelScale).toBeCloseTo(1, 3);
    });
  }
});
