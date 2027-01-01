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
    for (const side of ['east', 'north']) {
      test(`distances use the radius of the DEM's own body (${body}, wall to the ${side})`, () => {
        const r = results[body][side];
        const wallAngle = (Math.atan2(1000, r.expectedDist) * 180) / Math.PI;
        // Rays skip cells as they go, so the wall is hit up to 6 cells late.
        expect(r.dist / r.expectedDist).toBeGreaterThan(0.99);
        expect(r.dist / r.expectedDist).toBeLessThan(1.07);
        expect(r.el / wallAngle).toBeGreaterThan(0.93);
        expect(r.el / wallAngle).toBeLessThan(1.01);
        expect(r.sweepEl / wallAngle).toBeGreaterThan(0.93);
        expect(r.sweepEl / wallAngle).toBeLessThan(1.01);
        expect(r.litBelowWall).toBe(false);
        expect(r.litAboveWall).toBe(true);
      });

      test(`merged DEMs use the radius of their own body (${body}, wall to the ${side})`, () => {
        const r = results.merged[body][side];
        const wallAngle = (Math.atan2(1000, r.expectedDist) * 180) / Math.PI;
        expect(r.dist / r.expectedDist).toBeGreaterThan(0.97);
        expect(r.dist / r.expectedDist).toBeLessThan(1.03);
        for (const el of [r.el, r.sweepEl]) {
          expect(el / wallAngle).toBeGreaterThan(0.97);
          expect(el / wallAngle).toBeLessThan(1.03);
        }
        expect(r.litBelowWall).toBe(false);
        expect(r.litAboveWall).toBe(true);
      });

      test(`terrain past the maximum distance is ignored (${body}, wall to the ${side})`, () => {
        const r = results[body][side];
        expect(r.elOutOfRange).toBeLessThan(0.1);
        expect(r.sweepElOutOfRange).toBeLessThan(0.1);
      });
    }
  }

  test('the maximum distance is kept when the observer is far from the middle of the DEM', () => {
    expect(results.tall.el).toBeGreaterThan(2);
    expect(results.tall.sweepEl).toBeGreaterThan(2);
  });

  for (const scene of [
    'wide pixels, wall to the east',
    'wide pixels, wall to the north',
    'tall pixels, wall to the north',
    '89.9 degrees north, wall to the east',
    '89.9 degrees north, square pixels, wall to the east',
  ]) {
    test(`a wall only blocks sources below its top (${scene})`, () => {
      expect(results[scene].below).toBe(false);
      expect(results[scene].above).toBe(true);
    });
  }

  test('the horizon near a pole is found without reading every column', () => {
    expect(results.pole.cellsRead).toBeLessThan(results.pole.cellsInWindow / 5);
    expect(results.pole.dist).toBeGreaterThan(9900);
    expect(results.pole.dist).toBeLessThan(10700);
    // Needs the height of the observer's exact cell, 500 m above its neighbors.
    expect(results.pole.el / results.pole.expectedEl).toBeGreaterThan(0.93);
    expect(results.pole.el / results.pole.expectedEl).toBeLessThan(1.01);
  });

  test('observers just outside the DEM get an empty horizon', () => {
    for (const profile of results.pole.outside)
      expect(profile).toEqual([[0, 0, 0], [90, 0, 0], [180, 0, 0], [270, 0, 0]]);
  });

  test('observers in the first row at the pole still see terrain', () => {
    expect(results.pole.elAtPole).toBeGreaterThan(0);
  });
});
