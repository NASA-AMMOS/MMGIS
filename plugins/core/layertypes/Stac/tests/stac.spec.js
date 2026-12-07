/**
 * Unit tests for the stac layer type's pure logic (search.js, scenes.js, the
 * click interaction's decision) and its manifest. The CMR / STAC fixtures below
 * are trimmed copies of real responses for EMITL3RFL_002.
 */
import { test, expect } from '@playwright/test'
import {
    assetForAccess,
    cacheKey,
    clampScenes,
    cloudColor,
    cmrGranuleToFeature,
    cmrPolygonToCoordinates,
    cmrSearchUrl,
    cmrCollectionExistsUrl,
    parseCollectionId,
    describeCollection,
    collectionKey,
    cmrToFeatureCollection,
    drawOrder,
    featureStyle,
    formatAcquired,
    Lru,
    STYLE_DEFAULTS,
    KEEP_LIMIT,
    filterArray,
    footprintVisibility,
    mergeKept,
    scaledFootprintStyle,
    applyStyle,
    parseCloud,
    sceneId,
    styleOverrides,
    UNKNOWN_CLOUD_COLOR,
    AVAILABILITY_LIMIT,
    availabilityTimes,
    normalizeTimeWindow,
    covers,
    scenesInWindow,
} from './../search'
import { SearchCache } from './../searchCache'
import { ACCEPTED_FORMS, CollectionCheck, makeSearchAt } from './../collectionSearch'
import { availability } from './../time'
import { MAX_SCENES, SceneSet, pointInGeometry, sceneAt, sceneLayerObj, spectralLayerConfig } from './../scenes'
import { footprintsHidden, keepFootprints, normalisePoint, onInteractiveFeature, panSearchOn, searchMode, searchPoint, shouldSearch, shouldSearchOnClick } from './../panSearch'
import { DEFAULT_RANGE, RGB_PRESETS, SCENE_COLOUR, gammaForLayer, rgbForLayer } from './../presets'
import { buildTileUrl, rgbParam } from '../../NetCDF/tileUrl'
import { opensScene, sceneFromFeature } from '../../../interactions/StacAddScene/logic'

const fs = require('fs')
const path = require('path')

const ID = 'EMIT_L3_RFL_002_20240104T135703'
const base = `EMITL3RFL.002/${ID}/`

// CMR granules.json entry; polygon strings are "lat lon lat lon ...", latitude first.
const cmrEntry = (over = {}) => ({
    title: ID,
    id: 'G4382759522-LPCLOUD',
    time_start: '2024-01-04T13:57:03.000Z',
    cloud_cover: '96',
    polygons: [
        [
            '-7.1100008 -76.8979501 -6.6091484 -76.3517561 -5.5907502 -77.0833844 -6.0897479 -77.6256336 -7.1100008 -76.8979501',
        ],
    ],
    links: [
        { href: `https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/${base}${ID}.nc` },
        { href: `https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/${base}EMIT_L3_RFLUNCERT_002_20240104T135703.nc` },
        { href: `https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/${base}EMIT_L3_OBS_002_20240104T135703.nc` },
        { href: `s3://lp-prod-protected/${base}${ID}.nc` },
        { href: `s3://lp-prod-protected/${base}EMIT_L3_RFLUNCERT_002_20240104T135703.nc` },
        { href: `s3://lp-prod-protected/${base}${ID}.sidecar.json` },
    ],
    ...over,
})

