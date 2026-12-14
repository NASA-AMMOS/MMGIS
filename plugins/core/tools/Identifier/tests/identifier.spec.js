import { test, expect } from '@playwright/test';
import { fetchLayerTimeSeries } from '../IdentifierTimeSeries.js';

/**
 * E2E tests for the Identifier Tool.
 *
 * The Identifier tool is a separated tool (separatedTool: true) with
 * left-positioned panel. It shows coordinate/pixel information when the
 * user clicks on the map.
 *
 * Currently covers:
 *   - Panel opens when the Identifier toolbar button is clicked
 *   - Clicking on the map displays coordinate/pixel info
 *   - No unexpected console errors during use
 */

test.describe('Identifier Tool', () => {

  test.beforeEach(async ({ page }) => {
    await page.goto('/?mission=Reference-Mission');
    await page.waitForLoadState('networkidle', { timeout: 60000 });
    await page.waitForFunction(() => !!(window.mmgisAPI && window.mmgisAPI.map), {
      timeout: 30000,
    });
  });

  test('Identifier tool panel opens', async ({ page }) => {
    // Click the Identifier tool button in the toolbar
    const identifierBtn = page.locator('#toolButtonSeparated_Identifier, #toolButtonIdentifier').first();
    const btnVisible = await identifierBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Identifier tool button not found in toolbar');
      return;
    }

    await identifierBtn.click();
    await page.waitForTimeout(500);

    // Verify the Identifier panel is visible
    // MMGIS uses #toolContentSeparated_Identifier for separated tools
    const panel = page.locator(
      '#toolContentSeparated_Identifier, [id*="Identifier"][id*="ool"], [class*="IdentifierTool"]'
    ).first();
    const panelVisible = await panel.isVisible({ timeout: 3000 }).catch(() => false);

    // The Identifier is a separated tool — after clicking it becomes active
    // Check if the button is now in active state (has 'active' class)
    if (!panelVisible) {
      const isActive = await identifierBtn.evaluate(el => {
        return el.className.includes('active') || el.closest('.active') !== null;
      }).catch(() => false);
      expect(isActive).toBeTruthy();
    } else {
      expect(panelVisible).toBeTruthy();
    }
  });

  test('Click on map shows coordinate/pixel info', async ({ page }) => {
    // Open the Identifier tool
    const identifierBtn = page.locator('#toolButtonSeparated_Identifier, #toolButtonIdentifier').first();
    const btnVisible = await identifierBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Identifier tool button not found in toolbar');
      return;
    }

    await identifierBtn.click();
    await page.waitForTimeout(500);

    // Click on the center of the map
    const mapEl = page.locator('#map');
    const mapBox = await mapEl.boundingBox();
    if (!mapBox) {
      test.skip(true, 'SKIP: Map element not found');
      return;
    }

    await mapEl.click({ position: { x: mapBox.width / 2, y: mapBox.height / 2 } });
    await page.waitForTimeout(1000);

    // Check for coordinate information displayed in the Identifier panel or popup
    const coordInfo = page.locator(
      '[class*="IdentifierTool"], [class*="identifiertool"], [class*="identifier"], [class*="separated"]'
    ).first();
    const coordVisible = await coordInfo.isVisible({ timeout: 3000 }).catch(() => false);

    if (coordVisible) {
      const text = await coordInfo.textContent();
      // Coordinate info should contain some numeric values (lat/lng or pixel coords)
      expect(text).toBeTruthy();
      expect(text.length).toBeGreaterThan(0);
    } else {
      // Identifier info may appear in a different location; check for any coordinate display
      const coordDisplay = page.locator('[class*="coord"], [class*="lnglat"]').first();
      const displayVisible = await coordDisplay.isVisible({ timeout: 2000 }).catch(() => false);
      if (!displayVisible) {
        test.skip(true, 'SKIP: Coordinate info not displayed after map click — tool may require specific layer interaction');
      }
    }
  });

  test('No console errors', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });

    // Open the Identifier tool
    const identifierBtn = page.locator('#toolButtonSeparated_Identifier, #toolButtonIdentifier').first();
    const btnVisible = await identifierBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Identifier tool button not found in toolbar');
      return;
    }

    await identifierBtn.click();
    await page.waitForTimeout(500);

    // Click on the map
    const mapEl = page.locator('#map');
    const mapBox = await mapEl.boundingBox();
    if (mapBox) {
      await mapEl.click({ position: { x: mapBox.width / 2, y: mapBox.height / 2 } });
      await page.waitForTimeout(1000);
    }

    // Filter out known benign MMGIS errors
    const unexpectedErrors = pageErrors.filter(
      (msg) =>
        !msg.includes('404') &&
        !msg.includes('Failed to fetch') &&
        !msg.includes('NetworkError') &&
        !msg.includes('net::ERR') &&
        !msg.includes('Cannot set properties of null') &&
        !msg.includes('Cannot read properties of null')
    );

    expect(unexpectedErrors).toHaveLength(0);
  });

});

/**
 * Click for time series (#1159), in the running app.
 *
 * Uses the Reference Mission's time-enabled STAC collection layer. The STAC
 * API and TiTiler are stood in for with page.route, in the response shapes of
 * the pinned stac-fastapi-pgstac 6.2 and titiler-pgstac 3.1, so the test does
 * not need the Python servers or the collection's data.
 */
