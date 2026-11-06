import $ from 'jquery'
import * as echarts from 'echarts'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import Help from '@basics/UserInterface_/components/Help/Help'
import tippy from 'tippy.js'

import {
    BAD_BAND_COLOR,
    MAX_POINTS,
    badBandRanges,
    cleanValue,
    doiForUrl,
    pickColor,
    plotPoints,
    queryLabel,
    toCsv,
    toTsv,
} from './spectralData'

import './SpectralTool.css'

const helpKey = 'SpectralTool'

// Tool markup
// prettier-ignore
var markup = [
    "<div id='spectralTool'>",
        "<div id='spectralToolTop'>",
            "<div id='spectralToolLegend'></div>",
            "<div id='spectralToolActions'>",
                "<div id='spectralToolStatus'></div>",
                "<div id='spectralToolClear' class='spectralToolButton'>Clear</div>",
                "<div id='spectralToolExport' class='spectralToolButton'>Export CSV</div>",
                "<div id='spectralToolCopy' class='spectralToolIcon' title='Copy Data to Clipboard'>",
                    "<i class='mdi mdi-clipboard-outline mdi-18px'></i>",
                "</div>",
                Help.getComponent(helpKey),
            "</div>",
        "</div>",
        "<div id='spectralToolChart'></div>",
        "<div id='spectralToolEmpty'>Click on a NetCDF layer to plot its spectral profile. Click more points to compare them.</div>",
    "</div>"
].join('\n');

