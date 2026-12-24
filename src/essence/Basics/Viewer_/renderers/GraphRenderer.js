import $ from 'jquery'
import * as echarts from 'echarts'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'
import TimeControl from '../../TimeControl_/TimeControl'
import {
    acquireGraphData,
    getFeatureId,
    getProp,
} from '../graph/GraphDataAdapters'
import defaultGraphRegistry from '../graph/GraphRegistry'

const TIME_SUBSCRIPTION_ID = 'viewer_graph_renderer'
const COMPARABLE_CHART_TYPES = new Set([
    'line',
    'scatter',
    'histogram',
    'boxplot',
    'radar',
    'parallel',
])

function getLeafletLayerFeatures(layerName) {
    const group = layerName ? L_.layers?.layer?.[layerName] : null
    if (!group || typeof group.eachLayer !== 'function') return []
    const features = []
    group.eachLayer((sub) => {
        if (sub?.feature) {
            features.push(sub.feature)
        }
    })
    return features
}

function getMapBoundsObject(map_) {
    const b = map_?.map?.getBounds?.()
    if (!b) return null
    return {
        south: b.getSouth(),
        west: b.getWest(),
        north: b.getNorth(),
        east: b.getEast(),
    }
}

function getCurrentTimeState() {
    if (!TimeControl?.enabled) return null
    return {
        startTime: TimeControl.startTime,
        endTime: TimeControl.endTime,
        currentTime: TimeControl.currentTime,
    }
}

function resolveMissionUrl(url) {
    if (!url || typeof url !== 'string') return url
    if (F_.isUrlAbsolute(url) || url.startsWith('/')) return url
    return (L_.missionPath || '') + url
}

