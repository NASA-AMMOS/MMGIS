import { test, expect } from '@playwright/test'
import path from 'path'

/**
 * The second click of a rectangle with real Leaflet, the vendored
 * leaflet.draw and real mouse input (#1112).
 *
 * The browser hit-tests at the sub-pixel mouse position while the rectangle is
 * drawn to whole pixels, so its corner can end just short of the mouse. The
 * click then lands on the map container (crosshair) instead of the rectangle
 * (pointer) and still has to finish the drawing.
 */

const ROOT = path.resolve(__dirname, '../../../../..')
const START = { x: 200, y: 200 }

async function openMap(page) {
    await page.setContent(
        '<body style="margin:0"><div id="map" style="width:800px;height:600px"></div></body>'
    )
    await page.addStyleTag({
        path: path.join(ROOT, 'node_modules/leaflet/dist/leaflet.css'),
    })
    await page.addStyleTag({
        path: path.join(ROOT, 'src/external/Leaflet/leaflet.draw.css'),
    })
    await page.addScriptTag({
        path: path.join(ROOT, 'node_modules/leaflet/dist/leaflet.js'),
    })
    await page.addScriptTag({
        path: path.join(ROOT, 'src/external/Leaflet/leaflet.draw.js'),
    })
    await page.evaluate(() => {
        const map = window.L.map('map').setView([0, 0], 5)
        const h = { map, created: [] }
        map.on('draw:created', (e) => {
            const b = e.layer.getBounds()
            const nw = map.latLngToContainerPoint(b.getNorthWest()).round()
            const se = map.latLngToContainerPoint(b.getSouthEast()).round()
            h.created.push([nw.x, nw.y, se.x, se.y])
        })
        document.addEventListener(
            'mouseup',
            (e) => (h.onContainer = e.target === map.getContainer()),
            true
        )
        // The weight of the Draw tool's polygon styles
        h.drawing = new window.L.Draw.Rectangle(map, {
            shapeOptions: { weight: 2 },
        })
        h.drawing.enable()
        window.__h = h
    })
}

async function click(page, { x, y }, button = 'left') {
    await page.mouse.move(x, y)
    await page.mouse.down({ button })
    await page.mouse.up({ button })
}

const state = (page) =>
    page.evaluate(() => ({
        created: window.__h.created,
        onContainer: window.__h.onContainer,
        enabled: window.__h.drawing.enabled(),
    }))

test.describe('Draw rectangle second click', { tag: '@unit' }, () => {
    test.beforeEach(({ page }) => openMap(page))

    test('finishes when it lands on the rectangle', async ({ page }) => {
        await click(page, START)
        await click(page, { x: 300, y: 260 })
        expect(await state(page)).toEqual({
            created: [[200, 200, 300, 260]],
            onContainer: false,
            enabled: false,
        })
    })

    test('finishes when it lands just past the rectangle corner', async ({
        page,
    }) => {
        await click(page, START)
        await click(page, { x: 300.9, y: 260.9 })
        expect(await state(page)).toEqual({
            created: [[200, 200, 300, 260]],
            onContainer: true,
            enabled: false,
        })
    })

    test('does not finish on a map control', async ({ page }) => {
        await click(page, START)
        const zoom = await page.locator('.leaflet-control-zoom-in').boundingBox()
        await click(page, { x: zoom.x + 10, y: zoom.y + 10 })
        expect(await state(page)).toEqual({
            created: [],
            onContainer: false,
            enabled: true,
        })
    })

    test('keeps drawing when the mouse has not moved', async ({ page }) => {
        await click(page, START)
        await page.mouse.down()
        await page.mouse.up()
        expect(await state(page)).toEqual({
            created: [],
            onContainer: true,
            enabled: true,
        })
    })

    test('keeps drawing when the mouse is back on the first corner', async ({
        page,
    }) => {
        await click(page, START)
        await page.mouse.move(260, 260)
        await click(page, { x: 200.9, y: 200.9 })
        expect(await state(page)).toEqual({
            created: [],
            onContainer: true,
            enabled: true,
        })
    })

    for (const button of ['middle', 'right']) {
        test(`does not finish on a ${button} click just past the corner`, async ({
            page,
        }) => {
            await click(page, START)
            await click(page, { x: 300.9, y: 260.9 }, button)
            expect(await state(page)).toEqual({
                created: [],
                onContainer: true,
                enabled: true,
            })
        })
    }
})