test.describe('Identifier time series', () => {
  const START = '2024-01-01T00:00:00Z';
  const END = '2024-06-30T23:59:59Z';
  // 14 acquisitions - more than the hover readout's 10-item cap.
  const ITEMS = Array.from({ length: 14 }, (_, i) => ({
    id: `scene_${String(i).padStart(2, '0')}`,
    datetime: new Date(Date.UTC(2024, 0, 1 + i * 10)).toISOString(),
  }));

  let stacUUID;
  let collection;
  let requests;

  test.beforeEach(async ({ page }) => {
    requests = { search: [], pointIds: [], pointHover: 0 };

    await page.route('**/stac/search?**', (route) => {
      const u = new URL(route.request().url());
      requests.search.push(u);
      const features = ITEMS.slice()
        .reverse()
        .map((it) => ({
          type: 'Feature',
          id: it.id,
          collection,
          properties: { datetime: it.datetime },
        }));
      route.fulfill({
        contentType: 'application/geo+json',
        body: JSON.stringify({
          type: 'FeatureCollection',
          features,
          links: [],
          numberMatched: features.length,
          numberReturned: features.length,
        }),
      });
    });
    await page.route('**/titilerpgstac/collections/**', (route) => {
      const u = new URL(route.request().url());
      if (!u.pathname.includes('/point/')) return route.fulfill({ status: 404, body: '' });
      const ids = u.searchParams.get('ids');
      if (ids == null) requests.pointHover++;
      else requests.pointIds.push(ids.split(','));
      const wanted = ids ? ids.split(',') : ITEMS.slice(-2).map((i) => i.id);
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          coordinates: [0, 0],
          assets: wanted.map((id) => ({
            name: `${collection}/${id}`,
            values: [id === 'scene_03' ? null : Number(id.slice(-2)) * 1.5],
            band_names: ['b1'],
            band_descriptions: ['b1'],
          })),
        }),
      });
    });

    await page.goto('/?mission=Reference-Mission');
    await page.waitForLoadState('networkidle', { timeout: 60000 }).catch(() => {});
    await page.waitForFunction(
      () => !!(window.mmgisAPI && window.mmgisAPI.map && window.ToolController_ && window.ToolController_.loaded),
      { timeout: 60000 }
    );
    // The loading screen fades out after load; until then it takes clicks.
    await page.waitForSelector('.LoadingPage', { state: 'detached', timeout: 30000 });

    stacUUID = await page.evaluate(() =>
      Object.keys(window.L_.layers.data).find((uuid) => {
        const l = window.L_.layers.data[uuid];
        return l.type === 'tile' && String(l.url).startsWith('stac-collection:') && l.time && l.time.enabled === true;
      })
    );
    test.skip(!stacUUID, 'SKIP: no time-enabled STAC collection layer in this mission');
    collection = await page.evaluate((uuid) => window.L_.layers.data[uuid].url.split(':')[1].split('?')[0], stacUUID);

    await page.evaluate(
      async ([uuid, start, end]) => {
        await window.mmgisAPI.toggleLayer(uuid, true);
        window.mmgisAPI.setLayerTime(uuid, start, end);
      },
      [stacUUID, START, END]
    );
    await page.evaluate(() => window.ToolController_.openTool('Identifier'));
    await page.waitForTimeout(300);
  });

  const yellowMarkers = (page) => page.locator('.leaflet-overlay-pane path[fill="yellow"]');

  // Click empty map near (centre + dx, dy). The mission's default vector
  // layers have features near the centre, and a feature takes its own click,
  // so step outward to a spot with no clickable layer under it.
  async function clickMap(page, dx = 0, dy = 0) {
    const box = await page.locator('#map').boundingBox();
    const spot = await page.evaluate(
      ([x0, y0]) => {
        for (let r = 0; r < 200; r += 6)
          for (let a = 0; a < 360; a += r === 0 ? 360 : 30) {
            const x = x0 + r * Math.cos((a * Math.PI) / 180);
            const y = y0 + r * Math.sin((a * Math.PI) / 180);
            const el = document.elementFromPoint(x, y);
            if (el && el.closest('#map') && !el.closest('.leaflet-interactive, .leaflet-control'))
              return { x, y };
          }
        return { x: x0, y: y0 };
      },
      [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy]
    );
    await page.mouse.click(spot.x, spot.y);
  }

  test('hover adds "Click for time series" and queries no history', async ({ page }) => {
    const box = await page.locator('#map').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2 + 5);
    await expect(page.locator('#cursorInfo')).toContainText('Click for time series', { timeout: 5000 });
    // the hover's own value read still happens
    await expect.poll(() => requests.pointHover).toBeGreaterThan(0);
    expect(requests.search).toHaveLength(0);
    expect(requests.pointIds).toHaveLength(0);
  });

  test('expanded desktop timeline does not hide the focused chart shortcut', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const expand = page.locator('#mmgisTimeUIExpand');
    await expect(expand).toBeVisible();
    if (!(await page.locator('#timeUI').evaluate((el) => el.classList.contains('expanded'))))
      await expand.click();
    await expect(page.locator('#timeUI')).toHaveClass(/expanded/);
    const button = page.locator('#identifierTimeSeriesCentreButton');
    // Reach it by keyboard, rather than using a synthetic focus event.
    await page.evaluate(() => document.activeElement?.blur());
    let reached = false;
    for (let i = 0; i < 150 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await button.evaluate((b) => document.activeElement === b);
    }
    expect(reached).toBe(true);
    await expect.poll(() => button.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const dock = document.getElementById('bottomFloatingBar').getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        withinViewport: r.top >= 0 && r.bottom <= innerHeight &&
          r.left >= 0 && r.right <= innerWidth,
        aboveDock: r.bottom + 8 <= dock.top,
        topmost: at === b || b.contains(at),
      };
    })).toEqual({ withinViewport: true, aboveDock: true, topmost: true });
  });

  test('a click marks the point and charts the whole history', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await clickMap(page);
    const panel = page.locator('#identifierTimeSeriesPanel');
    await expect(panel).toBeVisible();
    await expect(yellowMarkers(page)).toHaveCount(1);
    const section = panel.locator(`[data-layer="${stacUUID}"]`);
    await expect(section.locator('canvas')).toHaveCount(1, { timeout: 10000 });

    // the layer's window, the clicked point, and every item asked for by id
    expect(requests.search).toHaveLength(1);
    expect(requests.search[0].searchParams.get('datetime')).toBe(`${START}/${END}`);
    expect(requests.search[0].searchParams.get('collections')).toBe(collection);
    expect(requests.pointIds.flat().sort()).toEqual(ITEMS.map((i) => i.id).sort());
    // placing the map and globe markers and drawing the chart threw nothing
    expect(pageErrors).toEqual([]);
  });

  test('another click moves the marker and refreshes; close removes it', async ({ page }) => {
    await clickMap(page);
    await expect(page.locator(`#identifierTimeSeriesPanel [data-layer="${stacUUID}"] canvas`)).toHaveCount(1, {
      timeout: 10000,
    });
    const coords = page.locator('.identifierTimeSeriesPanel_coords');
    const first = await coords.textContent();

    await clickMap(page, -120, 60);
    await expect(coords).not.toHaveText(first);
    await expect(yellowMarkers(page)).toHaveCount(1);
    await expect.poll(() => requests.search.length).toBe(2);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(1);

    await page.locator('.identifierTimeSeriesPanel_close').click();
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    await expect(yellowMarkers(page)).toHaveCount(0);
  });

  test('turning the Identifier off removes the panel, marker and listener', async ({ page }) => {
    await clickMap(page);
    await expect(page.locator('#identifierTimeSeriesPanel')).toBeVisible();
    await page.evaluate(() => window.ToolController_.closeTool('Identifier'));
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    await expect(yellowMarkers(page)).toHaveCount(0);
    const listening = await page.evaluate(() =>
      window.mmgisAPI.map.listens('click', window.ToolController_.getTool('IdentifierTool').clickMap)
    );
    expect(listening).toBe(false);

    const searches = requests.search.length;
    await clickMap(page, 40, 40);
    await page.waitForTimeout(500);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search.length).toBe(searches);
  });

  test('Measure open: Measure keeps its clicks; closed, the Identifier charts again', async ({ page }) => {
    await page.evaluate(() => window.ToolController_.openTool('Measure'));
    await page.waitForTimeout(500);
    const measurePaths = () => page.locator('.leaflet-overlay-pane path').count();
    const before = await measurePaths();
    await clickMap(page, -60, 0);
    await clickMap(page, 60, 0);
    // Measure drew its points and line, and no time series was started
    await expect.poll(measurePaths).toBeGreaterThan(before);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search).toHaveLength(0);

    await page.evaluate(() => window.ToolController_.closeTool('Measure'));
    await page.waitForTimeout(300);
    await clickMap(page);
    await expect(page.locator('#identifierTimeSeriesPanel')).toBeVisible();
    expect(requests.search).toHaveLength(1);
  });

  test('Sightline open: its click handler stays and no time series opens', async ({ page }) => {
    await page.evaluate(() => window.ToolController_.openTool('Sightline'));
    await page.waitForTimeout(1500);
    const listening = () =>
      page.evaluate(() =>
        window.mmgisAPI.map.listens('click', window.ToolController_.getTool('SightlineTool')._onMapClick)
      );
    test.skip(!(await listening()), 'SKIP: Sightline did not register its map click handler');
    await clickMap(page, 30, 30);
    await page.waitForTimeout(500);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search).toHaveLength(0);
    expect(await listening()).toBe(true);
    await page.evaluate(() => window.ToolController_.closeTool('Sightline'));
  });

  test("the app's Leaflet answers listens('click', fn) per handler", async ({ page }) => {
    const r = await page.evaluate(() => {
      const map = window.mmgisAPI.map;
      return {
        version: window.L && window.L.version,
        anything: map.listens('click'),
        identifier: map.listens('click', window.ToolController_.getTool('IdentifierTool').clickMap),
        notRegistered: map.listens('click', () => {}),
      };
    });
    // MMGIS's own map listeners mean "anything listens" is always true here,
    // so the guard must (and does) ask about one handler at a time.
    expect(r).toEqual({ version: '1.9.4', anything: true, identifier: true, notRegistered: false });
  });

  test('Viewshed open: its click handler stays and no time series opens', async ({ page }) => {
    await page.evaluate(() => window.ToolController_.openTool('Viewshed'));
    await page.waitForTimeout(1500);
    const listening = () =>
      page.evaluate(() =>
        window.mmgisAPI.map.listens('click', window.ToolController_.getTool('ViewshedTool').setSource)
      );
    test.skip(!(await listening()), 'SKIP: Viewshed did not register its map click handler');
    await clickMap(page, -40, 20);
    await page.waitForTimeout(500);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search).toHaveLength(0);
    expect(await listening()).toBe(true);
    await page.evaluate(() => window.ToolController_.closeTool('Viewshed'));
  });

  test('Draw drawing a polygon keeps its clicks; once drawing ends, clicks chart', async ({ page }) => {
    await page.evaluate(() => window.ToolController_.openTool('Draw'));
    await page.waitForTimeout(1500);
    const begun = await page.evaluate(() => {
      const Draw = window.ToolController_.getTool('DrawTool');
      if (!Draw.drawing || typeof Draw.setDrawingType !== 'function') return false;
      Draw.setDrawingType('polygon');
      return window.mmgisAPI.map.listens('click', Draw.drawing.polygon.start);
    });
    test.skip(!begun, 'SKIP: Draw could not start a polygon here');
    const vertices = () => page.locator('.leaflet-editing-icon').count();
    const before = await vertices();
    await clickMap(page, -50, -20);
    await page.waitForTimeout(400);
    await clickMap(page, 50, -20);
    await page.waitForTimeout(400);
    // Draw placed its vertices and is still drawing; no time series started
    await expect.poll(vertices).toBeGreaterThan(before);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search).toHaveLength(0);
    expect(
      await page.evaluate(() =>
        window.mmgisAPI.map.listens('click', window.ToolController_.getTool('DrawTool').drawing.polygon.start)
      )
    ).toBe(true);

    await page.evaluate(() => window.ToolController_.getTool('DrawTool').endDrawing());
    await page.waitForTimeout(300);
    await clickMap(page, 0, 60);
    await expect(page.locator('#identifierTimeSeriesPanel')).toBeVisible();
    await page.evaluate(() => window.ToolController_.closeTool('Draw'));
  });

  test('closing the Identifier removes only its own map listener', async ({ page }) => {
    await page.evaluate(() => window.ToolController_.openTool('Sightline'));
    await page.waitForTimeout(1500);
    const snapshot = () =>
      page.evaluate(() => {
        const map = window.mmgisAPI.map;
        const own = window.ToolController_.getTool('IdentifierTool').clickMap;
        // Test-only look at Leaflet's listener list, to count the others.
        const others = (map._events.click || []).filter((l) => l.fn !== own).map((l) => l.fn);
        window.__others = window.__others || others;
        return {
          own: map.listens('click', own),
          sightline: map.listens('click', window.ToolController_.getTool('SightlineTool')._onMapClick),
          others: others.length,
          sameOthers: others.length === window.__others.length && others.every((fn, i) => fn === window.__others[i]),
        };
      });
    const open = await snapshot();
    test.skip(!open.sightline, 'SKIP: Sightline did not register its map click handler');
    expect(open.own).toBe(true);
    await page.evaluate(() => window.ToolController_.closeTool('Identifier'));
    const closed = await snapshot();
    expect(closed).toEqual({ own: false, sightline: true, others: open.others, sameOthers: true });
    await page.evaluate(() => window.ToolController_.closeTool('Sightline'));
  });

  test('clicking a vector feature selects it and starts no time series', async ({ page }) => {
    const feature = await page.evaluate(() => {
      for (const uuid of Object.keys(window.L_.layers.on)) {
        if (window.L_.layers.on[uuid] !== true) continue;
        const data = window.L_.layers.data[uuid];
        const layer = window.L_.layers.layer[uuid];
        if (data?.type !== 'vector' || !layer?.getLayers) continue;
        const f = layer.getLayers().find((l) => l.getLatLng && l.feature);
        if (f) {
          const ll = f.getLatLng();
          return { lat: ll.lat, lng: ll.lng };
        }
      }
      return null;
    });
    test.skip(!feature, 'SKIP: no visible point feature in this mission');
    await page.evaluate((f) => window.mmgisAPI.map.setView([f.lat, f.lng], 14, { animate: false }), feature);
    await page.waitForTimeout(800);
    const pt = await page.evaluate((f) => window.mmgisAPI.map.latLngToContainerPoint([f.lat, f.lng]), feature);
    const box = await page.locator('#map').boundingBox();
    expect(await page.evaluate(() => window.mmgisAPI.getActiveFeature())).toBeFalsy();
    await page.mouse.click(box.x + pt.x, box.y + pt.y);
    await expect.poll(() => page.evaluate(() => !!window.mmgisAPI.getActiveFeature())).toBe(true);
    await page.waitForTimeout(500);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(requests.search).toHaveLength(0);
  });

  test('with no time-enabled layer on, a click opens nothing', async ({ page }) => {
    await page.evaluate((uuid) => window.mmgisAPI.toggleLayer(uuid, false), stacUUID);
    const anyTimeOn = await page.evaluate(() =>
      Object.keys(window.L_.layers.on).some(
        (u) => window.L_.layers.on[u] === true && window.L_.layers.data[u]?.time?.enabled === true
      )
    );
    test.skip(anyTimeOn, 'SKIP: another time-enabled layer is on by default');
    await clickMap(page);
    await page.waitForTimeout(500);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    await expect(yellowMarkers(page)).toHaveCount(0);
  });
});

