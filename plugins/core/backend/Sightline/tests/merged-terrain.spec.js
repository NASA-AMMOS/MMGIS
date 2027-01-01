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

  test('a DEM in between that does not overlap does not hide a height difference', () => {
    expect(r.datumPastGap.warnings).toEqual([{ dem: 0, otherDem: 2, medianDifference: 1000 }]);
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

test.describe('Merged sightmap', { tag: '@unit' }, () => {
  let r;

  test.beforeAll(() => {
    const probe = spawnSync('python', ['-c', 'import numpy, numba, spiceypy; from osgeo import gdal']);
    test.skip(probe.status !== 0, 'SKIP: python with GDAL, NumPy, Numba and SpiceyPy is not available');
    r = JSON.parse(execFileSync('python', [cases], { encoding: 'utf8' })).sightmap;
  });

  test('terrain of the coarse DEM shadows cells of the fine one', () => {
    // The ridge stands about 5.5 degrees above the horizon; the source, 3.
    expect(r.fineOnly.lit).toBe(1);
    expect(r.towardRidge.lit).toBe(0);
    expect(r.awayFromRidge.lit).toBe(1);
  });

  test('only terrain within the shadow reach counts', () => {
    expect(r.noReach.lit).toBe(1);
  });

  test('the map continues past the fine DEM', () => {
    expect(r.overEdge.nodata).toBe(0);
    expect(r.overEdge.lit).toBe(1);
    r.overEdge.bounds.forEach((v, i) => expect(v).toBeCloseTo([500, -500, 1500, 500][i], 0));
  });

  test('viewports in degrees work, whatever the longitude range', () => {
    for (const c of [r.degrees, r.coarseFirst, r.otherWrap]) {
      expect(c.lit).toBe(0);
      expect(c.nodata).toBe(0);
    }
    expect(r.degrees.bounds[0]).toBeCloseTo(200 - 500 / 59275, 3);
    expect(r.otherWrap.bounds[0]).toBeCloseTo(-160 - 500 / 59275, 3);
  });

  test('viewports reaching a pole keep their rows', () => {
    expect(r.northPole[0]).toBeCloseTo(89.95, 1);
    expect(r.northPole[1]).toBeCloseTo(83.35, 1);
    expect(r.southPole[0]).toBeCloseTo(-83.35, 1);
    expect(r.southPole[1]).toBeCloseTo(-89.95, 1);
  });

  test('height mismatches and empty views are reported', () => {
    expect(r.towardRidge.warnings).toEqual([]);
    expect(r.datum.warnings.length).toBe(1);
    expect(r.noOverlap).toBe('None of the selected DEMs covers the map view.');
  });

  test('one DEM: a shadow reach past its edge does not move the viewport', () => {
    expect(r.pastEdge.bounds).toEqual([-900, -200, -500, 200]);
    expect(r.pastEdge.west).toBeCloseTo(-897.5, 1);
    expect(r.pastEdge.east).toBeCloseTo(-502.5, 1);
    expect(r.viewPastEdge.bounds).toEqual([-1000, -200, -800, 200]);
    expect(r.viewPastEdge.west).toBeCloseTo(-997.5, 1);
  });
});

test.describe('validateMergeDems', { tag: '@unit' }, () => {
  const allow = async () => true;

  test('is optional', async () => {
    expect(await validateMergeDems(undefined, allow)).toEqual({ resolved: [] });
  });

  test('resolves paths under /Missions', async () => {
    const { resolved } = await validateMergeDems(['/Missions/a/x.tif', 'Missions/b/y.tif'], allow);
    expect(resolved.length).toBe(2);
    expect(resolved[0]).toContain(path.join('Missions', 'a', 'x.tif'));
  });

  test('rejects non-arrays, long lists and paths outside /Missions', async () => {
    const error = async (dems) => (await validateMergeDems(dems, allow)).error;
    expect(await error('/Missions/a.tif')).toContain('array');
    expect(await error(Array(9).fill('/Missions/a.tif'))).toContain('at most 8');
    expect(await error(['/Missions/a.tif', '/etc/passwd'])).toContain('/Missions');
    expect(await error(['/Missions/%2e%2e/%2e%2e/etc/passwd'])).toBeTruthy();
  });

  test('rejects any DEM the requester may not read', async () => {
    const canRead = async (p) => !p.includes('secret');
    expect(await validateMergeDems(['/Missions/a/x.tif', '/Missions/secret/y.tif'], canRead)).toEqual({
      status: 403,
      error: 'Unauthorized',
    });
  });

  test('rejects VRT and XML descriptors', async () => {
    const r = await validateMergeDems(['/Missions/a/x.tif', '/Missions/a/y.vrt'], allow);
    expect(r.status).toBe(400);
    expect(r.error).toContain('not permitted');
  });
});
