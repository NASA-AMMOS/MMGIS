import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

for (const preferCanvas of [false, true]) {
    test(`polygon hit area follows fill changes (${preferCanvas ? 'canvas' : 'SVG'})`, async ({ page }) => {
        await page.setContent('<body style="margin:0"><div id="map" style="width:600px;height:400px"></div></body>')
        await page.addStyleTag({ path: require.resolve('leaflet/dist/leaflet.css') })
        await page.addScriptTag({ path: require.resolve('leaflet') })
        await page.addScriptTag({ path: require.resolve('chroma-js') })
        if (!preferCanvas) {
            await page.addScriptTag({ path: path.resolve(__dirname, '../../src/external/Leaflet/leaflet.pattern.js') })
        }
        const source = fs.readFileSync(path.resolve(__dirname, '../../src/essence/Basics/Map_/polygonFill.js'), 'utf8')
        await page.addScriptTag({ content: source.replace("import chroma from 'chroma-js'", '').replaceAll('export function', 'function') })
        await page.evaluate((preferCanvas) => {
            const map = L.map('map', { preferCanvas, zoomControl: false }).setView([0, 0], 5)
            const at = (x, y) => map.containerPointToLatLng([x, y])
            window.hits = []
            map.on('click', () => hits.push('map'))
            L.circleMarker(at(300, 200), { radius: 12, bubblingMouseEvents: false })
                .on('click', () => hits.push('point')).addTo(map)
            window.poly = L.polygon([at(150,100), at(450,100), at(450,300), at(150,300)],
                { weight: 8, fillOpacity: 0, bubblingMouseEvents: false })
            trackPolygonFill(poly, L)
            poly.on('click', () => hits.push('polygon')).addTo(map)
        }, preferCanvas)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
        await page.mouse.click(300, 200)
        await page.mouse.click(200, 200)
        await page.mouse.click(150, 200)
        await page.evaluate(() => poly.setStyle({ fillOpacity: 0.5 }) && true)
        await page.mouse.click(300, 200)
        await page.evaluate(() => poly.setStyle({ fillColor: 'rgba(0,0,0,0)' }) && true)
        await page.mouse.click(300, 200)
        expect(await page.evaluate(() => hits)).toEqual(['point', 'map', 'polygon', 'polygon', 'point'])
        if (!preferCanvas) {
            const fill = await page.evaluate(() => {
                const pattern = new L.StripePattern()
                pattern.addTo(poly._map)
                poly.setStyle({ fillPattern: pattern })
                return poly.getElement().getAttribute('fill')
            })
            expect(fill).toContain('url(#')
            await page.mouse.click(300, 200)
            await page.evaluate(() => poly.setStyle({ fillOpacity: 0 }) && true)
            await page.mouse.click(300, 200)
            expect(await page.evaluate(() => hits.slice(-2))).toEqual(['polygon', 'point'])
        }
    })
}