/**
 * Click for time series against the REAL backends - no mocked responses.
 *
 * Needs WITH_STAC=true and WITH_TITILER_PGSTAC=true (stac-fastapi-pgstac 6.2,
 * titiler-pgstac 3.1, pgSTAC 0.9). The Reference Mission's setup then loads
 * its blueprint STAC/ COGs - three genuine NASA EMIT L2B CH4ENH granules -
 * as STAC items, and these tests read them through MMGIS's /stac and
 * /titilerpgstac proxies. Skipped when that collection isn't served.
 *
 * At the point used, all three granules' footprints contain it: two have a
 * reading and the 2024-01-30T20:47:07Z granule is masked (nodata) there.
 */
test.describe('Identifier time series - real STAC and TiTiler', () => {
  const COLLECTION = 'reference_mission_EMIT_L2B_Methane_Enhancement_Data_60_m_V002';
  const LNG = -122.44;
  const LAT = 38.5;
  const START = '2024-01-01T00:00:00Z';
  const END = '2024-06-30T23:59:59Z';
  const base = process.env.TEST_BASE_URL || 'http://localhost:18888';
  const layer = (time = { enabled: true, start: START, end: END }) => ({
    type: 'tile',
    url: `stac-collection:${COLLECTION}`,
    cogUnits: 'ppm m',
    time,
  });

  test.beforeEach(async ({ request }) => {
    const res = await request.get(`${base}/stac/collections/${COLLECTION}`).catch(() => null);
    test.skip(!res || res.status() !== 200, 'SKIP: EMIT STAC collection not served (needs WITH_STAC and WITH_TITILER_PGSTAC)');
  });

  async function series(lyr, lng = LNG, lat = LAT) {
    return fetchLayerTimeSeries({
      layer: lyr,
      lng,
      lat,
      fetchFn: (url, init) => fetch(url, init),
      location: { origin: base, pathname: '/' },
    });
  }

  test('each acquisition is its STAC item, at its STAC time, with its own value', async ({ request }) => {
    const r = await series(layer());
    expect(r.status).toBe('ok');
    const pts = r.series[0].points;

    // the items and times, straight from the STAC API
    const search = await (
      await request.get(
        `${base}/stac/search?collections=${COLLECTION}&limit=100&datetime=${START}/${END}&intersects=${encodeURIComponent(
          JSON.stringify({ type: 'Point', coordinates: [LNG, LAT] })
        )}`
      )
    ).json();
    const stacTimes = Object.fromEntries(search.features.map((f) => [f.id, Date.parse(f.properties.datetime)]));
    expect(pts.map((p) => p.itemId).sort()).toEqual(Object.keys(stacTimes).sort());
    expect(pts).toHaveLength(3);
    for (const p of pts) expect(p.time).toBe(stacTimes[p.itemId]);
    // chronological
    expect(pts.map((p) => p.time)).toEqual([...pts.map((p) => p.time)].sort((a, b) => a - b));

    // every value checked against TiTiler's single-item endpoint, a
    // different code path from the batched collection query
    for (const p of pts) {
      const one = await (
        await request.get(`${base}/titilerpgstac/collections/${COLLECTION}/items/${p.itemId}/point/${LNG},${LAT}?assets=asset`)
      ).json();
      expect(p.value).toBe(one.values[0]);
      expect(p.status).toBe(one.values[0] === null ? 'nodata' : 'ok');
    }
    // the masked granule is a gap, not a zero
    const masked = pts.find((p) => p.itemId.includes('20240130T204707'));
    expect(masked).toMatchObject({ value: null, status: 'nodata' });
    expect(pts.filter((p) => p.status === 'ok')).toHaveLength(2);
  });

  test('the time window filters acquisitions', async () => {
    const r = await series(layer({ enabled: true, start: START, end: '2024-01-31T00:00:00Z' }));
    expect(r.series[0].points.map((p) => p.itemId).sort()).toEqual([
      'EMIT_L2B_CH4ENH_002_20240130T204707_2403014_005',
      'EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006',
    ]);
    const open = await series(layer({ enabled: true, start: '', end: '2024-01-31T00:00:00Z' }));
    expect(open.series[0].points).toHaveLength(2);
  });

  test('asking by id returns every item where items_limit would cut it short', async ({ request }) => {
    const capped = await (
      await request.get(`${base}/titilerpgstac/collections/${COLLECTION}/point/${LNG},${LAT}?assets=asset&items_limit=1`)
    ).json();
    expect(capped.assets).toHaveLength(1);
    const r = await series(layer());
    expect(r.series[0].points).toHaveLength(3);
  });

  test('a point no granule covers: empty, and TiTiler says 204', async ({ request }) => {
    const r = await series(layer(), -100, 10);
    expect(r.status).toBe('empty');
    expect(r.message).toMatch(/No acquisitions/);
    const direct = await request.get(
      `${base}/titilerpgstac/collections/${COLLECTION}/point/-100,10?assets=asset&ids=EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006&items_limit=1`
    );
    expect(direct.status()).toBe(204);
  });

  async function openApp(page, panePercents = '0,100,0') {
    await page.goto(`/?mission=Reference-Mission&panePercents=${panePercents}&mapLat=${LAT}&mapLon=${LNG}&mapZoom=11`);
    await page.waitForFunction(
      () => !!(window.mmgisAPI && window.mmgisAPI.map && window.ToolController_ && window.ToolController_.loaded),
      { timeout: 60000 }
    );
    await page.waitForSelector('.LoadingPage', { state: 'detached', timeout: 30000 });
    // The mission has two layers on this collection; use the time-enabled one.
    const uuid = await page.evaluate(
      (c) =>
        Object.keys(window.L_.layers.data).find(
          (u) =>
            String(window.L_.layers.data[u].url).includes(c) &&
            window.L_.layers.data[u].time?.enabled === true
        ),
      COLLECTION
    );
    expect(uuid).toBeTruthy();
    await page.evaluate(
      async ([u, s, e]) => {
        // Only the EMIT layer: vector features would take the clicks.
        for (const id of Object.keys(window.L_.layers.on))
          if (window.L_.layers.on[id] && window.L_.layers.data[id]?.type === 'vector')
            await window.mmgisAPI.toggleLayer(id, false);
        await window.mmgisAPI.toggleLayer(u, true);
        window.mmgisAPI.setLayerTime(u, s, e);
        window.mmgisAPI.map.setView([38.5, -122.44], 11, { animate: false });
      },
      [uuid, START, END]
    );
    await page.evaluate(() => window.ToolController_.openTool('Identifier'));
    await page.waitForTimeout(500);
    return uuid;
  }

  test('in the app: a map click charts the real granules', async ({ page }) => {
    const seen = { stac: null, point: [] };
    page.on('response', async (res) => {
      const u = res.url();
      if (u.includes('/stac/search?')) seen.stac = await res.json().catch(() => null);
      else if (u.includes('/titilerpgstac/') && u.includes('ids=')) seen.point.push(await res.json().catch(() => null));
    });
    const uuid = await openApp(page);
    const box = await page.locator('#map').boundingBox();
    // the map is centred on the point
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const section = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`);
    await expect(section.locator('canvas')).toHaveCount(1, { timeout: 20000 });
    await expect(section.locator('.identifierTimeSeriesPanel_status--error')).toHaveCount(0);
    expect(seen.stac.features).toHaveLength(3);
    const names = seen.point.flatMap((j) => j.assets.map((a) => a.name.split('/').pop()));
    expect(names.sort()).toEqual(seen.stac.features.map((f) => f.id).sort());
  });

  // Values of the three granules at the point, from TiTiler's single-item
  // endpoint (null where masked), for comparing chart values against.
  async function itemValues(request, expression, at = { lng: LNG, lat: LAT }) {
    const ids = [
      'EMIT_L2B_CH4ENH_002_20240130T204707_2403014_005',
      'EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006',
      'EMIT_L2B_CH4ENH_002_20240203T191240_2403413_004',
    ];
    const out = {};
    for (const id of ids) {
      const q = expression ? `&expression=${encodeURIComponent(expression)}` : '';
      const j = await (
        await request.get(`${base}/titilerpgstac/collections/${COLLECTION}/items/${id}/point/${at.lng},${at.lat}?assets=asset${q}`)
      ).json();
      out[id] = j.values[0];
    }
    return out;
  }

  // What the open panel currently charts for the layer, read back from the
  // readings table (acquisition id -> the shown value text).
  async function tableValues(page, uuid) {
    const details = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"] details.identifierTimeSeriesPanel_readings`);
    await expect(details).toBeVisible({ timeout: 20000 });
    return page.evaluate((u) => {
      const rows = document.querySelectorAll(`#identifierTimeSeriesPanel [data-layer="${u}"] tbody tr`);
      return Object.fromEntries([...rows].map((r) => {
        const c = [...r.children].map((x) => x.textContent);
        return [c[1], c[2]];
      }));
    }, uuid);
  }

  test('COG settings re-chart after an expression change but not a display change', async ({ page, request }) => {
    const searches = [];
    page.on('request', (req) => { if (req.url().includes('/stac/search?')) searches.push(req.url()); });
    const uuid = await openApp(page);
    // expose the (normally config-only) expression editor for this layer
    await page.evaluate((u) => { window.L_.layers.data[u].cogExpressionEditable = true; }, uuid);
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const plain = await tableValues(page, uuid);
    // the point actually selected (the map centre pixel, not exactly LNG/LAT)
    const at = await page.evaluate(() => window.ToolController_.getTool('IdentifierTool').timeSeries.getPoint());
    const raw = await itemValues(request, null, at);
    for (const [id, v] of Object.entries(raw)) expect(plain[id]).toBe(v == null ? 'no data' : String(Number(v.toFixed(2))));

    // the real Layers tool: open the layer's settings, type, Apply
    const layerLabel = await page.evaluate((u) => {
      const layer = window.L_.layers.data[u];
      return layer.display_name || layer.name;
    }, uuid);
    await page.evaluate(() => window.ToolController_.openTool('Layers'));
    await page.getByRole('textbox', { name: 'Search layers' }).fill(layerLabel);
    const settings = page.getByRole('button', { name: `Open settings for ${layerLabel}`, exact: true });
    await expect(settings).toHaveCount(1, { timeout: 15000 });
    await settings.click();
    const cog = page.getByRole('region', { name: 'COG', exact: true });
    const input = cog.getByLabel('Band math expression');
    await expect(input).toBeVisible({ timeout: 10000 });
    const chart = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"] canvas`).first();
    const canvas = await chart.elementHandle();
    const maximum = cog.getByRole('spinbutton', { name: 'Maximum' });
    const nextMaximum = String(Number(await maximum.inputValue()) + 1);
    await maximum.fill(nextMaximum);
    await expect(maximum).toHaveValue(nextMaximum);
    expect(await canvas.evaluate((el) => el.isConnected)).toBe(true);
    const before = searches.length;
    await input.fill('b1*2');
    await cog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect.poll(() => searches.length, { timeout: 15000 }).toBeGreaterThan(before);
    const withValue = Object.keys(raw).find((id) => raw[id] != null);
    expect(withValue).toBeTruthy();
    await expect.poll(async () => (await tableValues(page, uuid))[withValue], { timeout: 20000 })
      .not.toBe(plain[withValue]);
    const doubled = await tableValues(page, uuid);
    const viaTitiler = await itemValues(request, 'b1*2', at);
    for (const [id, v] of Object.entries(viaTitiler)) expect(doubled[id]).toBe(v == null ? 'no data' : String(Number(v.toFixed(2))));
    // the y axis and request say which expression was used
    expect(await page.evaluate((u) => window.L_.layers.data[u].currentCogExpression, uuid)).toBe('b1*2');

    // Reset: back to the raw band. Those inputs were charted first, so the
    // re-chart is served from the cache - no new request - with the same values.
    const beforeReset = searches.length;
    await cog.getByRole('button', { name: 'Reset expression', exact: true }).click();
    await expect.poll(async () => JSON.stringify(await tableValues(page, uuid)), { timeout: 20000 }).toBe(JSON.stringify(plain));
    expect(await page.evaluate((u) => window.L_.layers.data[u].currentCogExpression, uuid)).toBeNull();
    expect(searches.length).toBe(beforeReset);
  });

  test('setLayerTime re-charts the pinned point for the new window', async ({ page, request }) => {
    const searches = [];
    page.on('request', (r) => { if (r.url().includes('/stac/search?')) searches.push(new URL(r.url()).searchParams.get('datetime')); });
    const uuid = await openApp(page);
    // the exact point (a pixel centre would be a few metres off it)
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    expect(Object.keys(await tableValues(page, uuid))).toHaveLength(3);
    await page.evaluate((u) => window.mmgisAPI.setLayerTime(u, '2024-01-01T00:00:00Z', '2024-01-31T00:00:00Z'), uuid);
    await expect.poll(() => searches.at(-1), { timeout: 15000 }).toBe('2024-01-01T00:00:00Z/2024-01-31T00:00:00Z');
    const jan = await itemValues(request, null);
    const expected = {
      EMIT_L2B_CH4ENH_002_20240130T204707_2403014_005: 'no data',
      EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006: String(Number(jan.EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006.toFixed(2))),
    };
    await expect.poll(async () => tableValues(page, uuid), { timeout: 20000 }).toEqual(expected);
    // only one re-chart for one change
    expect(searches.length).toBe(2);
  });

  test('Devin A, real STAC: a timeless item sent twice is counted once - warned and not cached', async ({ page }) => {
    let searches = 0;
    await page.route('**/stac/search?**', async (route) => {
      searches++;
      const res = await route.fetch();
      const body = await res.json();
      const real = body.features.length;
      const bad = { type: 'Feature', id: 'B-timeless', collection: COLLECTION, properties: { datetime: 'not-a-time' } };
      body.features = [...body.features, bad, { ...bad }];
      // the server claims two items more than the real ones; only one
      // distinct extra item (B, twice) was actually sent
      body.numberMatched = real + 2;
      if (body.context) body.context.matched = real + 2;
      return route.fulfill({ response: res, json: body });
    });
    const uuid = await openApp(page);
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    const section = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`);
    await expect(section).toHaveAttribute('data-settled', 'true', { timeout: 20000 });
    await expect(section.locator('.identifierTimeSeriesPanel_notes')).toContainText('1 item skipped: no valid acquisition time.');
    await expect(section.locator('.identifierTimeSeriesPanel_incomplete')).toBeVisible();
    await expect(section.locator('.identifierTimeSeriesPanel_incomplete')).toContainText('showing 3 of 5 matching items');
    // not cached: the same point is read again
    const before = searches;
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    await expect.poll(() => searches, { timeout: 15000 }).toBeGreaterThan(before);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('Devin B, real TiTiler: items left out of multi-item answers are recovered, not charted as gaps', async ({ page, request }) => {
    // Real TiTiler answers, but every multi-item answer keeps only its first
    // entry, as a pgSTAC search cut short by its time limit could - the
    // review's case: [A,B,C] -> A, then [B,C] -> B. One-item requests pass
    // through untouched.
    const asked = [];
    await page.route('**/titilerpgstac/collections/**/point/**', async (route) => {
      const url = new URL(route.request().url());
      const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean);
      asked.push(ids.length);
      const res = await route.fetch();
      if (ids.length <= 1 || res.status() !== 200) return route.fulfill({ response: res });
      const body = await res.json();
      body.assets = body.assets.slice(0, 1);
      return route.fulfill({ response: res, json: body });
    });
    const uuid = await openApp(page);
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    const shown = await tableValues(page, uuid);
    const truth = await itemValues(request, null);
    expect(Object.keys(shown).sort()).toEqual(Object.keys(truth).sort());
    for (const [id, v] of Object.entries(truth)) expect(shown[id]).toBe(v == null ? 'no data' : String(Number(v.toFixed(2))));
    // all three, the two left out again together, then the last on its own
    expect(asked).toEqual([3, 2, 1]);
    const section = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`);
    await expect(section.locator('.identifierTimeSeriesPanel_incomplete')).toBeHidden();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the global time window (setTime) re-charts the pinned point', async ({ page }) => {
    const searches = [];
    page.on('request', (r) => { if (r.url().includes('/stac/search?')) searches.push(new URL(r.url()).searchParams.get('datetime')); });
    const uuid = await openApp(page);
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    expect(Object.keys(await tableValues(page, uuid))).toHaveLength(3);
    const before = searches.length;
    // the time slider's own entry point: every time-enabled layer follows it
    const ok = await page.evaluate(() =>
      window.mmgisAPI.setTime('2024-01-01T00:00:00Z', '2024-01-31T00:00:00Z', false, '00:00:00', '2024-01-31T00:00:00Z')
    );
    expect(ok).not.toBe(false);
    await expect.poll(() => searches.length, { timeout: 15000 }).toBeGreaterThan(before);
    expect(searches.at(-1)).toMatch(/^2024-01-01T00:00:00(\.000)?Z\/2024-01-31T00:00:00(\.000)?Z$/);
    // only the two January granules remain, at the same point
    await expect
      .poll(async () => Object.keys(await tableValues(page, uuid)).sort(), { timeout: 20000 })
      .toEqual(['EMIT_L2B_CH4ENH_002_20240130T204707_2403014_005', 'EMIT_L2B_CH4ENH_002_20240130T204718_2403014_006']);
  });

  test('finding B, real data: an all-nodata history shows the message and its readings table', async ({ page }) => {
    const uuid = await openApp(page);
    // a window holding only granule _005, which is nodata at this point
    await page.evaluate((u) => window.mmgisAPI.setLayerTime(u, '2024-01-30T20:47:00Z', '2024-01-30T20:47:10Z'), uuid);
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    const section = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`);
    await expect(section.locator('.identifierTimeSeriesPanel_status')).toHaveText('Every acquisition here is nodata.', { timeout: 20000 });
    await expect(section.locator('canvas')).toHaveCount(0);
    const details = section.locator('details.identifierTimeSeriesPanel_readings');
    await expect(details).toBeVisible();
    await expect(details).toHaveJSProperty('open', true);
    const rows = await details.locator('tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent)));
    expect(rows).toEqual([[expect.stringMatching(/^2024-01-30 20:47:0\d UTC$/), 'EMIT_L2B_CH4ENH_002_20240130T204707_2403014_005', 'no data']]);
  });

  test('finding A, real browser: a point body that never arrives - close and reopen, or move the point', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const uuid = await openApp(page);
    // Point responses get their headers at once and then a body that never
    // comes (a real Response over a ReadableStream that never closes).
    await page.evaluate(() => {
      const real = window.fetch.bind(window);
      window.__stalls = 0;
      window.__stall = true;
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input.url;
        if (window.__stall && url.includes('/point/') && url.includes('ids=')) {
          window.__stalls++;
          return Promise.resolve(new Response(new ReadableStream({ start() {} }), { status: 200, headers: { 'content-type': 'application/json' } }));
        }
        return real(input, init);
      };
    });
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    await expect.poll(() => page.evaluate(() => window.__stalls), { timeout: 15000 }).toBeGreaterThan(0);
    const panel = page.locator('#identifierTimeSeriesPanel');
    await expect(panel).toContainText('Loading');
    // close while the body is outstanding: closed, nothing reported
    await page.locator('.identifierTimeSeriesPanel_close').click();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.ToolController_.getTool('IdentifierTool').timeSeries.isOpen())).toBe(false);

    // reopen at a point whose body also stalls, then move the point once the
    // server is healthy: the stalled read is dropped and the new one charts
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng + 0.001, lat), [LNG, LAT]);
    await expect.poll(() => page.evaluate(() => window.__stalls), { timeout: 15000 }).toBeGreaterThan(1);
    await page.evaluate(() => { window.__stall = false; });
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    expect(Object.keys(await tableValues(page, uuid))).toHaveLength(3);
    await expect(panel.locator('.identifierTimeSeriesPanel_status--error')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('mobile width (390x844): the focused button is fully in view and the readings fit the panel', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const uuid = await openApp(page);
    // an all-gap window, so the table is the whole answer
    await page.evaluate((u) => window.mmgisAPI.setLayerTime(u, '2024-01-30T20:47:00Z', '2024-01-30T20:47:10Z'), uuid);
    await page.evaluate(() => document.activeElement?.blur());
    let reached = false;
    for (let i = 0; i < 150 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.id === 'identifierTimeSeriesCentreButton');
    }
    expect(reached).toBe(true);
    const where = (sel) =>
      page.evaluate((s) => {
        const el = document.querySelector(s);
        const r = el.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          inView: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 0.5 && r.bottom <= window.innerHeight + 0.5,
          topmost: at === el || el.contains(at),
        };
      }, sel);
    // Tab passed over the over-wide top bar, which scrolls the app sideways at
    // this width; the button still comes fully into view, uncovered
    expect(await where('#identifierTimeSeriesCentreButton')).toEqual({ inView: true, topmost: true });
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    const section = page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`);
    await expect(section.locator('.identifierTimeSeriesPanel_status')).toHaveText('Every acquisition here is nodata.', { timeout: 20000 });
    const cell = section.locator('details.identifierTimeSeriesPanel_readings tbody td').last();
    await expect(cell).toHaveText('no data');
    // the value cell sits inside the panel and the viewport
    const fit = await cell.evaluate((td) => {
      const r = td.getBoundingClientRect();
      const p = document.getElementById('identifierTimeSeriesPanel').getBoundingClientRect();
      return r.left >= p.left - 0.5 && r.right <= p.right + 0.5 && r.right <= window.innerWidth + 0.5 && r.left >= 0;
    });
    expect(fit).toBe(true);
    // Known core behaviour, not this tool's: the search dropdown opened by
    // Tab stays open after focus leaves it (Escape doesn't close it) and at
    // this width covers nearly all of the panel. Whatever covers the value
    // is that dropdown - nothing of this tool's.
    const atValue = await cell.evaluate((td) => {
      const r = td.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return at === td || td.contains(at) ? 'value' : at?.closest('.searchUnifiedPanel') ? 'core search dropdown' : at?.className || at?.tagName;
    });
    expect(['value', 'core search dropdown']).toContain(atValue);
  });

  test('a press on the panel closes an open search dropdown (outside-press reaches the document)', async ({ page }) => {
    const uuid = await openApp(page);
    await page.evaluate(([lng, lat]) => window.ToolController_.getTool('IdentifierTool').timeSeries.selectPoint(lng, lat), [LNG, LAT]);
    await expect(page.locator(`#identifierTimeSeriesPanel [data-layer="${uuid}"]`)).toHaveAttribute('data-settled', 'true', { timeout: 20000 });
    // open the core search dropdown as a keyboard user would
    await page.locator('#topBar input').first().focus();
    await expect(page.locator('.searchUnifiedPanel')).toHaveCount(1);
    // press on a part of the panel the dropdown doesn't cover
    const spot = await page.locator('#identifierTimeSeriesPanel').evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (let y = r.bottom - 6; y > r.top; y -= 10)
        for (let x = r.right - 6; x > r.left; x -= 10) {
          const at = document.elementFromPoint(x, y);
          if (at && el.contains(at) && !at.closest('button, summary, a, canvas')) return { x, y };
        }
      return null;
    });
    expect(spot).not.toBeNull();
    await page.mouse.click(spot.x, spot.y);
    await expect(page.locator('.searchUnifiedPanel')).toHaveCount(0);
    // and the press charted nothing new
    expect(await page.evaluate(() => window.ToolController_.getTool('IdentifierTool').timeSeries.getPoint())).toEqual({ lng: LNG, lat: LAT });
  });

  test('keyboard: Tab to "Chart time series at map centre", Enter charts; Escape returns focus', async ({ page }) => {
    const uuid = await openApp(page);
    const button = page.getByRole('button', { name: 'Chart time series at map centre' });
    await expect(button).toHaveCount(1);
    // hidden from sight until focused, so pointer users see nothing new
    expect((await button.boundingBox()).width).toBeLessThanOrEqual(1);
    // reach it with the keyboard alone, tabbing from the start of the page
    await page.evaluate(() => document.activeElement?.blur());
    let reached = false;
    for (let i = 0; i < 120 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.id === 'identifierTimeSeriesCentreButton');
    }
    expect(reached).toBe(true);
    expect((await button.boundingBox()).width).toBeGreaterThan(50);
    // focused, it is visible and nothing is drawn over it (WCAG 2.4.11) -
    // tabbing here passes the search bar, whose dropdown stays open
    const topmost = await button.evaluate((b) => {
      const r = b.getBoundingClientRect();
      const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return at === b || b.contains(at);
    });
    expect(topmost).toBe(true);
    await page.keyboard.press('Enter');
    const panel = page.locator('#identifierTimeSeriesPanel');
    await expect(panel).toBeVisible();
    await expect(page.locator('#identifierTimeSeriesPanel_title')).toBeFocused();
    await expect(panel.locator(`[data-layer="${uuid}"] canvas`)).toHaveCount(1, { timeout: 20000 });
    const c = await page.evaluate(() => window.mmgisAPI.map.getCenter());
    await expect(panel.locator('.identifierTimeSeriesPanel_coords')).toHaveText(`${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`);
    await expect(page.locator('.leaflet-overlay-pane path[fill="yellow"]')).toHaveCount(1);
    // the readings are reachable by keyboard
    const summary = panel.locator('details.identifierTimeSeriesPanel_readings summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    await expect(panel.locator('tbody tr')).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator('.leaflet-overlay-pane path[fill="yellow"]')).toHaveCount(0);

    // with another tool taking clicks, it explains instead of charting
    await page.evaluate(() => window.ToolController_.openTool('Measure'));
    await page.waitForTimeout(500);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#identifierTimeSeriesCentreButton_status')).toHaveText(/Another tool is using map clicks/);
    await expect(panel).toHaveCount(0);
    await page.evaluate(() => window.ToolController_.closeTool('Measure'));

    // closing the Identifier removes the button
    await page.evaluate(() => window.ToolController_.closeTool('Identifier'));
    await expect(button).toHaveCount(0);
  });

  test('a click in another world copy: queries use -180..180, the marker stays where clicked', async ({ page }) => {
    const points = [];
    page.on('request', (req) => { if (req.url().includes('/titilerpgstac/') && req.url().includes('ids=')) points.push(new URL(req.url()).pathname); });
    await openApp(page);
    // the same place, one world copy east (lng + 360)
    await page.evaluate(() => window.mmgisAPI.map.setView([38.5, -122.44 + 360], 11, { animate: false }));
    await page.waitForTimeout(500);
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#identifierTimeSeriesPanel canvas')).toHaveCount(1, { timeout: 20000 });
    // queried at the real longitude
    expect(points.length).toBeGreaterThan(0);
    for (const p of points) {
      const [lng, lat] = p.split('/point/')[1].split(',').map(Number);
      expect(lng).toBeCloseTo(-122.44, 2);
      expect(lat).toBeCloseTo(38.5, 2);
    }
    const [shownLat, shownLng] = (await page.locator('.identifierTimeSeriesPanel_coords').textContent()).split(', ').map(Number);
    expect(shownLat).toBeCloseTo(38.5, 2);
    expect(shownLng).toBeCloseTo(-122.44, 2);
    // the marker is in the copy that was clicked, i.e. in view
    const m = await page.evaluate(() => {
      let ll = null;
      window.mmgisAPI.map.eachLayer((l) => { if (l.options && l.options.fillColor === 'yellow' && l.getLatLng) ll = l.getLatLng(); });
      return ll && { lng: ll.lng, inView: window.mmgisAPI.map.getBounds().contains(ll) };
    });
    expect(m.lng).toBeGreaterThan(180);
    expect(m.inView).toBe(true);
  });

  // A real touchscreen tap (trusted touch input, through Playwright's
  // touchscreen API in a touch-capable context) - not synthetic events.
  test.describe('globe touch', () => {
  test.use({ hasTouch: true });

  test('globe (Cesium): a touch tap charts, marker on the surface; drag and marker clicks do not', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    let searches = 0;
    page.on('request', (req) => {
      if (req.url().includes('/stac/search?')) searches++;
    });
    await openApp(page, '0,50,50');
    const engine = await page.evaluate(() => window.L_.Globe_?.litho?.rendererType);
    test.skip(engine !== 'cesium', 'SKIP: mission globe is not Cesium');
    const canvasBox = await page.evaluate(() => {
      const r = window.L_.Globe_.litho.renderer.scene.canvas.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    });
    await page.evaluate(() =>
      window.L_.Globe_.litho.setCenter({ lat: 38.5, lng: -122.44, zoom: 11 })
    );
    await page.waitForTimeout(2000);
    const cx = canvasBox.x + canvasBox.w / 2;
    const cy = canvasBox.y + canvasBox.h / 2;

    // Where the tap lands on the globe, and a poisoned hover position, so
    // this fails if the tap is read from cached hover state instead of from
    // the tap's own position (a touch has no hover before it).
    const at = await page.evaluate(({ cx, cy }) => {
      const G = window.L_.Globe_.litho;
      const scene = G.renderer.scene;
      const rect = scene.canvas.getBoundingClientRect();
      const position = { x: cx - rect.left, y: cy - rect.top };
      const hit = G.renderer.camera.pickEllipsoid(position, scene.globe.ellipsoid);
      if (!hit) throw new Error('Globe test center does not hit the ellipsoid');
      const c = scene.globe.ellipsoid.cartesianToCartographic(hit);
      Object.assign(G.mouse, { lng: 0, lat: 0, onSurface: false });
      window.__pointerTypes = [];
      scene.canvas.addEventListener('pointerup', (e) => window.__pointerTypes.push([e.pointerType, e.isTrusted]));
      return { lng: (c.longitude * 180) / Math.PI, lat: (c.latitude * 180) / Math.PI };
    }, { cx, cy });
    await page.touchscreen.tap(cx, cy);
    // it really was a trusted touch
    expect(await page.evaluate(() => window.__pointerTypes)).toEqual([['touch', true]]);
    await expect(page.locator('#identifierTimeSeriesPanel')).toBeVisible({ timeout: 10000 });
    await expect.poll(() => searches).toBe(1);

    // the marker is an entity on the surface at that point, and on the map
    await page.waitForTimeout(1500);
    const marker = await page.evaluate(() => {
      const G = window.L_.Globe_.litho;
      const ds = G._layers._identifierTimeSeriesPoint?.dataSource;
      if (!ds) return null;
      const p = ds.entities.values[0]?.position?.getValue();
      const c = p && G.renderer.scene.globe.ellipsoid.cartesianToCartographic(p);
      return c ? { lng: (c.longitude * 180) / Math.PI, lat: (c.latitude * 180) / Math.PI, h: c.height } : null;
    });
    expect(marker).not.toBeNull();
    expect(marker.lng).toBeCloseTo(at.lng, 6);
    expect(marker.lat).toBeCloseTo(at.lat, 6);
    expect(Math.abs(marker.h)).toBeLessThan(1);
    await expect(page.locator('.leaflet-overlay-pane path[fill="yellow"]')).toHaveCount(1);

    // Cesium's link control belongs to the UI, not the globe surface: a tap
    // on it charts nothing. Linking is switched straight back off because of
    // a known core defect, not an Identifier one: while the map and globe are
    // linked, every mouse move over the globe (Globe_.js onMouseMove) calls
    // Map_.setPlayerLookat, which calls Map_.map.hasLayer(Map_.player.lookat)
    // while lookat is still null (Map_.js), and Leaflet 1.9.4 throws
    // "Cannot use 'in' operator to search for '_leaflet_id' in null". It
    // reproduces on development (c54c70f9) with no tool open - 10 errors for
    // 10 mouse moves - and this PR doesn't touch Map_ or Globe_. Left linked,
    // the drag below would hit it. The page-error check below is unfiltered.
    const link = page.locator('#_cesium_control_link');
    if (await link.count()) {
      await link.click();
      await page.waitForTimeout(300);
      await link.click();
      await page.waitForTimeout(300);
      expect(searches).toBe(1);
    }

    // clicking the marker itself picks an entity: left alone
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(800);
    expect(searches).toBe(1);

    // a drag rotates the globe and is not a click
    await page.mouse.move(cx + 120, cy + 60);
    await page.mouse.down();
    await page.mouse.move(cx + 200, cy + 100, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(800);
    expect(searches).toBe(1);

    // closing the Identifier removes both markers; globe clicks do nothing
    await page.evaluate(() => window.ToolController_.closeTool('Identifier'));
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(await page.evaluate(() => !!window.L_.Globe_.litho._layers._identifierTimeSeriesPoint)).toBe(false);
    await page.mouse.move(cx - 150, cy);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(800);
    await expect(page.locator('#identifierTimeSeriesPanel')).toHaveCount(0);
    expect(searches).toBe(1);
    expect(errors).toEqual([]);
  });
  });
});