test.describe('cloud colour and parsing @unit', () => {
    test('endpoints and unknown @unit', () => {
        expect(cloudColor(0)).toBe('#d6a659') // clear = gold
        expect(cloudColor(100)).toBe('#162848') // overcast = navy
        expect(cloudColor(null)).toBe(UNKNOWN_CLOUD_COLOR)
        expect(cloudColor(NaN)).toBe(UNKNOWN_CLOUD_COLOR)
    })

    test('is clamped outside 0-100 and monotonic in between @unit', () => {
        expect(cloudColor(-20)).toBe(cloudColor(0))
        expect(cloudColor(250)).toBe(cloudColor(100))
        expect(cloudColor(50)).toMatch(/^#[0-9a-f]{6}$/)
    })

    test('CMR cloud cover is a string and may be missing @unit', () => {
        expect(parseCloud('96')).toBe(96)
        expect(parseCloud(17)).toBe(17)
        expect(parseCloud(null)).toBeNull()
        expect(parseCloud('')).toBeNull()
        expect(parseCloud('n/a')).toBeNull()
        expect(parseCloud('0')).toBe(0) // zero is a real value, not unknown
    })

    test('the active scene is drawn heavier @unit', () => {
        expect(featureStyle(10, true).weight).toBeGreaterThan(featureStyle(10, false).weight)
    })
})

test.describe('layer style settings @unit', () => {
    const fc = () => cmrToFeatureCollection({ feed: { entry: [cmrEntry()] } })

    test('fill opacity, stroke weight and stroke opacity override the footprint @unit', () => {
        const out = applyStyle(fc(), { fillOpacity: 0.6, weight: 4, opacity: 0.5 })
        const s = out.features[0].properties.style
        expect(s.fillOpacity).toBe(0.6)
        expect(s.weight).toBe(4)
        expect(s.opacity).toBe(0.5)
    })

    test('the colour still comes from cloud cover, never from the layer @unit', () => {
        const before = fc().features[0].properties.style
        const after = applyStyle(fc(), { fillOpacity: 1, color: '#ff0000', fillColor: '#00ff00' })
        const s = after.features[0].properties.style
        expect(s.color).toBe(before.color)
        expect(s.fillColor).toBe(before.fillColor)
    })

    test('nothing set keeps the built-in look and returns the same collection @unit', () => {
        const input = fc()
        expect(applyStyle(input, undefined)).toBe(input)
        expect(applyStyle(input, {})).toBe(input)
        expect(applyStyle(input, { fillOpacity: '' })).toBe(input)
        expect(featureStyle(10).fillOpacity).toBe(STYLE_DEFAULTS.fillOpacity)
        expect(featureStyle(10).weight).toBe(STYLE_DEFAULTS.weight)
        expect(featureStyle(10).opacity).toBe(STYLE_DEFAULTS.opacity)
    })

    test('zero is a real value: no fill, no outline @unit', () => {
        const s = applyStyle(fc(), { fillOpacity: 0, weight: 0, opacity: 0 }).features[0].properties.style
        expect(s.fillOpacity).toBe(0)
        expect(s.weight).toBe(0)
        expect(s.opacity).toBe(0)
    })

    test('numbers arrive as strings from a saved config and are read as numbers @unit', () => {
        expect(styleOverrides({ fillOpacity: '0.3', weight: '2' })).toEqual({ fillOpacity: 0.3, weight: 2 })
    })

    test('out-of-range and junk values are clamped or dropped @unit', () => {
        expect(styleOverrides({ fillOpacity: 5, opacity: -1, weight: 99 })).toEqual({
            fillOpacity: 1,
            opacity: 0,
            weight: 16,
        })
        expect(styleOverrides({ fillOpacity: 'abc', weight: NaN, opacity: null })).toEqual({})
    })

    test('the cached search result is not changed, so other layers keep their own style @unit', () => {
        const input = fc()
        const snapshot = JSON.stringify(input)
        const out = applyStyle(input, { fillOpacity: 0.9, weight: 7 })
        expect(out).not.toBe(input)
        expect(JSON.stringify(input)).toBe(snapshot)
        expect(applyStyle(input, { fillOpacity: 0.1 }).features[0].properties.style.fillOpacity).toBe(0.1)
    })

    test('only the style changes: geometry and the hover/click properties are kept @unit', () => {
        const input = fc()
        const p = applyStyle(input, { weight: 3 }).features[0]
        const q = input.features[0]
        expect(p.geometry).toBe(q.geometry)
        expect(p.id).toBe(q.id)
        for (const k of ['scene', 'acquired', 'cloud_cover', 'asset_url', 'asset_s3'])
            expect(p.properties[k]).toBe(q.properties[k])
    })

    test('the Style tab offers exactly the three settings, with defaults matching the built-in look @unit', () => {
        const root = path.resolve(__dirname, '..', '..', '..')
        const m = JSON.parse(fs.readFileSync(path.join(root, 'layertypes/Stac/plugin.json'), 'utf8'))
        const tab = m.config.tabs.find((t) => t.name === 'Style')
        const comps = tab.rows.flatMap((r) => r.components)
        expect(comps.map((c) => c.field).sort()).toEqual(['style.fillOpacity', 'style.opacity', 'style.weight'])
        const byField = Object.fromEntries(comps.map((c) => [c.field, c]))
        expect(byField['style.fillOpacity'].default).toBe(STYLE_DEFAULTS.fillOpacity)
        expect(byField['style.weight'].default).toBe(STYLE_DEFAULTS.weight)
        expect(byField['style.opacity'].default).toBe(STYLE_DEFAULTS.opacity)
        for (const c of comps) {
            expect(c.type).toBe('slider')
            expect(c.max).toBeGreaterThanOrEqual(c.default)
        }
    })
})

test.describe('Layers tool opacity and blend @unit', () => {
    test('the opacity slider scales the footprint style instead of replacing it @unit', () => {
        const style = { opacity: 1, fillOpacity: 0.4 }
        expect(scaledFootprintStyle(style, 1)).toEqual({ opacity: 1, fillOpacity: 0.4 })
        expect(scaledFootprintStyle(style, 0.5)).toEqual({ opacity: 0.5, fillOpacity: 0.2 })
        expect(scaledFootprintStyle(style, 0)).toEqual({ opacity: 0, fillOpacity: 0 })
    })

    test('it follows the layer Style tab values, so they still apply under the slider @unit', () => {
        const style = applyStyle(
            cmrToFeatureCollection({ feed: { entry: [cmrEntry()] } }),
            { fillOpacity: 0.8, opacity: 0.5 }
        ).features[0].properties.style
        expect(scaledFootprintStyle(style, 0.5)).toEqual({ opacity: 0.25, fillOpacity: 0.4 })
    })

    test('a footprint with no style of its own falls back to the built-in look @unit', () => {
        expect(scaledFootprintStyle(undefined, 1)).toEqual({
            opacity: STYLE_DEFAULTS.opacity,
            fillOpacity: STYLE_DEFAULTS.fillOpacity,
        })
    })

    test('a missing or junk slider value means fully opaque, and the range is clamped @unit', () => {
        const style = { opacity: 1, fillOpacity: 0.4 }
        expect(scaledFootprintStyle(style, undefined)).toEqual(style)
        expect(scaledFootprintStyle(style, 'abc')).toEqual(style)
        expect(scaledFootprintStyle(style, 7)).toEqual(style)
        expect(scaledFootprintStyle(style, -3)).toEqual({ opacity: 0, fillOpacity: 0 })
    })

    test('the slider value is read from a saved string too @unit', () => {
        expect(scaledFootprintStyle({ opacity: 1, fillOpacity: 0.4 }, '0.5').opacity).toBe(0.5)
    })

    test('layer filters become the tile layer filter list @unit', () => {
        expect(filterArray({ 'mix-blend-mode': 'overlay' })).toEqual(['mix-blend-mode:overlay'])
        expect(filterArray({ brightness: 1.2, 'mix-blend-mode': 'color' })).toEqual([
            'brightness:1.2',
            'mix-blend-mode:color',
        ])
    })

    test('no filters, cleared filters and null values give an empty list @unit', () => {
        expect(filterArray(undefined)).toEqual([])
        expect(filterArray({})).toEqual([])
        expect(filterArray({ 'mix-blend-mode': null })).toEqual([])
    })
})

test.describe('searching while panning @unit', () => {
    test('is on by default @unit', () => {
        expect(panSearchOn({})).toBe(true)
        expect(panSearchOn({ variables: {} })).toBe(true)
        expect(shouldSearch({}, true)).toBe(true)
    })

    test('the layer config can start it off, and the Layers tool setting wins over it @unit', () => {
        expect(panSearchOn({ variables: { stacSearchOnPan: false } })).toBe(false)
        expect(panSearchOn({ variables: { stacSearchOnPan: false }, _stacPanSearch: true })).toBe(true)
        expect(panSearchOn({ variables: { stacSearchOnPan: true }, _stacPanSearch: false })).toBe(false)
    })

    test('paused: no search while footprints are on the map @unit', () => {
        expect(shouldSearch({ _stacPanSearch: false }, true)).toBe(false)
        expect(shouldSearch({ _stacPanSearch: false }, true)).toBe(false)
    })

    test('paused: it still searches when there is nothing on the map to keep @unit', () => {
        expect(shouldSearch({ _stacPanSearch: false }, false)).toBe(true)
    })

    test('"Search here" gives exactly one search, then pauses again @unit', () => {
        const layer = { _stacPanSearch: false, _stacSearchOnce: true }
        expect(shouldSearch(layer, true)).toBe(true)
        expect(layer._stacSearchOnce).toBe(false)
        expect(shouldSearch(layer, true)).toBe(false)
    })

    test('a pending "Search here" does not linger once panning is turned back on @unit', () => {
        const layer = { _stacPanSearch: false, _stacSearchOnce: true }
        layer._stacPanSearch = true
        expect(shouldSearch(layer, true)).toBe(true)
        expect(layer._stacSearchOnce).toBe(false)
        layer._stacPanSearch = false
        expect(shouldSearch(layer, true)).toBe(false)
    })

    test('the manifest offers the starting state as a checkbox that defaults on @unit', () => {
        const root = path.resolve(__dirname, '..', '..', '..')
        const m = JSON.parse(fs.readFileSync(path.join(root, 'layertypes/Stac/plugin.json'), 'utf8'))
        const all = m.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const c = all.find((x) => x.field === 'variables.stacSearchOnPan')
        expect(c.type).toBe('checkbox')
        expect(c.defaultChecked).toBe(true)
    })
})

test.describe('hiding the footprints @unit', () => {
    test('shown by default @unit', () => {
        expect(footprintsHidden({})).toBe(false)
        expect(footprintsHidden({ variables: {} })).toBe(false)
    })

    test('the layer config can start them hidden, and the Layers tool setting wins over it @unit', () => {
        expect(footprintsHidden({ variables: { stacHideFootprints: true } })).toBe(true)
        expect(footprintsHidden({ variables: { stacHideFootprints: true }, _stacHideFootprints: false })).toBe(false)
        expect(footprintsHidden({ variables: { stacHideFootprints: false }, _stacHideFootprints: true })).toBe(true)
    })

    test('hidden means fully transparent, which survives core restyling on a map click @unit', () => {
        expect(footprintVisibility(true)).toEqual({ opacity: 0, fillOpacity: 0 })
        expect(footprintVisibility(false)).toEqual({})
    })

    test('hiding and panning are independent switches @unit', () => {
        const layer = { _stacHideFootprints: true }
        expect(panSearchOn(layer)).toBe(true)
        expect(shouldSearch(layer, true)).toBe(true)
        layer._stacPanSearch = false
        expect(footprintsHidden(layer)).toBe(true)
    })

    test('the manifest offers the starting state as a checkbox that defaults off @unit', () => {
        const root = path.resolve(__dirname, '..', '..', '..')
        const m = JSON.parse(fs.readFileSync(path.join(root, 'layertypes/Stac/plugin.json'), 'utf8'))
        const all = m.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const c = all.find((x) => x.field === 'variables.stacHideFootprints')
        expect(c.type).toBe('checkbox')
        expect(c.defaultChecked).toBe(false)
    })
})

test.describe('keeping footprints while panning @unit', () => {
    const f = (scene, cloud = 10) => ({ properties: { scene, cloud } })

    test('off by default; the layer config can start it on and the Layers tool wins @unit', () => {
        expect(keepFootprints({})).toBe(false)
        expect(keepFootprints({ variables: { stacKeepFootprints: true } })).toBe(true)
        expect(keepFootprints({ variables: { stacKeepFootprints: true }, _stacKeepFootprints: false })).toBe(false)
        expect(keepFootprints({ variables: {}, _stacKeepFootprints: true })).toBe(true)
    })

    test('a new search adds to what is kept @unit', () => {
        const kept = mergeKept(new Map(), [f('a'), f('b')])
        mergeKept(kept, [f('c')])
        expect([...kept.keys()]).toEqual(['a', 'b', 'c'])
    })

    test('a scene found again is kept once, as the most recently found @unit', () => {
        const kept = mergeKept(new Map(), [f('a'), f('b')])
        mergeKept(kept, [f('a', 40)])
        expect([...kept.keys()]).toEqual(['b', 'a'])
        expect(kept.get('a').properties.cloud).toBe(40)
    })

    test('past the limit the ones found longest ago go first @unit', () => {
        const kept = mergeKept(new Map(), [f('a'), f('b'), f('c')], 2)
        expect([...kept.keys()]).toEqual(['b', 'c'])
        expect(KEEP_LIMIT).toBe(500)
    })

    test('features with no scene id and missing input are ignored @unit', () => {
        const kept = mergeKept(new Map(), [{ properties: {} }, null, undefined, f('a')])
        expect([...kept.keys()]).toEqual(['a'])
        expect(mergeKept(new Map(), undefined).size).toBe(0)
    })

    test('the manifest offers the starting state as a checkbox that defaults off @unit', () => {
        const root = path.resolve(__dirname, '..', '..', '..')
        const m = JSON.parse(fs.readFileSync(path.join(root, 'layertypes/Stac/plugin.json'), 'utf8'))
        const all = m.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const c = all.find((x) => x.field === 'variables.stacKeepFootprints')
        expect(c.type).toBe('checkbox')
        expect(c.defaultChecked).toBe(false)
    })
})

test.describe('Spectral tool on opened scenes @unit', () => {
    const square = (x0, y0, x1, y1) => ({
        type: 'Polygon',
        coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
    })
    const scene = (id, geometry) => ({ id, geometry, dataUrl: `https://h/${id}.nc`, variable: 'reflectance' })

    test('a point inside the footprint is found, outside is not @unit', () => {
        const g = square(0, 0, 10, 10)
        expect(pointInGeometry(g, 5, 5)).toBe(true)
        expect(pointInGeometry(g, 11, 5)).toBe(false)
        expect(pointInGeometry(g, 5, -1)).toBe(false)
    })

    test('a hole in the footprint is not inside it @unit', () => {
        const g = {
            type: 'Polygon',
            coordinates: [square(0, 0, 10, 10).coordinates[0], square(4, 4, 6, 6).coordinates[0]],
        }
        expect(pointInGeometry(g, 2, 2)).toBe(true)
        expect(pointInGeometry(g, 5, 5)).toBe(false)
    })

    test('a MultiPolygon is searched part by part @unit', () => {
        const g = { type: 'MultiPolygon', coordinates: [square(0, 0, 1, 1).coordinates, square(20, 20, 30, 30).coordinates] }
        expect(pointInGeometry(g, 25, 25)).toBe(true)
        expect(pointInGeometry(g, 10, 10)).toBe(false)
    })

    test('missing or unsupported geometry contains nothing @unit', () => {
        expect(pointInGeometry(undefined, 1, 1)).toBe(false)
        expect(pointInGeometry({ type: 'Point', coordinates: [1, 1] }, 1, 1)).toBe(false)
        expect(pointInGeometry({ type: 'Polygon' }, 1, 1)).toBe(false)
    })

    test('a click queries the topmost open scene under it, which is the one opened last @unit', () => {
        const scenes = [scene('old', square(0, 0, 10, 10)), scene('new', square(5, 5, 15, 15))]
        expect(sceneAt(scenes, 7, 7).id).toBe('new')
        expect(sceneAt(scenes, 2, 2).id).toBe('old')
        expect(sceneAt(scenes, 12, 12).id).toBe('new')
    })

    test('a click outside every open scene queries nothing @unit', () => {
        expect(sceneAt([scene('a', square(0, 0, 1, 1))], 50, 50)).toBeNull()
        expect(sceneAt([], 1, 1)).toBeNull()
        expect(sceneAt(undefined, 1, 1)).toBeNull()
    })

    test('the Spectral tool is given the scene file and variable, as for a netcdf layer @unit', () => {
        expect(spectralLayerConfig(scene('a', square(0, 0, 1, 1)))).toEqual({
            url: 'https://h/a.nc',
            variable: 'reflectance',
        })
    })
})

test.describe('RGB scene colour @unit', () => {
    const env = { origin: 'http://localhost:8889', basePath: '' }
    const nc = 'https://data.example.com/EMIT_L3_RFL_002_20240104T135703.nc'

    test('the presets are the emit-data-streamer wavelengths @unit', () => {
        expect(RGB_PRESETS).toEqual({
            true: [650, 560, 470],
            cir: [860, 650, 560],
            swir: [2200, 1650, 860],
        })
    })

    test('single band, unset and junk modes draw one grey band @unit', () => {
        expect(rgbForLayer({})).toBeNull()
        expect(rgbForLayer(undefined)).toBeNull()
        expect(rgbForLayer({ stacColour: 'single' })).toBeNull()
        expect(rgbForLayer({ stacColour: 'nonsense' })).toBeNull()
    })

    test('each preset asks the server for its wavelengths @unit', () => {
        for (const key of ['true', 'cir', 'swir'])
            expect(rgbForLayer({ stacColour: key })).toEqual({ nm: RGB_PRESETS[key] })
    })

    test('a preset is a copy, so nothing can change the table @unit', () => {
        rgbForLayer({ stacColour: 'true' }).nm[0] = 1
        expect(RGB_PRESETS.true[0]).toBe(650)
    })

    test('custom uses the three band numbers, read as numbers @unit', () => {
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 36, stacBandG: '24', stacBandB: 12 })).toEqual({
            bands: [36, 24, 12],
        })
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 0, stacBandG: 0, stacBandB: 0 })).toEqual({
            bands: [0, 0, 0],
        })
    })

    test('custom with a missing or invalid band falls back to one grey band @unit', () => {
        expect(rgbForLayer({ stacColour: 'custom' })).toBeNull()
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 36, stacBandG: 24 })).toBeNull()
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 36, stacBandG: 24, stacBandB: -1 })).toBeNull()
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 36, stacBandG: 24, stacBandB: 1.5 })).toBeNull()
        expect(rgbForLayer({ stacColour: 'custom', stacBandR: 36, stacBandG: 24, stacBandB: '' })).toBeNull()
    })

    test('gamma is 0.2-3 and linear when unset or out of range @unit', () => {
        expect(gammaForLayer({})).toBe(1)
        expect(gammaForLayer({ stacGamma: 1.8 })).toBe(1.8)
        expect(gammaForLayer({ stacGamma: '2' })).toBe(2)
        expect(gammaForLayer({ stacGamma: 0.1 })).toBe(1)
        expect(gammaForLayer({ stacGamma: 9 })).toBe(1)
        expect(gammaForLayer({ stacGamma: 'x' })).toBe(1)
    })

    test('colour scenes default to the streamer range, a single band keeps 0-0.4 @unit', () => {
        expect(DEFAULT_RANGE).toEqual({ single: [0, 0.4], rgb: [0, 0.3] })
        const single = sceneLayerObj({ name: 'L', variables: {} }, 'S', nc)
        expect([single.netcdfRescaleMin, single.netcdfRescaleMax]).toEqual([0, 0.4])
        const colour = sceneLayerObj({ name: 'L', variables: { stacColour: 'true' } }, 'S', nc)
        expect([colour.netcdfRescaleMin, colour.netcdfRescaleMax]).toEqual([0, 0.3])
    })

    test('an explicit range wins in either mode @unit', () => {
        const v = { stacColour: 'true', stacRescaleMin: 0.02, stacRescaleMax: 0.25 }
        const o = sceneLayerObj({ name: 'L', variables: v }, 'S', nc)
        expect([o.netcdfRescaleMin, o.netcdfRescaleMax]).toEqual([0.02, 0.25])
    })

    test('sceneLayerObj carries the colour settings and keeps the band for single band @unit', () => {
        const o = sceneLayerObj({ name: 'L', variables: { stacColour: 'cir', stacGamma: 1.5, stacBand: 40 } }, 'S', nc)
        expect(o.netcdfRgb).toEqual({ nm: [860, 650, 560] })
        expect(o.netcdfGamma).toBe(1.5)
        expect(o.netcdfBands).toEqual([40])
        expect(sceneLayerObj({ name: 'L', variables: {} }, 'S', nc).netcdfRgb).toBeNull()
    })

    test('the tile URL has rgb_nm / rgb_bands and gamma instead of bidx @unit', () => {
        const preset = buildTileUrl(sceneLayerObj({ name: 'L', variables: { stacColour: 'true', stacGamma: 1.5 } }, 'S', nc), nc, env).url
        expect(preset).toContain('&rgb_nm=650,560,470')
        expect(preset).toContain('&gamma=1.5')
        expect(preset).not.toContain('bidx')
        const custom = buildTileUrl(
            sceneLayerObj({ name: 'L', variables: { stacColour: 'custom', stacBandR: 36, stacBandG: 24, stacBandB: 12 } }, 'S', nc),
            nc,
            env
        ).url
        expect(custom).toContain('&rgb_bands=36,24,12')
        expect(custom).not.toContain('rgb_nm')
        expect(custom).not.toContain('gamma')
    })

    test('a single-band tile URL is exactly as before: bidx and no rgb or gamma @unit', () => {
        const url = buildTileUrl(sceneLayerObj({ name: 'L', variables: { stacBand: 50 } }, 'S', nc), nc, env).url
        expect(url).toContain('&bidx=50')
        expect(url).not.toMatch(/rgb|gamma/)
    })

    test('rgbParam ignores anything that is not three numbers @unit', () => {
        expect(rgbParam(null)).toBe('')
        expect(rgbParam({ bands: [1, 2] })).toBe('')
        expect(rgbParam({ bands: [1, 2, 'x'] })).toBe('')
        expect(rgbParam({ nm: [650, 560, 470] })).toBe('&rgb_nm=650,560,470')
        expect(rgbParam({ bands: [1, 2, 3], nm: [650, 560, 470] })).toBe('&rgb_bands=1,2,3')
        expect(rgbParam({ bands: [1, 2, 3] }, 0)).toBe('&rgb_bands=1,2,3')
        expect(rgbParam({ bands: [1, 2, 3] }, 1)).toBe('&rgb_bands=1,2,3')
    })

    test('the manifest offers the colour choices and they match the presets @unit', () => {
        const root = path.resolve(__dirname, '..', '..', '..')
        const m = JSON.parse(fs.readFileSync(path.join(root, 'layertypes/Stac/plugin.json'), 'utf8'))
        const all = m.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const by = Object.fromEntries(all.map((c) => [c.field, c]))
        expect(by['variables.stacColour'].options).toEqual(SCENE_COLOUR)
        for (const f of ['stacBandR', 'stacBandG', 'stacBandB', 'stacGamma'])
            expect(by[`variables.${f}`].type).toBe('number')
        expect(by['variables.stacGamma'].min).toBe(0.2)
        expect(by['variables.stacGamma'].max).toBe(3)
    })
})

