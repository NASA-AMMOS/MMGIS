import { test, expect } from '@playwright/test';
import { execFileSync, spawnSync } from 'child_process';
import path from 'path';
import validateMergeDems from '../validateMergeDems.js';

const cases = path.join(__dirname, 'merged_terrain_cases.py');

test.describe('Merged terrain', { tag: '@unit' }, () => {
  let r;

  test.beforeAll(() => {
    const probe = spawnSync('python', ['-c', 'import numpy; from osgeo import gdal']);
    test.skip(probe.status !== 0, 'SKIP: python with GDAL and NumPy is not available');
    r = JSON.parse(execFileSync('python', [cases], { encoding: 'utf8' }));
  });

  test('terrain beyond the fine DEM comes from the coarse one', () => {
    // 2 km ridge about 20 km east; 0-360 longitudes and a 0.5 band scale.
    expect(r.fineOnly.el[1]).toBeLessThan(0);
    expect(r.merged.el[1]).toBeGreaterThan(5.4);
    expect(r.merged.el[1]).toBeLessThan(6.1);
    expect(r.merged.dist[1]).toBeGreaterThan(18500);
    expect(r.merged.dist[1]).toBeLessThan(21500);
    expect(r.merged.el[3]).toBeLessThan(0);
  });

  test('the finest DEM sets the cell size whatever the order', () => {
    expect(r.merged.cells[0]).toBeCloseTo(5, 3);
    expect(r.reordered.el).toEqual(r.merged.el);
  });

  test('a small height difference at a DEM edge is blended, not a cliff', () => {
    // Standing 100 m from the edge of a DEM that is 3 m higher.
    expect(Math.max(...r.raised.el.filter((_, i) => i !== 1))).toBeLessThan(0.5);
    expect(r.raised.warnings).toEqual([]);
  });

  test('a large height difference is reported by DEM index', () => {
    expect(r.merged.warnings).toEqual([]);
    expect(r.datum.warnings).toEqual([{ dem: 1, otherDem: 0, medianDifference: 1000 }]);
  });

  test('a very coarse DEM does not blend into the middle of a fine one', () => {
    expect(r.datum.ground).toBeCloseTo(1100, 1);
  });

  test('observers outside the fine DEM stand on the coarse one', () => {
    expect(r.outsideFine.ground).toBeCloseTo(100, 1);
  });

  test('observers outside every DEM get an error', () => {
    expect(r.noData).toBe('None of the selected DEMs has data at this location.');
  });
});

test.describe('validateMergeDems', { tag: '@unit' }, () => {
  test('is optional', () => {
    expect(validateMergeDems(undefined)).toEqual({ resolved: [] });
  });

  test('resolves paths under /Missions', () => {
    const { resolved } = validateMergeDems(['/Missions/a/x.tif', 'Missions/b/y.tif']);
    expect(resolved.length).toBe(2);
    expect(resolved[0]).toContain(path.join('Missions', 'a', 'x.tif'));
  });

  test('rejects non-arrays, long lists and paths outside /Missions', () => {
    expect(validateMergeDems('/Missions/a.tif').error).toContain('array');
    expect(validateMergeDems(Array(9).fill('/Missions/a.tif')).error).toContain('at most 8');
    expect(validateMergeDems(['/Missions/a.tif', '/etc/passwd']).error).toContain('/Missions');
    expect(validateMergeDems(['/Missions/%2e%2e/%2e%2e/etc/passwd']).error).toBeTruthy();
  });
});
