import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import L from 'leaflet'
import * as echarts from 'echarts'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'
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
    GraphStatusActions,
    GraphEmptyState,
    GraphQuickSwitchBar,
} from '../ui/GraphControls'

let rendererInstanceSeq = 0
const layerSelectionStore = new Map() // layerName -> Set<string> (persists brushed subset across presets)

function hasPerFeatureSeriesData(feature, config = {}) {
    if (!feature) return false
    if (
        config.arrayProperty ||
        config.expandCoordProperties ||
        config.dataUrl ||
        config.source === 'dataset' ||
        config.source === 'geodataset'
    ) {
        return true
    }
    if (
        Array.isArray(feature.properties?._dataset?.results) &&
        feature.properties._dataset.results.length > 0
    ) {
        return true
    }
    if (
        Array.isArray(feature.properties?.coord_properties) &&
        feature.properties.coord_properties.length > 0
    ) {
        return true
    }
    if (
        Array.isArray(feature._coord_properties) &&
        feature._coord_properties.length > 0
    ) {
        return true
    }
    const props = feature.properties
    if (props && typeof props === 'object') {
        for (const v of Object.values(props)) {
            if (Array.isArray(v) && v.length > 1) return true
        }
    }
    return false
}

function getFeatureScopeAvailability(config = {}, feature = null) {
    if (!feature) {
        return {
            canUse: false,
            reason: 'Click a feature on the map to enable Selected Feature scope',
        }
    }
    if ((config.scope || 'layer') === 'feature') {
        return { canUse: true, reason: null }
    }
    if (hasPerFeatureSeriesData(feature, config)) {
        return { canUse: true, reason: null }
    }
    return {
        canUse: false,
        reason: 'Layer distribution chart — click a map feature to highlight it against the full layer',
    }
}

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