test.describe('NetCDF tile url for a local Missions file @unit', () => {
    const env = { origin: 'http://localhost:8889', basePath: '' }
    const layer = { name: 'N', netcdfVariable: 'reflectance', netcdfEndpoint: 'emit' }
    const fileParam = (url) => new URL(url.replace('{z}/{x}/{y}', '1/1/1')).searchParams.get('url')

    test('a dev Missions path is sent as it is, like a COG layer, not as a localhost url @unit', () => {
        const f = '../../Missions/EMIT/EMIT_netcdf_samples/EMIT_L2A_RFL_001_20260129T190920_2602912_006.nc'
        const { url } = buildTileUrl(layer, f, env)
        expect(fileParam(url)).toBe(f)
        expect(url).toContain(`?url=${encodeURIComponent(f)}`)
        expect(url).not.toContain('localhost%3A8889')
    })

    test('a docker Missions path is sent as it is @unit', () => {
        const f = '/Missions/EMIT/a.nc'
        expect(fileParam(buildTileUrl(layer, f, env).url)).toBe(f)
    })

    test('the generic xarray endpoint sends it the same way @unit', () => {
        const f = '../../Missions/EMIT/a.nc'
        const { url } = buildTileUrl({ ...layer, netcdfEndpoint: 'standard' }, f, env)
        expect(url).toContain('/titilerxarray/tiles/')
        expect(fileParam(url)).toBe(f)
    })

    test('https and s3 sources are unchanged @unit', () => {
        for (const f of ['https://h.example/a.nc', 's3://bucket/a.nc'])
            expect(fileParam(buildTileUrl(layer, f, env).url)).toBe(f)
    })

    test('the tile endpoint itself still uses the origin and the base path @unit', () => {
        const { url } = buildTileUrl(layer, '../../Missions/EMIT/a.nc', { origin: 'https://mmgis.example', basePath: '/mmgis' })
        expect(url.startsWith('https://mmgis.example/mmgis/titilerxarray/netcdf/tiles/')).toBe(true)
    })

    test('the Spectral tool no longer rewrites the file url @unit', () => {
        const src = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'tools/Spectral/SpectralTool.js'), 'utf8')
        expect(src).not.toMatch(/substring\(6\)/)
        expect(src).toContain('const netcdfFileUrl = url')
    })
})

test.describe('Info tool on stacked footprints @unit', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')
    const manifest = (p) => JSON.parse(read(p))

    test('stac inherits feature picking from vector instead of declaring its own @unit', () => {
        const stac = manifest('layertypes/Stac/plugin.json')
        const vector = manifest('layertypes/Vector/plugin.json')
        expect(stac.extends).toBe('vector')
        expect(vector.capabilities.map.picking).toBe(true)
        expect(stac.capabilities.map?.picking).toBeUndefined()
    })

    for (const dir of ['InfoOpen', 'InfoSilent']) {
        test(`${dir} gathers every picking layer, not a hard-coded list of types @unit`, () => {
            const src = read(`interactions/${dir}/FeatureGatherer.js`)
            expect(src).toContain('LayerTypeRegistry.hasFeaturePicking(')
            expect(src).not.toMatch(/\.type\s*===\s*'(vector|query)'/)
        })
    }

    test('both Info interactions use the same gatherer @unit', () => {
        expect(read('interactions/InfoOpen/FeatureGatherer.js')).toBe(read('interactions/InfoSilent/FeatureGatherer.js'))
    })

    test('the standard Info step is applicable to stac through its vector parent @unit', () => {
        const silent = manifest('interactions/InfoSilent/plugin.json')
        const open = manifest('interactions/InfoOpen/plugin.json')
        for (const m of [silent, open]) expect(m.applicableLayerTypes).toContain('vector')
        expect(manifest('layertypes/Stac/plugin.json').extends).toBe('vector')
    })
})

