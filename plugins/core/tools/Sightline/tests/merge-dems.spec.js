import { test, expect } from '@playwright/test';
import { buildMergeOptions, getElementDems } from '../store.js';

const vars = {
  dems: [
    { name: 'Wide', path: 'wide.tif' },
    { name: 'Wide again', path: 'wide.tif' },
    { name: 'Medium', path: 'medium.tif' },
    { name: 'Fine', path: 'fine.tif' },
  ],
};
const paths = (el) => getElementDems(vars, el).mergeDems.map((d) => d.path);

test.describe('Sightline merged DEMs', { tag: '@unit' }, () => {
  test('nothing is merged by default', () => {
    expect(paths({ demIndex: 3 })).toEqual([]);
    expect(paths({ demIndex: 3, mergeDem: 'none' })).toEqual([]);
  });

  test('one DEM or all other DEMs can be merged, each file once', () => {
    expect(paths({ demIndex: 3, mergeDem: '2' })).toEqual(['medium.tif']);
    expect(paths({ demIndex: 3, mergeDem: 'all' })).toEqual(['wide.tif', 'medium.tif']);
    expect(paths({ demIndex: 1, mergeDem: 'all' })).toEqual(['medium.tif', 'fine.tif']);
  });

  test('a DEM is never merged with itself', () => {
    expect(paths({ demIndex: 2, mergeDem: '2' })).toEqual([]);
  });

  test('options leave out repeats, and "All DEMs" when only one other exists', () => {
    const labels = (dems, i) => buildMergeOptions(dems, i).map((o) => o.label);
    expect(labels(vars.dems, 0)).toEqual(['None', 'Medium', 'Fine', 'All DEMs']);
    expect(labels(vars.dems.slice(1, 3), 0)).toEqual(['None', 'Medium']);
    expect(labels(vars.dems.slice(0, 2), 0)).toEqual([]);
    expect(labels([], 0)).toEqual([]);
  });

  test('"All DEMs" is only offered while the server accepts that many', () => {
    const last = (n) =>
      buildMergeOptions(Array.from({ length: n }, (_, i) => ({ name: `D${i}`, path: `${i}.tif` })), 0).pop();
    expect(last(9).value).toBe('all');
    expect(last(10).value).toBe('9');
  });

  test('the legacy single DEM has nothing to merge', () => {
    const { dem, mergeDems } = getElementDems({ dem: 'a.tif' }, { demIndex: 0, mergeDem: 'all' });
    expect(dem.path).toBe('a.tif');
    expect(mergeDems).toEqual([]);
  });
});
