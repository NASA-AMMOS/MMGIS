import $ from 'jquery'
import L from 'leaflet'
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

function getLeafletLayerGroup(layerName) {
    if (!layerName || !L_.layers?.layer) return null
    if (L_.layers.layer[layerName]) return L_.layers.layer[layerName]
    if (typeof L_.asLayerUUID === 'function') {
        const uuid = L_.asLayerUUID(layerName)
        if (uuid && L_.layers.layer[uuid]) return L_.layers.layer[uuid]
    }
    return null
}

function walkFeatureSublayers(group, visitor, visited = new Set()) {
    if (!group || visited.has(group)) return
    visited.add(group)
    if (typeof group.eachLayer === 'function') {
        group.eachLayer((sub) => {
            if (!sub) return
            if (sub.feature) {
                visitor(sub)
            } else if (typeof sub.eachLayer === 'function') {
                walkFeatureSublayers(sub, visitor, visited)
            }
        })
    } else if (Array.isArray(group)) {
        for (const sub of group) {
            if (!sub) continue
            if (sub.feature) {
                visitor(sub)
            } else if (typeof sub.eachLayer === 'function') {
                walkFeatureSublayers(sub, visitor, visited)
            }
        }
    }
}

function getLeafletLayerFeatures(layerName) {
    const group = getLeafletLayerGroup(layerName)
    if (!group) return []
    const features = []
    walkFeatureSublayers(group, (sub) => {
        features.push(sub.feature)
    })
    if (
        features.length === 0 &&
        Array.isArray(group._sourceGeoJSON?.features)
    ) {
        return group._sourceGeoJSON.features
    }
    return features
}

function getLayerDisplayName(layerName) {
    if (!layerName) return 'Current'
    const data =
        L_.layers?.data?.[layerName] ||
        (typeof L_.asLayerUUID === 'function'
            ? L_.layers?.data?.[L_.asLayerUUID(layerName)]
            : null)
    return data?.display_name || data?.name || layerName
}

const OVERLAY_PALETTE = [
    '#38d39f',
    '#f6c85f',
    '#ff6b6b',
    '#a78bfa',
    '#f97316',
    '#ec4899',
]

function stableColorForKey(key) {
    const str = String(key || '')
    let hash = 0
    for (let i = 0; i < str.length; i++) {
        hash = (hash * 31 + str.charCodeAt(i)) >>> 0
    }
    return OVERLAY_PALETTE[hash % OVERLAY_PALETTE.length]
}

function getRequiredChartFields(config) {
    if (!config || typeof config !== 'object') return []
    const fields = []
    for (const k of ['xField', 'yField', 'valueField', 'categoryField']) {
        if (typeof config[k] === 'string' && config[k].trim()) {
            fields.push(config[k].trim())
        }
    }
    for (const arrKey of ['yFields', 'fields']) {
        if (Array.isArray(config[arrKey])) {
            for (const f of config[arrKey]) {
                if (typeof f === 'string' && f.trim()) fields.push(f.trim())
            }
        }
    }
    return Array.from(new Set(fields))
}

function layerHasMatchingFields(features, requiredFields) {
    if (!Array.isArray(requiredFields) || requiredFields.length === 0) {
        return true
    }
    for (const f of features) {
        const props = f?.properties || {}
        const allPresent = requiredFields.every((field) => {
            if (field.startsWith('$')) return true
            const v = getProp(props, field)
            return v !== undefined && v !== null && v !== ''
        })
        if (allPresent) return true
    }
    return false
}

function listOverlayableLayers(excludeLayerName, config) {
    const allData = L_.layers?.data || {}
    const excludeUuid =
        excludeLayerName && typeof L_.asLayerUUID === 'function'
            ? L_.asLayerUUID(excludeLayerName)
            : null
    const requiredFields = getRequiredChartFields(config)
    const seen = new Set()
    const results = []
    Object.entries(allData).forEach(([key, layerData]) => {
        if (!layerData || typeof layerData !== 'object') return
        if (!['vector', 'vectortile', 'query'].includes(layerData.type)) return
        const id = layerData.name || key
        if (!id || seen.has(id)) return
        if (
            id === excludeLayerName ||
            key === excludeLayerName ||
            (excludeUuid && (id === excludeUuid || key === excludeUuid))
        ) {
            return
        }
        const feats = getLeafletLayerFeatures(id)
        if (feats.length === 0) return
        if (!layerHasMatchingFields(feats, requiredFields)) return
        seen.add(id)
        results.push({
            name: id,
            displayName: layerData.display_name || id,
            count: feats.length,
        })
    })
    return results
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

function fitMapToLayers(map_, layers) {
    const leafletMap = map_?.map
    if (!leafletMap || !Array.isArray(layers) || layers.length === 0) return
    if (layers.length === 1 && typeof layers[0].getLatLng === 'function') {
        leafletMap.panTo(layers[0].getLatLng())
        return
    }
    try {
        const fg = L.featureGroup(layers)
        const bounds = fg.getBounds()
        if (bounds && bounds.isValid()) {
            leafletMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 })
        }
    } catch {
        // Ignore non-spatial layers
    }
}