test.describe('search mode: map centre or where the user clicks @unit', () => {
    const centre = { lng: -76.8, lat: -6.3 }
    const click = (over = {}) => ({ variables: { stacSearchMode: 'click' }, ...over })

    test('the mode is pan unless the layer (or the Layers tool) says click @unit', () => {
        expect(searchMode({})).toBe('pan')
        expect(searchMode({ variables: {} })).toBe('pan')
        expect(searchMode({ variables: { stacSearchMode: 'click' } })).toBe('click')
        expect(searchMode({ variables: { stacSearchMode: 'pan' } })).toBe('pan')
        expect(searchMode({ variables: { stacSearchMode: 'nonsense' } })).toBe('pan')
        expect(searchMode({ variables: { stacSearchMode: 'click' }, _stacSearchMode: 'pan' })).toBe('pan')
        expect(searchMode({ variables: { stacSearchMode: 'pan' }, _stacSearchMode: 'click' })).toBe('click')
    })

    test('pan mode searches the map centre exactly as before @unit', () => {
        expect(searchPoint({}, centre, 'view', true)).toEqual({ point: centre })
        expect(searchPoint({ _stacPanSearch: false }, centre, 'view', true)).toEqual({ keep: true })
        expect(searchPoint({ _stacPanSearch: false }, centre, 'view', false)).toEqual({ point: centre })
        const once = { _stacPanSearch: false, _stacSearchOnce: true }
        expect(searchPoint(once, centre, 'view', true)).toEqual({ point: centre })
        expect(searchPoint(once, centre, 'view', true)).toEqual({ keep: true })
    })

    test('pan mode with no usable view has nothing to search around @unit', () => {
        expect(searchPoint({}, undefined, 'view', false)).toEqual({ empty: true })
        expect(searchPoint({}, { lng: NaN, lat: 1 }, 'view', false)).toEqual({ empty: true })
    })

    test('pan mode wraps a longitude past the antimeridian and clamps the latitude @unit', () => {
        expect(searchPoint({}, { lng: 190, lat: 95 }, 'view', false)).toEqual({ point: { lng: -170, lat: 90 } })
        expect(normalisePoint({ lng: -540, lat: -100 })).toEqual({ lng: -180, lat: -90 })
        expect(normalisePoint(null)).toBeNull()
        expect(normalisePoint({ lng: 1 })).toBeNull()
    })

    test('click mode draws nothing until the first click, however the map moves @unit', () => {
        const layer = click()
        expect(searchPoint(layer, centre, 'view', false)).toEqual({ keep: true })
        expect(searchPoint(layer, centre, 'time', false)).toEqual({ keep: true })
        expect(searchPoint(layer, undefined, 'view', false)).toEqual({ keep: true })
    })

    test('a click searches the clicked point once, not the map centre @unit', () => {
        const layer = click({ _stacClickPoint: { lng: 10, lat: 20 }, _stacSearchOnce: true })
        expect(searchPoint(layer, centre, 'view', false)).toEqual({ point: { lng: 10, lat: 20 } })
        // the same flag is not searched again by the next pan
        expect(searchPoint(layer, centre, 'view', true)).toEqual({ keep: true })
        expect(layer._stacSearchOnce).toBe(false)
    })

    test('after a click a pan keeps the footprints and a time change searches the clicked point again @unit', () => {
        const layer = click({ _stacClickPoint: { lng: 10, lat: 20 }, _stacSearchOnce: false })
        expect(searchPoint(layer, centre, 'view', true)).toEqual({ keep: true })
        expect(searchPoint(layer, centre, 'time', true)).toEqual({ point: { lng: 10, lat: 20 } })
    })

    test('a clicked layer that lost its footprints gets them back @unit', () => {
        const layer = click({ _stacClickPoint: { lng: 10, lat: 20 } })
        expect(searchPoint(layer, centre, 'view', false)).toEqual({ point: { lng: 10, lat: 20 } })
    })

    test('the Search While Panning switch does not change click mode @unit', () => {
        const layer = click({ _stacPanSearch: true, _stacClickPoint: { lng: 10, lat: 20 } })
        expect(searchPoint(layer, centre, 'view', true)).toEqual({ keep: true })
    })

    test('a click is a search only on a layer that is on, and not on a footprint, the Spectral tool or a blocking tool @unit', () => {
        const ok = { layerOn: true, spectralOpen: false, fromFootprint: false, toolBlocks: false }
        expect(shouldSearchOnClick(ok)).toBe(true)
        expect(shouldSearchOnClick({ ...ok, layerOn: false })).toBe(false)
        expect(shouldSearchOnClick({ ...ok, spectralOpen: true })).toBe(false)
        expect(shouldSearchOnClick({ ...ok, fromFootprint: true })).toBe(false)
        expect(shouldSearchOnClick({ ...ok, toolBlocks: true })).toBe(false)
        expect(shouldSearchOnClick({})).toBe(false)
    })

    test('a click on a feature is told from a click on empty map @unit', () => {
        const target = (hit) => ({ closest: (sel) => (hit && sel === '.leaflet-interactive' ? {} : null) })
        expect(onInteractiveFeature({ originalEvent: { target: target(true) } })).toBe(true)
        expect(onInteractiveFeature({ originalEvent: { target: target(false) } })).toBe(false)
        expect(onInteractiveFeature({})).toBe(false)
        expect(onInteractiveFeature(undefined)).toBe(false)
    })

    test('after Clear footprints a click-mode layer stays empty until the next click @unit', () => {
        // what the Layers tool's Clear sets: the kept set dropped, no pending search, no clicked point
        const cleared = click({ _stacClearKept: true, _stacSearchOnce: false, _stacClickPoint: null })
        expect(searchPoint(cleared, centre, 'view', false)).toEqual({ keep: true })
        expect(searchPoint(cleared, centre, 'time', false)).toEqual({ keep: true })
        // the next click searches again
        cleared._stacClickPoint = { lng: 10, lat: 20 }
        cleared._stacSearchOnce = true
        expect(searchPoint(cleared, centre, 'view', false)).toEqual({ point: { lng: 10, lat: 20 } })
    })

    test('after Clear footprints a pan-mode layer searches on the next pan, even with panning paused @unit', () => {
        const cleared = { _stacClearKept: true, _stacSearchOnce: false }
        expect(searchPoint(cleared, centre, 'view', false)).toEqual({ point: centre })
        const paused = { _stacPanSearch: false, _stacClearKept: true, _stacSearchOnce: false }
        expect(searchPoint(paused, centre, 'view', false)).toEqual({ point: centre })
        // and does not search again by itself while footprints are on the map
        expect(searchPoint(paused, centre, 'view', true)).toEqual({ keep: true })
    })

    test('the manifest offers a Search Mode dropdown of pan and click @unit', () => {
        const m = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'plugin.json'), 'utf8'))
        const find = (o) => {
            if (Array.isArray(o)) return o.map(find).find(Boolean)
            if (o && typeof o === 'object') {
                if (o.field === 'variables.stacSearchMode') return o
                return Object.values(o).map(find).find(Boolean)
            }
        }
        const c = find(m)
        expect(c.type).toBe('dropdown')
        expect(c.options).toEqual(['pan', 'click'])
    })

    test('the time bar asks about the clicked point in click mode @unit', async () => {
        const seen = []
        const search = {
            centre: (layer) => (layer._stacClickPoint ? normalisePoint(layer._stacClickPoint) : null),
            getJson: async (u) => { seen.push(u); return { feed: { entry: [] } } },
            held: async () => null,
        }
        const win = { startTime: '2024-01-01T00:00:00Z', endTime: '2024-02-01T00:00:00Z' }
        expect(await availability({ collectionId: 'EMITL3RFL_002' }, win, search)).toEqual([])
        expect(seen).toHaveLength(0) // nothing clicked yet: no request
        await availability({ collectionId: 'EMITL3RFL_002', _stacClickPoint: { lng: 10, lat: 20 } }, win, search)
        expect(new URL(seen[0]).searchParams.get('point')).toBe('10,20')
    })
})

test.describe('time window for the search @unit', () => {
    const W = { start: '2024-01-01T00:00:00Z', end: '2024-12-31T23:59:59Z' }

    test('a valid window is written as UTC ISO to the second @unit', () => {
        expect(normalizeTimeWindow(W)).toEqual(W)
        expect(normalizeTimeWindow({ start: '2024-01-01T00:00:00.000Z', end: '2024-06-01T12:30:45.678Z' })).toEqual({
            start: '2024-01-01T00:00:00Z',
            end: '2024-06-01T12:30:45Z',
        })
        expect(normalizeTimeWindow({ start: new Date(Date.UTC(2024, 0, 1)), end: Date.UTC(2024, 5, 1) })).toEqual({
            start: '2024-01-01T00:00:00Z',
            end: '2024-06-01T00:00:00Z',
        })
    })

    test('core hands a time-enabled layer empty strings until the bar sets a window: that is no filter @unit', () => {
        expect(normalizeTimeWindow({ start: '', end: '' })).toBeNull()
        expect(normalizeTimeWindow({ start: W.start, end: '' })).toBeNull()
        expect(normalizeTimeWindow({ start: '', end: W.end })).toBeNull()
        expect(normalizeTimeWindow(null)).toBeNull()
        expect(normalizeTimeWindow(undefined)).toBeNull()
        expect(normalizeTimeWindow({})).toBeNull()
    })

    test('junk and reversed windows are no filter, never an error @unit', () => {
        expect(normalizeTimeWindow({ start: 'soon', end: W.end })).toBeNull()
        expect(normalizeTimeWindow({ start: W.start, end: 'later' })).toBeNull()
        expect(normalizeTimeWindow({ start: W.end, end: W.start })).toBeNull()
    })

    test('a zero-length window is allowed @unit', () => {
        expect(normalizeTimeWindow({ start: W.start, end: W.start })).toEqual({ start: W.start, end: W.start })
    })

    test('the CMR search asks for the window with temporal[] @unit', () => {
        const u = new URL(cmrSearchUrl(parseCollectionId('C1234-X'), -76.82, -6.38, 50, W))
        expect(u.searchParams.get('temporal[]')).toBe(`${W.start},${W.end}`)
        expect(u.searchParams.get('point')).toBe('-76.82,-6.38')
    })

    test('without a usable window the CMR search is exactly as before @unit', () => {
        const before = cmrSearchUrl(parseCollectionId('C1234-X'), -76.82, -6.38, 50)
        expect(cmrSearchUrl(parseCollectionId('C1234-X'), -76.82, -6.38, 50, null)).toBe(before)
        expect(cmrSearchUrl(parseCollectionId('C1234-X'), -76.82, -6.38, 50, { start: '', end: '' })).toBe(before)
        expect(new URL(before).searchParams.has('temporal[]')).toBe(false)
    })

    test('searches in different windows are cached apart, the same window together @unit', () => {
        const other = { start: '2023-01-01T00:00:00Z', end: '2023-12-31T23:59:59Z' }
        expect(cacheKey('C1', -76.8, -6.3, 50, W)).not.toBe(cacheKey('C1', -76.8, -6.3, 50, other))
        expect(cacheKey('C1', -76.8, -6.3, 50, W)).not.toBe(cacheKey('C1', -76.8, -6.3, 50))
        expect(cacheKey('C1', -76.8, -6.3, 50, W)).toBe(cacheKey('C1', -76.8, -6.3, 50, { ...W }))
        // no window, or one that means no filter, keys as it always did
        expect(cacheKey('C1', -76.8, -6.3, 50, { start: '', end: '' })).toBe(cacheKey('C1', -76.8, -6.3, 50))
    })

    test('the search keeps its own cap of 200 scenes, availability may ask for 2000 @unit', () => {
        expect(new URL(cmrSearchUrl(parseCollectionId('C1234-X'), 0, 0, 5000, null)).searchParams.get('page_size')).toBe('200')
        expect(new URL(cmrSearchUrl(parseCollectionId('C1234-X'), 0, 0, AVAILABILITY_LIMIT, W, 'start_date', AVAILABILITY_LIMIT)).searchParams.get('page_size')).toBe('2000')
        expect(AVAILABILITY_LIMIT).toBe(2000)
    })
})

