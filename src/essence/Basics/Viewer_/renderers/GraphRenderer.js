import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import L from 'leaflet'
import * as echarts from 'echarts'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'
import LayerTypeRegistry from '../../Layers_/registry/LayerTypeRegistry'
import TimeControl from '../../TimeControl_/TimeControl'
import {
    acquireGraphData,
    getFeatureId,
    getMapViewportBounds,
    getProp,
} from '../graph/GraphDataAdapters'
import defaultGraphRegistry from '../graph/GraphRegistry'
import { getGraphThemeColors } from '../graph/GraphHelpers'
import {
    GraphActionBar,
    GraphStatusActions,
    GraphEmptyState,
} from '../ui/GraphControls'

let rendererInstanceSeq = 0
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

function resolveSublayerMapColor(sub, layerData) {
    const highlightColor = (
        L_.configData?.look?.highlightcolor || 'red'
    ).toLowerCase()
    const candidates = [
        sub?.options?.fillColor,
        sub?.options?.color,
        sub?.feature?.properties?.style?.fillColor,
        sub?.feature?.properties?.style?.color,
        layerData?.style?.fillColor,
        layerData?.style?.color,
    ]
    for (const c of candidates) {
        if (typeof c === 'string' && c.trim() && c.trim().toLowerCase() !== 'none') {
            const norm = c.trim().toLowerCase()
            if (norm !== highlightColor && norm !== '#ff0000' && norm !== 'red') {
                return c.trim()
            }
        }
    }
    return layerData?.style?.fillColor || layerData?.style?.color || null
}

function getLayerGlobalCoordProperties(layerName, leafletLayer) {
    if (!layerName) return null
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const attachments =
        L_.layers?.attachments?.[layerName] ||
        (uuid ? L_.layers?.attachments?.[uuid] : null)
    if (attachments && typeof attachments === 'object') {
        for (const att of Object.values(attachments)) {
            if (
                Array.isArray(att?.geojson?.coord_properties) &&
                att.geojson.coord_properties.length > 0
            ) {
                return att.geojson.coord_properties
            }
        }
    }
    const fromSource = leafletLayer?._sourceGeoJSON?.coord_properties
    if (Array.isArray(fromSource) && fromSource.length > 0) {
        return fromSource
    }
    return null
}