function triggerDownload(filename, content, mimeType) {
    if (typeof document === 'undefined') return
    const blob =
        content instanceof Blob
            ? content
            : new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    setTimeout(() => URL.revokeObjectURL(url), 500)
}

function rowsToCsv(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return ''
    const flatRows = rows.map((r) => {
        if (!r || typeof r !== 'object') return {}
        if (r.values && typeof r.values === 'object') {
            return {
                ...(r.featureId != null ? { featureId: r.featureId } : {}),
                ...r.values,
            }
        }
        return r
    })
    const keys = Array.from(
        flatRows.reduce((set, r) => {
            Object.keys(r || {}).forEach((k) => {
                if (k !== '_feature' && k !== 'feature' && k !== 'values') {
                    set.add(k)
                }
            })
            return set
        }, new Set())
    )
    const escapeCell = (v) => {
        if (v == null) return ''
        const s = typeof v === 'object' ? JSON.stringify(v) : String(v)
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const header = keys.map(escapeCell).join(',')
    const lines = flatRows.map((r) => keys.map((k) => escapeCell(r[k])).join(','))
    return [header, ...lines].join('\n')
}

export function createGraphRenderer(registry = defaultGraphRegistry, opts = {}) {
    const isSplitPane = Boolean(opts.isSplitPane)
    let container = null
    let chartEl = null
    let compareBarEl = null
    let selectionBarEl = null
    let statusEl = null
    let chart = null
    let hostApi = null

    let currentItem = null
    let currentCtx = null
    let currentData = null
    let activeFeature = null
    let hoveredFeature = null
    let brushedIds = new Set()
    let hoverHighlightActive = false
    let mapFocusActive = false
    const dimmedSublayers = new Map()
    let comparisonGroups = []
    let overlayLayerNames = []
    let overlayGroups = []
    let requestToken = 0
    let moveEndHandler = null
    const treeCache = new Map()

    function mount(viewerEl, host) {
        hostApi = host
        const idSuffix = isSplitPane ? 'Split' : ''
        const useHostChrome =
            !isSplitPane && typeof host?.getActionSlot === 'function'
        container = $('<div>')
            .attr('id', 'viewerGraph' + idSuffix)
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
                background: 'var(--color-n, var(--color-a))',
            })
        viewerEl.append(container)

        chartEl = $('<div>')
            .attr('id', 'viewerGraphCanvas' + idSuffix)
            .css({
                position: 'absolute',
                top: useHostChrome || isSplitPane ? '4px' : '42px',
                left: '0',
                right: '0',
                bottom: useHostChrome ? '4px' : '26px',
            })
        container.append(chartEl)

        compareBarEl = $('<div>')
            .attr('id', 'viewerGraphCompareBar' + idSuffix)
            .css({
                position: 'absolute',
                top: '44px',
                right: '10px',
                'z-index': 4,
                display: 'none',
                gap: '4px',
                'align-items': 'center',
            })
        container.append(compareBarEl)

        selectionBarEl = $('<div>')
            .attr('id', 'viewerGraphSelectionBar' + idSuffix)
            .css({
                position: 'absolute',
                bottom: '0',
                left: '0',
                right: '0',
                height: '26px',
                padding: '0 10px',
                background: 'rgba(20, 20, 20, 0.92)',
                'border-top': '1px solid #2e2e2e',
                display: 'none',
                'align-items': 'center',
                'justify-content': 'space-between',
                'font-size': '11px',
                color: '#bbb',
                'z-index': 4,
            })
        container.append(selectionBarEl)

        statusEl = $('<div>')
            .attr('id', 'viewerGraphStatus' + idSuffix)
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

    function setStatus(msg, showEditAction = false) {
        if (!statusEl) return
        if (msg) {
            statusEl.empty().css({
                display: 'flex',
                'flex-direction': 'column',
                'align-items': 'center',
                gap: '8px',
                'pointer-events': showEditAction ? 'auto' : 'none',
            })
            statusEl.append($('<div>').text(msg))
            if (showEditAction && typeof hostApi?.openGraphEditor === 'function') {
                statusEl.append(
                    $('<button>')
                        .attr('type', 'button')
                        .attr('class', 'viewerActBtn gold')
                        .css({ padding: '4px 12px', 'font-size': '11px' })
                        .text('Edit Graph')
                        .on('click', () => openInlineEditor())
                )
            }
        } else {
            statusEl.css({ display: 'none', 'pointer-events': 'none' }).empty()
        }
    }

    function openInlineEditor() {
        if (typeof hostApi?.openGraphEditor !== 'function' || !currentItem) return
        const applyConfig = ({ config: nextCfg }) => {
            if (!currentItem || !nextCfg) return
            currentItem.config = {
                ...currentItem.config,
                ...nextCfg,
                chartType: nextCfg.chartType || nextCfg.type || currentItem.config?.chartType || 'scatter',
                source: nextCfg.source || currentItem.config?.source || 'geojson',
            }
            if (nextCfg.title) currentItem.name = nextCfg.title
            brushedIds = new Set()
            loadAndRender()
        }
        hostApi.openGraphEditor(currentItem, applyConfig, applyConfig)
    }

    function getCurrentLayerName() {
        return currentItem?.layerName || currentCtx?.layer?.options?.layerName || null
    }

    function findLayersByIds(layerName, idSet) {
        const group = getLeafletLayerGroup(layerName)
        if (!group) return { matched: [], all: [] }
        const config = currentItem?.config || {}
        const idField = config.nodeIdField || config.idField || null
        const matched = []
        const all = []
        walkFeatureSublayers(group, (sub) => {
            all.push(sub)
            if (!idSet || idSet.size === 0) return
            const val = idField
                ? getProp(sub.feature.properties, idField) ?? getFeatureId(sub.feature, idField)
                : getFeatureId(sub.feature, idField)
            if (val != null && idSet.has(String(val))) {
                matched.push(sub)
            }
        })
        return { matched, all }
    }

    function restoreDimmedSublayers() {
        for (const [sub, orig] of dimmedSublayers.entries()) {
            if (typeof sub?.setStyle === 'function') {
                sub.setStyle({
                    opacity: orig.opacity,
                    fillOpacity: orig.fillOpacity,
                })
            }
        }
        dimmedSublayers.clear()
    }

    function resolveResetLayerKey(layerName) {
        if (!layerName) return layerName
        if (L_.layers?.layer?.[layerName]) return layerName
        if (typeof L_.asLayerUUID === 'function') {
            const uuid = L_.asLayerUUID(layerName)
            if (uuid && L_.layers?.layer?.[uuid]) return uuid
        }
        return layerName
    }

    function applyMapFocus(layerName, matchedLayers, allLayers) {
        if (!layerName) return
        const config = currentItem?.config || {}
        const dimOthers = config.dimOthers !== false
        const matchedSet = new Set(matchedLayers)
        const resetKey = resolveResetLayerKey(layerName)

        restoreDimmedSublayers()
        L_.resetLayerFills(resetKey)

        if (dimOthers && matchedLayers.length > 0 && matchedLayers.length < allLayers.length) {
            const layerOpacity =
                typeof L_.layers?.opacity?.[resetKey] === 'number'
                    ? L_.layers.opacity[resetKey]
                    : 1
            for (const sub of allLayers) {
                if (!matchedSet.has(sub) && typeof sub.setStyle === 'function') {
                    const origOpacity =
                        typeof sub.options?.opacity === 'number'
                            ? sub.options.opacity
                            : layerOpacity
                    const origFillOpacity =
                        typeof sub.options?.fillOpacity === 'number'
                            ? sub.options.fillOpacity
                            : layerOpacity
                    dimmedSublayers.set(sub, {
                        opacity: origOpacity,
                        fillOpacity: origFillOpacity,
                    })
                    sub.setStyle({
                        opacity: Math.max(0.08, origOpacity * 0.2),
                        fillOpacity: Math.max(0.06, origFillOpacity * 0.2),
                    })
                }
            }
        }

        for (const sub of matchedLayers) {
            L_.highlight(sub)
            if (typeof sub.bringToFront === 'function') {
                sub.bringToFront()
            }
        }
        mapFocusActive = true
    }

    function restoreMapHighlight(force = false) {
        if (!force && !hoverHighlightActive) return
        hoverHighlightActive = false
        const layerName = getCurrentLayerName()
        if (!layerName) {
            restoreDimmedSublayers()
            return
        }

        if (brushedIds.size > 0 && !force) {
            const { matched, all } = findLayersByIds(layerName, brushedIds)
            applyMapFocus(layerName, matched, all)
            return
        }

        mapFocusActive = false
        restoreDimmedSublayers()
        const resetKey = resolveResetLayerKey(layerName)
        L_.resetLayerFills(resetKey)
        if (
            L_.activeFeature?.layer &&
            (!L_.activeFeature.layerName ||
                L_.activeFeature.layerName === layerName ||
                L_.activeFeature.layerName === resetKey)
        ) {
            L_.highlight(L_.activeFeature.layer)
            if (typeof L_.activeFeature.layer.bringToFront === 'function') {
                L_.activeFeature.layer.bringToFront()
            }
        }
    }

    function handleBrushSelection(ids) {
        brushedIds = new Set(ids)
        const layerName = getCurrentLayerName()
        if (layerName) {
            if (brushedIds.size > 0) {
                const { matched, all } = findLayersByIds(layerName, brushedIds)
                applyMapFocus(layerName, matched, all)
            } else {
                restoreMapHighlight(true)
            }
        }
        updateSelectionBar()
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
        chart.on('brushSelected', (params) => {
            const batch = params?.batch?.[0]
            if (!batch || !Array.isArray(batch.selected)) return
            const opt = chart.getOption()
            const ids = new Set()
            let hasAnyArea = Array.isArray(batch.areas) && batch.areas.length > 0
            if (hasAnyArea) {
                for (const sel of batch.selected) {
                    const seriesData = opt?.series?.[sel.seriesIndex]?.data || []
                    for (const dataIdx of sel.dataIndex || []) {
                        const datum = seriesData[dataIdx]
                        if (datum?.featureId != null) ids.add(String(datum.featureId))
                        if (Array.isArray(datum?.featureIds)) {
                            for (const fid of datum.featureIds) {
                                if (fid != null) ids.add(String(fid))
                            }
                        }
                    }
                }
            }
            handleBrushSelection(ids)
        })
        chart.on('axisareaselected', () => {
            if (!chart || !currentData?.rows?.length) return
            try {
                const model = chart.getModel()
                const seriesModel = model?.getSeriesByIndex?.(0)
                if (!seriesModel || typeof seriesModel.getRawIndicesByActiveState !== 'function') {
                    return
                }
                const activeIndices = seriesModel.getRawIndicesByActiveState('active') || []
                const opt = chart.getOption()
                const seriesData = opt?.series?.[0]?.data || []
                if (activeIndices.length === seriesData.length) {
                    handleBrushSelection(new Set())
                    return
                }
                const ids = new Set()
                for (const idx of activeIndices) {
                    const datum = seriesData[idx]
                    if (datum?.featureId != null) ids.add(String(datum.featureId))
                }
                handleBrushSelection(ids)
            } catch {
                // Ignore if ECharts internal model API differs
            }
        })

        return chart
    }

    function handleChartPointer(params, isClick) {
        if (!currentItem) return
        const config = currentItem.config || {}
        const layerName = getCurrentLayerName()
        if (!layerName) return

        const chartType = config.chartType || 'line'
        const matchedIds = registry.resolveMatchIds(
            chartType,
            params,
            currentData,
            config
        )

        if (!matchedIds || matchedIds.size === 0) return

        const { matched: matchedLayers, all: allLayers } = findLayersByIds(layerName, matchedIds)
        if (matchedLayers.length === 0) return

        if (isClick && matchedLayers.length === 1) {
            hoverHighlightActive = false
            L_.setActiveFeature(matchedLayers[0])
            if (typeof matchedLayers[0].bringToFront === 'function') {
                matchedLayers[0].bringToFront()
            }
            if (config.panOnClick || config.zoomOnClick) {
                fitMapToLayers(hostApi?.getMap(), matchedLayers)
            }
            if (hostApi?.selectFeature) {
                hostApi.selectFeature(matchedLayers[0].feature, matchedLayers[0])
            }
        } else {
            hoverHighlightActive = !isClick
            applyMapFocus(layerName, matchedLayers, allLayers)
            if (isClick && (config.panOnClick || config.zoomOnClick)) {
                fitMapToLayers(hostApi?.getMap(), matchedLayers)
            }
        }
    }

    function updateSelectionBar() {
        const useHostStatus = !isSplitPane && typeof hostApi?.setStatusBar === 'function'
        if (!currentData) {
            if (selectionBarEl) selectionBarEl.css('display', 'none').empty()
            if (useHostStatus) hostApi.setStatusBar(null, null)
            return
        }

        const shownCount = Array.isArray(currentData.rows) ? currentData.rows.length : 0
        const totalCount =
            typeof currentData.totalCount === 'number' && currentData.totalCount > 0
                ? currentData.totalCount
                : shownCount
        const selectedCount = brushedIds.size

        const labelText =
            selectedCount > 0
                ? `${selectedCount} / ${totalCount} selected`
                : shownCount !== totalCount
                ? `Showing ${shownCount} / ${totalCount}`
                : `${shownCount} feature${shownCount === 1 ? '' : 's'}`

        const actions = $('<div>').css({ display: 'flex', gap: '4px', 'align-items': 'center' })

        if (selectedCount > 0) {
            const zoomBtn = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerActBtn')
                .text('Zoom Map')
                .on('click', () => {
                    const layerName = getCurrentLayerName()
                    if (!layerName) return
                    const { matched } = findLayersByIds(layerName, brushedIds)
                    fitMapToLayers(hostApi?.getMap(), matched)
                })
            const clearBtn = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerActBtn danger')
                .text('Clear')
                .on('click', () => {
                    brushedIds = new Set()
                    if (chart) {
                        try {
                            chart.dispatchAction({ type: 'brush', areas: [] })
                        } catch {
                            // Ignore if chart has no brush component
                        }
                    }
                    restoreMapHighlight(true)
                    updateSelectionBar()
                })
            actions.append(zoomBtn, clearBtn)
        } else if (mapFocusActive) {
            const resetBtn = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerActBtn')
                .text('Reset Map')
                .on('click', () => {
                    restoreMapHighlight(true)
                    updateSelectionBar()
                })
            actions.append(resetBtn)
        }

        if (useHostStatus) {
            if (selectionBarEl) selectionBarEl.css('display', 'none').empty()
            const color = selectedCount > 0 ? 'var(--color-h, #dbb658)' : 'var(--color-a5, #b4b8bb)'
            const weight = selectedCount > 0 ? '700' : '400'
            const layerDisplay = getLayerDisplayName(getCurrentLayerName())
            const config = currentItem?.config || {}
            const activeFeatLabel = activeFeature
                ? (config.labelField &&
                      getProp(activeFeature.properties, config.labelField)) ||
                  activeFeature.properties?.name ||
                  activeFeature.properties?.title ||
                  activeFeature.properties?.id ||
                  activeFeature.id ||
                  null
                : null
            const parts = []
            if (layerDisplay && layerDisplay !== 'Current') {
                parts.push(
                    `<span style="color:var(--color-f,#fff);font-weight:600;">${layerDisplay}</span>`
                )
            }
            if (activeFeatLabel != null && String(activeFeatLabel).trim()) {
                parts.push(
                    `<span style="color:var(--color-c,#08aeea);">${String(
                        activeFeatLabel
                    )}</span>`
                )
            }
            parts.push(
                `<span style="color:${color};font-weight:${weight};">${labelText}</span>`
            )
            hostApi.setStatusBar(parts.join(' <span style="opacity:0.45;">·</span> '), actions)
            return
        }

        if (!selectionBarEl) return
        selectionBarEl.css('display', 'flex').empty()
        selectionBarEl.append(
            $('<span>').text(labelText).css({
                color: selectedCount > 0 ? '#f6c85f' : '#aaa',
                'font-weight': selectedCount > 0 ? '600' : '400',
            })
        )
        selectionBarEl.append(actions)
    }

    function pinCurrentSelection() {
        if (!currentData?.rows?.length) return
        const config = currentItem?.config || {}
        const idx = comparisonGroups.length + 1
        let pinnedRows = currentData.rows.slice()
        let label = `Pin ${idx} (${pinnedRows.length})`

        if (brushedIds.size > 0) {
            const subset = currentData.rows.filter((r) => brushedIds.has(String(r.featureId)))
            if (subset.length > 0) {
                pinnedRows = subset
                label = `Selection ${idx} (${subset.length})`
            }
        } else if (config.scope === 'layer' && activeFeature) {
            const idField = config.idField || config.nodeIdField || null
            const activeId = getFeatureId(activeFeature, idField)
            const matched = activeId != null
                ? currentData.rows.filter((r) => String(r.featureId) === String(activeId))
                : []
            if (matched.length > 0) {
                pinnedRows = matched
                const featLabel =
                    (config.labelField && getProp(activeFeature.properties, config.labelField)) ||
                    activeFeature.properties?.name ||
                    activeFeature.properties?.STN ||
                    activeId
                label = String(featLabel)
            }
        } else if (config.scope === 'feature' && activeFeature?.properties?.name) {
            label = String(activeFeature.properties.name)
        }

        const pinId = `pin-${Date.now()}-${idx}`
        comparisonGroups.push({
            id: pinId,
            label,
            color: stableColorForKey(pinId),
            rows: pinnedRows,
        })
        renderOption()
    }

    function updateCompareBar() {
        const chartType = currentItem?.config?.chartType || 'line'
        const typeDef = registry.getGraphType(chartType)
        const supportsComparison =
            typeDef?.supportsComparison !== undefined
                ? Boolean(typeDef.supportsComparison)
                : COMPARABLE_CHART_TYPES.has(chartType)
        const canCompare = currentData?.kind === 'table' && supportsComparison

        const actionSlot = !isSplitPane && typeof hostApi?.getActionSlot === 'function'
            ? hostApi.getActionSlot()
            : null

        if (actionSlot) {
            if (compareBarEl) compareBarEl.css('display', 'none').empty()
            actionSlot.empty()

            const leftGroup = $('<div>').attr('class', 'viewerActionGroup')
            const config = currentItem?.config || {}
            const hasFeature = Boolean(activeFeature)
            let activeScope = config.scope || 'layer'
            if (activeScope === 'feature' && !hasFeature) {
                activeScope = 'layer'
                if (currentItem?.config) {
                    currentItem.config = { ...currentItem.config, scope: 'layer' }
                }
            }
            const supportedScopes = Array.isArray(typeDef?.supportedScopes)
                ? typeDef.supportedScopes
                : ['layer', 'viewport', 'feature']

            const scopeTitles = {
                layer: 'Layer scope: plot all features in this layer',
                viewport: 'Viewport scope: plot only features inside the current map view',
                feature: hasFeature
                    ? 'Feature scope: plot only the currently selected feature'
                    : 'Select a feature on the map to enable Feature scope',
            }
            const scopeSeg = $('<div>').attr('class', 'viewerSegGroup')
            supportedScopes.forEach((sc) => {
                const isDisabled = sc === 'feature' && !hasFeature
                scopeSeg.append(
                    $('<button>')
                        .attr('type', 'button')
                        .attr('class', sc === activeScope ? 'active' : '')
                        .prop('disabled', isDisabled)
                        .attr('title', scopeTitles[sc] || `Switch chart scope to ${sc}`)
                        .text(sc)
                        .on('click', () => {
                            if (isDisabled) return
                            if (!currentItem?.config || currentItem.config.scope === sc) return
                            currentItem.config = { ...currentItem.config, scope: sc }
                            brushedIds = new Set()
                            loadAndRender()
                        })
                )
            })
            leftGroup.append(scopeSeg)

            if (canCompare) {
                const availableOverlays = listOverlayableLayers(
                    getCurrentLayerName(),
                    config
                ).filter((l) => !overlayLayerNames.includes(l.name))

                const compareWrap = $('<div>').attr('class', 'viewerCompareWrap')
                const compareBtn = $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn gold')
                    .attr(
                        'title',
                        'Pin a snapshot of the current view/selection or overlay another compatible layer'
                    )
                    .text('Compare ▾')
                const compareMenu = $('<div>')
                    .attr('class', 'viewerCompareMenu')
                    .css('display', 'none')

                compareMenu.append(
                    $('<div>')
                        .attr('class', 'viewerCompareSection')
                        .text('Snapshot Current Data')
                )
                compareMenu.append(
                    $('<button>')
                        .attr('type', 'button')
                        .attr('class', 'viewerCompareItem')
                        .attr(
                            'title',
                            'Freeze the current selection, viewport, or time slice so you can pan/select elsewhere and compare'
                        )
                        .text('+ Pin Snapshot')
                        .on('click', () => {
                            compareMenu.css('display', 'none')
                            pinCurrentSelection()
                        })
                )

                if (availableOverlays.length > 0) {
                    compareMenu.append(
                        $('<div>')
                            .attr('class', 'viewerCompareSection')
                            .text('Overlay Compatible Layer')
                    )
                    availableOverlays.forEach((l) => {
                        compareMenu.append(
                            $('<button>')
                                .attr('type', 'button')
                                .attr('class', 'viewerCompareItem')
                                .text(`+ ${l.displayName} (${l.count})`)
                                .on('click', () => {
                                    compareMenu.css('display', 'none')
                                    if (!overlayLayerNames.includes(l.name)) {
                                        overlayLayerNames = [...overlayLayerNames, l.name]
                                        loadAndRender()
                                    }
                                })
                        )
                    })
                }

                if (comparisonGroups.length > 0 || overlayLayerNames.length > 0) {
                    compareMenu.append(
                        $('<button>')
                            .attr('type', 'button')
                            .attr('class', 'viewerCompareItem danger')
                            .text('Clear All Comparisons')
                            .on('click', () => {
                                compareMenu.css('display', 'none')
                                comparisonGroups = []
                                overlayLayerNames = []
                                loadAndRender()
                            })
                    )
                }

                compareBtn.on('click', (e) => {
                    e.stopPropagation()
                    const isOpen = compareMenu.css('display') !== 'none'
                    compareMenu.css('display', isOpen ? 'none' : 'flex')
                })
                $(document)
                    .off('click.viewerCompareMenu')
                    .on('click.viewerCompareMenu', () => {
                        $('.viewerCompareMenu').css('display', 'none')
                    })

                compareWrap.append(compareBtn, compareMenu)
                leftGroup.append(compareWrap)

                overlayLayerNames.forEach((ovName) => {
                    const ovColor = stableColorForKey(`overlay-${ovName}`)
                    const ovGroup = overlayGroups.find(
                        (g) => g.id === `overlay-${ovName}`
                    )
                    const rowCount = ovGroup?.rows?.length || 0
                    const countSuffix =
                        rowCount === 0
                            ? config.scope === 'viewport'
                                ? ' (0 in view)'
                                : ' (0 matching)'
                            : ` (${rowCount})`
                    const chipBtn = $('<button>')
                        .attr('type', 'button')
                        .attr('class', 'viewerActBtn overlayChip')
                        .css({
                            'border-color': ovColor,
                            color: ovColor,
                        })
                        .attr(
                            'title',
                            `Remove overlaid dataset: ${getLayerDisplayName(ovName)}`
                        )
                        .text(`× ${getLayerDisplayName(ovName)}${countSuffix}`)
                        .on('click', () => {
                            overlayLayerNames = overlayLayerNames.filter(
                                (n) => n !== ovName
                            )
                            loadAndRender()
                        })
                    leftGroup.append(chipBtn)
                })

                comparisonGroups.forEach((grp) => {
                    const pinColor = grp.color || stableColorForKey(grp.id)
                    const pinChip = $('<button>')
                        .attr('type', 'button')
                        .attr('class', 'viewerActBtn overlayChip')
                        .css({
                            'border-color': pinColor,
                            color: pinColor,
                        })
                        .attr('title', `Remove pinned snapshot: ${grp.label}`)
                        .text(`× ${grp.label}`)
                        .on('click', () => {
                            comparisonGroups = comparisonGroups.filter(
                                (g) => g.id !== grp.id
                            )
                            renderOption()
                        })
                    leftGroup.append(pinChip)
                })
            }

            const rightGroup = $('<div>').attr('class', 'viewerActionGroup')
            if (typeof hostApi?.openGraphEditor === 'function') {
                rightGroup.append(
                    $('<button>')
                        .attr('type', 'button')
                        .attr('class', 'viewerActBtn')
                        .attr('title', 'Edit chart type, scope, or X/Y fields live')
                        .text('⚙ Edit')
                        .on('click', () => openInlineEditor())
                )
            }
            if (currentData?.kind === 'table' && currentData.rows?.length > 0) {
                const csvBtn = $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn')
                    .attr('title', 'Download visible or selected chart rows as CSV')
                    .text('↓ CSV')
                    .on('click', () => {
                        const rows =
                            brushedIds.size > 0
                                ? currentData.rows.filter((r) => brushedIds.has(String(r.featureId)))
                                : currentData.rows
                        const csv = rowsToCsv(rows)
                        const slug = (currentItem?.name || 'graph').replace(/[^a-z0-9_-]+/gi, '_')
                        triggerDownload(`${slug}.csv`, csv, 'text/csv;charset=utf-8')
                        csvBtn.text('✓ CSV')
                        setTimeout(() => csvBtn.text('↓ CSV'), 1200)
                    })
                rightGroup.append(csvBtn)
            }
            if (chart) {
                const pngBtn = $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn')
                    .attr('title', 'Download chart snapshot as PNG image')
                    .text('↓ PNG')
                    .on('click', () => {
                        try {
                            const dataUrl = chart.getDataURL({
                                type: 'png',
                                pixelRatio: 2,
                                backgroundColor: '#1d1f20',
                            })
                            const a = document.createElement('a')
                            const slug = (currentItem?.name || 'graph').replace(/[^a-z0-9_-]+/gi, '_')
                            a.href = dataUrl
                            a.download = `${slug}.png`
                            document.body.appendChild(a)
                            a.click()
                            document.body.removeChild(a)
                            pngBtn.text('✓ PNG')
                            setTimeout(() => pngBtn.text('↓ PNG'), 1200)
                        } catch {
                            // Ignore export errors in headless environments
                        }
                    })
                rightGroup.append(pngBtn)
            }

            actionSlot.append(leftGroup, rightGroup)
            hostApi?.setActionStripVisible?.(true)
            return
        }

        if (!compareBarEl) return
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

        compareBarEl.append(
            $('<button>')
                .attr('type', 'button')
                .attr('title', 'Pin current selection to compare against another selection')
                .css(btnStyle)
                .text('+ Pin')
                .on('click', pinCurrentSelection)
        )

        if (comparisonGroups.length > 0) {
            compareBarEl.append(
                $('<button>')
                    .attr('type', 'button')
                    .attr('title', 'Clear pinned comparison selections')
                    .css({ ...btnStyle, color: '#ff8a8a', 'border-color': '#664' })
                    .text(`Clear (${comparisonGroups.length})`)
                    .on('click', () => {
                        comparisonGroups = []
                        renderOption()
                    })
            )
        }
    }

    function renderOption() {
        if (!currentItem || !currentData) return
        const instance = ensureChart()
        if (!instance) return

        const config = currentItem.config || {}
        const chartType = config.chartType || config.type || 'line'

        updateCompareBar()
        updateSelectionBar()

        const allComparisonGroups = [...overlayGroups, ...comparisonGroups]

        if (
            (currentData.kind === 'table' &&
                currentData.rows.length === 0 &&
                allComparisonGroups.length === 0) ||
            (currentData.kind === 'tree' && !currentData.root)
        ) {
            instance.clear()
            setStatus('No data available for this selection.', true)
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
                hoveredFeature,
                timeState: getCurrentTimeState(),
                comparisonGroups: allComparisonGroups,
                currentLabel: getLayerDisplayName(getCurrentLayerName()),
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
        const layerName = getCurrentLayerName()
        const rootPath = window.mmgisglobal?.ROOT_PATH || ''
        const bounds = getMapBoundsObject(hostApi?.getMap())
        const timeState = getCurrentTimeState()

        hostApi?.setLoading('Loading', true)
        try {
            const data = await acquireGraphData(config, {
                activeFeature,
                layerFeatures: getLeafletLayerFeatures(layerName),
                bounds,
                timeState,
                rootPath,
                treeCache,
                resolveUrl: resolveMissionUrl,
            })
            if (token !== requestToken) return

            const nextOverlayGroups = []
            if (data?.kind === 'table' && overlayLayerNames.length > 0) {
                for (const ovName of overlayLayerNames) {
                    const ovFeatures = getLeafletLayerFeatures(ovName)
                    if (ovFeatures.length === 0) continue
                    try {
                        const ovConfig = {
                            ...config,
                            scope:
                                config.scope === 'viewport'
                                    ? 'viewport'
                                    : 'layer',
                        }
                        const ovData = await acquireGraphData(ovConfig, {
                            activeFeature: null,
                            layerFeatures: ovFeatures,
                            bounds,
                            timeState,
                            rootPath,
                            treeCache,
                            resolveUrl: resolveMissionUrl,
                        })
                        if (token !== requestToken) return
                        if (
                            ovData?.kind === 'table' &&
                            Array.isArray(ovData.rows) &&
                            ovData.rows.length > 0
                        ) {
                            nextOverlayGroups.push({
                                id: `overlay-${ovName}`,
                                label: getLayerDisplayName(ovName),
                                color: stableColorForKey(`overlay-${ovName}`),
                                rows: ovData.rows,
                            })
                        }
                    } catch {
                        // Skip overlay layers that fail to adapt
                    }
                }
            }

            currentData = data
            overlayGroups = nextOverlayGroups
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
            brushedIds = new Set()
            overlayLayerNames = Array.isArray(item?.config?.overlayLayers)
                ? item.config.overlayLayers.filter(Boolean)
                : []
            overlayGroups = []
        }
        currentItem = item
        currentCtx = ctx
        activeFeature = ctx.feature || null
        hoveredFeature = null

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
        hoveredFeature = null
        const hasLoadedData =
            currentData &&
            ((currentData.kind === 'table' && currentData.rows.length > 0) ||
                (currentData.kind === 'tree' && Boolean(currentData.root)))
        if (hasLoadedData) {
            renderOption()
        } else {
            loadAndRender()
        }
    }

    function highlight(layer) {
        if (!currentItem || !currentData) return
        if (!layer) {
            if (hoveredFeature !== null) {
                hoveredFeature = null
                renderOption()
            }
            return
        }
        const feat = layer?.feature || null
        if (!feat) return
        const layerName = getCurrentLayerName()
        if (
            layerName &&
            layer?.options?.layerName &&
            layer.options.layerName !== layerName
        ) {
            return
        }
        hoveredFeature = feat
        renderOption()
    }

    function hide() {
        requestToken += 1
        brushedIds = new Set()
        hoveredFeature = null
        restoreMapHighlight(true)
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