test.describe('time bar availability @unit', () => {
    test('a CMR response gives one time per scene, its start @unit', () => {
        const fc = JSON.parse(fs.readFileSync(CMR_SAMPLE, 'utf8'))
        const t = availabilityTimes(fc)
        expect(t).toHaveLength(5)
        expect(t.map((x) => x.t)).toEqual(fc.feed.entry.map((e) => e.time_start))
        for (const x of t) expect(Number.isFinite(new Date(x.t).getTime())).toBe(true)
    })

    test('scenes with a missing or unusable time are left out, not drawn in the wrong place @unit', () => {
        const body = { feed: { entry: [{ time_start: '2024-01-04T13:57:03Z' }, { time_start: null }, { time_start: 'n/a' }, {}] } }
        expect(availabilityTimes(body)).toEqual([{ t: '2024-01-04T13:57:03Z' }])
    })

    test('an empty or malformed response is an empty list @unit', () => {
        expect(availabilityTimes({ feed: { entry: [] } })).toEqual([])
        expect(availabilityTimes({})).toEqual([])
        expect(availabilityTimes(null)).toEqual([])
        expect(availabilityTimes(undefined)).toEqual([])
    })
})

test.describe('reusing a search for a narrower time window @unit', () => {
    const feature = (start, end, extra = {}) => ({
        type: 'Feature',
        geometry: null,
        properties: { scene: `S${start}`, start, end, cloud: 10, ...extra },
    })
    // 4 scenes of 12 s each
    const fc = {
        type: 'FeatureCollection',
        features: [
            feature('2024-01-10T10:00:00Z', '2024-01-10T10:00:12Z'),
            feature('2024-03-10T10:00:00Z', '2024-03-10T10:00:12Z'),
            feature('2024-06-10T10:00:00Z', '2024-06-10T10:00:12Z'),
            feature('2024-09-10T10:00:00Z', '2024-09-10T10:00:12Z'),
        ],
    }
    const win = (start, end) => ({ start, end })
    const YEAR = win('2024-01-01T00:00:00Z', '2024-12-31T23:59:59Z')

    test('covers: no filter covers everything, a window covers what is inside it @unit', () => {
        expect(covers(null, YEAR)).toBe(true)
        expect(covers(null, null)).toBe(true)
        expect(covers({ start: '', end: '' }, YEAR)).toBe(true)
        expect(covers(YEAR, null)).toBe(false)
        expect(covers(YEAR, YEAR)).toBe(true)
        expect(covers(YEAR, win('2024-03-01T00:00:00Z', '2024-04-01T00:00:00Z'))).toBe(true)
        expect(covers(YEAR, win('2023-12-31T00:00:00Z', '2024-04-01T00:00:00Z'))).toBe(false)
        expect(covers(YEAR, win('2024-03-01T00:00:00Z', '2025-01-01T00:00:00Z'))).toBe(false)
        expect(covers(YEAR, win('2025-03-01T00:00:00Z', '2025-04-01T00:00:00Z'))).toBe(false)
    })

    test('scenesInWindow keeps scenes inside the window and drops the rest @unit', () => {
        const out = scenesInWindow(fc, win('2024-02-01T00:00:00Z', '2024-07-01T00:00:00Z'))
        expect(out.features.map((f) => f.properties.start)).toEqual(['2024-03-10T10:00:00Z', '2024-06-10T10:00:00Z'])
        expect(out.type).toBe('FeatureCollection')
        expect(fc.features).toHaveLength(4) // the cached collection is not changed
    })

    test('a scene overlapping the window edge counts, as CMR counts it @unit', () => {
        // window starts 5 s into a 12 s scene, and another ends 5 s before the scene starts
        expect(scenesInWindow(fc, win('2024-03-10T10:00:05Z', '2024-03-10T11:00:00Z')).features).toHaveLength(1)
        expect(scenesInWindow(fc, win('2024-03-10T10:00:13Z', '2024-03-10T11:00:00Z')).features).toHaveLength(0)
        expect(scenesInWindow(fc, win('2024-03-09T00:00:00Z', '2024-03-10T09:59:59Z')).features).toHaveLength(0)
        // the window ends exactly as the scene starts
        expect(scenesInWindow(fc, win('2024-03-09T00:00:00Z', '2024-03-10T10:00:00Z')).features).toHaveLength(1)
    })

    test('a scene with no end is a point at its start; one with no start is left out @unit', () => {
        const odd = { type: 'FeatureCollection', features: [feature('2024-03-10T10:00:00Z', null), feature(null, null)] }
        expect(scenesInWindow(odd, win('2024-03-10T00:00:00Z', '2024-03-11T00:00:00Z')).features).toHaveLength(1)
        expect(scenesInWindow(odd, win('2024-03-11T00:00:00Z', '2024-03-12T00:00:00Z')).features).toHaveLength(0)
    })

    test('no window means no filter: the same collection comes back @unit', () => {
        expect(scenesInWindow(fc, null)).toBe(fc)
        expect(scenesInWindow(fc, { start: '', end: '' })).toBe(fc)
    })

    test('features carry their end time from CMR @unit', () => {
        const f = cmrGranuleToFeature(cmrEntry({ time_end: '2024-01-04T13:57:15.000Z' }))
        expect(f.properties.end).toBe('2024-01-04T13:57:15.000Z')
        expect(cmrGranuleToFeature(cmrEntry()).properties.end).toBeNull()
    })

    test('a narrower window is answered from a complete wider one, with no request @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', -76.8, -6.3, 50, YEAR, fc, true)
        const narrow = win('2024-02-01T00:00:00Z', '2024-07-01T00:00:00Z')
        const got = cache.get('C1', -76.8, -6.3, 50, narrow)
        expect(got.features.map((f) => f.properties.start)).toEqual(['2024-03-10T10:00:00Z', '2024-06-10T10:00:00Z'])
        // and that answer is remembered, so a third ask is the same collection
        expect(cache.get('C1', -76.8, -6.3, 50, narrow)).toBe(got)
    })

    test('an incomplete (full page) result is not used for a narrower window @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', -76.8, -6.3, 50, YEAR, fc, false)
        expect(cache.get('C1', -76.8, -6.3, 50, win('2024-02-01T00:00:00Z', '2024-07-01T00:00:00Z'))).toBeNull()
        // the exact same search still hits
        expect(cache.get('C1', -76.8, -6.3, 50, YEAR)).toBe(fc)
    })

    test('a wider window, an overlapping one, another point or another cap each ask again @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', -76.8, -6.3, 50, YEAR, fc, true)
        expect(cache.get('C1', -76.8, -6.3, 50, win('2023-06-01T00:00:00Z', '2024-06-01T00:00:00Z'))).toBeNull()
        expect(cache.get('C1', -76.8, -6.3, 50, win('2023-01-01T00:00:00Z', '2025-12-31T00:00:00Z'))).toBeNull()
        expect(cache.get('C1', -76.8, -6.3, 50, null)).toBeNull()
        expect(cache.get('C1', 10, -6.3, 50, win('2024-02-01T00:00:00Z', '2024-03-01T00:00:00Z'))).toBeNull()
        expect(cache.get('C1', -76.8, -6.3, 20, win('2024-02-01T00:00:00Z', '2024-03-01T00:00:00Z'))).toBeNull()
        expect(cache.get('C2', -76.8, -6.3, 50, win('2024-02-01T00:00:00Z', '2024-03-01T00:00:00Z'))).toBeNull()
    })

    test('a complete result with no window covers every window @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', 0, 0, 50, null, fc, true)
        expect(cache.get('C1', 0, 0, 50, win('2024-02-01T00:00:00Z', '2024-07-01T00:00:00Z')).features).toHaveLength(2)
    })

    test('onlyComplete skips a result the server may have cut short @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', 0, 0, 50, YEAR, fc, false)
        expect(cache.get('C1', 0, 0, 50, YEAR, true)).toBeNull()
        cache.set('C1', 0, 0, 50, YEAR, fc, true)
        expect(cache.get('C1', 0, 0, 50, YEAR, true)).toBe(fc)
    })

    test('clear forgets everything @unit', () => {
        const cache = new SearchCache()
        cache.set('C1', 0, 0, 50, YEAR, fc, true)
        cache.clear()
        expect(cache.get('C1', 0, 0, 50, YEAR)).toBeNull()
        expect(cache.get('C1', 0, 0, 50, win('2024-02-01T00:00:00Z', '2024-03-01T00:00:00Z'))).toBeNull()
    })

    test('the time bar uses scenes already held and makes no request of its own @unit', async () => {
        let requests = 0
        const search = {
            centre: () => ({ lng: -76.8, lat: -6.3 }),
            getJson: async () => { requests++; return { feed: { entry: [] } } },
            held: async () => scenesInWindow(fc, win('2024-02-01T00:00:00Z', '2024-07-01T00:00:00Z')),
        }
        const t = await availability({ collectionId: 'EMITL3RFL_002', variables: {} }, { startTime: '2024-02-01T00:00:00Z', endTime: '2024-07-01T00:00:00Z' }, search)
        expect(t).toEqual([{ t: '2024-03-10T10:00:00Z' }, { t: '2024-06-10T10:00:00Z' }])
        expect(requests).toBe(0)
    })

    test('the time bar asks the server when nothing is held @unit', async () => {
        const urls = []
        const search = {
            centre: () => ({ lng: -76.8, lat: -6.3 }),
            getJson: async (u) => { urls.push(u); return { feed: { entry: [{ time_start: '2024-03-10T10:00:00Z' }] } } },
            held: async () => null,
        }
        const t = await availability({ collectionId: 'EMITL3RFL_002' }, { startTime: '2024-02-01T00:00:00Z', endTime: '2024-07-01T00:00:00Z' }, search)
        expect(t).toEqual([{ t: '2024-03-10T10:00:00Z' }])
        expect(urls).toHaveLength(1)
        expect(new URL(urls[0]).searchParams.get('page_size')).toBe('2000')
    })

    test('the time bar asks the layer for its own scene cap when looking for held scenes @unit', async () => {
        const seen = []
        const search = {
            centre: () => ({ lng: 1, lat: 2 }),
            getJson: async () => ({ feed: { entry: [] } }),
            held: async (...args) => { seen.push(args); return null },
        }
        await availability({ collectionId: 'EMITL3RFL_002', variables: { stacMaxScenes: 20 } }, { startTime: '2024-01-01T00:00:00Z', endTime: '2024-02-01T00:00:00Z' }, search)
        expect(seen[0][3]).toBe(20)
        await availability({ collectionId: 'EMITL3RFL_002' }, { startTime: '2024-01-01T00:00:00Z', endTime: '2024-02-01T00:00:00Z' }, search)
        expect(seen[1][3]).toBe(50)
    })
})