export function getLayerGlobalCoordProperties(layerName, leafletLayer) {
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

export function getLeafletLayerFeatures(layerName) {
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
        const currentZoom =
            typeof leafletMap.getZoom === 'function' ? leafletMap.getZoom() : 12
        leafletMap.setView(layers[0].getLatLng(), Math.max(currentZoom, 12))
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
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const header = keys.map(escapeCell).join(',')
    const lines = flatRows.map((r) => keys.map((k) => escapeCell(r[k])).join(','))
    return [header, ...lines].join('\n')
}

export function createGraphRenderer(registry = defaultGraphRegistry) {
    const timeSubscriptionId = `viewer_graph_renderer_${++rendererInstanceSeq}`
    let container = null
    let chartEl = null
    let quickSwitchEl = null
    let quickSwitchRoot = null
    let selectionBarEl = null
    let statusEl = null
    let statusRoot = null
    let selectionActionsRoot = null
    let selectionActionsDiv = null
    let layerUpdateDebounceTimer = null
    let dataZoomDebounceTimer = null
    let syncingTimeFromZoom = false
    let syncingZoomTimer = null
    let chart = null
    let hostApi = null

    let currentItem = null
    let currentCtx = null
    let currentData = null
    let activeFeature = null
    let hoveredFeature = null
    let brushedIds = new Set()
    let brushedRowFilter = null
    let brushedPointCount = 0
    let clearingSelection = false
    let clearSuppressTimer = null
    let hoverHighlightActive = false
    let mapFocusActive = false
    const dimmedSublayers = new Map()
    let requestToken = 0
    let moveEndHandler = null
    let moveEndDebounceTimer = null
    let mapResizeObserver = null
    let timeUIObserver = null
    let timeUIResizeObserver = null
    let timeUITransitionHandler = null
    let timeUITimer = null
    let chartResizeObserver = null
    let themeObserver = null
    let layerDataUpdatedHandler = null
    const treeCache = new Map()
    const datasetCache = new Map()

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
        container = $('<div>')
            .attr('id', 'viewerGraph')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
                background: 'var(--color-n, var(--color-a))',
            })
        viewerEl.append(container)

        quickSwitchEl = $('<div>')
            .attr('id', 'viewerGraphQuickSwitch')
            .css({
                position: 'absolute',
                top: '4px',
                left: '0',
                right: '0',
                display: 'none',
                'z-index': '3',
            })
        container.append(quickSwitchEl)

        chartEl = $('<div>')
            .attr('id', 'viewerGraphCanvas')
            .css({
                position: 'absolute',
                top: '4px',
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

        selectionBarEl = $('<div>')
            .attr('id', 'viewerGraphSelectionBar')
            .attr('class', 'viewerGraphFloatingSelectionBar')
            .css({
                position: 'absolute',
                top: '10px',
                right: '12px',
                display: 'none',
                'align-items': 'center',
                'justify-content': 'center',
                'z-index': 45,
                'pointer-events': 'auto',
            })
            .on('mousedown pointerdown click', (e) => {
                e.stopPropagation()
            })
        container.append(selectionBarEl)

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

    function openInlineEditor(opts = {}) {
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
            const merged = {}
            // Preserve non-editor preset bindings only if absent from nextCfg
            for (const key of [
                'source',
                'dataset',
                'geodataset',
                'joinKey',
                'featureJoinKey',
                'idField',
                'nodeIdField',
                'arrayProperty',
                'layer',
                'layers',
                'subtitle',
                'units',
                'timeField',
                'temporalMode',
                'colorMap',
                'seriesOrder',
                'tooltipFields',
                'xFieldOptions',
                'colorFieldOptions',
            ]) {
                if (prevCfg[key] !== undefined && nextCfg[key] === undefined) {
                    merged[key] = prevCfg[key]
                }
            }
            for (const [k, v] of Object.entries(nextCfg)) {
                if (v !== undefined) {
                    merged[k] = v
                }
            }
            merged.chartType = nextType
            merged.type = nextType
            merged.source = nextCfg.source || prevCfg.source || 'geojson'
            merged.scope = prevCfg.scope || nextCfg.scope || 'layer'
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
        const editorExtra =
            currentItem?.config?.source === 'dataset' &&
            Array.isArray(currentData?.rows) &&
            currentData.rows.length > 0
                ? { datasetRows: currentData.rows }
                : null
        if (opts.forceReopen && hostApi?.isGraphEditorOpen?.()) {
            // Toggle closed then immediately reopen so the editor syncs to the restored preset config
            hostApi.openGraphEditor(currentItem, applyConfig, () => {}, editorExtra)
        }
        hostApi.openGraphEditor(
            currentItem,
            applyConfig,
            () => updateActionBar(),
            editorExtra
        )
        updateActionBar()
    }

    function updateQuickSwitchBar() {
        if (!quickSwitchEl) return
        const config = currentItem?.config || {}
        const xOpts = Array.isArray(config.xFieldOptions)
            ? config.xFieldOptions
            : []
        const colorOpts = Array.isArray(config.colorFieldOptions)
            ? config.colorFieldOptions
            : []
        const hasAny = xOpts.length > 1 || colorOpts.length > 1
        const baseTop = 4
        if (!hasAny) {
            quickSwitchEl.css('display', 'none')
            if (chartEl) chartEl.css('top', `${baseTop}px`)
            return
        }
        if (!quickSwitchRoot) {
            quickSwitchRoot = createRoot(quickSwitchEl[0])
        }
        quickSwitchEl.css({ display: 'block', top: `${baseTop}px` })
        if (chartEl) chartEl.css('top', `${baseTop + 34}px`)
        quickSwitchRoot.render(
            React.createElement(GraphQuickSwitchBar, {
                xFieldOptions: xOpts,
                activeXField: config.xField || config.timeField || null,
                onChangeXField: (field, opt) => {
                    if (!currentItem?.config || !field) return
                    const nextCfg = {
                        ...currentItem.config,
                        xField: field,
                    }
                    if (opt?.label) nextCfg.xLabel = opt.label
                    else delete nextCfg.xLabel
                    if (opt?.unit) nextCfg.xUnit = opt.unit
                    else delete nextCfg.xUnit
                    currentItem.config = nextCfg
                    hostApi?.saveGraphOverride?.(
                        getCurrentLayerName(),
                        currentItem.graphId,
                        currentItem.config,
                        Boolean(currentItem.custom)
                    )
                    renderOption()
                },
                colorFieldOptions: colorOpts,
                activeColorField: config.colorField || null,
                onChangeColorField: (field, opt) => {
                    if (!currentItem?.config || !field) return
                    const nextCfg = {
                        ...currentItem.config,
                        colorField: field,
                    }
                    if (opt?.label) nextCfg.colorLabel = opt.label
                    else delete nextCfg.colorLabel
                    currentItem.config = nextCfg
                    hostApi?.saveGraphOverride?.(
                        getCurrentLayerName(),
                        currentItem.graphId,
                        currentItem.config,
                        Boolean(currentItem.custom)
                    )
                    renderOption()
                },
            })
        )
    }

    function getCurrentLayerName() {
        return currentItem?.layerName || currentCtx?.layer?.options?.layerName || null
    }

    function findLayersByIds(layerName, idSet) {
        const group = getLeafletLayerGroup(layerName)
        const uuid =
            typeof L_.asLayerUUID === 'function'
                ? L_.asLayerUUID(layerName) || layerName
                : layerName
        const layerData =
            L_.layers?.data?.[layerName] || L_.layers?.data?.[uuid] || null
        const config = currentItem?.config || {}
        const dataLinks = Array.isArray(layerData?.variables?.datasetLinks)
            ? layerData.variables.datasetLinks
            : []
        const matchedLink = dataLinks.find(
            (dl) =>
                dl?.dataset &&
                dl?.type !== 'images' &&
                (!config.dataset || dl.dataset === config.dataset)
        )
        const idField =
            config.nodeIdField ||
            config.featureJoinKey ||
            matchedLink?.prop ||
            config.idField ||
            null
        const attEntries = Object.values(
            L_.layers?.attachments?.[layerName] ||
                L_.layers?.attachments?.[uuid] ||
                {}
        )
        const attLayers = attEntries
            .map((att) => att?.layer)
            .filter(Boolean)

        const matched = []
        const all = []
        const collectFrom = (targetGroup) => {
            if (!targetGroup) return
            walkFeatureSublayers(targetGroup, (sub) => {
                all.push(sub)
                if (!idSet || idSet.size === 0) return
                const val = idField
                    ? getProp(sub.feature.properties, idField) ??
                      getFeatureId(sub.feature, idField)
                    : getFeatureId(sub.feature, idField)
                if (val == null) return
                const valStr = String(val)
                const vIdx = sub.feature?.properties?._vertexIndex
                if (
                    (vIdx != null && idSet.has(`${valStr}::${vIdx}`)) ||
                    idSet.has(valStr)
                ) {
                    matched.push(sub)
                }
            })
        }

        if (config.arrayProperty === '$coord_properties' && attLayers.length > 0) {
            for (const attLayer of attLayers) collectFrom(attLayer)
        }
        if (all.length === 0 && group) {
            collectFrom(group)
        }
        if (all.length === 0 && attLayers.length > 0) {
            for (const attLayer of attLayers) collectFrom(attLayer)
        }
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

    function handleBrushSelection(ids, rowFilter = null, pointCount = 0) {
        brushedIds = new Set(ids)
        brushedRowFilter = rowFilter
        brushedPointCount = pointCount || 0
        const layerName = getCurrentLayerName()
        if (layerName) {
            if (brushedIds.size > 0) {
                layerSelectionStore.set(layerName, new Set(brushedIds))
                const { matched, all } = findLayersByIds(layerName, brushedIds)
                applyMapFocus(layerName, matched, all)
            } else {
                layerSelectionStore.delete(layerName)
                restoreMapHighlight(true)
            }
        }
        updateSelectionBar()
    }

    function clearAllBrushesAndSelection() {
        clearingSelection = true
        if (clearSuppressTimer) clearTimeout(clearSuppressTimer)
        clearSuppressTimer = setTimeout(() => {
            clearingSelection = false
            clearSuppressTimer = null
        }, 250)

        const layerName = getCurrentLayerName()
        brushedIds = new Set()
        brushedRowFilter = null
        brushedPointCount = 0
        if (layerName) {
            layerSelectionStore.delete(layerName)
        }
        if (chart) {
            try {
                chart.dispatchAction({ type: 'brush', areas: [] })
            } catch {
                // Ignore if chart has no Cartesian brush component
            }
            try {
                const opt = chart.getOption()
                const pAxes = opt?.parallelAxis
                if (Array.isArray(pAxes) && pAxes.length > 0) {
                    pAxes.forEach((ax, idx) => {
                        chart.dispatchAction({
                            type: 'axisAreaSelect',
                            parallelAxisId: ax?.id ?? idx,
                            intervals: [],
                        })
                    })
                }
            } catch {
                // Ignore if chart has no parallelAxis component
            }
        }
        restoreMapHighlight(true)
        renderOption()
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
            if (clearingSelection) return
            const batch = params?.batch?.[0]
            if (!batch || !Array.isArray(batch.selected)) return
            const opt = chart.getOption()
            const ids = new Set()
            const brushedDatums = []
            let hasAnyArea = Array.isArray(batch.areas) && batch.areas.length > 0
            if (hasAnyArea) {
                for (const sel of batch.selected) {
                    const seriesData = opt?.series?.[sel.seriesIndex]?.data || []
                    for (const dataIdx of sel.dataIndex || []) {
                        const datum = seriesData[dataIdx]
                        if (datum) brushedDatums.push(datum)
                        if (datum?.featureId != null) ids.add(String(datum.featureId))
                        if (Array.isArray(datum?.featureIds)) {
                            for (const fid of datum.featureIds) {
                                if (fid != null) ids.add(String(fid))
                            }
                        }
                    }
                }
            }
            let rowFilter = null
            if (brushedDatums.length > 0 && Array.isArray(currentData?.rows)) {
                const cfg = currentItem?.config || {}
                const ct = cfg.chartType || cfg.type || ''
                const isXYPointChart =
                    ct === 'scatter' ||
                    ct === 'line' ||
                    ct === 'image-overlay' ||
                    ct === 'imageOverlay'
                const xKey = cfg.xField || cfg.timeField
                const yKey = cfg.yField
                const exactCoords = new Set()
                let hasXYCoords = false
                if (isXYPointChart && xKey && yKey) {
                    for (const d of brushedDatums) {
                        if (Array.isArray(d.value) && d.value.length >= 2) {
                            exactCoords.add(`${d.featureId ?? ''}::${d.value[0]}::${d.value[1]}`)
                            hasXYCoords = true
                        }
                    }
                }
                if (hasXYCoords) {
                    rowFilter = (r) => {
                        const rawX = getProp(r.values, xKey)
                        const rawY = getProp(r.values, yKey)
                        const rx = Number(rawX)
                        const ry = Number(rawY)
                        if (
                            exactCoords.has(`${r.featureId ?? ''}::${rx}::${ry}`) ||
                            exactCoords.has(`${r.featureId ?? ''}::${rawX}::${rawY}`)
                        ) {
                            return true
                        }
                        if (typeof rawX === 'string') {
                            const parsedMs = Date.parse(rawX)
                            if (
                                Number.isFinite(parsedMs) &&
                                exactCoords.has(`${r.featureId ?? ''}::${parsedMs}::${ry}`)
                            ) {
                                return true
                            }
                        }
                        return false
                    }
                }
            }
            handleBrushSelection(ids, rowFilter, brushedDatums.length)
        })
        chart.on('axisareaselected', () => {
            if (clearingSelection || !chart || !currentData?.rows?.length) return
            try {
                const model = chart.getModel()
                const opt = chart.getOption()
                let hasAnyActiveInterval = false
                if (typeof model?.eachComponent === 'function') {
                    model.eachComponent('parallelAxis', (axisModel) => {
                        if (
                            Array.isArray(axisModel?.activeIntervals) &&
                            axisModel.activeIntervals.length > 0
                        ) {
                            hasAnyActiveInterval = true
                        }
                    })
                    if (!hasAnyActiveInterval) {
                        handleBrushSelection(new Set())
                        return
                    }
                }
                const seriesList = Array.isArray(opt?.series) ? opt.series : []
                let totalItems = 0
                let totalActive = 0
                const ids = new Set()
                for (let sIdx = 0; sIdx < seriesList.length; sIdx++) {
                    const seriesModel = model?.getSeriesByIndex?.(sIdx)
                    if (
                        !seriesModel ||
                        typeof seriesModel.getRawIndicesByActiveState !== 'function'
                    ) {
                        continue
                    }
                    const seriesData = seriesList[sIdx]?.data || []
                    const activeIndices =
                        seriesModel.getRawIndicesByActiveState('active') || []
                    totalItems += seriesData.length
                    totalActive += activeIndices.length
                    for (const idx of activeIndices) {
                        const datum = seriesData[idx]
                        if (datum?.featureId != null) {
                            ids.add(String(datum.featureId))
                        }
                        if (Array.isArray(datum?.featureIds)) {
                            for (const fid of datum.featureIds) {
                                if (fid != null) ids.add(String(fid))
                            }
                        }
                    }
                }
                if (totalItems === 0 || totalActive === totalItems) {
                    handleBrushSelection(new Set())
                    return
                }
                handleBrushSelection(ids)
            } catch {
                // Ignore if ECharts internal model API differs
            }
        })
        chart.on('datazoom', (params) => {
            if (
                !chart ||
                !TimeControl?.enabled ||
                typeof TimeControl.setTime !== 'function'
            ) {
                return
            }
            const config = currentItem?.config || {}
            const opt = chart.getOption()
            const xAxis0 = Array.isArray(opt?.xAxis) ? opt.xAxis[0] : opt?.xAxis
            const isTimeAxis =
                xAxis0?.type === 'time' ||
                Boolean(config.timeField) ||
                config.temporalMode === 'over-time'
            if (!isTimeAxis) return

            const dz = Array.isArray(params?.batch)
                ? params.batch[0]
                : params
            const dzOpt = Array.isArray(opt?.dataZoom) ? opt.dataZoom[0] : null
            let startMs = Number(dz?.startValue ?? dzOpt?.startValue)
            let endMs = Number(dz?.endValue ?? dzOpt?.endValue)

            if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
                const startPct = Number(dz?.start ?? dzOpt?.start)
                const endPct = Number(dz?.end ?? dzOpt?.end)
                const tField = config.timeField || config.xField
                if (
                    Number.isFinite(startPct) &&
                    Number.isFinite(endPct) &&
                    tField &&
                    Array.isArray(currentData?.rows)
                ) {
                    let minT = Infinity
                    let maxT = -Infinity
                    for (const row of currentData.rows) {
                        const raw = getProp(row.values, tField)
                        const ts =
                            typeof raw === 'number'
                                ? raw
                                : raw != null
                                ? Date.parse(String(raw))
                                : NaN
                        if (Number.isFinite(ts)) {
                            if (ts < minT) minT = ts
                            if (ts > maxT) maxT = ts
                        }
                    }
                    if (Number.isFinite(minT) && Number.isFinite(maxT) && maxT > minT) {
                        startMs = minT + ((maxT - minT) * startPct) / 100
                        endMs = minT + ((maxT - minT) * endPct) / 100
                    }
                }
            }
            if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
                return
            }
            if (dataZoomDebounceTimer) clearTimeout(dataZoomDebounceTimer)
            dataZoomDebounceTimer = setTimeout(() => {
                dataZoomDebounceTimer = null
                syncingTimeFromZoom = true
                if (syncingZoomTimer) clearTimeout(syncingZoomTimer)
                try {
                    TimeControl.setTime(
                        new Date(startMs).toISOString(),
                        new Date(endMs).toISOString(),
                        false
                    )
                } catch {
                    // Ignore TimeControl sync errors
                } finally {
                    syncingZoomTimer = setTimeout(() => {
                        syncingZoomTimer = null
                        syncingTimeFromZoom = false
                    }, 600)
                }
            }, 150)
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

        const shownCount = Array.isArray(currentData.rows) ? currentData.rows.length : 0
        const totalCount =
            typeof currentData.totalCount === 'number' && currentData.totalCount > 0
                ? currentData.totalCount
                : shownCount
        const selectedCount =
            brushedRowFilter && brushedPointCount > 0
                ? brushedPointCount
                : brushedIds.size

        if (selectedCount === 0 && !mapFocusActive) {
            if (selectionBarEl) selectionBarEl.css('display', 'none').empty()
            if (chartEl) chartEl.css('bottom', '0px')
            return
        }
        if (chartEl) chartEl.css('bottom', '0px')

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
                ? () => clearAllBrushesAndSelection()
                : () => {
                      restoreMapHighlight(true)
                      updateSelectionBar()
                  }
        selectionActionsRoot.render(
            React.createElement(GraphStatusActions, {
                selectedCount,
                totalCount,
                onZoom,
                onClear,
            })
        )

        if (!selectionBarEl) return
        selectionBarEl.css('display', 'flex').empty()
        selectionBarEl.append(selectionActionsDiv)
    }

    function updateActionBar() {
        const hasRows =
            currentData?.kind === 'table'
                ? Array.isArray(currentData.rows) && currentData.rows.length > 0
                : currentData?.kind === 'tree'
                ? Boolean(currentData.root)
                : false

        if (typeof hostApi?.setGraphHeroActions === 'function') {
            const config = currentItem?.config || {}
            const hasFeature = Boolean(activeFeature)
            const activeScope = config.scope || 'layer'
            const featureAvail = getFeatureScopeAvailability(
                config,
                activeFeature
            )
            hostApi.setGraphHeroActions({
                currentScope: activeScope,
                hasFeature,
                canUseFeatureScope: featureAvail.canUse,
                featureScopeDisabledReason: featureAvail.reason,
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
                    updateActionBar()
                    setupListeners(currentItem.config)
                    loadAndRender()
                },
                canEdit: typeof hostApi?.openGraphEditor === 'function',
                isEditorOpen: Boolean(hostApi?.isGraphEditorOpen?.()),
                onOpenEdit: () => openInlineEditor(),
                onRefresh: () => {
                    if (!currentItem) return
                    const layerName = getCurrentLayerName()
                    const defaultCfg = hostApi?.resetGraphToDefault?.(
                        layerName,
                        currentItem.graphId
                    )
                    if (defaultCfg) {
                        currentItem.config = defaultCfg
                        currentItem._resetSeq = (currentItem._resetSeq || 0) + 1
                        if (defaultCfg.title && !currentItem.custom) {
                            currentItem.name = defaultCfg.title
                        }
                        hostApi?.onGraphItemUpdated?.(currentItem)
                    }
                    clearAllBrushesAndSelection()
                    if (hostApi?.isGraphEditorOpen?.()) {
                        openInlineEditor({ forceReopen: true })
                    }
                    setupListeners(currentItem.config || {})
                    loadAndRender()
                },
                canExportCsv:
                    currentData?.kind === 'table' &&
                    currentData.rows?.length > 0,
                onExportCsv: () => {
                    const exportRows =
                        brushedIds.size > 0
                            ? currentData.rows.filter((r) =>
                                  brushedRowFilter
                                      ? brushedRowFilter(r)
                                      : brushedIds.has(String(r.featureId))
                              )
                            : currentData.rows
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
        }
    }

    function renderOption() {
        if (!currentItem || !currentData) return
        const instance = ensureChart()
        if (!instance) return

        const config = currentItem.config || {}
        const chartType = config.chartType || config.type || 'line'

        updateActionBar()
        updateQuickSwitchBar()
        updateSelectionBar()

        if (
            (currentData.kind === 'table' &&
                currentData.rows.length === 0) ||
            (currentData.kind === 'tree' &&
                (!currentData.root ||
                    (Array.isArray(currentData.root.children) &&
                        currentData.root.children.length === 0 &&
                        !currentData.root.value)))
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
        }
        const option = registry.buildOption(
            chartType,
            currentData,
            {
                activeFeature,
                hoveredFeature,
                selectedFeatureIds:
                    brushedIds.size > 0 ? Array.from(brushedIds) : undefined,
                timeState: getCurrentTimeState(),
                currentLabel:
                    (activeFeatName && String(activeFeatName)) ||
                    getLayerDisplayName(getCurrentLayerName()),
            },
            resolvedConfig
        )
        instance.setOption(option, { notMerge: true })
        instance.resize()
        if (
            (chartType === 'scatter' ||
                chartType === 'bar' ||
                chartType === 'histogram') &&
            config.enableBrush === true
        ) {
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

        const layerUuid =
            typeof L_.asLayerUUID === 'function'
                ? L_.asLayerUUID(layerName) || layerName
                : layerName
        const layerDatasetLinks =
            L_.layers?.data?.[layerName]?.variables?.datasetLinks ||
            L_.layers?.data?.[layerUuid]?.variables?.datasetLinks ||
            null

        hostApi?.setLoading('Loading', true)
        try {
            const data = await acquireGraphData(config, {
                activeFeature: enrichedActiveFeature,
                layerFeatures: getLeafletLayerFeatures(layerName),
                datasetLinks: layerDatasetLinks,
                bounds,
                timeState,
                rootPath,
                treeCache,
                datasetCache,
                resolveUrl: resolveMissionUrl,
            })
            if (token !== requestToken) return

            currentData = data
            hostApi?.setLoading('Loading', false)
            renderOption()
        } catch (err) {
            if (token !== requestToken) return
            console.error('Viewer GraphRenderer failed to load data:', err)
            currentData = null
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
        if (dataZoomDebounceTimer) {
            clearTimeout(dataZoomDebounceTimer)
            dataZoomDebounceTimer = null
        }
        if (TimeControl?.unsubscribe) {
            TimeControl.unsubscribe(timeSubscriptionId)
        }
        if (moveEndDebounceTimer) {
            clearTimeout(moveEndDebounceTimer)
            moveEndDebounceTimer = null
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
        if (timeUIObserver) {
            timeUIObserver.disconnect()
            timeUIObserver = null
        }
        if (timeUIResizeObserver) {
            timeUIResizeObserver.disconnect()
            timeUIResizeObserver = null
        }
        if (timeUITransitionHandler && typeof document !== 'undefined') {
            const el = document.getElementById('timeUI')
            if (el) {
                el.removeEventListener('transitionend', timeUITransitionHandler)
            }
            timeUITransitionHandler = null
        }
        if (timeUITimer) {
            clearTimeout(timeUITimer)
            timeUITimer = null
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
                if (syncingTimeFromZoom) return
                loadAndRender()
            })
        }

        const map = hostApi?.getMap()?.map
        if (config.scope === 'viewport' && map) {
            moveEndHandler = () => {
                if (config.source === 'dataset') {
                    if (moveEndDebounceTimer) clearTimeout(moveEndDebounceTimer)
                    moveEndDebounceTimer = setTimeout(() => {
                        moveEndDebounceTimer = null
                        loadAndRender()
                    }, 120)
                } else {
                    loadAndRender()
                }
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
            const timeUIEl =
                typeof document !== 'undefined'
                    ? document.getElementById('timeUI')
                    : null
            if (timeUIEl) {
                const scheduleTimeUIRefresh = () => {
                    if (timeUITimer) clearTimeout(timeUITimer)
                    timeUITimer = setTimeout(() => {
                        timeUITimer = null
                        if (moveEndHandler) moveEndHandler()
                    }, 260)
                }
                if (typeof ResizeObserver !== 'undefined') {
                    timeUIResizeObserver = new ResizeObserver(scheduleTimeUIRefresh)
                    timeUIResizeObserver.observe(timeUIEl)
                }
                timeUITransitionHandler = () => {
                    if (timeUITimer) {
                        clearTimeout(timeUITimer)
                        timeUITimer = null
                    }
                    if (moveEndHandler) moveEndHandler()
                }
                timeUIEl.addEventListener('transitionend', timeUITransitionHandler)
                if (typeof MutationObserver !== 'undefined') {
                    timeUIObserver = new MutationObserver(scheduleTimeUIRefresh)
                    timeUIObserver.observe(timeUIEl, {
                        attributes: true,
                        attributeFilter: ['class', 'style'],
                    })
                }
            }
        }

        if (typeof document !== 'undefined') {
            const norm = (name) =>
                name && typeof L_.asLayerUUID === 'function'
                    ? L_.asLayerUUID(name)
                    : name
            layerDataUpdatedHandler = (e) => {
                if (syncingTimeFromZoom) return
                const updatedLayer = norm(e?.detail?.layerName)
                if (!updatedLayer) return
                const activeLayer = norm(getCurrentLayerName())
                if (updatedLayer === activeLayer) {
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

        const prevLayerName = getCurrentLayerName()
        currentItem = item
        currentCtx = ctx
        const nextLayerName = getCurrentLayerName()
        brushedRowFilter = null
        brushedPointCount = 0
        if (nextLayerName && layerSelectionStore.has(nextLayerName)) {
            brushedIds = new Set(layerSelectionStore.get(nextLayerName))
        } else if (prevLayerName !== nextLayerName) {
            brushedIds = new Set()
        }
        activeFeature = ctx.feature || null
        hoveredFeature = null

        ensureChart()
        setupListeners(item.config || {})
        loadAndRender()

        if (item?.openEditorOnShow) {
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
        const normLayer = (n) =>
            typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(n) || n : n
        if (
            layerName &&
            layer?.options?.layerName &&
            normLayer(layer.options.layerName) !== normLayer(layerName)
        ) {
            return
        }
        hoveredFeature = feat
        renderOption()
    }

    function unmountAuxRoots() {
        if (selectionActionsRoot) {
            try {
                selectionActionsRoot.unmount()
            } catch {
                // Ignore unmount errors
            }
            selectionActionsRoot = null
            selectionActionsDiv = null
        }
        if (quickSwitchRoot) {
            try {
                quickSwitchRoot.unmount()
            } catch {
                // Ignore unmount errors
            }
            quickSwitchRoot = null
        }
    }

    function clearSelection() {
        brushedIds = new Set()
        brushedRowFilter = null
        brushedPointCount = 0
        hoveredFeature = null
        restoreMapHighlight(true)
        if (chart) {
            try {
                chart.dispatchAction({ type: 'brush', areas: [] })
            } catch {
                // Ignore if chart does not support brush actions
            }
        }
        updateSelectionBar()
    }

    function hide() {
        requestToken += 1
        hostApi?.setLoading('Loading', false)
        hostApi?.setGraphHeroActions?.(null)
        brushedIds = new Set()
        brushedRowFilter = null
        brushedPointCount = 0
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
        datasetCache.clear()
        treeCache.clear()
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
        clearSelection,
        resize,
        dispose,
    }
}