const SpectralTool = {
    // Docked along the bottom like the Measure tool.
    height: 300,
    width: 'full',
    chartInstance: null,
    queries: [],
    nextId: 1,
    pending: 0,
    sourceUrl: '',
    MMGISInterface: null,
    _resizeHandler: null,
    // Resizes the chart to its container. The bottom panel can still be 0 px
    // tall when the tool reopens and renders, and the window does not resize
    // when the panel opens or is dragged, so the window listener alone leaves
    // the chart 0 px tall (blank) until something else resizes it.
    _resizeObserver: null,
    // One map marker per plotted point, in the point's plot colour.
    _markers: [],
    // Clicks whose query has not answered yet: { id, color, replaces, marker }.
    // Each has its number and colour reserved at click time, so its marker
    // shows them straight away and the plotted point keeps them. `replaces` is
    // the plotted point it will take the place of (and the colour of) when all
    // 12 colours are in use, or null.
    _pending: [],
    // Bumped when the tool closes or is cleared, so answers to queries sent
    // before then are dropped instead of plotting into (and marking the map
    // for) a closed or cleared tool.
    _session: 0,

    initialize: function () {
        if (L_.UserInterface_.isMobile === true) {
            this.height = 400
        }
    },

    make: function () {
        this.MMGISInterface = new interfaceWithMMGIS()
        this.renderAll()
    },

    destroy: function () {
        if (this._resizeHandler) {
            window.removeEventListener('resize', this._resizeHandler)
            this._resizeHandler = null
        }
        if (this._resizeObserver) {
            this._resizeObserver.disconnect()
            this._resizeObserver = null
        }
        if (this.chartInstance) {
            this.chartInstance.dispose()
            this.chartInstance = null
        }
        if (this.MMGISInterface) this.MMGISInterface.separateFromMMGIS()
        this.MMGISInterface = null
        this.clearMarkers()
        this.discardPending()
    },

    getUrlString: function () {
        return ''
    },

    use: function (layerConfig, lon, lat) {
        this.querySpectralData(layerConfig, lon, lat)
    },

    querySpectralData: function (layerConfig, lon, lat) {
        const { url, variable, group } = layerConfig

        if (!url || !variable) {
            console.error(
                'SpectralTool: Missing layer configuration (url or variable)'
            )
            this.setStatus('Missing layer configuration', true)
            return
        }

        const origin = window.location.origin
        const basePath = window.mmgisglobal.ROOT_PATH || ''

        // Resolve the NetCDF file path to an absolute URL for titiler-xarray
        let netcdfFileUrl = url
        if (netcdfFileUrl.startsWith('../../')) {
            netcdfFileUrl = `${origin}${basePath}/${netcdfFileUrl.substring(6)}`
        } else if (netcdfFileUrl.startsWith('/')) {
            netcdfFileUrl = `${origin}${basePath}${netcdfFileUrl}`
        }

        let apiUrl = `${origin}${basePath}/titilerxarray/netcdf/point?url=${encodeURIComponent(
            netcdfFileUrl
        )}&lon=${lon}&lat=${lat}&variable=${encodeURIComponent(variable)}`
        if (group) apiUrl += `&group=${encodeURIComponent(group)}`

        this.pending++
        this.sourceUrl = netcdfFileUrl
        this.setStatus(`Querying ${lat.toFixed(4)}, ${lon.toFixed(4)}...`)
        // Mark the click straight away, with the number and colour it will
        // be plotted with; the query can take seconds.
        const reserved = this.addPending(lat, lon)
        const session = this._session

        $.ajax({
            url: apiUrl,
            method: 'GET',
            success: (data) => {
                this.pending--
                this.removePending(reserved)
                if (session !== this._session) return
                this.addQuery(data, lat, lon, reserved)
            },
            error: (xhr, status, error) => {
                this.pending--
                this.removePending(reserved)
                if (session !== this._session) return
                console.error('SpectralTool: Error fetching spectral data', error)
                this.setStatus(
                    xhr.responseJSON?.detail || 'Error fetching spectral data',
                    true
                )
            },
        })
    },

    addQuery: function (data, lat, lon, reserved) {
        const { wavelengths, values, units, pixel, fwhm, good_wavelengths } = data
        if (!wavelengths || !values || wavelengths.length === 0) {
            this.setStatus('No spectral data at this location', true)
            return
        }

        // A full palette drops a point rather than refusing the click: the one
        // this click reserved the place of, so it frees the colour this point
        // was given, whichever order the answers come back in.
        if (reserved && reserved.replaces != null)
            this.queries = this.queries.filter((q) => q.id !== reserved.replaces)
        if (this.queries.length >= MAX_POINTS) this.queries.shift()

        this.queries.push({
            id: reserved ? reserved.id : this.nextId++,
            color: reserved ? reserved.color : pickColor(this.queries),
            lat,
            lon,
            pixel: pixel || { x: '?', y: '?' },
            pixelLat: data.pixel_location?.lat,
            pixelLon: data.pixel_location?.lon,
            wavelengths,
            values: values.map(cleanValue),
            fwhm,
            goodWavelengths: good_wavelengths,
            units: units || 'value',
        })
        this.setStatus('')
        this.renderAll()
    },

    removeQuery: function (id) {
        this.queries = this.queries.filter((q) => q.id !== id)
        this.renderAll()
    },

    clear: function () {
        this.queries = []
        // Numbering restarts at #1, so queries still running must not come
        // back as a second #1.
        this.discardPending()
        this.nextId = 1
        this.setStatus('')
        this.renderAll()
    },

    setStatus: function (text, isError) {
        $('#spectralToolStatus')
            .text(text)
            .toggleClass('spectralToolError', isError === true)
    },

    renderAll: function () {
        this.renderLegend()
        this.renderPlot()
        this.renderMarkers()
    },

    // A marker on the map for each plotted point, drawn like the Measure
    // tool's points: a circleMarker with a permanent tooltip for its number.
    // Rebuilt from `queries`, so adding, dropping the oldest, removing and
    // clearing all stay in step with the plot.
    renderMarkers: function () {
        this.clearMarkers()
        if (!Map_.map) return
        this._markers = this.queries.map((q) => {
            const lat = q.pixelLat != null ? q.pixelLat : q.lat
            const lon = q.pixelLon != null ? q.pixelLon : q.lon
            return new L.circleMarker([lat, lon], {
                color: '#0f0f0f',
                weight: 2,
                fillColor: q.color,
                fillOpacity: 1,
                interactive: false,
            })
                .setRadius(6)
                .bindTooltip(`#${q.id}`, {
                    permanent: true,
                    direction: 'right',
                    className: 'spectralToolMarkerLabel',
                    offset: [6, 0],
                })
                .addTo(Map_.map)
        })
    },

    clearMarkers: function () {
        this._markers.forEach((m) => Map_.rmNotNull(m))
        this._markers = []
    },

    // Shown at the click while its query runs: the point's number and colour,
    // dashed until the result arrives. Replaced by the point's own marker on
    // success; on an error it is removed and its number and colour are freed.
    addPending: function (lat, lon) {
        const plotted = this.queries
        // Points already promised to queries still running, as their places
        // to take when they answer.
        const claimed = new Set(
            this._pending.map((p) => p.replaces).filter((id) => id != null)
        )
        const staying = plotted.filter((q) => !claimed.has(q.id))
        // If every running query and this one are plotted, would there be more
        // than 12? Then this one takes the place of the oldest point nobody has
        // claimed yet, so two quick clicks replace two different points.
        let replaces = null
        if (staying.length + this._pending.length + 1 > MAX_POINTS && staying.length)
            replaces = staying[0].id
        const keep = staying.filter((q) => q.id !== replaces)
        const color = pickColor([...keep, ...this._pending])
        const reserved = { id: this.nextId++, color, replaces, marker: null }

        if (Map_.map)
            reserved.marker = new L.circleMarker([lat, lon], {
                color,
                weight: 2,
                dashArray: '3 3',
                fillColor: color,
                fillOpacity: 0.35,
                interactive: false,
            })
                .setRadius(6)
                .bindTooltip(`#${reserved.id}`, {
                    permanent: true,
                    direction: 'right',
                    className: 'spectralToolMarkerLabel',
                    offset: [6, 0],
                })
                .addTo(Map_.map)
        this._pending.push(reserved)
        return reserved
    },

    removePending: function (reserved) {
        if (reserved == null) return
        Map_.rmNotNull(reserved.marker)
        this._pending = this._pending.filter((p) => p !== reserved)
    },

    // Forget every query still running: its marker goes and its answer, when
    // it comes, is ignored.
    discardPending: function () {
        this._pending.forEach((p) => Map_.rmNotNull(p.marker))
        this._pending = []
        this._session++
    },

    renderLegend: function () {
        const legend = $('#spectralToolLegend').empty()
        this.queries.forEach((q) => {
            const item = $("<div class='spectralToolLegendItem'></div>")
            $("<span class='spectralToolSwatch'></span>")
                .css('background', q.color)
                .appendTo(item)
            $("<span class='spectralToolLegendLabel'></span>")
                .text(
                    `${queryLabel(q)} (${q.pixel.x}, ${q.pixel.y}) px`
                )
                .appendTo(item)
            $("<span class='spectralToolRemove' title='Remove'>&times;</span>")
                .on('click', () => this.removeQuery(q.id))
                .appendTo(item)
            legend.append(item)
        })
    },

    renderPlot: function () {
        const hasData = this.queries.length > 0
        $('#spectralToolEmpty').toggle(!hasData)
        $('#spectralToolChart').toggle(hasData)
        $('#spectralToolClear, #spectralToolExport, #spectralToolCopy').toggleClass(
            'spectralToolDisabled',
            !hasData
        )
        if (!hasData) {
            if (this.chartInstance) this.chartInstance.clear()
            return
        }

        const chartDom = document.getElementById('spectralToolChart')
        if (!chartDom) return

        if (!this.chartInstance) {
            this.chartInstance = echarts.init(chartDom, null, {
                renderer: 'canvas',
            })
            this._resizeHandler = () => {
                if (this.chartInstance) this.chartInstance.resize()
            }
            window.addEventListener('resize', this._resizeHandler)
            if (typeof ResizeObserver === 'function') {
                this._resizeObserver = new ResizeObserver(this._resizeHandler)
                this._resizeObserver.observe(chartDom)
            }
        }
        // The panel may have just been shown or resized by the splitter.
        this.chartInstance.resize()

        // ECharts renders to canvas and cannot read CSS variables, so resolve
        // theme colours to concrete strings (with readable fallbacks).
        const cssVar = (name, fallback) =>
            getComputedStyle(chartDom).getPropertyValue(name).trim() || fallback
        const textColor = cssVar('--color-f', '#e8e8e8')
        const axisColor = cssVar('--color-e', '#8a8a8a')
        const gridColor = cssVar('--color-d', '#4a4a4a')

        const units = this.queries[0].units
        const byName = new Map(this.queries.map((q) => [String(q.id), q]))
        // Bands the product flags as bad, shaded behind the lines. Drawn as part
        // of the first series (a markArea belongs to a series); silent, so it
        // never takes the tooltip or the drag-to-pan away from the lines.
        const badBands = badBandRanges(this.queries)

        const option = {
            animation: false,
            tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'line' },
                backgroundColor: 'rgba(30, 36, 42, 0.95)',
                borderColor: '#333',
                textStyle: { color: '#fff', fontSize: 12 },
                formatter: (params) => {
                    if (!params.length) return ''
                    const wl = params[0].value[0]
                    // The 0-based band index, a series' data is one entry per band, in band order.
                    const band = params[0].dataIndex
                    // A bad band is not plotted, but its reading is still shown.
                    const bad = params.some((p) => p.value[3] === true)
                    let html = `<div style="margin-bottom:4px">${Number(
                        wl
                    ).toFixed(1)} nm · band ${band}${bad ? ' · bad band' : ''}</div>`
                    params.forEach((p) => {
                        const q = byName.get(p.seriesName)
                        const v = p.value[2]
                        html +=
                            `<div style="display:flex;justify-content:space-between;gap:16px">` +
                            `<span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${q.color};margin-right:6px"></span>#${q.id}</span>` +
                            `<span>${v == null ? '-' : Number(v).toFixed(4)}</span></div>`
                    })
                    return html
                },
            },
            toolbox: {
                right: 12,
                top: 0,
                feature: {
                    dataZoom: { yAxisIndex: 'none' },
                    restore: {},
                    saveAsImage: { name: 'spectral_profile' },
                },
                iconStyle: { borderColor: axisColor },
            },
            dataZoom: [
                {
                    type: 'inside',
                    zoomOnMouseWheel: true,
                    moveOnMouseMove: true,
                },
            ],
            grid: { left: 56, right: 24, top: 28, bottom: 36 },
            xAxis: {
                type: 'value',
                name: 'Wavelength (nm)',
                nameLocation: 'middle',
                nameGap: 22,
                min: 'dataMin',
                max: 'dataMax',
                nameTextStyle: { fontSize: 12, color: textColor },
                // The ends are the exact first and last band (e.g. 2492.7370...
                // nm); whole nanometres are enough for a label.
                axisLabel: {
                    color: textColor,
                    formatter: (value) => String(Math.round(value)),
                },
                axisLine: { lineStyle: { color: axisColor } },
                splitLine: { show: false },
            },
            yAxis: {
                type: 'value',
                name: units,
                nameLocation: 'middle',
                nameGap: 40,
                scale: true,
                nameTextStyle: { fontSize: 12, color: textColor },
                axisLabel: {
                    color: textColor,
                    formatter: (value) => Number(value).toFixed(2),
                },
                axisLine: { lineStyle: { color: axisColor } },
                splitLine: { lineStyle: { color: gridColor, opacity: 0.4 } },
            },
            series: this.queries.map((q, seriesIndex) => ({
                name: String(q.id),
                type: 'line',
                smooth: false,
                symbol: 'none',
                // null plotted values leave gaps (bad bands, no-data pixels)
                connectNulls: false,
                lineStyle: { width: 2, color: q.color },
                itemStyle: { color: q.color },
                emphasis: { focus: 'series' },
                data: plotPoints(q),
                markArea:
                    seriesIndex === 0 && badBands.length
                        ? {
                              silent: true,
                              itemStyle: { color: BAD_BAND_COLOR },
                              data: badBands.map(([from, to]) => [
                                  { xAxis: from },
                                  { xAxis: to },
                              ]),
                          }
                        : undefined,
            })),
        }

        this.chartInstance.setOption(option, true)
    },

    copyToClipboard: function () {
        if (this.queries.length === 0) return
        navigator.clipboard
            .writeText(toTsv(this.queries, { doi: doiForUrl(this.sourceUrl) }))
            .then(() => {
                $('#spectralToolCopy i')
                    .removeClass('mdi-clipboard-outline')
                    .addClass('mdi-check')
                setTimeout(() => {
                    $('#spectralToolCopy i')
                        .removeClass('mdi-check')
                        .addClass('mdi-clipboard-outline')
                }, 1000)
            })
            .catch((err) => {
                console.error('SpectralTool: Failed to copy', err)
            })
    },

    downloadAsCSV: function () {
        if (this.queries.length === 0) return
        const csv = toCsv(this.queries, { doi: doiForUrl(this.sourceUrl) })
        const blob = new Blob([csv], { type: 'text/csv' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${this.exportBaseName()}_spectra.csv`
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
    },

    // The source file's name without its extension, e.g.
    // EMIT_L3_RFL_002_20230115T175342, so exports sit next to their data.
    exportBaseName: function () {
        const file = String(this.sourceUrl || '')
            .split(/[?#]/)[0]
            .split('/')
            .pop()
            .replace(/\.[^.]+$/, '')
        return file || 'spectral_profiles'
    },
}

function interfaceWithMMGIS() {
    this.separateFromMMGIS = function () {
        separateFromMMGIS()
    }

    // Horizontal tools live in the bottom bar's #tools; the bar supplies the
    // close button and splitter.
    const toolsContainer = $('#tools')
    toolsContainer.css('background', 'var(--color-a)')
    toolsContainer.empty()
    toolsContainer.append($('<div>').css('height', '100%').html(markup))

    Help.finalize(helpKey)

    $('#spectralToolClear').on('click', () => SpectralTool.clear())
    $('#spectralToolExport').on('click', () => SpectralTool.downloadAsCSV())
    $('#spectralToolCopy').on('click', () => SpectralTool.copyToClipboard())

    tippy('#spectralToolCopy', {
        content: 'Copy spectral data to clipboard',
        placement: 'top',
        theme: 'blue',
    })

    function separateFromMMGIS() {
        $('#spectralToolClear').off('click')
        $('#spectralToolExport').off('click')
        $('#spectralToolCopy').off('click')
    }
}

export default SpectralTool