test.describe('collectionId: which CMR collection to search @unit', () => {
    test('a concept id is recognised, trimmed and upper-cased @unit', () => {
        expect(parseCollectionId('C4284742737-LPCLOUD')).toEqual({ kind: 'concept', id: 'C4284742737-LPCLOUD' })
        expect(parseCollectionId('  c4284742737-lpcloud\n')).toEqual({ kind: 'concept', id: 'C4284742737-LPCLOUD' })
        expect(parseCollectionId('C1200000009-PROV_1')).toEqual({ kind: 'concept', id: 'C1200000009-PROV_1' })
    })

    test('an entry id (short name, underscore, version) is passed through as typed, never split @unit', () => {
        expect(parseCollectionId('EMITL3RFL_002')).toEqual({ kind: 'entry', entryId: 'EMITL3RFL_002' })
        expect(parseCollectionId(' EMITL3RFL_002 ')).toEqual({ kind: 'entry', entryId: 'EMITL3RFL_002' })
        // underscores in the short name and dots in the version are all part of the one value
        expect(parseCollectionId('Aqua_AIRS_MODIS1km_IND_1')).toEqual({ kind: 'entry', entryId: 'Aqua_AIRS_MODIS1km_IND_1' })
        expect(parseCollectionId('MUR-JPL-L4-GLOB-v4.1_4.1')).toEqual({ kind: 'entry', entryId: 'MUR-JPL-L4-GLOB-v4.1_4.1' })
        expect(parseCollectionId('SHORT_V5')).toEqual({ kind: 'entry', entryId: 'SHORT_V5' })
    })

    test('collection urls and DOIs are not accepted, and the reason says what is @unit', () => {
        for (const text of [
            'https://cmr.earthdata.nasa.gov/cloudstac/LPCLOUD/collections/EMITL3RFL_002',
            'http://example.com/collections/x',
            '10.5067/EMIT/EMITL3RFL.002',
            'doi:10.5067/EMIT/EMITL3RFL.002',
            'DOI:10.5067/x',
        ]) {
            const p = parseCollectionId(text)
            expect(p.kind).toBe('invalid')
            expect(p.reason).toContain('C4284742737-LPCLOUD')
            expect(p.reason).toContain('EMITL3RFL_002')
        }
        expect(parseCollectionId('https://x/y').reason).toMatch(/collection URLs/)
        expect(parseCollectionId('10.5067/x').reason).toMatch(/DOIs/)
    })

    test('empty, missing, wildcards and spaces are invalid @unit', () => {
        for (const text of ['', '   ', null, undefined, 42, {}, 'EMIT*', 'EMIT?', 'EMIT L3', 'a b_1'])
            expect(parseCollectionId(text).kind).toBe('invalid')
    })

    test('a concept-id lookalike without a provider is an entry id, which CMR then reports as missing @unit', () => {
        expect(parseCollectionId('C123')).toEqual({ kind: 'entry', entryId: 'C123' })
    })

    test('cache keys ignore the case of an entry id and the case of a concept id @unit', () => {
        expect(collectionKey(parseCollectionId('EMITL3RFL_002'))).toBe(collectionKey(parseCollectionId('emitl3rfl_002')))
        expect(collectionKey(parseCollectionId('c1-x'))).toBe('C1-X')
        expect(collectionKey(parseCollectionId('EMITL3RFL_002'))).not.toBe(collectionKey(parseCollectionId('C1-X')))
    })

    test('messages name the collection the way the user wrote it @unit', () => {
        expect(describeCollection(parseCollectionId('EMITL3RFL_NOPE'))).toBe('entry id EMITL3RFL_NOPE')
        expect(describeCollection(parseCollectionId('c0000000000-lpcloud'))).toBe('concept id C0000000000-LPCLOUD')
    })

    test('granule search: a concept id uses collection_concept_id, an entry id uses entry_id[] @unit', () => {
        const c = new URL(cmrSearchUrl(parseCollectionId('C4284742737-LPCLOUD'), -76.82, -6.38, 50))
        expect(c.origin + c.pathname).toBe('https://cmr.earthdata.nasa.gov/search/granules.json')
        expect(c.searchParams.get('collection_concept_id')).toBe('C4284742737-LPCLOUD')
        expect(c.searchParams.has('entry_id[]')).toBe(false)
        const e = new URL(cmrSearchUrl(parseCollectionId('EMITL3RFL_002'), -76.82, -6.38, 50))
        expect(e.searchParams.get('entry_id[]')).toBe('EMITL3RFL_002')
        expect(e.searchParams.has('collection_concept_id')).toBe(false)
        expect(e.searchParams.get('point')).toBe('-76.82,-6.38')
        // the time window is added the same way for both
        const t = new URL(cmrSearchUrl(parseCollectionId('EMITL3RFL_002'), 0, 0, 50, { start: '2024-01-01T00:00:00Z', end: '2024-02-01T00:00:00Z' }))
        expect(t.searchParams.get('temporal[]')).toBe('2024-01-01T00:00:00Z,2024-02-01T00:00:00Z')
    })

    test('an entry id with dots and dashes survives URL encoding @unit', () => {
        const u = new URL(cmrSearchUrl(parseCollectionId('MUR-JPL-L4-GLOB-v4.1_4.1'), 0, 0, 5))
        expect(u.searchParams.get('entry_id[]')).toBe('MUR-JPL-L4-GLOB-v4.1_4.1')
    })

    test('the existence check asks for one collection by the same key @unit', () => {
        const e = new URL(cmrCollectionExistsUrl(parseCollectionId('EMITL3RFL_002')))
        expect(e.origin + e.pathname).toBe('https://cmr.earthdata.nasa.gov/search/collections.json')
        expect(e.searchParams.get('entry_id[]')).toBe('EMITL3RFL_002')
        expect(e.searchParams.get('page_size')).toBe('1')
        const c = new URL(cmrCollectionExistsUrl(parseCollectionId('C4284742737-LPCLOUD')))
        expect(c.searchParams.get('concept_id')).toBe('C4284742737-LPCLOUD')
        expect(c.searchParams.has('entry_id[]')).toBe(false)
    })

    test('the manifest has a collectionId field and no url field, and says what it accepts @unit', () => {
        const m = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'plugin.json'), 'utf8'))
        const all = m.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const field = all.find((c) => c.field === 'collectionId')
        expect(field.type).toBe('text')
        expect(field.required).toBe(true)
        expect(field.description).toContain('C4284742737-LPCLOUD')
        expect(field.description).toContain('EMITL3RFL_002')
        expect(all.find((c) => c.field === 'url')).toBeUndefined()
        expect(JSON.stringify(m)).not.toMatch(/STAC Collection URL|\/items search|cloudstac/)
    })
})

test.describe('searching a collection and checking it exists @unit', () => {
    const entry = { time_start: '2024-01-04T13:57:03.000Z', title: 'S1', polygons: [['0 0 0 1 1 1 1 0 0 0']], cloud_cover: '5' }
    const harness = (opts = {}) => {
        const calls = []
        const logs = { error: [], warn: [] }
        const checkFetch = opts.checkFetch || (async () => ({ ok: true, headers: { get: () => '1' } }))
        const getJson = async (url) => {
            calls.push(url)
            return { feed: { entry: opts.entries ?? [] } }
        }
        const check = new CollectionCheck({
            fetch: async (url, init) => { calls.push(url); return checkFetch(url, init) },
            log: { error: (...a) => logs.error.push(a.join(' ')), warn: (...a) => logs.warn.push(a.join(' ')) },
        })
        const results = new SearchCache(10)
        return { calls, logs, check, searchAt: makeSearchAt({ getJson, results, check }), results }
    }
    const missing = async () => ({ ok: true, headers: { get: () => '0' } })
    const E = parseCollectionId('EMITL3RFL_002')
    const C = parseCollectionId('C4284742737-LPCLOUD')

    test('scenes come back: one request, the granule search, and no existence check @unit', async () => {
        const h = harness({ entries: [entry] })
        await h.searchAt(E, 10, 20, 50, undefined)
        expect(h.calls).toHaveLength(1)
        expect(h.calls[0]).toContain('/granules.json')
        expect(h.logs.error).toEqual([])
    })

    test('no scenes in a collection that exists: the check runs and says nothing @unit', async () => {
        const h = harness({ entries: [] })
        await h.searchAt(E, 10, 20, 50, undefined)
        expect(h.calls).toHaveLength(2)
        expect(h.calls[1]).toContain('/collections.json')
        expect(h.logs.error).toEqual([])
        expect(h.logs.warn).toEqual([])
    })

    test('no scenes and no such collection: one clear error naming it @unit', async () => {
        const h = harness({ entries: [], checkFetch: missing })
        await h.searchAt(parseCollectionId('EMITL3RFL_NOPE'), 10, 20, 50, undefined)
        expect(h.logs.error).toHaveLength(1)
        expect(h.logs.error[0]).toContain('no collection with entry id EMITL3RFL_NOPE')
        expect(h.logs.error[0]).toContain(ACCEPTED_FORMS)
    })

    test('a missing concept id is worded as a concept id @unit', async () => {
        const h = harness({ entries: [], checkFetch: missing })
        await h.searchAt(parseCollectionId('C0000000000-LPCLOUD'), 10, 20, 50, undefined)
        expect(h.logs.error[0]).toContain('no collection with concept id C0000000000-LPCLOUD')
    })

    test('panning over empty ground asks CMR once, and reports once @unit', async () => {
        const h = harness({ entries: [], checkFetch: missing })
        for (const lng of [1, 2, 3, 4, 5]) await h.searchAt(E, lng, 20, 50, undefined)
        expect(h.calls.filter((u) => u.includes('/collections.json'))).toHaveLength(1)
        expect(h.calls.filter((u) => u.includes('/granules.json'))).toHaveLength(5)
        expect(h.logs.error).toHaveLength(1)
    })

    test('a collection found to exist is not asked about again @unit', async () => {
        const h = harness({ entries: [] })
        for (const lng of [1, 2, 3]) await h.searchAt(C, lng, 20, 50, undefined)
        expect(h.calls.filter((u) => u.includes('/collections.json'))).toHaveLength(1)
    })

    test('two spellings of one entry id share the answer, and a different collection asks again @unit', async () => {
        const h = harness({ entries: [], checkFetch: missing })
        await h.searchAt(parseCollectionId('EMITL3RFL_NOPE'), 1, 1, 50, undefined)
        await h.searchAt(parseCollectionId('emitl3rfl_nope'), 2, 2, 50, undefined)
        expect(h.calls.filter((u) => u.includes('/collections.json'))).toHaveLength(1)
        await h.searchAt(parseCollectionId('OTHER_NOPE'), 3, 3, 50, undefined)
        expect(h.calls.filter((u) => u.includes('/collections.json'))).toHaveLength(2)
        expect(h.logs.error).toHaveLength(2)
    })

    test('a failed check is a warning, not "no such collection", and is asked again next time @unit', async () => {
        let down = true
        const h = harness({
            entries: [],
            checkFetch: async () => {
                if (down) throw new Error('network down')
                return { ok: true, headers: { get: () => '0' } }
            },
        })
        await h.searchAt(E, 1, 1, 50, undefined)
        expect(h.logs.error).toEqual([])
        expect(h.logs.warn).toHaveLength(1)
        down = false
        await h.searchAt(E, 2, 2, 50, undefined)
        expect(h.logs.error).toHaveLength(1) // asked again, now reported
    })

    test('an HTTP error or a missing CMR-Hits header from the check is also not "no collection" @unit', async () => {
        for (const checkFetch of [
            async () => ({ ok: false, status: 500, statusText: 'Server Error', headers: { get: () => null } }),
            async () => ({ ok: true, headers: { get: () => null } }),
        ]) {
            const h = harness({ entries: [], checkFetch })
            await h.searchAt(E, 1, 1, 50, undefined)
            expect(h.logs.error).toEqual([])
            expect(h.logs.warn).toHaveLength(1)
        }
    })

    test('the same search again is served from the cache, with no request at all @unit', async () => {
        const h = harness({ entries: [entry] })
        await h.searchAt(E, 10, 20, 50, undefined)
        await h.searchAt(E, 10, 20, 50, undefined)
        expect(h.calls).toHaveLength(1)
    })

    test('an entry id and its upper/lower-case spelling share cached results @unit', async () => {
        const h = harness({ entries: [entry] })
        await h.searchAt(parseCollectionId('EMITL3RFL_002'), 10, 20, 50, undefined)
        await h.searchAt(parseCollectionId('emitl3rfl_002'), 10, 20, 50, undefined)
        expect(h.calls).toHaveLength(1)
    })

    test('clear forgets what was checked @unit', async () => {
        const h = harness({ entries: [], checkFetch: missing })
        await h.searchAt(E, 1, 1, 50, undefined)
        h.check.clear()
        await h.searchAt(E, 2, 2, 50, undefined)
        expect(h.logs.error).toHaveLength(2)
    })

    test('an aborted check is not logged at all @unit', async () => {
        const h = harness({
            entries: [],
            checkFetch: async () => { const e = new Error('aborted'); e.name = 'AbortError'; throw e },
        })
        await expect(h.searchAt(E, 1, 1, 50, undefined)).rejects.toThrow('aborted')
        expect(h.logs.warn).toEqual([])
        expect(h.logs.error).toEqual([])
    })
})

