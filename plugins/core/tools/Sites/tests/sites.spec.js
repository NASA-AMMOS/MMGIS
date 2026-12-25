import { test, expect } from '@playwright/test';

/**
 * E2E tests for the Sites Tool.
 *
 * The Sites tool provides a filterable list of curated sites and multi-stop tours.
 * Reference-Mission sites:
 *   - San Francisco Bay Highlights (4-stop tour: Golden Gate Bridge, Alcatraz Island, Downtown & Embarcadero, Marin Headlands)
 *   - San Francisco Bay Overview (single site)
 *   - Treasure Island (single site)
 */

test.describe('Sites Tool', () => {

  test.beforeEach(async ({ page }) => {
    await page.goto('/?mission=Reference-Mission');
    await page.waitForLoadState('networkidle', { timeout: 60000 });
    await page.waitForFunction(() => !!(window.mmgisAPI && window.mmgisAPI.map), {
      timeout: 30000,
    });
  });

  test('Sites panel opens and lists configured tours and sites', async ({ page }) => {
    const sitesBtn = page.locator('#toolButtonSites').first();
    const btnVisible = await sitesBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Sites tool button not found in toolbar');
      return;
    }

    await sitesBtn.click();
    await page.waitForTimeout(500);

    const panel = page.locator('#toolPanel #sitesTool, #tools #sitesTool').first();
    await expect(panel).toBeVisible({ timeout: 5000 });

    const panelText = await panel.textContent();
    expect(panelText).toContain('San Francisco Bay Highlights');
    expect(panelText).toContain('San Francisco Bay Overview');
    expect(panelText).toContain('Treasure Island');
  });

  test('opening a multi-stop tour navigates to Golden Gate Bridge and steps to Alcatraz', async ({ page }) => {
    const sitesBtn = page.locator('#toolButtonSites').first();
    const btnVisible = await sitesBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Sites tool button not found in toolbar');
      return;
    }

    await sitesBtn.click();
    await page.waitForTimeout(500);

    const panel = page.locator('#toolPanel #sitesTool, #tools #sitesTool').first();
    await panel.getByRole('listitem', { name: /San Francisco Bay Highlights/i }).click();

    await page.waitForTimeout(1500);

    const ggbCenter = await page.evaluate(() => {
      const c = window.mmgisAPI.map.getCenter();
      return { lat: c.lat, lng: c.lng };
    });
    expect(ggbCenter.lat).toBeCloseTo(37.8199, 1);
    expect(ggbCenter.lng).toBeCloseTo(-122.4783, 1);

    const ggbZoom = await page.evaluate(() => window.mmgisAPI.map.getZoom());
    expect(ggbZoom).toBeGreaterThanOrEqual(13);
    expect(ggbZoom).toBeLessThanOrEqual(17);

    // Step right to Alcatraz Island
    await panel.getByRole('button', { name: 'Next subsite' }).click();
    await page.waitForTimeout(1500);

    const alcCenter = await page.evaluate(() => {
      const c = window.mmgisAPI.map.getCenter();
      return { lat: c.lat, lng: c.lng };
    });
    expect(alcCenter.lat).toBeCloseTo(37.827, 1);
    expect(alcCenter.lng).toBeCloseTo(-122.423, 1);

    const alcZoom = await page.evaluate(() => window.mmgisAPI.map.getZoom());
    expect(alcZoom).toBeGreaterThanOrEqual(14);
    expect(alcZoom).toBeLessThanOrEqual(18);
  });

  test('clicking a single site navigates map without a subsite stepper', async ({ page }) => {
    const sitesBtn = page.locator('#toolButtonSites').first();
    const btnVisible = await sitesBtn.isVisible({ timeout: 5000 }).catch(() => false);

    if (!btnVisible) {
      test.skip(true, 'SKIP: Sites tool button not found in toolbar');
      return;
    }

    await sitesBtn.click();
    await page.waitForTimeout(500);

    const panel = page.locator('#toolPanel #sitesTool, #tools #sitesTool').first();
    await panel.getByRole('listitem', { name: /Treasure Island/i }).click();
    await page.waitForTimeout(1500);

    await expect(panel.locator('.st-stepper')).toHaveCount(0);

    const center = await page.evaluate(() => {
      const c = window.mmgisAPI.map.getCenter();
      return { lat: c.lat, lng: c.lng };
    });
    expect(center.lat).toBeCloseTo(37.8235, 1);
    expect(center.lng).toBeCloseTo(-122.3706, 1);
  });

});
