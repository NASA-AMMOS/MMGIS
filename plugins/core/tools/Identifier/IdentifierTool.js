//Finds the tile png under the mouse of all active tile layers
//Draws those tiles their owns canvases and get the appropriate pixel value
import $ from 'jquery'
import { utcFormat } from 'd3-time-format'
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import Globe_ from '@basics/Globe_/Globe_'
import ToolController_ from '@basics/ToolController_/ToolController_'
import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'
import calls from '@pre/calls'
import { resolveLegendLabel } from '../Legend/legendHighlight'
import {
    hasConfiguredLegend,
    legendBand,
    stacClassesAllowed,
    wantsStacClassLegend,
    loadStacClasses,
    stacClassesUnread,
    classLabel,
} from '@basics/Layers_/legend/stacClassLegend'
import { deriveLegend } from '@basics/Layers_/legend/LayerLegend'
import {
    parseExternalStacUrl,
    normalizeTitilerExpression,
    expressionBand,
    getAppBaseUrl,
} from '@basics/Layers_/LayerUtils'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import {
    GridComponent,
    TooltipComponent,
    LegendComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import {
    classifyLayer,
    fetchLayerTimeSeries,
    buildPointUrl,
    buildDatetimeParam,
} from './IdentifierTimeSeries'
import { createTimeSeriesChart } from './IdentifierTimeSeriesChart'
import {
    shouldChartMapClick,
    shouldChartGlobeClick,
    globeClickPosition,
    toolClaimingClicks,
    mapClickPoint,
    nearestWorldLng,
    normalizeLng,
} from './IdentifierClickGuard'
import {
    createTimeSeriesController,
    createPanelView,
} from './IdentifierTimeSeriesPanel'
import {
    parseIdentifierValue as parseValue,
    unitForBand,
} from './IdentifierValueFormat'
import './IdentifierTimeSeries.css'

echarts.use([
    LineChart,
    GridComponent,
    TooltipComponent,
    LegendComponent,
    CanvasRenderer,
])

// Most STAC items listed for a point (the hover readout stays short)
const STAC_POINT_MAX_ITEMS = 10

// The 1-based band a reading's value at `idx` is of, given the bands that were
// asked for: those bands in order, or every band when none were named. Null
// when it can't be said (an expression's results are no band's values).
function queriedBandNumber(queried, idx) {
    if (queried == null) return null
    const bands = queried
        .filter((b) => b != null)
        .map((b) => parseInt(b, 10))
    if (bands.length === 0) return idx + 1
    return isFinite(bands[idx]) ? bands[idx] : null
}

// True if a reading's row may be named from the layer's legend. The legend
// describes the band that is drawn; Query Bands can ask for another, whose
// values mean something else.
function readsLegendBand(value, row, layerObj) {
    const band = value?.bandNumbers?.[row]
    return band == null || band === legendBand(layerObj)
}

// Read a `stac-collection:` layer's classes where its legend is not made of
// them (it is drawn as a scale, or has a configured legend), so a reading can
// still be named. `_stacClasses` is undefined until asked for, null while
// waiting or when there are none; a collection that couldn't be read leaves it
// undefined, so a later hover asks again.
function readStacClasses(layerObj) {
    if (layerObj == null || layerObj._stacClasses !== undefined) return
    if (typeof layerObj.url !== 'string') return
    if (!layerObj.url.toLowerCase().startsWith('stac-collection:')) return
    if (!stacClassesAllowed(layerObj)) return
    layerObj._stacClasses = null
    loadStacClasses(layerObj).then((classes) => {
        layerObj._stacClasses =
            classes == null && stacClassesUnread(layerObj) ? undefined : classes
    })
}

// What a class id read off a layer is called: by its legend, else by its STAC
// collection's classes. A `computed` reading is an expression's result, not a
// pixel value, so the collection's classes say nothing about it; only a legend
// configured for the layer (which describes what the expression draws) can.
function nameReading(layerObj, raw, computed) {
    if (computed === true && !hasConfiguredLegend(layerObj)) return null
    const named = resolveLegendLabel(layerObj?._legend, raw)
    if (named != null) return named
    if (computed === true) return null
    const label = classLabel(layerObj?._stacClasses, raw)
    return label == null || label === String(raw).trim()
        ? null
        : { label: label, color: null }
}

//Add the tool markup if you want to do it this way
var markup = [].join('\n')

var IdentifierTool = {
    height: -1,
    tileImageWidth: null,
    activeTiles: null,
    currentTiles: null,
    pxXYs: null,
    activeLayerNames: null,
    activeLayerURLs: null,
    zoomLevels: null,
    images: null,
    imageData: null,
    MMWebGISInterface: null,
    mousemoveTimeout: null,
    mousemoveTimeoutMap: null,
    mousemoveTimeoutGlobe: null,
    targetId: null,
    made: false,

    vars: {},
    initialize: function () {
        //Get tool variables

    },
    make: function (targetId) {
        this.targetId = targetId
        this.MMWebGISInterface = new interfaceWithMMWebGIS()
        this.activeLayerNames = []

        L_.subscribeOnLayerToggle('IdentifierTool', () => {
            this.MMWebGISInterface = new interfaceWithMMWebGIS()
        })

        this.made = true

        L_.subscribeOnLayerToggle('IdentifierTool', () => {
            this.MMWebGISInterface = new interfaceWithMMWebGIS()
            // A layer turned on or off changes what the open panel lists.
            IdentifierTool.timeSeries?.refresh()
        })

        this.made = true

        //Get tool variables
        this.varsRaw = L_.getToolVars('identifier', true) || {}
        this.vars = {
            data: {},
        }
        Object.keys(this.varsRaw).forEach((layerName) => {
            if (layerName != 'layers' && layerName != '__layers')
                this.vars.data[L_.asLayerUUID(layerName)] = {
                    data: [this.varsRaw[layerName]],
                }
        })

        if (this.varsRaw.layers) {
            this.varsRaw.layers.forEach((layer) => {
                this.vars.data[L_.asLayerUUID(layer.name)] = { data: [layer] }
            })
        }
        if (this.varsRaw.__layers) {
            Object.keys(this.varsRaw.__layers).forEach((layerName) => {
                const layer = this.varsRaw.__layers[layerName]
                if (layer.data) {
                    this.vars.data[layerName] = layer
                }
            })
        }

        //Probably always 256
        this.tileImageWidth = 256
        //x y and zoom of mousedover tile
        this.activeTiles = []
        this.currentTiles = []
        this.pxXYs = []

        //All relatable through indices
        this.activeLayerNames = []
        this.activeLayerURLs = []
        //Okay. No more using active tile z. Why? Because if you're passed the native
        // max zoom you get nothing. So save the native max zooms.
        this.zoomLevels = []
        this.images = []
        this.imageData = []

        // The hover pass rewrites vars.data for STAC/COG layers, so keep the
        // configured entries for the time series (scale factor, unit, url).
        this.configuredData = {}
        Object.keys(this.vars.data).forEach((uuid) => {
            const d = this.vars.data[uuid]?.data?.[0]
            if (d) this.configuredData[uuid] = { ...d }
        })
        this.makeTimeSeries()
    },
    // Click-for-time-series (#1159); see IdentifierTimeSeriesPanel.js
    makeTimeSeries: function () {
        IdentifierTool.timeSeries?.destroy()
        IdentifierTool.timeSeries = createTimeSeriesController({
            getLayers: () => L_.layers,
            getIdentifierConfig: (uuid) =>
                IdentifierTool.configuredData?.[uuid],
            fetchSeries: (args) =>
                fetchLayerTimeSeries({
                    ...args,
                    fetchFn: (url, init) => window.fetch(url, init),
                    location: window.location,
                    stacOptions: window.mmgisglobal?.options?.stac || {},
                }),
            marker: timeSeriesMarker,
            view: createPanelView({
                document: document,
                getParent: () =>
                    document.getElementById('splitscreens') || document.body,
                createChart: (el, option) =>
                    createTimeSeriesChart(el, option, { echarts }),
                // MMGIS's map takes no keyboard focus (keyboard: false), so
                // a keyboard close returns focus to the centre button.
                getReturnFocus: () =>
                    document.getElementById(TIME_SERIES_CENTRE_BUTTON),
            }),
        })
        document.addEventListener(
            'layersToolCogChanged',
            IdentifierTool.onTimeSeriesCogChanged
        )
        // A layer's time window set directly.
        L_.subscribeOnLayerQueryChange('IdentifierTimeSeries', (uuid) => {
            if (uuid == null || L_.layers.on?.[uuid] === true)
                IdentifierTool.timeSeries?.queryChanged()
        })
        // The time window moved: chart the new range at the same point.
        L_.subscribeTimeChange('IdentifierTimeSeries', () => {
            clearTimeout(IdentifierTool.timeSeriesTimeout)
            IdentifierTool.timeSeriesTimeout = setTimeout(
                () => IdentifierTool.timeSeries?.refresh(),
                500
            )
        })
    },
    onTimeSeriesCogChanged: function (event) {
        IdentifierTool.timeSeries?.bandParamsChanged(event.detail?.layerName)
    },
    // Hover only says a click is available; it never queries history.
    hasTimeSeriesLayer: function () {
        for (const uuid in L_.layers.on) {
            if (
                L_.layers.on[uuid] === true &&
                classifyLayer(L_.layers.data[uuid])?.eligible === true
            )
                return true
        }
        return false
    },
    clickMap: function (e) {
        if (!e?.latlng || !IdentifierTool.timeSeries) return
        // A click another tool or a clicked feature is using isn't ours.
        if (
            !shouldChartMapClick(e, {
                activeTool: ToolController_.activeTool,
                map: Map_.map,
            })
        )
            return
        // Leaflet's latlng runs past ±180 on a wrapped map. The queries use
        // -180..180; the marker stays in the world copy that was clicked.
        const p = mapClickPoint(e.latlng)
        if (!p) return
        IdentifierTool.timeSeries.selectPoint(p.lng, p.lat, {
            mapLng: p.mapLng,
        })
    },
    // Keyboard selection. The map itself can't take focus (MMGIS creates it
    // with keyboard: false), so a button - reachable with Tab, shown when
    // focused - charts the point at the centre of the map view, under the
    // same guard as a click.
    chartMapCentre: function (e) {
        const status = document.getElementById(
            `${TIME_SERIES_CENTRE_BUTTON}_status`
        )
        const say = (text) => {
            if (status) status.textContent = text
        }
        if (!IdentifierTool.timeSeries || !Map_.map) return
        const map = Map_.map
        if (
            toolClaimingClicks(ToolController_.activeTool, (t, fn) =>
                map.listens(t, fn)
            ) != null
        ) {
            say('Another tool is using map clicks; close it to chart here.')
            return
        }
        const c = map.getCenter()
        const selected = IdentifierTool.timeSeries.selectPoint(
            normalizeLng(c.lng),
            c.lat,
            // detail 0: Enter/Space, not a pointer - move focus to the panel
            { mapLng: c.lng, fromKeyboard: !e || e.detail === 0 }
        )
        say(selected ? '' : 'No time-enabled layer is on to chart.')
    },
    // Pointer events, not mouse events: Cesium prevents the default of
    // pointerdown, so its canvas never gets mousedown/mouseup.
    pointerDownGlobe: function (e) {
        // Cesium's viewer container also holds buttons and other controls.
        // Only an actual canvas press can begin a chart selection.
        const globe = Globe_.litho
        if (
            globe?.rendererType === 'cesium' &&
            e.target !== globe.renderer?.scene?.canvas
        ) {
            IdentifierTool.globePointerDown = null
            return
        }
        IdentifierTool.globePointerDown =
            e.isPrimary !== false && e.button === 0
                ? { x: e.clientX, y: e.clientY }
                : null
    },
    // A globe "click" is a pointerup that didn't drag the globe.
    clickGlobe: function (e) {
        const down = IdentifierTool.globePointerDown
        IdentifierTool.globePointerDown = null
        if (!down || e.button !== 0 || !IdentifierTool.timeSeries) return
        if (
            Math.abs(down.x - e.clientX) > 3 ||
            Math.abs(down.y - e.clientY) > 3
        )
            return
        // Cesium gets the surface point directly from this pointerup.
        // Cached hover coordinates do not update for stationary touch taps.
        const point = globeClickPosition(e, Globe_.litho)
        if (!point) return
        if (
            !shouldChartGlobeClick({
                activeTool: ToolController_.activeTool,
                map: Map_.map,
                pickedFeature: globeFeatureAt(e),
            })
        )
            return
        // On the map, mark it in the world copy the map is showing.
        const centerLng = Map_.map?.getCenter?.().lng
        IdentifierTool.timeSeries.selectPoint(point.lng, point.lat, {
            mapLng: nearestWorldLng(point.lng, centerLng),
        })
    },
    destroy: function () {
        clearTimeout(IdentifierTool.timeSeriesTimeout)
        document.removeEventListener(
            'layersToolCogChanged',
            IdentifierTool.onTimeSeriesCogChanged
        )
        L_.unsubscribeTimeChange('IdentifierTimeSeries')
        L_.unsubscribeOnLayerQueryChange('IdentifierTimeSeries')
        IdentifierTool.timeSeries?.destroy()
        IdentifierTool.timeSeries = null
        this.MMWebGISInterface.separateFromMMWebGIS()
        this.targetId = null
        L_.unsubscribeOnLayerToggle('IdentifierTool')
        delete L_._toolCopyables.IdentifierTool
        // Turning the Identifier off shouldn't leave the legend lit up.
        IdentifierTool.resetLegendMatches()
        this.highlightInLegend()
        this.made = false
    },
    fillURLParameters: function (url, layerUUID) {
        if (IdentifierTool.vars.data?.[layerUUID]?.data?.[0]) {
            const layerTimeFormat = utcFormat(
                IdentifierTool.vars.data[layerUUID].data[0].timeFormat
            )

            let filledURL = url
            filledURL = filledURL
                .replace(
                    /{starttime}/g,
                    layerTimeFormat(
                        Date.parse(L_.layers.data[layerUUID].time.start)
                    )
                )
                .replace(
                    /{endtime}/g,
                    layerTimeFormat(
                        Date.parse(L_.layers.data[layerUUID].time.end)
                    )
                )

            return filledURL
        } else return url
    },
    //From: https://github.com/mrdoob/three.js/issues/758 mrdoob
    getImageData: function (image) {
        if (image.width == 0) return
        var canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height

        var context = canvas.getContext('2d')
        context.drawImage(image, 0, 0)

        return context.getImageData(0, 0, image.width, image.height)
    },
    getPixel: function (imagedata, x, y) {
        var position = (x + imagedata.width * y) * 4,
            data = imagedata.data
        return {
            r: data[position],
            g: data[position + 1],
            b: data[position + 2],
            a: data[position + 3],
        }
    },
    // A reading belongs to where the cursor rested. Once it moves on, the
    // readout and the legend mark describe somewhere else, so they go until
    // the cursor rests again - and a refining read still in flight is dropped.
    clearStaleReading: function () {
        if (IdentifierTool._readingShown !== true) return
        IdentifierTool._readingShown = false
        clearTimeout(IdentifierTool.mousemoveTimeout)
        CursorInfo.hide(true)
        IdentifierTool.resetLegendMatches()
        IdentifierTool.highlightInLegend()
    },
    idPixelMap: function (e) {
        IdentifierTool.clearStaleReading()
        clearTimeout(IdentifierTool.mousemoveTimeoutMap)
        IdentifierTool.mousemoveTimeoutMap = setTimeout(function () {
            IdentifierTool.idPixel(e, [
                e.latlng.lng,
                e.latlng.lat,
                Map_.map.getZoom(),
            ])
        }, 400)
    },
    // Debounced like idPixelMap: without it every globe mousemove sent a point
    // query. The position is read when the timer fires, where the mouse rests.
    idPixelGlobe: function (e) {
        IdentifierTool.clearStaleReading()
        clearTimeout(IdentifierTool.mousemoveTimeoutGlobe)
        IdentifierTool.mousemoveTimeoutGlobe = setTimeout(function () {
            const mouse = Globe_.litho.mouse
            // Over sky the last surface position is stale; clear instead.
            if (mouse?.onSurface === false) IdentifierTool.clearCursor()
            else if (mouse)
                IdentifierTool.idPixel(e, [
                    Globe_.litho.mouse.lng,
                    Globe_.litho.mouse.lat,
                    Globe_.litho.zoom,
                ])
        }, 400)
    },
    clearCursor: function (e) {
        clearTimeout(IdentifierTool.mousemoveTimeout)
        clearTimeout(IdentifierTool.mousemoveTimeoutMap)
        clearTimeout(IdentifierTool.mousemoveTimeoutGlobe)
        IdentifierTool._readingShown = false
        CursorInfo.hide()
        IdentifierTool.resetLegendMatches()
        IdentifierTool.highlightInLegend()
    },
    // Mirror what the cursor resolved onto the Legend tool. Optional call:
    // a mission may enable either tool without the other.
    highlightInLegend: function () {
        const numbers = IdentifierTool.legendMatches || {}
        const labels = IdentifierTool.legendLabelMatches || {}
        const layerUUIDs = new Set(
            Object.keys(numbers).concat(Object.keys(labels))
        )
        const matches = []
        layerUUIDs.forEach((layerUUID) => {
            // The number first, then the colour-matched label.
            const candidates = []
            if (numbers[layerUUID] != null) candidates.push(numbers[layerUUID])
            if (labels[layerUUID] != null) candidates.push(labels[layerUUID])
            if (candidates.length > 0)
                matches.push({ layerUUID: layerUUID, value: candidates })
        })
        ToolController_.getTool('LegendTool').highlightEntries?.(matches)
    },
    // Bumping the generation makes any read still in flight drop itself.
    resetLegendMatches: function () {
        IdentifierTool.legendMatches = {}
        IdentifierTool.legendLabelMatches = {}
        IdentifierTool.hoverGeneration =
            (IdentifierTool.hoverGeneration || 0) + 1
    },
    //lnglatzoom is [lng,lat,zoom]
    //if trueValue is true, query the data layer for the value, else us the legend if possible
    idPixel: function (e, lnglatzoom, trueValue, selfish) {
        trueValue = trueValue || false
        // A COG/STAC layer flips trueValue on below, so the flag cannot say
        // whether this call starts a hover or refines one.
        const startsNewHover = trueValue === false
        clearTimeout(IdentifierTool.mousemoveTimeout)

        //Find out the urls of the active tile layers
        IdentifierTool.activeLayerNames = []
        IdentifierTool.activeLayerURLs = []
        IdentifierTool.zoomLevels = []
        IdentifierTool.tileFormats = []
        //IdentifierTool.imageData = []

        for (let n in L_.layers.on) {
            if (L_.layers.on[n] == true) {
                //We only want the tile and image layers
                if (
                    L_.layers.data[n].type == 'tile' ||
                    L_.layers.data[n].type == 'image'
                ) {
                    let url =
                        L_.layers.data[n].url.indexOf('stac-collection:') ===
                            0 || L_.layers.data[n].url.indexOf('COG:') === 0
                            ? L_.layers.data[n].url
                            : L_.getUrl(
                                  L_.layers.data[n].type,
                                  L_.layers.data[n].url,
                                  L_.layers.data[n]
                              )
                    IdentifierTool.activeLayerURLs.push(url)
                    IdentifierTool.activeLayerNames.push(n)
                    IdentifierTool.zoomLevels.push(
                        L_.layers.data[n].maxNativeZoom
                    )
                    IdentifierTool.tileFormats.push(
                        L_.layers.data[n].tileformat || 'tms'
                    )
                }
            }
        }

        //get the xyz and images of those layers
        for (var i = 0; i < IdentifierTool.activeLayerURLs.length; i++) {
            if (
                IdentifierTool.activeLayerURLs[i].indexOf(
                    'stac-collection:'
                ) === 0 ||
                IdentifierTool.activeLayerURLs[i].indexOf('COG:') === 0 ||
                L_.layers.data[IdentifierTool.activeLayerNames[i]].type ===
                    'image'
            ) {
                IdentifierTool.imageData[i] = false
                trueValue = true
            } else {
                var activeZ =
                    IdentifierTool.activeTiles[i] &&
                    IdentifierTool.activeTiles[i].z
                        ? IdentifierTool.activeTiles[i].z
                        : IdentifierTool.zoomLevels[i]
                var az = Math.min(activeZ, IdentifierTool.zoomLevels[i])
                var ax = F_.lon2tileUnfloored(lnglatzoom[0], az)
                var ay = F_.lat2tileUnfloored(lnglatzoom[1], az)
                var tz = az
                var tx = Math.floor(ax)
                var ty = Math.floor(ay)
                //Invert y
                if (IdentifierTool.tileFormats[i] == 'tms')
                    ty = Math.pow(2, tz) - 1 - ty

                IdentifierTool.currentTiles[i] = { x: tx, y: ty, z: tz }
                //Default activeTiles if none;
                if (!IdentifierTool.activeTiles[i])
                    IdentifierTool.activeTiles[i] = { x: 0, y: 0, z: -1 }

                //pixel on canvas. decimal part * imageWidth
                var px = Math.round(
                    (ax % 1) * (IdentifierTool.tileImageWidth - 1)
                )
                var py = Math.round(
                    (ay % 1) * (IdentifierTool.tileImageWidth - 1)
                )

                IdentifierTool.pxXYs[i] = { x: px, y: py }

                //Tile mouse is over has changed so update the image on our canvas
                if (
                    IdentifierTool.currentTiles[i].x !=
                        IdentifierTool.activeTiles[i].x ||
                    IdentifierTool.currentTiles[i].y !=
                        IdentifierTool.activeTiles[i].y ||
                    IdentifierTool.currentTiles[i].z !=
                        IdentifierTool.activeTiles[i].z
                ) {
                    //Update active tile
                    IdentifierTool.activeTiles[i].x =
                        IdentifierTool.currentTiles[i].x
                    IdentifierTool.activeTiles[i].y =
                        IdentifierTool.currentTiles[i].y
                    IdentifierTool.activeTiles[i].z =
                        IdentifierTool.currentTiles[i].z

                    IdentifierTool.images[i] = new Image()
                    IdentifierTool.images[i].onload = (function (i) {
                        return function () {
                            IdentifierTool.imageData[i] =
                                IdentifierTool.getImageData(
                                    IdentifierTool.images[i]
                                )
                        }
                    })(i)
                    IdentifierTool.images[i].onerror = (function (i) {
                        return function () {
                            IdentifierTool.imageData[i] = false
                        }
                    })(i)
                    IdentifierTool.images[i].setAttribute('crossOrigin', '')

                    IdentifierTool.images[i].src = (
                        IdentifierTool.activeLayerURLs[i] + ''
                    )
                        .replaceAll('{z}', tz)
                        .replaceAll('{x}', tx)
                        .replaceAll('{y}', ty)
                }
            }
        }

        //Output the data somehow
        var value
        var liEls = []
        var colorString
        let copyableValues = {}
        // What the legend calls each copied value, where it names one.
        let copyableNames = {}
        // Only a new hover starts a new set; the true-value pass refines it.
        if (startsNewHover) IdentifierTool.resetLegendMatches()
        const hoverGeneration = IdentifierTool.hoverGeneration
        // The legend is republished once no read is outstanding.
        let pendingValueReads = 0
        for (var i = 0; i < IdentifierTool.imageData.length; i++) {
            colorString = 'transparent'
            value = ''
            liEls.push('')

            var pxRGBA = { r: 0, g: 0, b: 0, a: 255 }
            if (IdentifierTool.imageData[i]) {
                pxRGBA = IdentifierTool.getPixel(
                    IdentifierTool.imageData[i],
                    IdentifierTool.pxXYs[i].x,
                    IdentifierTool.pxXYs[i].y
                )
            }

            //Oh IdentifierTool is the same as X != undefined
            if (
                IdentifierTool.activeLayerURLs[i] != null &&
                (IdentifierTool.activeLayerURLs[i].startsWith(
                    'stac-collection:'
                ) ||
                    IdentifierTool.activeLayerURLs[i].startsWith('COG:') ||
                    L_.layers.data[IdentifierTool.activeLayerNames[i]].type ===
                        'image')
            ) {
                // A class layer's ids are named from its legend, which is
                // otherwise only read once the Legend tool draws it. Ask for
                // it here so a reading is named with the Legend closed too.
                const hovered =
                    L_.layers.data[IdentifierTool.activeLayerNames[i]]
                // A color table's legend can be built before the collection
                // is read (the Layers tool builds it), so the classes are
                // asked for as long as they haven't been.
                if (wantsStacClassLegend(hovered)) {
                    if (
                        hovered._legend === undefined ||
                        hovered._stacClasses === undefined
                    )
                        deriveLegend(hovered)
                } else readStacClasses(hovered)

                IdentifierTool.vars.data[IdentifierTool.activeLayerNames[i]] =
                    IdentifierTool.vars.data[
                        IdentifierTool.activeLayerNames[i]
                    ] || {}
                IdentifierTool.vars.data[
                    IdentifierTool.activeLayerNames[i]
                ].data = [
                    {
                        url: IdentifierTool.activeLayerURLs[i],
                        bands: 1,
                        units:
                            L_.layers.data[IdentifierTool.activeLayerNames[i]]
                                .cogUnits || '',
                        sigfigs: 2,
                        scalefactor: 1,
                    },
                ]
            }
            if (
                IdentifierTool.vars.data[IdentifierTool.activeLayerNames[i]]
                    ?.data
            ) {
                const data =
                    IdentifierTool.vars.data[IdentifierTool.activeLayerNames[i]]
                for (let j = 0; j < data.data.length; j++) {
                    const d = data.data[j]
                    if (pxRGBA) {
                        if (trueValue) {
                            pendingValueReads++
                            queryDataValue(
                                d.url,
                                lnglatzoom[0],
                                lnglatzoom[1],
                                d.bands,
                                IdentifierTool.activeLayerNames[i],
                                (function (
                                    pxRGBA,
                                    i,
                                    j,
                                    layerUUID,
                                    hoverGeneration
                                ) {
                                    return function (value) {
                                        // Drop a read that outlived its hover.
                                        if (
                                            hoverGeneration !==
                                            IdentifierTool.hoverGeneration
                                        )
                                            return

                                        pendingValueReads--

                                        // A failed read says nothing about the
                                        // pixel, so leave the readout as drawn.
                                        if (value == null) {
                                            if (pendingValueReads <= 0)
                                                IdentifierTool.highlightInLegend()
                                            return
                                        }

                                        const d2 =
                                            IdentifierTool.vars.data[layerUUID]
                                                .data[j]

                                        let htmlValues = ''
                                        // first empty it
                                        $(
                                            `#identifierToolIdPixelCursorInfo_${i}_${j}`
                                        ).html(
                                            [
                                                '<div style="width: 100%; height: 22px; display: flex; justify-content: space-between;">',
                                                '<div></div>',
                                                '<div style="width: calc(100% - 2px); margin: 4px 2px 4px 0px; background: var(--color-a1);">&nbsp;</div>',
                                                '</div>',
                                            ].join('')
                                        )
                                        let cnt = 0
                                        const rowNames = []
                                        // By index: `value` may carry a `bandNumbers`
                                        // property, which for...in would read as a row.
                                        for (let v = 0; v < value.length; v++) {
                                            // The unit of this row's band:
                                            // STAC rows carry their band index
                                            // (several items' rows share one
                                            // list); COG rows are in band order.
                                            const unit = unitForBand(
                                                d2.units,
                                                value[v][3] ?? cnt
                                            )
                                            // A null/NaN reading is "no data", never 0
                                            const raw = Array.isArray(value[v][1])
                                                ? value[v][1][0]
                                                : value[v][1]
                                            let valueParsed =
                                                raw == null || Number.isNaN(raw)
                                                    ? 'no data'
                                                    : parseValue(
                                                          value[v][1],
                                                          d2.sigfigs,
                                                          d2.scalefactor
                                                      ) +
                                                      '' +
                                                      unit

                                            // A class raster reads as an id;
                                            // the layer's legend says what
                                            // that id is called.
                                            const named =
                                                raw == null ||
                                                Number.isNaN(raw) ||
                                                !readsLegendBand(
                                                    value,
                                                    v,
                                                    L_.layers.data[layerUUID]
                                                )
                                                    ? null
                                                    : nameReading(
                                                          L_.layers.data[
                                                              layerUUID
                                                          ],
                                                          raw,
                                                          value.computed === true
                                                      )

                                            rowNames.push(
                                                named != null ? named.label : null
                                            )
                                            if (named != null) {
                                                // The source (item and band)
                                                // moves to the hover title.
                                                htmlValues +=
                                                    '<div title="' +
                                                    F_.escapeHtml(
                                                        String(value[v][0] ?? '')
                                                    ) +
                                                    '" style="display: flex; justify-content: space-between; align-items: center;"><div style="display: flex; align-items: center; margin-right: 15px; color: var(--color-a6); font-size: 14px;">' +
                                                    (named.color
                                                        ? '<div style="flex-shrink: 0; width: 10px; height: 10px; margin-right: 6px; background: ' +
                                                          F_.escapeHtml(
                                                              named.color
                                                          ) +
                                                          ';"></div>'
                                                        : '') +
                                                    F_.escapeHtml(named.label) +
                                                    '</div><div style="color: var(--color-a5); font-size: 12px;">' +
                                                    valueParsed +
                                                    '</div></div>'
                                            } else if (
                                                value.length > 1 ||
                                                value[v][2] != null
                                            ) {
                                                htmlValues +=
                                                    '<div style="display: flex; justify-content: space-between;"><div style="margin-right: 15px; color: var(--color-a5); font-size: 12px;">' +
                                                    F_.escapeHtml(
                                                        String(value[v][0] ?? '')
                                                    ) +
                                                    '</div><div style="color: var(--color-a6); font-size: 14px;">' +
                                                    valueParsed +
                                                    '</div></div>'
                                            } else {
                                                htmlValues +=
                                                    '<div style="display: flex; justify-content: space-between;"><div style="color: var(--color-a6); font-size: 16px;">' +
                                                    valueParsed +
                                                    '</div></div>'
                                            }
                                            cnt++
                                        }
                                        copyableValues[
                                            `${
                                                d.name ||
                                                L_.layers.data[layerUUID]
                                                    .display_name
                                            }`
                                        ] = value
                                        // Row for row with `identified`; a
                                        // layer with no named value is left out.
                                        const copiedAs =
                                            d.name ||
                                            L_.layers.data[layerUUID].display_name
                                        if (rowNames.some((name) => name != null))
                                            copyableNames[copiedAs] = rowNames
                                        else delete copyableNames[copiedAs]
                                        L_._toolCopyables.IdentifierTool = {
                                            title: 'Copy Last Identified Values',
                                            copyable: Object.assign(
                                                {
                                                    lng: lnglatzoom[0],
                                                    lat: lnglatzoom[1],
                                                    identified: copyableValues,
                                                },
                                                Object.keys(copyableNames)
                                                    .length > 0
                                                    ? { names: copyableNames }
                                                    : {}
                                            ),
                                        }
                                        $(
                                            `#identifierToolIdPixelCursorInfo_${i}_${j}`
                                        ).html(htmlValues)

                                        // The legend is lit by the first
                                        // value read from the band it
                                        // describes.
                                        const lit = value.findIndex(
                                            (row, r) =>
                                                row != null &&
                                                readsLegendBand(
                                                    value,
                                                    r,
                                                    L_.layers.data[layerUUID]
                                                )
                                        )
                                        if (cnt > 0 && lit >= 0) {
                                            // Nodata arrives as [null], which
                                            // coerces to 0 if left wrapped.
                                            const raw = Array.isArray(
                                                value[lit][1]
                                            )
                                                ? value[lit][1][0]
                                                : value[lit][1]
                                            if (raw != null) {
                                                const numeric = parseFloat(
                                                    parseValue(
                                                        raw,
                                                        d2.sigfigs,
                                                        d2.scalefactor
                                                    )
                                                )
                                                if (!isNaN(numeric)) {
                                                    IdentifierTool.legendMatches[
                                                        layerUUID
                                                    ] = numeric
                                                }
                                            }
                                        }
                                        if (pendingValueReads <= 0) {
                                            IdentifierTool.highlightInLegend()
                                        }

                                        $('#cursorInfo ul').css({
                                            width: '',
                                            height: '',
                                        })
                                    }
                                })(
                                    pxRGBA,
                                    i,
                                    j,
                                    IdentifierTool.activeLayerNames[i],
                                    hoverGeneration
                                )
                            )
                        } else {
                            if (
                                L_.layers.data[
                                    IdentifierTool.activeLayerNames[i]
                                ]?._legend
                            ) {
                                value = bestMatchInLegend(
                                    pxRGBA,
                                    L_.layers.data[
                                        IdentifierTool.activeLayerNames[i]
                                    ]._legend
                                )
                                if (value != null && value !== '') {
                                    IdentifierTool.legendLabelMatches[
                                        IdentifierTool.activeLayerNames[i]
                                    ] = value
                                }
                            }
                        }
                        colorString =
                            'rgba(' +
                            pxRGBA.r +
                            ',' +
                            pxRGBA.g +
                            ',' +
                            pxRGBA.b +
                            ',' +
                            pxRGBA.a / 255 +
                            ')'
                    }

                    // prettier-ignore
                    liEls.push(
                    [`<li style="padding: 4px 9px; border-top: ${liEls.length === 1 ? 'none' : '1px solid var(--color-a2)'};">`,
                        `<div style="display: flex;">`,
                            `<div style='width: 14px; height: 14px; margin-right: 8px; margin-top: 2px; background: ${colorString};'></div>`,
                            `<div style="letter-spacing: 0.5px; white-space: nowrap;">`,
                                d.name ||
                                    L_.layers.data[
                                        IdentifierTool.activeLayerNames[i]
                                    ].display_name,
                            `</div>`,
                        `</div>`,
                        `<div id='identifierToolIdPixelCursorInfo_${i}_${j}' style='padding-left: 20px;'>`,
                        
                            (trueValue || value == null || value == '') ? [
                                '<div style="width: 100%; height: 22px; display: flex; justify-content: space-between;">',
                                    '<div></div>',
                                    '<div style="width: calc(100% - 2px); margin: 4px 2px 4px 0px; background: var(--color-a1);">&nbsp;</div>',
                                '</div>'].join('') : value,
                                
                        `</div>`,
                    '</li>',
                    ].join('')
                )
                }
            }
        }

        IdentifierTool._readingShown = true
        // Clicking charts the history; hovering only points that out.
        if (IdentifierTool.hasTimeSeriesLayer())
            liEls.push(
                `<li class="identifierTimeSeriesHint">Click for time series</li>`
            )

        CursorInfo.update(
            `<ul style='list-style-type: none; padding: 0; margin: 0; width:${
                $('#cursorInfo').width() ? $('#cursorInfo').width() + 'px' : ''
            }; height:${
                $('#cursorInfo').height()
                    ? $('#cursorInfo').height() + 'px'
                    : ''
            };'>${liEls.join('')}</ul>`,
            null,
            false,
            null,
            null,
            null,
            true,
            null,
            true
        )

        if (pendingValueReads <= 0) IdentifierTool.highlightInLegend()

        if (!trueValue && !selfish) {
            IdentifierTool.mousemoveTimeout = setTimeout(function () {
                IdentifierTool.idPixel(e, lnglatzoom, true, true)
            }, 150)
        }
    },
}

//
function interfaceWithMMWebGIS() {
    this.separateFromMMWebGIS = function () {
        separateFromMMWebGIS()
    }

    //MMWebGIS should always have a div with id 'tools'
    if (IdentifierTool.targetId !== 'toolContentSeparated_Identifier') {
        const toolsContainer = $('#tools')
        //Clear it
        toolsContainer.empty()
        //Add a semantic container
        const tools = $('<div>')
            .attr('class', 'center aligned ui padded grid')
            .css('height', '100%')
        toolsContainer.append(tools)
        //Add the markup to tools or do it manually
        //tools.html( markup );
    }

    //Add event functions and whatnot
    var previousCursor = $('#map').css('cursor')
    $('#map').css('cursor', 'crosshair')

    Map_.map.on('mousemove', IdentifierTool.idPixelMap)
    Map_.map.on('mouseout', IdentifierTool.clearCursor)
    Map_.map.on('click', IdentifierTool.clickMap)
    addCentreButton()
    if (L_.hasGlobe) {
        Globe_.litho
            .getContainer()
            .addEventListener('mousemove', IdentifierTool.idPixelGlobe, false)
        Globe_.litho
            .getContainer()
            .addEventListener('mouseout', IdentifierTool.clearCursor, false)
        Globe_.litho
            .getContainer()
            .addEventListener(
                'pointerdown',
                IdentifierTool.pointerDownGlobe,
                false
            )
        Globe_.litho
            .getContainer()
            .addEventListener('pointerup', IdentifierTool.clickGlobe, false)
        //Globe_.shouldRaycastSprites = false

        Globe_.litho.getContainer().style.cursor = 'crosshair'
    }

    //Share everything. Don't take things that aren't yours.
    // Put things back where you found them.

    // Active styling is now handled reactively by SepToolButton in Toolbar.jsx

    function separateFromMMWebGIS() {
        // A hover timer still pending would query and redraw after close.
        clearTimeout(IdentifierTool.mousemoveTimeout)
        clearTimeout(IdentifierTool.mousemoveTimeoutMap)
        clearTimeout(IdentifierTool.mousemoveTimeoutGlobe)
        CursorInfo.hide()
        Map_.map.off('mousemove', IdentifierTool.idPixelMap)
        Map_.map.off('mouseout', IdentifierTool.clearCursor)
        Map_.map.off('click', IdentifierTool.clickMap)
        document.getElementById(TIME_SERIES_CENTRE_BUTTON)?.parentNode?.remove()
        //Globe_.shouldRaycastSprites = true
        if (L_.hasGlobe) {
            Globe_.litho.getContainer().style.cursor = 'default'
            Globe_.litho
                .getContainer()
                .removeEventListener('mousemove', IdentifierTool.idPixelGlobe)
            // Was removed as 'mousemove', leaving the mouseout listener behind.
            Globe_.litho
                .getContainer()
                .removeEventListener('mouseout', IdentifierTool.clearCursor)
            Globe_.litho
                .getContainer()
                .removeEventListener(
                    'pointerdown',
                    IdentifierTool.pointerDownGlobe
                )
            Globe_.litho
                .getContainer()
                .removeEventListener('pointerup', IdentifierTool.clickGlobe)
        }

        if (IdentifierTool.targetId === 'toolContentSeparated_Identifier') {
            $('#map').css('cursor', 'grab')
            const tools = $(
                IdentifierTool.targetId
                    ? `#${IdentifierTool.targetId}`
                    : '#toolPanel'
            )
            tools.css('background', 'transparent')
            //Clear it
            tools.empty()
            // Active styling is now handled reactively by SepToolButton in Toolbar.jsx
        } else {
            $('#map').css('cursor', previousCursor)
        }
    }
}

//Other functions

// A keyboard way in: a button that charts the map's centre. Placed after the
// map (so it follows it in tab order), visually hidden until focused.
const TIME_SERIES_CENTRE_BUTTON = 'identifierTimeSeriesCentreButton'
function addCentreButton() {
    // interfaceWithMMWebGIS runs again on every layer toggle: add it once.
    if (document.getElementById(TIME_SERIES_CENTRE_BUTTON)) return
    const host = document.getElementById('mapScreen')
    if (!host) return
    const wrap = document.createElement('div')
    wrap.className = 'identifierTimeSeriesCentre'
    wrap.innerHTML =
        `<button type="button" id="${TIME_SERIES_CENTRE_BUTTON}">Chart time series at map centre</button>` +
        `<span id="${TIME_SERIES_CENTRE_BUTTON}_status" class="identifierTimeSeriesPanel_live" role="status" aria-live="polite"></span>`
    const button = wrap.querySelector('button')
    button.addEventListener('click', (e) => IdentifierTool.chartMapCentre(e))
    // Shown only while focused, so the browser may not have scrolled it into
    // view: on a narrow screen the app can be scrolled sideways (by Tab
    // passing over-wide top-bar controls), leaving it half off-screen.
    button.addEventListener('focus', () =>
        button.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    )
    host.appendChild(wrap)
}

// The selected time-series point, on the map and (if there is one) the globe.
const TIME_SERIES_GLOBE_LAYER = '_identifierTimeSeriesPoint'
const timeSeriesMarker = {
    mapMarker: null,
    // lng: -180..180, for the globe; mapLng: the map's world copy to mark.
    place(lng, lat, mapLng = lng) {
        timeSeriesMarker.remove()
        timeSeriesMarker.mapMarker = new window.L.circleMarker([lat, mapLng], {
            fillColor: 'yellow',
            fillOpacity: 1,
            color: '#0f0f0f',
            weight: 2,
            interactive: false,
        })
            .setRadius(6)
            .addTo(Map_.map)
        // A standard GeoJSON point on a 'clamped' layer (as the Draw tool puts
        // shapes on the globe), so either engine sets it on the terrain.
        if (L_.hasGlobe)
            Globe_.litho.addLayer('clamped', {
                name: TIME_SERIES_GLOBE_LAYER,
                id: TIME_SERIES_GLOBE_LAYER,
                on: true,
                opacity: 1,
                order: 2,
                minZoom: 0,
                maxZoom: 30,
                style: {
                    default: {
                        fillColor: 'yellow',
                        fillOpacity: 1,
                        color: '#000',
                        weight: 2,
                        radius: 8,
                    },
                },
                geojson: {
                    type: 'FeatureCollection',
                    features: [
                        {
                            type: 'Feature',
                            properties: {},
                            geometry: {
                                type: 'Point',
                                coordinates: [lng, lat],
                            },
                        },
                    ],
                },
            })
    },
    remove() {
        Map_.rmNotNull(timeSeriesMarker.mapMarker)
        timeSeriesMarker.mapMarker = null
        if (L_.hasGlobe) Globe_.litho.removeLayer(TIME_SERIES_GLOBE_LAYER)
    },
}

// Whether the Cesium globe has a feature (entity) under a pointer event; its
// own click handler selects that feature. LithoSphere exposes no picker.
function globeFeatureAt(e) {
    const litho = Globe_.litho
    if (!litho || typeof litho._pickEntityAt !== 'function') return false
    const canvas = litho.renderer?.scene?.canvas
    if (!canvas) return false
    const rect = canvas.getBoundingClientRect()
    try {
        return (
            litho._pickEntityAt({
                x: e.clientX - rect.left,
                y: e.clientY - rect.top,
            }) != null
        )
    } catch (err) {
        return false
    }
}

function bestMatchInLegend(rgba, legendData) {
    var bestMatch = ''
    //Empty string if invisible value
    if (rgba.a == 0) return bestMatch

    var bestHeuristic = Infinity
    var l, h, r
    for (var i = 0; i < legendData.length; i++) {
        if (legendData[i].color.length > 0) {
            r = F_.rgb2hex(legendData[i].color)
            l = F_.hexToRGB(r[0] == '#' ? r : legendData[i].color)
            h =
                Math.abs(rgba.r - l.r) +
                Math.abs(rgba.g - l.g) +
                Math.abs(rgba.b - l.b)
            if (h < bestHeuristic) {
                bestHeuristic = h
                bestMatch = legendData[i].value
            }
        }
    }
    return bestMatch
}

/**
 * Parse STAC URL to extract base URL and collection name
 * Uses LayerUtils.parseExternalStacUrl for consistent parsing logic
 */
function parseStacUrl(url) {
    const afterColon = url.substring(url.indexOf(':') + 1)

    if (afterColon.includes('://')) {
        // External format - use LayerUtils function
        return parseExternalStacUrl(afterColon)
    } else {
        // Local format: this MMGIS's proxy, at the same proxy-aware base the
        // tiles and time-series charts use.
        const baseUrl = getAppBaseUrl()
        const collectionName = afterColon.split('?')[0].trim()

        return { baseUrl: `${baseUrl}/titilerpgstac`, collectionName }
    }
}

function queryDataValue(url, lng, lat, numBands, layerUUID, callback) {
    // Report exactly once on every route out; callers count outstanding reads.
    let didRespond = false
    const respond = (values) => {
        if (didRespond) return
        didRespond = true
        if (typeof callback === 'function') callback(values)
    }

    const processExpression = normalizeTitilerExpression

    numBands = numBands || 1
    var dataPath
    if (url != null && url.startsWith('stac-collection:')) {
        const parsed = parseStacUrl(url)
        if (!parsed) {
            console.error('Failed to parse STAC URL for Identifier query:', url)
            respond(null)
            return
        }

        const { baseUrl, collectionName } = parsed
        const layer = L_.layers.data[layerUUID]
        // The bands asked for, or null when an expression is (its results
        // are no band's values).
        let queriedBands = null

        // An expression's results are no band's values, unless it only
        // names a band.
        const expressionToUse =
            layer.currentCogExpression || layer.cogExpression
        if (!(expressionToUse && expressionToUse.trim() !== ''))
            queriedBands = layer.cogBandsQuery || []
        else {
            const band = expressionBand(expressionToUse)
            if (band != null) queriedBands = [band]
        }

        // Search the same items the map tiles mosaic, so the first item with
        // data here is the one drawn there (items_limit: TiTiler's default 100
        // unless configured). Same request contract as the time-series charts.
        const stac = window.mmgisglobal?.options?.stac || {}
        fetch(
            buildPointUrl(baseUrl, collectionName, lng, lat, layer, {
                datetime:
                    layer.time?.enabled == true
                        ? buildDatetimeParam(layer.time)
                        : null,
                stacOptions: stac,
            }),
            {
                method: 'GET',
                headers: {
                    accept: 'application/json',
                },
            }
        )
            .then((res) => {
                if (res.status === 200) {
                    return res.json()
                }
            })
            .then((json) => {
                // titiler-pgstac>=3: { assets: [{ name: 'collection/item', values, band_names }] }
                // Items arrive in the search order the map's mosaic uses
                // (newest first), and the mosaic draws each pixel from the
                // first item with data there. List the items with data here,
                // that one first and marked, so the value shown matches the
                // pixel and the ones under it can still be compared. Items
                // with no data (most of a swath collection, at any point) are
                // left out.
                if (json && Array.isArray(json.assets)) {
                    const hasData = (v) => v != null && !Number.isNaN(v)
                    const withData = json.assets.filter((a) =>
                        (a.values || []).some(hasData)
                    )
                    const values = []
                    values.bandNumbers = []
                    values.computed = queriedBands == null
                    withData
                        .slice(0, STAC_POINT_MAX_ITEMS)
                        .forEach((asset, i) => {
                            const itemName = (asset.name || '').split('/').pop()
                            const shown = i === 0 ? ' (shown)' : ''
                            asset.band_names.forEach((bandName, idx) => {
                                values.bandNumbers.push(
                                    queriedBandNumber(queriedBands, idx)
                                )
                                values.push([
                                    `${itemName}${shown} - ${bandName}`,
                                    [asset.values[idx]],
                                    [bandName],
                                    idx,
                                ])
                            })
                        })
                    if (!values.length) values.push(['', [null], null]) // shown as a lone "no data"
                    respond(values)
                } else respond(null)
            })
            .catch((error) => {
                respond(null)
                console.error('Error querying STAC point:', error)
                if (error.message && error.message.toLowerCase().includes('cors')) {
                    console.error(
                        'CORS error - the external STAC server must allow requests from this origin.',
                        '\nRequired CORS headers on external server:',
                        '\n  Access-Control-Allow-Origin: *',
                        '\n  Access-Control-Allow-Methods: GET, OPTIONS'
                    )
                }
            })
        return
    } else if (url != null && url.startsWith('COG:')) {
        // Time
        let timeParam = ''
        if (L_.layers.data[layerUUID].time?.enabled == true)
            timeParam = `&datetime=${L_.layers.data[layerUUID].time.start}/${L_.layers.data[layerUUID].time.end}`

        // Expression or Bands
        let expressionParam = ''
        let bandsParam = ''
        const layer = L_.layers.data[layerUUID]
        let cogQueriedBands = null

        // Check currentCogExpression first (runtime value), then fall back to cogExpression (configured value)
        const expressionToUse =
            layer.currentCogExpression || layer.cogExpression
        if (expressionToUse && expressionToUse.trim() !== '') {
            const processedExpression = processExpression(expressionToUse)
            expressionParam = `&expression=${encodeURIComponent(processedExpression)}`
            // An expression that only names a band reads that band's values.
            const band = expressionBand(expressionToUse)
            if (band != null) cogQueriedBands = [band]
        } else {
            // Fall back to bands if no expression
            let b = layer.cogBandsQuery || layer.cogBands
            cogQueriedBands = b || []
            if (b != null) {
                b.forEach((band) => {
                    if (band != null) bandsParam += `&bidx=${band}`
                })
            }
        }

        fetch(
            `${getAppBaseUrl()}/titiler/cog/point/${lng},${lat}?url=${L_.getUrl(
                'tile',
                url
            )}${timeParam}${expressionParam}${bandsParam}`,
            {
                method: 'GET',
                headers: {
                    accept: 'application/json',
                },
            }
        )
            .then((res) => {
                if (res.status === 200) {
                    return res.json()
                }
            })
            .then((json) => {
                if (json?.values) {
                    const values = []
                    values.bandNumbers = []
                    values.computed = cogQueriedBands == null
                    json.values.forEach((val, idx) => {
                        values.bandNumbers.push(
                            queriedBandNumber(cogQueriedBands, idx)
                        )
                        values.push([json.band_names[idx], [val]])
                    })
                    respond(values)
                } else respond(null)
            })
            .catch((err) => {
                respond(null)
            })
        return
    } else if (url.startsWith('/vsicurl/') || url.startsWith('Missions/')) {
        dataPath = url
    } else {
        dataPath = L_.missionPath + url
    }

    dataPath = IdentifierTool.fillURLParameters(dataPath, layerUUID)

    calls.api(
        'getbands',
        {
            type: 'band',
            x: lat,
            y: lng,
            xyorll: 'll',
            bands: '[[1,' + numBands + ']]',
            path: dataPath,
        },
        (data) => {
            //Convert python's Nones to nulls
            if (typeof data === 'string') {
                data = data.replace(/none/gi, 'null')
                if (data.length > 2) {
                    try {
                        respond(JSON.parse(data))
                    } catch (e) {
                        console.warn(
                            'IdentifierTool: Could not parse band values.',
                            e
                        )
                        respond(null)
                    }
                } else respond(null)
                return
            }
            if (typeof data === 'object' && data != null && data.length > 0) {
                respond(data)
                return
            }
            respond(null)
        },
        function () {
            respond(null)
            console.warn('IdentifierTool: Failed to query bands.')
        }
    )
}

export default IdentifierTool