test.describe('requests @unit', () => {
    test('CMR search puts longitude first and is newest first @unit', () => {
        const u = new URL(cmrSearchUrl(parseCollectionId('C1234-X'), -76.82, -6.38, 50))
        expect(u.origin + u.pathname).toBe('https://cmr.earthdata.nasa.gov/search/granules.json')
        expect(u.searchParams.get('collection_concept_id')).toBe('C1234-X')
        expect(u.searchParams.has('entry_id[]')).toBe(false)
        expect(u.searchParams.get('point')).toBe('-76.82,-6.38')
        expect(u.searchParams.get('sort_key')).toBe('-start_date')
        expect(u.searchParams.get('page_size')).toBe('50')
    })

    test('scene count is clamped @unit', () => {
        expect(clampScenes(undefined)).toBe(50)
        expect(clampScenes('abc')).toBe(50)
        expect(clampScenes(0)).toBe(50)
        expect(clampScenes(7)).toBe(7)
        expect(clampScenes(5000)).toBe(200)
    })

    test('the cache key rounds to ~1 m and includes the count @unit', () => {
        expect(cacheKey('C1', -76.8200001, -6.3800004, 50)).toBe(cacheKey('C1', -76.82, -6.38, 50))
        expect(cacheKey('C1', -76.82, -6.38, 50)).not.toBe(cacheKey('C1', -76.82, -6.38, 10))
        expect(cacheKey('C1', -76.82, -6.38, 50)).not.toBe(cacheKey('C2', -76.82, -6.38, 50))
    })
})

test.describe('CMR granule -> feature @unit', () => {
    test('swaps CMR lat-lon pairs into GeoJSON [lon, lat] and closes the ring @unit', () => {
        const f = cmrGranuleToFeature(cmrEntry())
        const ring = f.geometry.coordinates[0]
        expect(ring[0]).toEqual([-76.8979501, -7.1100008]) // lon first
        expect(ring[0]).toEqual(ring[ring.length - 1])
        expect(f.geometry.type).toBe('Polygon')
    })

    test('closes an unclosed ring @unit', () => {
        const c = cmrPolygonToCoordinates([['0 0 0 1 1 1 1 0']])
        expect(c[0][0]).toEqual(c[0][c[0].length - 1])
        expect(c[0]).toHaveLength(5)
    })

    test('keeps holes as extra rings and ignores junk @unit', () => {
        const outer = '0 0 0 10 10 10 10 0 0 0'
        const hole = '2 2 2 4 4 4 4 2 2 2'
        expect(cmrPolygonToCoordinates([[outer, hole]])).toHaveLength(2)
        expect(cmrPolygonToCoordinates([['1 2 3']])).toBeNull()
        expect(cmrPolygonToCoordinates([['a b c d e f']])).toBeNull()
        expect(cmrPolygonToCoordinates(undefined)).toBeNull()
        expect(cmrPolygonToCoordinates([])).toBeNull()
    })

    test('caps a very long ring like the streamer does @unit', () => {
        const pts = Array.from({ length: 300 }, (_, i) => `${i % 80} ${i % 170}`).join(' ')
        const c = cmrPolygonToCoordinates([[pts]])
        expect(c[0].length).toBeLessThanOrEqual(100)
    })

    test('flat hover properties, numeric cloud, and the right data links @unit', () => {
        const p = cmrGranuleToFeature(cmrEntry()).properties
        expect(p.scene).toBe(ID)
        expect(p.acquired).toBe('2024-01-04 13:57 UTC')
        expect(p.cloud_cover).toBe('96%')
        expect(p.cloud).toBe(96)
        // reflectance .nc only: not the uncertainty, obs or sidecar files
        expect(p.asset_url).toBe(`https://data.lpdaac.earthdatacloud.nasa.gov/lp-prod-protected/${base}${ID}.nc`)
        expect(p.asset_s3).toBe(`s3://lp-prod-protected/${base}${ID}.nc`)
        // every property the hover shows is flat, so useKeyAsName can find it
        for (const k of ['scene', 'acquired', 'cloud_cover']) expect(typeof p[k]).toBe('string')
    })

    test('unknown cloud cover is reported, not shown as 0 @unit', () => {
        const p = cmrGranuleToFeature(cmrEntry({ cloud_cover: null })).properties
        expect(p.cloud_cover).toBe('unknown')
        expect(p.cloud).toBeNull()
        expect(p.style.color).toBe(UNKNOWN_CLOUD_COLOR)
    })

    test('a granule without a usable footprint is dropped @unit', () => {
        expect(cmrGranuleToFeature(cmrEntry({ polygons: undefined }))).toBeNull()
        expect(cmrToFeatureCollection({ feed: { entry: [cmrEntry({ polygons: [] }), cmrEntry()] } }).features).toHaveLength(1)
    })

    test('empty and malformed responses give an empty collection @unit', () => {
        expect(cmrToFeatureCollection({}).features).toEqual([])
        expect(cmrToFeatureCollection(null).features).toEqual([])
    })
})

test.describe('draw order @unit', () => {
    test('cloudiest first so the clearest scene is on top and gets the click @unit', () => {
        const feats = [10, 96, null, 60].map((cloud, i) => ({ properties: { cloud, i } }))
        expect(drawOrder(feats).map((f) => f.properties.cloud)).toEqual([null, 96, 60, 10])
    })

    test('does not mutate its input @unit', () => {
        const feats = [{ properties: { cloud: 1 } }, { properties: { cloud: 9 } }]
        drawOrder(feats)
        expect(feats[0].properties.cloud).toBe(1)
    })
})

test.describe('tile access (https | s3) @unit', () => {
    const props = { asset_url: 'https://x/a.nc', asset_s3: 's3://b/a.nc' }

    test('https selects the https link and s3 selects the s3 link @unit', () => {
        expect(assetForAccess(props, 'https').url).toBe('https://x/a.nc')
        expect(assetForAccess(props, 's3').url).toBe('s3://b/a.nc')
    })

    test('defaults to https, including for an unknown value @unit', () => {
        expect(assetForAccess(props).url).toBe('https://x/a.nc')
        expect(assetForAccess(props, 'ftp').url).toBe('https://x/a.nc')
    })

    test('a missing chosen link is an error and never falls back to the other @unit', () => {
        const noS3 = assetForAccess({ asset_url: 'https://x/a.nc' }, 's3')
        expect(noS3.url).toBeNull()
        expect(noS3.error).toMatch(/s3/)
        const noHttps = assetForAccess({ asset_s3: 's3://b/a.nc' }, 'https')
        expect(noHttps.url).toBeNull()
        expect(noHttps.error).toMatch(/https/)
    })
})

test('formatAcquired and sceneId @unit', () => {
    expect(formatAcquired('2026-08-26T15:52:40.000Z')).toBe('2026-08-26 15:52 UTC')
    expect(formatAcquired(null)).toBe('unknown')
    expect(sceneId({ scene: ID })).toBe(ID)
    expect(sceneId({})).toBe('')
})

test.describe('Lru @unit', () => {
    test('evicts the least recently used @unit', () => {
        const l = new Lru(2)
        l.set('a', 1)
        l.set('b', 2)
        l.get('a') // a is now fresher than b
        l.set('c', 3)
        expect(l.get('b')).toBeUndefined()
        expect(l.get('a')).toBe(1)
        expect(l.get('c')).toBe(3)
    })
})