export function createGraphRenderer(registry = defaultGraphRegistry) {
    let container = null
    let chartEl = null
    let compareBarEl = null
    let statusEl = null
    let chart = null
    let hostApi = null

    let currentItem = null
    let currentCtx = null
    let currentData = null
    let activeFeature = null
    let hoverHighlightActive = false
    let comparisonGroups = []
    let requestToken = 0
    let moveEndHandler = null
    const treeCache = new Map()

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'viewerGraph')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
                background: 'var(--color-a)',
            })
        viewerEl.append(container)

        chartEl = $('<div>')
            .attr('id', 'viewerGraphCanvas')
            .css({
                position: 'absolute',
                top: '42px',
                left: '0',
                right: '0',
                bottom: '0',
            })
        container.append(chartEl)

        compareBarEl = $('<div>')
            .attr('id', 'viewerGraphCompareBar')
            .css({
                position: 'absolute',
                top: '44px',
                right: '10px',
                'z-index': 15,
                display: 'none',
                gap: '4px',
                'align-items': 'center',
            })
        container.append(compareBarEl)

        statusEl = $('<div>')
            .attr('id', 'viewerGraphStatus')
            .css({
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                color: 'var(--color-a6)',
                'font-size': '13px',
                'text-align': 'center',
                display: 'none',
                'pointer-events': 'none',
                'max-width': '80%',
            })
        container.append(statusEl)
    }

    function setStatus(msg) {
        if (!statusEl) return
        if (msg) {
            statusEl.text(msg).css('display', 'block')
        } else {
            statusEl.css('display', 'none').text('')
        }
    }

    function ensureChart() {
        if (chart || !chartEl?.[0]) return chart
        chart = echarts.init(chartEl[0])

        chart.on('mouseover', (params) => {
            handleChartPointer(params, false)
        })
        chart.on('mouseout', () => {
            restoreMapHighlight()
        })
        chart.on('globalout', () => {
            restoreMapHighlight()
        })
        chart.on('click', (params) => {
            handleChartPointer(params, true)
        })

        return chart
    }

    function restoreMapHighlight() {
        if (!hoverHighlightActive) return
        hoverHighlightActive = false
        const layerName =
            currentItem?.layerName || currentCtx?.layer?.options?.layerName
        if (!layerName) return
        L_.resetLayerFills(layerName)
        if (
            L_.activeFeature?.layer &&
            (!L_.activeFeature.layerName ||
                L_.activeFeature.layerName === layerName)
        ) {
            L_.highlight(L_.activeFeature.layer)
        }
    }

    function handleChartPointer(params, isClick) {
        if (!currentItem) return
        const config = currentItem.config || {}
        const layerName = currentItem.layerName || currentCtx?.layer?.options?.layerName
        if (!layerName) return
        const group = L_.layers?.layer?.[layerName]
        if (!group || typeof group.eachLayer !== 'function') return

        const chartType = config.chartType || 'line'
        const matchedIds = registry.resolveMatchIds(
            chartType,
            params,
            currentData,
            config
        )

        if (!matchedIds || matchedIds.size === 0) return

        const idField = config.nodeIdField || config.idField || null
        const matchedLayers = []
        group.eachLayer((sub) => {
            if (!sub?.feature) return
            const val = idField
                ? getProp(sub.feature.properties, idField)
                : getFeatureId(sub.feature, idField)
            if (val != null && matchedIds.has(String(val))) {
                matchedLayers.push(sub)
            }
        })

        if (matchedLayers.length === 0) return

        if (isClick && matchedLayers.length === 1) {
            hoverHighlightActive = false
            L_.setActiveFeature(matchedLayers[0])
            if (hostApi?.selectFeature) {
                hostApi.selectFeature(matchedLayers[0].feature, matchedLayers[0])
            }
        } else {
            hoverHighlightActive = !isClick
            L_.resetLayerFills(layerName)
            for (const sub of matchedLayers) {
                L_.highlight(sub)
            }
        }
    }

    function updateCompareBar() {
        if (!compareBarEl) return
        const chartType = currentItem?.config?.chartType || 'line'
        const canCompare =
            currentData?.kind === 'table' && COMPARABLE_CHART_TYPES.has(chartType)
        if (!canCompare) {
            compareBarEl.css('display', 'none').empty()
            return
        }

        compareBarEl.css('display', 'flex').empty()
        const btnStyle = {
            background: 'rgba(30, 30, 30, 0.88)',
            color: '#ddd',
            border: '1px solid #555',
            'border-radius': '3px',
            padding: '2px 7px',
            'font-size': '11px',
            cursor: 'pointer',
        }

        const pinBtn = $('<button>')
            .attr('type', 'button')
            .attr('title', 'Pin current selection to compare against another selection')
            .css(btnStyle)
            .text('+ Pin')
            .on('click', () => {
                if (!currentData?.rows?.length) return
                const idx = comparisonGroups.length + 1
                const featName =
                    currentItem?.config?.scope === 'feature' && activeFeature?.properties?.name
                        ? String(activeFeature.properties.name)
                        : null
                const label = featName
                    ? `${featName}`
                    : `Pin ${idx} (${currentData.rows.length})`
                comparisonGroups.push({
                    id: `pin-${Date.now()}-${idx}`,
                    label,
                    rows: currentData.rows.slice(),
                })
                renderOption()
            })
        compareBarEl.append(pinBtn)

        if (comparisonGroups.length > 0) {
            const clearBtn = $('<button>')
                .attr('type', 'button')
                .attr('title', 'Clear pinned comparison selections')
                .css({ ...btnStyle, color: '#ff8a8a', 'border-color': '#664' })
                .text(`Clear (${comparisonGroups.length})`)
                .on('click', () => {
                    comparisonGroups = []
                    renderOption()
                })
            compareBarEl.append(clearBtn)
        }
    }

    function renderOption() {
        if (!currentItem || !currentData) return
        const instance = ensureChart()
        if (!instance) return

        const config = currentItem.config || {}
        const chartType = config.chartType || 'line'

        updateCompareBar()

        if (
            (currentData.kind === 'table' &&
                currentData.rows.length === 0 &&
                comparisonGroups.length === 0) ||
            (currentData.kind === 'tree' && !currentData.root)
        ) {
            instance.clear()
            setStatus('No data available for this selection.')
            return
        }

        setStatus(null)
        const resolvedConfig = config.imageUrl
            ? { ...config, imageUrl: resolveMissionUrl(config.imageUrl) }
            : config
        const option = registry.buildOption(
            chartType,
            currentData,
            {
                activeFeature,
                timeState: getCurrentTimeState(),
                comparisonGroups,
            },
            resolvedConfig
        )
        instance.setOption(option, { notMerge: true })
        instance.resize()
    }

    async function loadAndRender() {
        if (!currentItem) return
        const token = ++requestToken
        const config = currentItem.config || {}
        const layerName =
            currentItem.layerName || currentCtx?.layer?.options?.layerName
        const rootPath = window.mmgisglobal?.ROOT_PATH || ''

        hostApi?.setLoading('Loading', true)
        try {
            const data = await acquireGraphData(config, {
                activeFeature,
                layerFeatures: getLeafletLayerFeatures(layerName),
                bounds: getMapBoundsObject(hostApi?.getMap()),
                timeState: getCurrentTimeState(),
                rootPath,
                treeCache,
                resolveUrl: resolveMissionUrl,
            })
            if (token !== requestToken) return
            currentData = data
            hostApi?.setLoading('Loading', false)
            renderOption()
        } catch (err) {
            if (token !== requestToken) return
            console.error('Viewer GraphRenderer failed to load data:', err)
            hostApi?.setLoading('Loading', false)
            if (chart) chart.clear()
            setStatus(err?.message || 'Failed to load graph data.')
        }
    }

    function teardownListeners() {
        if (TimeControl?.unsubscribe) {
            TimeControl.unsubscribe(TIME_SUBSCRIPTION_ID)
        }
        const map = hostApi?.getMap()?.map
        if (map && moveEndHandler) {
            map.off('moveend', moveEndHandler)
            moveEndHandler = null
        }
    }

    function setupListeners(config) {
        teardownListeners()

        const temporalMode = config.temporalMode || 'none'
        if ((temporalMode !== 'none' || config.layerTimeEnabled) && TimeControl?.subscribe) {
            TimeControl.subscribe(TIME_SUBSCRIPTION_ID, () => {
                loadAndRender()
            })
        }

        const map = hostApi?.getMap()?.map
        if (config.scope === 'viewport' && map) {
            moveEndHandler = () => {
                loadAndRender()
            }
            map.on('moveend', moveEndHandler)
        }
    }

    function show(item, ctx = {}) {
        if (!container) return
        container.css('display', 'block')
        hostApi?.setBaseToolbarVisible(false)
        hostApi?.setIntroVisible(false)

        if (currentItem?.graphId !== item?.graphId) {
            comparisonGroups = []
        }
        currentItem = item
        currentCtx = ctx
        activeFeature = ctx.feature || null

        ensureChart()
        setupListeners(item.config || {})
        loadAndRender()
    }

    function canReuse(currItem, nextItem) {
        if (!currItem || !nextItem) return false
        if (currItem.graphId !== nextItem.graphId) return false
        const scope = nextItem.config?.scope || 'feature'
        return scope === 'layer' || scope === 'viewport'
    }

    function updateSelection(item, ctx = {}) {
        currentItem = item
        currentCtx = ctx
        activeFeature = ctx.feature || null
        if (currentData) {
            renderOption()
        } else {
            loadAndRender()
        }
    }

    function highlight(layer) {
        if (!currentItem || !currentData) return
        const feat = layer?.feature || null
        if (!feat) return
        const layerName = currentItem.layerName || currentCtx?.layer?.options?.layerName
        if (
            layerName &&
            layer?.options?.layerName &&
            layer.options.layerName !== layerName
        ) {
            return
        }
        activeFeature = feat
        renderOption()
    }

    function hide() {
        requestToken += 1
        restoreMapHighlight()
        teardownListeners()
        if (container) container.css('display', 'none')
    }

    function resize() {
        if (chart) {
            chart.resize()
        }
    }

    function dispose() {
        hide()
        if (chart) {
            chart.dispose()
            chart = null
        }
        if (container) {
            container.remove()
            container = null
        }
    }

    return {
        id: 'graph',
        priority: 40,
        matches(item) {
            return Boolean(item && item.type === 'graph')
        },
        mount,
        show,
        hide,
        canReuse,
        updateSelection,
        highlight,
        resize,
        dispose,
    }
}
