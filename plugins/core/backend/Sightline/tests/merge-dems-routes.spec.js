import { test, expect } from '@playwright/test';
const express = require('express');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROUTES = ['horizonprofile', 'visibility', 'sightmap'];
// Both need a database.
const STUBS = {
  [require.resolve('../../Config/routes/configs')]: {
    canReadMissionPath: async (_req, p) => !p.includes(`${path.sep}secret${path.sep}`),
  },
  [require.resolve('../../../../../API/permissions/authorize')]: {
    authorize: { inHandler: () => (_req, _res, next) => next() },
  },
};
const routePaths = ROUTES.map((name) => require.resolve(`../routes/${name}`));
const MAIN = '/Missions/open/a.tif';
const MERGE = ['/Missions/open/b.tif', '/Missions/open/c.tif'];

// Reports how it was called, in place of the real scripts.
const FAKE_PYTHON = `#!${process.execPath}
const args = process.argv.slice(3);
if (args.length) console.log(JSON.stringify({ path: args[0], mergeDems: JSON.parse(args[8]) }));
else console.log(require('fs').readFileSync(0, 'utf8'));
`;

const listen = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(server));
  });
const urlOf = (server) => `http://127.0.0.1:${server.address().port}`;

test.describe('Merged DEMs in the Sightline routes', { tag: '@unit' }, () => {
  test.describe.configure({ mode: 'serial' });

  const savedEnv = { ...process.env };
  const savedModules = {};
  let app, compute, computeCalls, computeReply, bin;

  test.beforeAll(async () => {
    for (const file of [...Object.keys(STUBS), ...routePaths]) {
      savedModules[file] = require.cache[file];
      delete require.cache[file];
    }
    for (const [file, exports] of Object.entries(STUBS)) {
      require.cache[file] = { id: file, filename: file, loaded: true, exports };
    }
    bin = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-python-'));
    fs.writeFileSync(path.join(bin, 'python'), FAKE_PYTHON, { mode: 0o755 });
    process.env.PATH = bin + path.delimiter + process.env.PATH;

    compute = await listen((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const payload = JSON.parse(Buffer.concat(chunks).toString());
        computeCalls.push({ url: decodeURIComponent(req.url), payload });
        res.end(JSON.stringify(computeReply || payload) + '\n');
      });
    });

    const router = express();
    router.use(express.json());
    for (const file of routePaths) router.use(require(file));
    app = await listen(router);
  });

  test.beforeEach(() => {
    computeCalls = [];
    computeReply = null;
    delete process.env.MMGIS_COMPUTE_URL;
  });

  test.afterAll(() => {
    app?.close();
    compute?.close();
    if (bin) fs.rmSync(bin, { recursive: true, force: true });
    for (const key of ['PATH', 'MMGIS_COMPUTE_URL']) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    for (const [file, module] of Object.entries(savedModules)) {
      if (module) require.cache[file] = module;
      else delete require.cache[file];
    }
  });

  async function post(route, extra = {}) {
    const response = await fetch(`${urlOf(app)}/${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        [route === 'horizonprofile' ? 'path' : 'dem']: MAIN,
        lat: 1,
        lng: 2,
        target: 'SUN',
        time: '2027-01-01 00:00:00 UTC',
        ...(route === 'visibility' || extra.batch
          ? { startTime: '2027-01-01T00:00:00Z', endTime: '2027-01-01T01:00:00Z', stepSeconds: 3600 }
          : {}),
        mergeDems: MERGE,
        ...extra,
      }),
    });
    return { status: response.status, body: await response.json() };
  }

  const requests = [...ROUTES.map((route) => [route, {}]), ['sightmap', { batch: true }]];

  for (const [route, extra] of requests) {
    const name = extra.batch ? `${route} sweep` : route;

    test(`${name}: every DEM needs mission access and a plain raster`, async () => {
      for (const url of ['', urlOf(compute)]) {
        process.env.MMGIS_COMPUTE_URL = url;
        const denied = await post(route, {
          ...extra,
          mergeDems: [MERGE[0], '/Missions/secret/d.tif'],
        });
        expect(denied).toEqual({ status: 403, body: { error: true, message: 'Unauthorized' } });

        const vrt = await post(route, { ...extra, mergeDems: [MERGE[0], '/Missions/open/d.vrt'] });
        expect(vrt.status).toBe(400);
        expect(vrt.body.message).toContain('not permitted');

        const outside = await post(route, { ...extra, mergeDems: [MERGE[0], '/etc/passwd'] });
        expect(outside.status).toBe(400);
      }
      expect(computeCalls).toEqual([]);
    });

    test(`${name}: the script and mmgis-compute get the same DEMs`, async () => {
      const scripted = await post(route, extra);
      expect(scripted.status).toBe(200);
      expect(computeCalls).toEqual([]);

      process.env.MMGIS_COMPUTE_URL = urlOf(compute);
      const computed = await post(route, extra);
      expect(computed.status).toBe(200);
      expect(computeCalls.map((c) => c.url)).toEqual([
        extra.batch ? '/stream/core-sightline:sightmap_batch' : `/run/core-sightline:${route}`,
      ]);

      const { payload } = computeCalls[0];
      expect(payload.mergeDems.map((p) => path.basename(p))).toEqual(['b.tif', 'c.tif']);
      expect(payload).toMatchObject(scripted.body);
    });
  }

  test('horizonprofile: errors about the DEMs keep their message', async () => {
    process.env.MMGIS_COMPUTE_URL = urlOf(compute);
    computeReply = { error: true, message: 'None of the selected DEMs has data at this location.' };
    expect(await post('horizonprofile')).toEqual({ status: 400, body: computeReply });
  });
});