test.describe('SceneSet (stacking) @unit', () => {
    const scene = (id) => ({ id, handle: { id } })

    test('a new scene stacks on top of the others @unit', () => {
        const s = new SceneSet()
        s.add(scene('a'))
        s.add(scene('b'))
        expect(s.list().map((x) => x.id)).toEqual(['a', 'b'])
    })

    test('adding an open scene again does nothing @unit', () => {
        const s = new SceneSet()
        s.add(scene('a'))
        expect(s.add(scene('a'))).toEqual({ added: false, evicted: [] })
        expect(s.size).toBe(1)
    })

    test('the oldest is evicted once the cap is reached @unit', () => {
        const s = new SceneSet(3)
        ;['a', 'b', 'c'].forEach((id) => s.add(scene(id)))
        const r = s.add(scene('d'))
        expect(r.evicted.map((x) => x.id)).toEqual(['a'])
        expect(s.list().map((x) => x.id)).toEqual(['b', 'c', 'd'])
    })

    test('the default cap is 8 and the 9th drops the first @unit', () => {
        expect(MAX_SCENES).toBe(8)
        const s = new SceneSet()
        for (let i = 1; i <= 9; i++) s.add(scene(`s${i}`))
        expect(s.size).toBe(8)
        expect(s.has('s1')).toBe(false)
        expect(s.has('s9')).toBe(true)
    })

    test('remove takes out one scene and leaves the rest @unit', () => {
        const s = new SceneSet()
        ;['a', 'b'].forEach((id) => s.add(scene(id)))
        expect(s.remove('a').id).toBe('a')
        expect(s.remove('nope')).toBeNull()
        expect(s.list().map((x) => x.id)).toEqual(['b'])
    })

    test('clear returns everything that was open @unit', () => {
        const s = new SceneSet()
        ;['a', 'b'].forEach((id) => s.add(scene(id)))
        expect(s.clear().map((x) => x.id)).toEqual(['a', 'b'])
        expect(s.size).toBe(0)
    })
})

test.describe('scene tile layer object @unit', () => {
    test('uses the emit endpoint with an explicit range, and the layer settings @unit', () => {
        const layer = {
            name: 'EMIT scenes',
            minZoom: 5,
            maxZoom: 16,
            maxNativeZoom: 13,
            variables: { stacVariable: 'reflectance', stacBand: 80, stacRescaleMin: 0.05, stacRescaleMax: 0.5 },
        }
        const o = sceneLayerObj(layer, ID, 'https://x/a.nc')
        expect(o.type).toBe('netcdf')
        expect(o.netcdfEndpoint).toBe('emit')
        expect(o.netcdfBands).toEqual([80])
        expect(o.netcdfRescale).toBe(true)
        expect([o.netcdfRescaleMin, o.netcdfRescaleMax]).toEqual([0.05, 0.5])
        expect(o.url).toBe('https://x/a.nc')
        expect(o.name).toBe(`EMIT scenes scene ${ID}`)
    })

    test('defaults: reflectance, band 50, range 0-0.4 @unit', () => {
        const o = sceneLayerObj({ name: 'L' }, ID, 'u')
        expect(o.netcdfVariable).toBe('reflectance')
        expect(o.netcdfBands).toEqual([50])
        expect([o.netcdfRescaleMin, o.netcdfRescaleMax]).toEqual([0, 0.4])
    })

    test('a zero is a real setting, not a missing one @unit', () => {
        const o = sceneLayerObj({ name: 'L', variables: { stacBand: 0, stacRescaleMin: 0 } }, ID, 'u')
        expect(o.netcdfBands).toEqual([0])
        expect(o.netcdfRescaleMin).toBe(0)
    })
})

test.describe('click interaction decision @unit', () => {
    test('a feature with a scene is openable @unit', () => {
        const p = { scene: ID }
        expect(sceneFromFeature({ properties: p })).toBe(p)
    })

    test('anything else is ignored @unit', () => {
        expect(sceneFromFeature(null)).toBeNull()
        expect(sceneFromFeature({})).toBeNull()
        expect(sceneFromFeature({ properties: {} })).toBeNull()
        expect(sceneFromFeature({ properties: { scene: '' } })).toBeNull()
    })

    test('a footprint click opens its scene, except while the Spectral tool is open @unit', () => {
        expect(opensScene(false)).toBe(true)
        expect(opensScene(true)).toBe(false)
        // anything but an explicit "open" leaves the normal behaviour
        expect(opensScene(undefined)).toBe(true)
        expect(opensScene(null)).toBe(true)
    })
})

test.describe('manifests @unit', () => {
    const root = path.resolve(__dirname, '..', '..', '..')
    const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'))
    const stac = read('layertypes/Stac/plugin.json')
    const interaction = read('interactions/StacAddScene/plugin.json')

    test('extends vector and ships a single module @unit', () => {
        expect(stac.typeId).toBe('stac')
        expect(stac.extends).toBe('vector')
        expect(stac.module).toBe('./stac')
    })

    test('its default click action is the interaction it ships @unit', () => {
        expect(stac.capabilities.defaultInteractions.click).toHaveProperty(interaction.interactionId)
        expect(interaction.interactionId).toBe('stac:add_scene')
        expect(interaction.applicableLayerTypes).toEqual(['stac'])
        expect(interaction.applicableEvents).toEqual(['click'])
    })

    test('the layer type dropdown comes from the registry, not a literal list @unit', () => {
        const row = stac.config.tabs[0].rows[0].components.find((c) => c.field === 'type')
        expect(row.optionsFrom).toBe('layerTypes')
        expect(row.options).toBeUndefined()
    })

    test('exposes the tile access dropdown with https and s3 @unit', () => {
        const all = stac.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        const dd = all.find((c) => c.field === 'variables.stacTileAccess')
        expect(dd.type).toBe('dropdown')
        expect(dd.options).toEqual(['https', 's3'])
    })

    test('has no map component, so no row needs to leave room for one @unit', () => {
        const all = stac.config.tabs.flatMap((t) => t.rows.flatMap((r) => r.components))
        expect(all.some((c) => c.type === 'map')).toBe(false)
        for (const t of stac.config.tabs)
            for (const r of t.rows)
                expect(r.components.reduce((a, c) => a + (c.width || 4), 0)).toBeLessThanOrEqual(12)
    })

    test('every module file the manifest points at exists @unit', () => {
        expect(fs.existsSync(path.join(root, 'layertypes/Stac/stac.js'))).toBe(true)
        expect(fs.existsSync(path.join(root, 'interactions/StacAddScene/StacAddScene.js'))).toBe(true)
    })
})

// Against a real CMR response for a point in Peru, captured and trimmed to the
// fields the parser reads (see `_source` in the file). Kept in the repo so the
// test runs on any machine.
const CMR_SAMPLE = path.join(__dirname, 'fixtures', 'cmr-granules-peru.json')
test('real CMR response -> five scenes with usable footprints and links @unit', () => {
    const fc = cmrToFeatureCollection(JSON.parse(fs.readFileSync(CMR_SAMPLE, 'utf8')))
    expect(fc.features.length).toBe(5)
    for (const f of fc.features) {
        expect(f.geometry.coordinates[0].length).toBeGreaterThanOrEqual(4)
        expect(f.properties.asset_url).toMatch(/^https:\/\/.*\.nc$/)
        expect(f.properties.asset_s3).toMatch(/^s3:\/\/.*\.nc$/)
        // longitude of a Peru scene is negative; a swapped pair would put it near -6
        expect(f.geometry.coordinates[0][0][0]).toBeLessThan(-70)
        // the reflectance file, not the uncertainty / observation files or the sidecar
        expect(f.properties.asset_url).toMatch(/\/EMIT_L3_RFL_002_\d{8}T\d{6}\.nc$/)
        expect(f.properties.asset_s3).toMatch(/\/EMIT_L3_RFL_002_\d{8}T\d{6}\.nc$/)
        // every scene was found by searching this point, so its footprint contains it
        expect(pointInGeometry(f.geometry, -76.82, -6.38)).toBe(true)
    }
    // clearest scene drawn last, so it is on top for hover and click
    expect(fc.features.at(-1).properties.cloud_cover).toBe('10%')
})

// How the click / hover pipelines come out for a stac layer, through the real
// resolver. The runner cannot load the generated interactions file in Node
// (it needs `window`), so, as interactionRunner.spec.js does, pass the config
// the core manifests produce explicitly.
test.describe('interaction pipelines for a stac layer @unit', () => {
    const {
        resolveLayerInteractions,
        buildFullPipeline,
    } = require('../../../../../src/essence/Basics/InteractionRunner/InteractionRunner')
    const config = {
        clickPreamble: ['select'],
        clickPostamble: ['info:silent', 'viewer:update', 'search:url', 'event:notify'],
        hoverDefaults: ['cursor:show'],
        mouseoutDefaults: ['cursor:hide'],
        suppressionMap: { 'info:open': ['info:silent'] },
        kindPipelines: { none: [], info: ['info:open'] },
        applicableLayerTypes: { 'stac:add_scene': ['stac'] },
    }
    const chain = ['stac', 'vector']
    const typeClick = { click: ['stac:add_scene'] }

    test('the scene action runs on click, after the standard preamble @unit', () => {
        const r = resolveLayerInteractions({ type: 'stac', kind: 'none' }, config, typeClick)
        const full = buildFullPipeline(r.click, 'click', config, chain)
        expect(full).toContain('stac:add_scene')
        expect(full[0]).toBe('select')
        expect(full.indexOf('select')).toBeLessThan(full.indexOf('stac:add_scene'))
        // the standard postamble still runs after it
        expect(full.indexOf('stac:add_scene')).toBeLessThan(full.indexOf('info:silent'))
    })

    test('hover still shows the cursor box that prints the scene fields @unit', () => {
        const r = resolveLayerInteractions({ type: 'stac', kind: 'none' }, config, typeClick)
        expect(buildFullPipeline(r.hover, 'hover', config, chain)).toContain('cursor:show')
    })

    test('the scene action does not run for an ordinary vector layer @unit', () => {
        expect(buildFullPipeline(['stac:add_scene'], 'click', config, ['vector'])).not.toContain('stac:add_scene')
    })

    test('a layer given a click "kind" uses that instead of the type default @unit', () => {
        // Documented precedence: a non-empty legacy kind pipeline wins over a type default.
        const r = resolveLayerInteractions({ type: 'stac', kind: 'info' }, config, typeClick)
        expect(r.click).toEqual(['info:open'])
    })

    test('a layer\'s own interactions list wins over both @unit', () => {
        const r = resolveLayerInteractions(
            { type: 'stac', kind: 'info', interactions: { click: ['stac:add_scene', 'info:open'] } },
            config,
            typeClick
        )
        expect(r.click).toEqual(['stac:add_scene', 'info:open'])
    })
})