function getLeafletLayerFeatures(layerName) {
    const group = getLeafletLayerGroup(layerName)
    if (!group) return []
    const layerData =
        L_.layers?.data?.[layerName] ||
        (typeof L_.asLayerUUID === 'function'
            ? L_.layers?.data?.[L_.asLayerUUID(layerName)]
            : null)
    const globalCoordProps = getLayerGlobalCoordProperties(layerName, group)
    const features = []
    walkFeatureSublayers(group, (sub) => {
        const mapColor = resolveSublayerMapColor(sub, layerData)
        const needsCoord =
            globalCoordProps && !Array.isArray(sub.feature?.properties?.coord_properties)
        if (mapColor || needsCoord) {
            features.push({
                ...sub.feature,
                ...(mapColor ? { _mapColor: mapColor } : {}),
                ...(needsCoord ? { _coord_properties: globalCoordProps } : {}),
            })
        } else {
            features.push(sub.feature)
        }
    })
    if (
        features.length === 0 &&
        Array.isArray(group._sourceGeoJSON?.features)
    ) {
        const fallbackColor =
            layerData?.style?.fillColor || layerData?.style?.color || null
        return group._sourceGeoJSON.features.map((f) => {
            const mc =
                f?.properties?.style?.fillColor ||
                f?.properties?.style?.color ||
                fallbackColor
            const needsCoord =
                globalCoordProps && !Array.isArray(f?.properties?.coord_properties)
            if (mc || needsCoord) {
                return {
                    ...f,
                    ...(mc ? { _mapColor: mc } : {}),
                    ...(needsCoord ? { _coord_properties: globalCoordProps } : {}),
                }
            }
            return f
        })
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
        if (LayerTypeRegistry.category(layerData.type) !== 'vector') return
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
    return getMapViewportBounds(map_?.map)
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

function rowsToCsv(rows, config = {}) {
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
    const priorityFields = [
        config.xField,
        config.yField,
        config.categoryField,
        config.subCategoryField,
        config.valueField,
        config.groupBy,
        config.colorField,
        config.sizeField,
        config.labelField,
    ].filter(Boolean)
    const rawKeys = new Set()
    flatRows.forEach((r) => {
        Object.entries(r || {}).forEach(([k, v]) => {
            if (
                k === '_feature' ||
                k === 'feature' ||
                k === 'values' ||
                k.startsWith('_')
            ) {
                return
            }
            if (v != null && typeof v === 'object') return
            rawKeys.add(k)
        })
    })
    const keys = [
        ...priorityFields.filter((k) => rawKeys.has(k)),
        ...Array.from(rawKeys).filter((k) => !priorityFields.includes(k)),
    ]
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
    const timeSubscriptionId = `viewer_graph_renderer_${isSplitPane ? 'split' : 'primary'}_${++rendererInstanceSeq}`
    let container = null
    let chartEl = null
    let compareBarEl = null
    let selectionBarEl = null
    let statusEl = null
    let statusRoot = null
    let actionRoot = null
    let actionRootEl = null
    let actionMountDiv = null
    let selectionActionsRoot = null
    let selectionActionsDiv = null
    let layerUpdateDebounceTimer = null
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
    let mapResizeObserver = null
    let chartResizeObserver = null
    let themeObserver = null
    let layerDataUpdatedHandler = null
    const treeCache = new Map()

    function activateBrushCursor(enabled) {
        if (!chart) return
        try {
            if (enabled) {
                chart.dispatchAction({
                    type: 'takeGlobalCursor',
                    key: 'brush',
                    brushOption: {
                        brushType: 'rect',
                        brushMode: 'single',
                    },
                })
            } else {
                chart.dispatchAction({
                    type: 'takeGlobalCursor',
                    key: 'brush',
                    brushOption: false,
                })
                chart.dispatchAction({ type: 'brush', areas: [] })
            }
        } catch {
            // Ignore if chart does not support brush actions
        }
    }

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
                bottom: '0px',
            })
        container.append(chartEl)

        if (typeof ResizeObserver !== 'undefined' && chartEl[0]) {
            chartResizeObserver = new ResizeObserver(() => {
                if (chart && container?.css('display') !== 'none') {
                    chart.resize()
                }
            })
            chartResizeObserver.observe(chartEl[0])
        }

        if (
            typeof MutationObserver !== 'undefined' &&
            typeof document !== 'undefined' &&
            document.documentElement
        ) {
            themeObserver = new MutationObserver(() => {
                if (
                    currentItem &&
                    currentData &&
                    container?.css('display') !== 'none'
                ) {
                    renderOption()
                }
            })
            themeObserver.observe(document.documentElement, {
                attributes: true,
                attributeFilter: ['data-theme-tone', 'data-theme'],
            })
        }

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
                background: 'var(--color-a, #1d1f20)',
                'border-top': '1px solid var(--color-a1-5, #2a2d2f)',
                display: 'none',
                'align-items': 'center',
                'justify-content': 'space-between',
                'font-size': '11px',
                color: 'var(--color-a5, #b4b8bb)',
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

    function setStatus(msg, opts = {}) {
        if (!statusEl) return
        const options =
            typeof opts === 'boolean' ? { showEditAction: opts } : opts || {}
        const showEdit = Boolean(options.showEditAction)
        const showZoom = Boolean(options.showZoomToLayer)
        const showLayerScope = Boolean(options.showSwitchToLayer)
        const hasAction = showEdit || showZoom || showLayerScope
        if (msg) {
            statusEl.css({
                display: 'flex',
                'pointer-events': hasAction ? 'auto' : 'none',
            })
            if (!statusRoot) {
                statusRoot = createRoot(statusEl[0])
            }
            const layerName = getCurrentLayerName()
            statusRoot.render(
                React.createElement(GraphEmptyState, {
                    message: msg,
                    canEdit:
                        showEdit &&
                        typeof hostApi?.openGraphEditor === 'function',
                    onEdit: () => openInlineEditor(),
                    canZoomToLayer:
                        showZoom &&
                        Boolean(layerName) &&
                        typeof hostApi?.zoomToLayer === 'function',
                    onZoomToLayer: () => hostApi?.zoomToLayer?.(layerName),
                    canSwitchToLayer: showLayerScope,
                    onSwitchToLayer: () => {
                        if (!currentItem?.config) return
                        currentItem.config = {
                            ...currentItem.config,
                            scope: 'layer',
                        }
                        hostApi?.saveGraphOverride?.(
                            layerName,
                            currentItem.graphId,
                            currentItem.config,
                            Boolean(currentItem.custom)
                        )
                        brushedIds = new Set()
                        setupListeners(currentItem.config)
                        loadAndRender()
                    },
                })
            )
        } else {
            statusEl.css({ display: 'none', 'pointer-events': 'none' })
            if (statusRoot) statusRoot.render(null)
        }
    }

    function openInlineEditor() {
        if (typeof hostApi?.openGraphEditor !== 'function' || !currentItem) return
        const applyConfig = ({ config: nextCfg }) => {
            if (!currentItem || !nextCfg) return
            const prevCfg = currentItem.config || {}
            const nextType =
                nextCfg.chartType ||
                nextCfg.type ||
                prevCfg.chartType ||
                'scatter'
            const axisOrTypeChanged =
                nextType !== (prevCfg.chartType || prevCfg.type) ||
                nextCfg.xField !== prevCfg.xField ||
                nextCfg.yField !== prevCfg.yField ||
                nextCfg.valueField !== prevCfg.valueField
            const merged = {
                ...prevCfg,
                ...nextCfg,
                chartType: nextType,
                source: nextCfg.source || prevCfg.source || 'geojson',
            }
            if (axisOrTypeChanged) {
                if (!nextCfg.xLabel) delete merged.xLabel
                if (!nextCfg.yLabel) delete merged.yLabel
                if (!nextCfg.xUnit) delete merged.xUnit
                if (!nextCfg.yUnit) delete merged.yUnit
            }
            currentItem.config = merged
            if (currentItem.custom && nextCfg.title) {
                currentItem.name = nextCfg.title
                hostApi?.onGraphItemUpdated?.(currentItem)
            }
            hostApi?.saveGraphOverride?.(
                getCurrentLayerName(),
                currentItem.graphId,
                currentItem.config,
                Boolean(currentItem.custom)
            )
            brushedIds = new Set()
            setupListeners(currentItem.config)
            loadAndRender()
        }
        const resetPreset = () => {
            if (!currentItem || currentItem.custom) return
            const baseCfg = hostApi?.resetGraphOverride?.(
                getCurrentLayerName(),
                currentItem.graphId
            )
            if (!baseCfg) return
            currentItem.config = { ...baseCfg }
            brushedIds = new Set()
            setupListeners(currentItem.config)
            loadAndRender()
        }
        hostApi.openGraphEditor(
            currentItem,
            applyConfig,
            applyConfig,
            () => updateCompareBar(),
            resetPreset
        )
        updateCompareBar()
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
            mapFocusActive = false
            restoreDimmedSublayers()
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
        if (!currentData) {
            if (selectionBarEl) selectionBarEl.css('display', 'none').empty()
            return
        }

        const config = currentItem?.config || {}
        const shownCount = Array.isArray(currentData.rows) ? currentData.rows.length : 0
        const totalCount =
            typeof currentData.totalCount === 'number' && currentData.totalCount > 0
                ? currentData.totalCount
                : shownCount
        const selectedCount = brushedIds.size

        if (selectedCount === 0 && !mapFocusActive) {
            if (selectionBarEl) selectionBarEl.css('display', 'none').empty()
            if (chartEl) chartEl.css('bottom', '0px')
            return
        }
        if (chartEl) chartEl.css('bottom', '26px')

        const isExpandedRows = Boolean(config.arrayProperty || config.expandCoordProperties)
        const labelText =
            selectedCount > 0
                ? `${selectedCount} / ${totalCount} selected`
                : isExpandedRows
                ? `${shownCount} row${shownCount === 1 ? '' : 's'}`
                : shownCount !== totalCount
                ? `Showing ${shownCount} / ${totalCount}`
                : `${shownCount} feature${shownCount === 1 ? '' : 's'}`

        const actions = $('<div>').css({ display: 'flex', gap: '4px', 'align-items': 'center' })

        if (selectedCount > 0 || mapFocusActive) {
            if (!selectionActionsDiv) {
                selectionActionsDiv = document.createElement('div')
                selectionActionsRoot = createRoot(selectionActionsDiv)
            }
            const onZoom =
                selectedCount > 0
                    ? () => {
                          const layerName = getCurrentLayerName()
                          if (!layerName) return
                          const { matched } = findLayersByIds(layerName, brushedIds)
                          fitMapToLayers(hostApi?.getMap(), matched)
                      }
                    : () => restoreMapHighlight(true)
            const onClear =
                selectedCount > 0
                    ? () => {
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
                      }
                    : () => {
                          restoreMapHighlight(true)
                          updateSelectionBar()
                      }
            selectionActionsRoot.render(
                React.createElement(GraphStatusActions, { onZoom, onClear })
            )
            actions.append(selectionActionsDiv)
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
        const hasRows =
            currentData?.kind === 'table'
                ? Array.isArray(currentData.rows) && currentData.rows.length > 0
                : currentData?.kind === 'tree'
                ? Boolean(currentData.root)
                : false
        const canCompare =
            currentData?.kind === 'table' &&
            supportsComparison &&
            (hasRows || comparisonGroups.length > 0 || overlayLayerNames.length > 0)
        const canBrush = chartType === 'scatter' && hasRows
        const brushActive = Boolean(currentItem?.config?.enableBrush)

        const actionSlot = !isSplitPane && typeof hostApi?.getActionSlot === 'function'
            ? hostApi.getActionSlot()
            : null

        if (actionSlot) {
            if (compareBarEl) compareBarEl.css('display', 'none').empty()
            const config = currentItem?.config || {}
            const hasFeature = Boolean(activeFeature)
            const activeScope = config.scope || 'layer'

            const availableOverlays = canCompare
                ? listOverlayableLayers(getCurrentLayerName(), config).filter(
                      (l) => !overlayLayerNames.includes(l.name)
                  )
                : []

            const overlayChips = canCompare
                ? overlayLayerNames.map((ovName) => {
                      const matchedGroup = overlayGroups.find(
                          (g) => g.id === `overlay-${ovName}`
                      )
                      return {
                          name: ovName,
                          label: getLayerDisplayName(ovName),
                          color: stableColorForKey(`overlay-${ovName}`),
                          inViewCount: matchedGroup?.rows?.length || 0,
                      }
                  })
                : []

            const pinChips = canCompare
                ? comparisonGroups.map((grp) => ({
                      id: grp.id,
                      label: grp.label,
                      color: grp.color || stableColorForKey(grp.id),
                  }))
                : []

            if (
                !actionRoot ||
                actionRootEl !== actionSlot[0] ||
                !actionMountDiv ||
                !actionSlot[0].contains(actionMountDiv)
            ) {
                if (actionRoot) {
                    try {
                        actionRoot.unmount()
                    } catch {
                        // Ignore unmount errors
                    }
                }
                actionSlot.empty()
                actionMountDiv = document.createElement('div')
                actionMountDiv.style.width = '100%'
                actionSlot[0].appendChild(actionMountDiv)
                actionRootEl = actionSlot[0]
                actionRoot = createRoot(actionMountDiv)
            }

            actionRoot.render(
                React.createElement(GraphActionBar, {
                    currentScope: activeScope,
                    hasFeature,
                    onChangeScope: (sc) => {
                        if (!currentItem?.config || currentItem.config.scope === sc) {
                            return
                        }
                        currentItem.config = { ...currentItem.config, scope: sc }
                        hostApi?.saveGraphOverride?.(
                            getCurrentLayerName(),
                            currentItem.graphId,
                            currentItem.config,
                            Boolean(currentItem.custom)
                        )
                        brushedIds = new Set()
                        setupListeners(currentItem.config)
                        loadAndRender()
                    },
                    canCompare,
                    canPin: hasRows && supportsComparison,
                    canBrush,
                    brushActive,
                    onToggleBrush: () => {
                        if (!currentItem?.config) return
                        const nextBrush = !currentItem.config.enableBrush
                        currentItem.config = {
                            ...currentItem.config,
                            enableBrush: nextBrush,
                        }
                        hostApi?.saveGraphOverride?.(
                            getCurrentLayerName(),
                            currentItem.graphId,
                            currentItem.config,
                            Boolean(currentItem.custom)
                        )
                        brushedIds = new Set()
                        if (!nextBrush) {
                            activateBrushCursor(false)
                            restoreMapHighlight(true)
                        }
                        renderOption()
                        if (nextBrush) {
                            activateBrushCursor(true)
                        }
                    },
                    overlayChips,
                    pinChips,
                    availableOverlayLayers: availableOverlays,
                    onPinSnapshot: () => pinCurrentSelection(),
                    onAddOverlay: (ovName) => {
                        if (!overlayLayerNames.includes(ovName)) {
                            overlayLayerNames = [...overlayLayerNames, ovName]
                            loadAndRender()
                        }
                    },
                    onRemoveOverlay: (ovName) => {
                        overlayLayerNames = overlayLayerNames.filter(
                            (n) => n !== ovName
                        )
                        loadAndRender()
                    },
                    onRemovePin: (pinId) => {
                        comparisonGroups = comparisonGroups.filter(
                            (g) => g.id !== pinId
                        )
                        renderOption()
                    },
                    onClearAllComparisons: () => {
                        comparisonGroups = []
                        overlayLayerNames = []
                        overlayGroups = []
                        loadAndRender()
                    },
                    canEdit: typeof hostApi?.openGraphEditor === 'function',
                    isEditorOpen: Boolean(hostApi?.isGraphEditorOpen?.()),
                    onOpenEdit: () => openInlineEditor(),
                    canExportCsv:
                        currentData?.kind === 'table' &&
                        currentData.rows?.length > 0,
                    onExportCsv: () => {
                        const baseRows =
                            brushedIds.size > 0
                                ? currentData.rows.filter((r) =>
                                      brushedIds.has(String(r.featureId))
                                  )
                                : currentData.rows
                        let exportRows = baseRows
                        if (comparisonGroups.length > 0 || overlayGroups.length > 0) {
                            const currentLabel = getLayerDisplayName(getCurrentLayerName())
                            exportRows = [
                                ...baseRows.map((r) => ({
                                    ...r,
                                    values: { series: currentLabel, ...(r.values || {}) },
                                })),
                                ...[...overlayGroups, ...comparisonGroups].flatMap((g) =>
                                    (g.rows || []).map((r) => ({
                                        ...r,
                                        values: { series: g.label, ...(r.values || {}) },
                                    }))
                                ),
                            ]
                        }
                        const csv = rowsToCsv(exportRows, currentItem?.config || {})
                        const cleanName = String(
                            currentItem?.name || 'graph'
                        ).replace(/\s*\[Graph\]\s*$/i, '')
                        const slug = cleanName
                            .replace(/[^a-z0-9_-]+/gi, '_')
                            .replace(/^_+|_+$/g, '')
                        triggerDownload(
                            `${slug || 'graph'}.csv`,
                            csv,
                            'text/csv;charset=utf-8'
                        )
                    },
                    canExportPng: Boolean(chart) && hasRows,
                    onExportPng: () => {
                        try {
                            const theme = getGraphThemeColors()
                            const dataUrl = chart.getDataURL({
                                type: 'png',
                                pixelRatio: 2,
                                backgroundColor: theme.canvasBg || '#1d1f20',
                            })
                            const a = document.createElement('a')
                            const cleanName = String(
                                currentItem?.name || 'graph'
                            ).replace(/\s*\[Graph\]\s*$/i, '')
                            const featSuffix =
                                (currentItem?.config?.scope || 'feature') === 'feature' &&
                                activeFeature?.properties?.name
                                    ? `_${activeFeature.properties.name}`
                                    : ''
                            const slug = `${cleanName}${featSuffix}`
                                .replace(/[^a-z0-9_-]+/gi, '_')
                                .replace(/^_+|_+$/g, '')
                            a.href = dataUrl
                            a.download = `${slug || 'graph'}.png`
                            document.body.appendChild(a)
                            a.click()
                            document.body.removeChild(a)
                        } catch {
                            // Ignore export errors in headless environments
                        }
                    },
                })
            )
            hostApi?.setActionStripVisible?.(true)
            return
        }

        if (!compareBarEl) return
        compareBarEl.css('display', 'none').empty()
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
            const layerDisplay = getLayerDisplayName(getCurrentLayerName())
            const scope = config.scope || 'feature'
            const isFeatureScoped = scope === 'feature' && !activeFeature
            const isViewportEmpty = scope === 'viewport'
            const emptyMsg = isFeatureScoped
                ? `Click a feature on ${layerDisplay} to view this graph.`
                : isViewportEmpty
                ? `No features from ${layerDisplay} in the current map view.`
                : `No data available for ${layerDisplay}.`
            setStatus(emptyMsg, {
                showEditAction: !isFeatureScoped,
                showZoomToLayer: isViewportEmpty || !isFeatureScoped,
                showSwitchToLayer: isFeatureScoped || isViewportEmpty,
            })
            return
        }

        setStatus(null)
        const activeFeatName =
            (config.scope || 'feature') === 'feature' && activeFeature
                ? (config.labelField &&
                      getProp(activeFeature.properties, config.labelField)) ||
                  activeFeature.properties?.name ||
                  activeFeature.properties?.title ||
                  activeFeature.properties?.STN ||
                  getFeatureId(activeFeature, config.idField) ||
                  null
                : null
        const resolvedConfig = {
            ...config,
            ...(config.imageUrl
                ? { imageUrl: resolveMissionUrl(config.imageUrl) }
                : {}),
            ...(activeFeatName && !config.subtitle
                ? { subtitle: String(activeFeatName) }
                : {}),
        }
        const option = registry.buildOption(
            chartType,
            currentData,
            {
                activeFeature,
                hoveredFeature,
                timeState: getCurrentTimeState(),
                comparisonGroups: allComparisonGroups,
                currentLabel:
                    (activeFeatName && String(activeFeatName)) ||
                    getLayerDisplayName(getCurrentLayerName()),
            },
            resolvedConfig
        )
        instance.setOption(option, { notMerge: true })
        instance.resize()
        if (chartType === 'scatter' && config.enableBrush === true) {
            activateBrushCursor(true)
        }
        if (brushedIds.size > 0) {
            const layerName = getCurrentLayerName()
            if (layerName) {
                const { matched, all } = findLayersByIds(layerName, brushedIds)
                if (matched.length > 0) {
                    applyMapFocus(layerName, matched, all)
                }
            }
            updateSelectionBar()
        }
    }

    async function loadAndRender() {
        if (!currentItem) return
        const token = ++requestToken
        const config = currentItem.config || {}
        const layerName = getCurrentLayerName()
        const rootPath = window.mmgisglobal?.ROOT_PATH || ''
        const bounds = getMapBoundsObject(hostApi?.getMap())
        const timeState = getCurrentTimeState()

        const activeGlobalCoordProps = getLayerGlobalCoordProperties(
            layerName,
            getLeafletLayerGroup(layerName)
        )
        const enrichedActiveFeature =
            activeFeature &&
            activeGlobalCoordProps &&
            !Array.isArray(activeFeature.properties?.coord_properties)
                ? { ...activeFeature, _coord_properties: activeGlobalCoordProps }
                : activeFeature

        hostApi?.setLoading('Loading', true)
        try {
            const data = await acquireGraphData(config, {
                activeFeature: enrichedActiveFeature,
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
            currentData = null
            overlayGroups = []
            hostApi?.setLoading('Loading', false)
            if (chart) chart.clear()
            setStatus(err?.message || 'Failed to load graph data.')
        }
    }

    function teardownListeners() {
        if (layerUpdateDebounceTimer) {
            clearTimeout(layerUpdateDebounceTimer)
            layerUpdateDebounceTimer = null
        }
        if (TimeControl?.unsubscribe) {
            TimeControl.unsubscribe(timeSubscriptionId)
        }
        const map = hostApi?.getMap()?.map
        if (map && moveEndHandler) {
            map.off('moveend', moveEndHandler)
            map.off('zoomend', moveEndHandler)
            map.off('resize', moveEndHandler)
            moveEndHandler = null
        }
        if (mapResizeObserver) {
            mapResizeObserver.disconnect()
            mapResizeObserver = null
        }
        if (layerDataUpdatedHandler && typeof document !== 'undefined') {
            document.removeEventListener(
                'layerDataUpdated',
                layerDataUpdatedHandler
            )
            layerDataUpdatedHandler = null
        }
    }

    function setupListeners(config) {
        teardownListeners()

        const temporalMode = config.temporalMode || 'none'
        if ((temporalMode !== 'none' || config.layerTimeEnabled) && TimeControl?.subscribe) {
            TimeControl.subscribe(timeSubscriptionId, () => {
                loadAndRender()
            })
        }

        const map = hostApi?.getMap()?.map
        if (config.scope === 'viewport' && map) {
            moveEndHandler = () => {
                loadAndRender()
            }
            map.on('moveend', moveEndHandler)
            map.on('zoomend', moveEndHandler)
            map.on('resize', moveEndHandler)
            const mapEl =
                typeof map.getContainer === 'function'
                    ? map.getContainer()
                    : null
            if (mapEl && typeof ResizeObserver !== 'undefined') {
                mapResizeObserver = new ResizeObserver(moveEndHandler)
                mapResizeObserver.observe(mapEl)
            }
        }

        if (typeof document !== 'undefined') {
            const norm = (name) =>
                name && typeof L_.asLayerUUID === 'function'
                    ? L_.asLayerUUID(name)
                    : name
            layerDataUpdatedHandler = (e) => {
                const updatedLayer = norm(e?.detail?.layerName)
                if (!updatedLayer) return
                const activeLayer = norm(getCurrentLayerName())
                const matchesOverlay = overlayLayerNames.some(
                    (ov) => norm(ov) === updatedLayer
                )
                if (updatedLayer === activeLayer || matchesOverlay) {
                    if (layerUpdateDebounceTimer) {
                        clearTimeout(layerUpdateDebounceTimer)
                    }
                    layerUpdateDebounceTimer = setTimeout(() => {
                        layerUpdateDebounceTimer = null
                        loadAndRender()
                    }, 30)
                }
            }
            document.addEventListener(
                'layerDataUpdated',
                layerDataUpdatedHandler
            )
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

        if (item?.openEditorOnShow && !isSplitPane) {
            delete item.openEditorOnShow
            if (!hostApi?.isGraphEditorOpen?.()) {
                openInlineEditor()
            }
        }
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
        const scope = item?.config?.scope || 'feature'
        if (scope === 'feature') {
            loadAndRender()
            return
        }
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

    function unmountAuxRoots() {
        if (actionRoot) {
            try {
                actionRoot.unmount()
            } catch {
                // Ignore unmount errors
            }
            actionRoot = null
            actionRootEl = null
            actionMountDiv = null
        }
        if (selectionActionsRoot) {
            try {
                selectionActionsRoot.unmount()
            } catch {
                // Ignore unmount errors
            }
            selectionActionsRoot = null
            selectionActionsDiv = null
        }
    }

    function hide() {
        requestToken += 1
        hostApi?.setLoading('Loading', false)
        brushedIds = new Set()
        hoveredFeature = null
        restoreMapHighlight(true)
        teardownListeners()
        unmountAuxRoots()
        if (container) container.css('display', 'none')
    }

    function resize() {
        if (chart) {
            chart.resize()
        }
    }

    function dispose() {
        hide()
        if (chartResizeObserver) {
            chartResizeObserver.disconnect()
            chartResizeObserver = null
        }
        if (themeObserver) {
            themeObserver.disconnect()
            themeObserver = null
        }
        if (statusRoot) {
            try {
                statusRoot.unmount()
            } catch {
                // Ignore unmount errors
            }
            statusRoot = null
        }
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
