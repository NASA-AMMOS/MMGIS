import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import F_ from '../Formulae_/Formulae_'
import L_ from '../Layers_/Layers_'
import LayerTypeRegistry from '../Layers_/registry/LayerTypeRegistry'

import { createViewerHost } from './ViewerHost'
import { createImageRenderer } from './renderers/ImageRenderer'
import { createPhotosphereRenderer } from './renderers/PhotosphereRenderer'
import { createModelRenderer } from './renderers/ModelRenderer'
import { createPDFRenderer } from './renderers/PDFRenderer'
import { createVideoRenderer } from './renderers/VideoRenderer'
import { createGifRenderer } from './renderers/GifRenderer'
import { createGraphRenderer } from './renderers/GraphRenderer'
import defaultGraphRegistry from './graph/GraphRegistry'
import {
    layerGraphsToItems,
    isLayerCustomGraphsEnabled,
    isLayerGraphable,
} from './graph/GraphConfig'
import {
    inspectLayerFields,
    buildDefaultConfigForType,
} from './graph/GraphBuilder'
import ViewerTopBar from './ui/ViewerTopBar'
import ViewerGraphsLanding from './ui/ViewerGraphsLanding'
import ViewerModeChooser from './ui/ViewerModeChooser'
import GraphBuilderView from './ui/GraphBuilderView'
import useUIStore from '../UserInterface_/store/uiStore'

import './Viewer_.css'

let L = window.L

const VIEWER_MODES = [
    {
        id: 'image',
        tag: 'IMG',
        label: 'Image',
        icon: 'mdi-image-outline',
        desc: 'Zoomable imagery',
    },
    {
        id: 'photosphere',
        tag: '360',
        label: '360°',
        icon: 'mdi-sphere',
        desc: '360° panorama',
    },
    {
        id: 'model',
        tag: '3D',
        label: '3D Model',
        icon: 'mdi-cube-outline',
        desc: 'Interactive 3D model',
    },
    {
        id: 'pdf',
        tag: 'PDF',
        label: 'PDF',
        icon: 'mdi-file-pdf-box',
        desc: 'PDF document',
    },
    {
        id: 'video',
        tag: 'VID',
        label: 'Video',
        icon: 'mdi-video-outline',
        desc: 'Video player',
    },
    {
        id: 'gif',
        tag: 'GIF',
        label: 'GIF',
        icon: 'mdi-file-gif-box',
        desc: 'Animated GIF',
    },
    {
        id: 'graph',
        tag: 'GRAPH',
        label: 'Graphs',
        icon: 'mdi-chart-scatter-plot',
        desc: 'Preset & custom charts',
    },
]

// Session-scoped graph overrides so feature clicks don't wipe live Scope / Edit changes
const sessionGraphOverrides = new Map() // key: `${layerName}::${graphId}` -> config
const sessionCustomGraphs = new Map() // key: layerName -> custom graph item

function getGraphOverrideKey(layerName, graphId) {
    return `${layerName || ''}::${graphId || ''}`
}

function applySessionOverridesToGraphItems(graphItems, layerName, layerData) {
    const out = (graphItems || []).map((it) => {
        const key = getGraphOverrideKey(layerName || it.layerName, it.graphId)
        const saved = sessionGraphOverrides.get(key)
        if (!saved) return it
        return {
            ...it,
            config: { ...(it.config || {}), ...saved },
        }
    })
    if (
        layerName &&
        sessionCustomGraphs.has(layerName) &&
        isLayerCustomGraphsEnabled(layerData)
    ) {
        const customItem = sessionCustomGraphs.get(layerName)
        if (!out.some((it) => it.graphId === customItem.graphId)) {
            out.push({
                ...customItem,
                config: { ...(customItem.config || {}) },
            })
        }
    }
    return out
}

let host = null
let resizeObserver = null
let topBarRoot = null
let graphHeroActions = null
let mediaHeroActions = null
let imageHudVisible = false
let imageHudResetToken = 0
let landingRoot = null
let builderRoot = null
let builderState = null
let navSelectedLayerName = null
let navRequestToken = 0
let savedPreferredMode = null
let activeMode = 'graph'
let showModeChooser = false
let modeFallbackInfo = null
let showingGraphLandingWithItems = false

function classifyItemMode(item) {
    if (!item) return 'image'
    if (host && typeof host.matchRenderer === 'function') {
        const matched = host.matchRenderer(item)
        if (matched?.id) return matched.id
    }
    if (item.type === 'graph') return 'graph'
    if (item.isPanoramic) return 'photosphere'
    if (item.isModel) return 'model'
    if (item.isVideo) return 'video'
    if (item.isGif) return 'gif'
    const ext = item.url ? F_.getExtension(item.url).toLowerCase() : ''
    if (ext === 'pdf') return 'pdf'
    if (['mp4', 'webm'].includes(ext)) return 'video'
    if (ext === 'gif') return 'gif'
    return 'image'
}

function getModeMeta(modeId) {
    return VIEWER_MODES.find((m) => m.id === modeId) || VIEWER_MODES[0]
}

function hasAnyGraphableLayer() {
    if (!L_.layers?.data) return false
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (isLayerGraphable(layerData, layerName)) return true
    }
    return false
}

/**
 * Option 1 rule: hide media tabs when count === 0;
 * show GRAPH whenever the active feature has graph items OR any layer in the
 * mission has preset graphs or Custom Graphs enabled.
 */
function computeVisibleModes(items) {
    const counts = {}
    ;(items || []).forEach((it) => {
        const m = classifyItemMode(it)
        counts[m] = (counts[m] || 0) + 1
    })
    const showGraph = (counts.graph || 0) > 0 || hasAnyGraphableLayer()
    return VIEWER_MODES.filter((m) =>
        m.id === 'graph' ? showGraph : (counts[m.id] || 0) > 0
    ).map((m) => ({
        ...m,
        count: counts[m.id] || 0,
    }))
}

function getFeatureDisplayName(feature) {
    if (!feature?.properties) return null
    return (
        feature.properties.name ||
        feature.properties.title ||
        feature.properties.id ||
        feature.id ||
        null
    )
}

function isBuilderOpen() {
    return Boolean(
        Viewer_.builderOverlay &&
            Viewer_.builderOverlay.css('display') !== 'none'
    )
}

function createHostApi() {
    return {
        getMap: () => Viewer_.Map_,
        getLookupPath: () => Viewer_.lookupPath,
        getOverlay: () => Viewer_.imageViewerOverlay,
        getBounds: () => Viewer_.bounds,
        calculateBounds: () => Viewer_.calculateBounds(),
        setLoading: (text, visible) => {
            if (!Viewer_.toolBarLoading) return
            if (text != null) Viewer_.toolBarLoading.html(text)
            Viewer_.toolBarLoading.css('opacity', visible ? '1' : '0')
        },
        setBaseToolbarVisible: (visible) => {
            imageHudVisible = Boolean(visible)
            updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
        },
        resetImageAdjustments: () => {
            imageHudResetToken += 1
            if (Viewer_.imageViewerMap?.viewport) {
                Viewer_.imageViewerMap.viewport.setRotation(0)
            }
            $('#viewer .openseadragon-canvas').css({
                filter: 'none',
            })
            updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
        },
        getActionSlot: () => Viewer_.rendererActions,
        setActionStripVisible: (visible) => {
            if (!Viewer_.actionStrip) return
            Viewer_.actionStrip
                .removeClass('viewerGraphHeroDock')
                .css('display', visible ? 'flex' : 'none')
        },
        setGraphHeroActions: (actions) => {
            graphHeroActions = actions || null
            updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
        },
        setMediaHeroActions: (actions) => {
            mediaHeroActions = actions || null
            updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
        },
        setStatusBar: () => {},
        setIntroVisible: (visible) => {
            if (!Viewer_.imageIntro) return
            Viewer_.imageIntro.css('display', visible ? 'block' : 'none')
        },
        setImageViewerRefs: (container, osdMap) => {
            Viewer_.imageViewer = container
            Viewer_.imageViewerMap = osdMap
        },
        setPhotosphereContainer: (container) => {
            Viewer_.imagePanorama = container
        },
        setPhotosphereInstance: (instance) => {
            Viewer_.photosphere = instance
        },
        setModelContainer: (container) => {
            Viewer_.imageModel = container
        },
        setModelInstance: (instance) => {
            Viewer_.modelviewer = instance
        },
        selectFeature: (feature, layer) => {
            if (feature && layer) {
                Viewer_.changeImages(feature, layer)
            }
        },
        openGraphEditor: (item, onApply, onLiveChange, onClose) => {
            if (isBuilderOpen()) {
                closeBuilderOverlay()
                return
            }
            const itemLayer =
                item?.layerName || Viewer_.layer?.options?.layerName || null
            openBuilderOverlay({
                initialLayerName: itemLayer,
                initialConfig: item?.config || null,
                isEditMode: true,
                isCustomGraph: Boolean(item?.custom),
                resetVersion: item?._resetSeq || 0,
                onApply,
                onLiveChange,
                onClose,
            })
        },
        isGraphEditorOpen: () => isBuilderOpen(),
        onGraphItemUpdated: (updatedItem) => {
            if (!updatedItem) return
            updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
        },
        saveGraphOverride: (layerName, graphId, config, isCustom) => {
            if (!layerName || !graphId || !config) return
            const cfgCopy = { ...config }
            sessionGraphOverrides.set(
                getGraphOverrideKey(layerName, graphId),
                cfgCopy
            )
            if (
                isBuilderOpen() &&
                builderState &&
                cfgCopy.scope &&
                builderState.initialConfig?.scope !== cfgCopy.scope
            ) {
                builderState = {
                    ...builderState,
                    initialConfig: {
                        ...(builderState.initialConfig || {}),
                        scope: cfgCopy.scope,
                    },
                }
                renderActiveBuilder()
            }
            if (isCustom) {
                const existing = sessionCustomGraphs.get(layerName) || {
                    type: 'graph',
                    graphId,
                    name: cfgCopy.title || 'Custom Graph',
                    layerName,
                    custom: true,
                }
                sessionCustomGraphs.set(layerName, {
                    ...existing,
                    name: cfgCopy.title || existing.name || 'Custom Graph',
                    config: cfgCopy,
                })
            }
        },
        resetGraphToDefault: (layerName, graphId) => {
            if (!layerName || !graphId) return null
            sessionGraphOverrides.delete(
                getGraphOverrideKey(layerName, graphId)
            )
            const layerData = L_.layers?.data?.[layerName]
            if (!layerData) return null
            const rawConfigs = layerGraphsToItems(layerData, layerName)
            const match = rawConfigs.find((g) => g.graphId === graphId)
            if (match?.config) {
                return JSON.parse(JSON.stringify(match.config))
            }
            if (graphId === `custom-${layerName}` || sessionCustomGraphs.has(layerName)) {
                const allVec = collectMissionVectorLayers()
                const layerEntry = allVec.find((l) => l.name === layerName)
                const fieldInfo = inspectLayerFields(layerEntry?.features || [])
                const defCfg = buildDefaultConfigForType('scatter', fieldInfo) || {
                    chartType: 'scatter',
                }
                const normalizedCfg = {
                    ...defCfg,
                    chartType: defCfg.chartType || 'scatter',
                    type: defCfg.chartType || 'scatter',
                    source: 'geojson',
                    scope: defCfg.scope || 'layer',
                    enableBrush:
                        (defCfg.chartType || 'scatter') === 'scatter'
                            ? true
                            : defCfg.enableBrush,
                }
                sessionCustomGraphs.set(layerName, {
                    type: 'graph',
                    graphId: `custom-${layerName}`,
                    name: normalizedCfg.title || 'Custom Graph',
                    layerName,
                    config: normalizedCfg,
                    custom: true,
                })
                return JSON.parse(JSON.stringify(normalizedCfg))
            }
            return null
        },
        zoomToLayer: (layerName) => {
            if (!layerName) return
            zoomToLayerExtent(layerName, L_.layers?.data?.[layerName])
        },
    }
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

function findParentCoordFeature(feature, layerName) {
    if (!feature || feature.geometry?.type !== 'Point') return null
    const pt = feature.geometry.coordinates
    if (!Array.isArray(pt) || pt.length < 2) return null
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const attachments =
        L_.layers?.attachments?.[layerName] ||
        (uuid ? L_.layers?.attachments?.[uuid] : null)
    if (!attachments || typeof attachments !== 'object') return null

    const matchesPt = (coords) => {
        if (!Array.isArray(coords) || coords.length === 0) return false
        if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
            return (
                Math.abs(coords[0] - pt[0]) < 1e-6 &&
                Math.abs(coords[1] - pt[1]) < 1e-6
            )
        }
        return coords.some((c) => matchesPt(c))
    }

    const clickedName =
        feature.properties?.name ||
        feature.properties?.id ||
        feature.id ||
        null

    let firstMatch = null
    for (const att of Object.values(attachments)) {
        const feats = att?.geojson?.features
        if (!Array.isArray(feats)) continue
        const globalProps = Array.isArray(att.geojson.coord_properties)
            ? att.geojson.coord_properties
            : null
        for (const f of feats) {
            if (!f?.geometry || f.geometry.type === 'Point') continue
            const hasCoordProps =
                Boolean(globalProps) ||
                Array.isArray(f.properties?.coord_properties)
            if (!hasCoordProps) continue
            if (matchesPt(f.geometry.coordinates)) {
                const candidate =
                    globalProps && !Array.isArray(f.properties?.coord_properties)
                        ? { ...f, _coord_properties: globalProps }
                        : f
                const fName =
                    f.properties?.name || f.properties?.id || f.id || null
                if (clickedName && fName && String(fName) === String(clickedName)) {
                    return candidate
                }
                if (!firstMatch) firstMatch = candidate
            }
        }
    }
    if (firstMatch) return firstMatch
    const leafletLayer =
        L_.layers?.layer?.[layerName] ||
        (uuid ? L_.layers?.layer?.[uuid] : null)
    const globalCoordProps = getLayerGlobalCoordProperties(
        layerName,
        leafletLayer
    )
    if (!globalCoordProps) return null
    let foundParent = null
    const walkParent = (grp) => {
        if (!grp || foundParent) return
        if (grp.feature?.geometry && grp.feature.geometry.type !== 'Point') {
            if (matchesPt(grp.feature.geometry.coordinates)) {
                foundParent =
                    globalCoordProps &&
                    !Array.isArray(grp.feature.properties?.coord_properties)
                        ? { ...grp.feature, _coord_properties: globalCoordProps }
                        : grp.feature
                return
            }
        }
        if (typeof grp.eachLayer === 'function') {
            grp.eachLayer((sub) => walkParent(sub))
        }
    }
    walkParent(leafletLayer)
    return foundParent
}

function enrichFeatureForGraph(feature, layerName, clickedLayer = null) {
    if (!feature) return null
    const parentCoordFeat = findParentCoordFeature(feature, layerName)
    const baseFeature = parentCoordFeat || feature
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const leafletLayer =
        L_.layers?.layer?.[layerName] ||
        (uuid ? L_.layers?.layer?.[uuid] : null)
    const layerData =
        L_.layers?.data?.[layerName] ||
        (uuid ? L_.layers?.data?.[uuid] : null)
    const globalCoordProps = getLayerGlobalCoordProperties(
        layerName,
        leafletLayer
    )
    const resolveClickedMapColor = () => {
        if (baseFeature._mapColor) return baseFeature._mapColor
        const highlightColor = (
            L_.configData?.look?.highlightcolor || 'red'
        ).toLowerCase()
        const candidates = [
            clickedLayer?.options?.fillColor,
            clickedLayer?.options?.color,
            baseFeature.properties?.style?.fillColor,
            baseFeature.properties?.style?.color,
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
    const mapColor = resolveClickedMapColor()
    const needsCoord =
        globalCoordProps &&
        !Array.isArray(baseFeature.properties?.coord_properties) &&
        !baseFeature._coord_properties
    if (needsCoord || (mapColor && !baseFeature._mapColor)) {
        return {
            ...baseFeature,
            ...(mapColor ? { _mapColor: mapColor } : {}),
            ...(needsCoord ? { _coord_properties: globalCoordProps } : {}),
        }
    }
    return baseFeature
}

function extractLayerFeatures(layerName) {
    if (!layerName) return []
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const leafletLayer =
        L_.layers?.layer?.[layerName] ||
        (uuid ? L_.layers?.layer?.[uuid] : null)
    const layerData =
        L_.layers?.data?.[layerName] ||
        (uuid ? L_.layers?.data?.[uuid] : null)
    const globalCoordProps = getLayerGlobalCoordProperties(
        layerName,
        leafletLayer
    )
    const out = []
    const walk = (grp) => {
        if (!grp) return
        if (grp.feature) {
            const mapColor =
                grp.options?.fillColor ||
                grp.options?.color ||
                grp.feature.properties?.style?.fillColor ||
                grp.feature.properties?.style?.color ||
                layerData?.style?.fillColor ||
                layerData?.style?.color ||
                null
            const needsCoord =
                globalCoordProps &&
                !Array.isArray(grp.feature.properties?.coord_properties)
            if (mapColor || needsCoord) {
                out.push({
                    ...grp.feature,
                    ...(mapColor ? { _mapColor: mapColor } : {}),
                    ...(needsCoord
                        ? { _coord_properties: globalCoordProps }
                        : {}),
                })
            } else {
                out.push(grp.feature)
            }
            return
        }
        if (typeof grp.eachLayer === 'function') {
            grp.eachLayer((sub) => walk(sub))
        }
    }
    walk(leafletLayer)
    if (out.length === 0 && Array.isArray(leafletLayer?._sourceGeoJSON?.features)) {
        return leafletLayer._sourceGeoJSON.features.map((f) =>
            globalCoordProps && !Array.isArray(f?.properties?.coord_properties)
                ? { ...f, _coord_properties: globalCoordProps }
                : f
        )
    }
    return out
}

function collectMissionVectorLayers() {
    if (!L_.layers?.data) return []
    const results = []
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || typeof layerData !== 'object') continue
        if (LayerTypeRegistry.category(layerData.type) !== 'vector') continue
        results.push({
            name: layerName,
            displayName: layerData.display_name || layerName,
            on: Boolean(L_.layers.on?.[layerName]),
            layerData,
            features: extractLayerFeatures(layerName),
        })
    }
    return results
}

async function zoomToLayerExtent(layerName, layerData) {
    const map = Viewer_.Map_?.map
    if (!map) return
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const rendered =
        L_.layers?.layer?.[layerName] ||
        (uuid ? L_.layers?.layer?.[uuid] : null)
    try {
        if (typeof rendered?.getBounds === 'function') {
            const b = rendered.getBounds()
            if (b && typeof b.isValid === 'function' && b.isValid()) {
                map.fitBounds(b, { padding: [32, 32], maxZoom: 15 })
                return
            }
        }
    } catch (e) {}
    if (Array.isArray(layerData?.boundingBox) && layerData.boundingBox.length === 4) {
        const [w, s, e, n] = layerData.boundingBox.map(Number)
        if ([w, s, e, n].every(Number.isFinite)) {
            map.fitBounds(
                [
                    [s, w],
                    [n, e],
                ],
                { padding: [32, 32], maxZoom: 15 }
            )
        }
    }
}

function resolveLayerKey(nameOrKey) {
    if (!nameOrKey || !L_.layers?.data) return nameOrKey
    if (L_.layers.data[nameOrKey]) return nameOrKey
    for (const [key, ld] of Object.entries(L_.layers.data)) {
        if (!ld || typeof ld !== 'object') continue
        if (ld.name === nameOrKey || ld.display_name === nameOrKey) {
            return key
        }
    }
    return nameOrKey
}

function collectMultiLayerGraphs() {
    if (!L_.layers?.data) return []
    const results = []
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || typeof layerData !== 'object') continue
        const graphs = layerGraphsToItems(layerData, layerName)
        graphs.forEach((g, graphIdx) => {
            const overlays = Array.isArray(g.config?.overlayLayers)
                ? g.config.overlayLayers.filter(Boolean).map(resolveLayerKey)
                : []
            if (overlays.length === 0) return
            const layerNames = Array.from(new Set([layerName, ...overlays]))
            const layerDisplayNames = layerNames.map(
                (n) =>
                    L_.layers?.data?.[n]?.display_name ||
                    L_.layers?.data?.[n]?.name ||
                    n
            )
            results.push({
                id: `${layerName}::${g.graphId || graphIdx}`,
                primaryLayerName: layerName,
                primaryLayerData: layerData,
                graphIndex: graphIdx,
                graph: g,
                layerNames,
                layerDisplayNames,
            })
        })
    }
    return results
}

function collectAllGraphableLayers(multiLayerGraphs = null) {
    if (!L_.layers?.data) return []
    const multi = multiLayerGraphs || collectMultiLayerGraphs()
    const multiParticipantSet = new Set()
    multi.forEach((mg) =>
        mg.layerNames.forEach((n) => multiParticipantSet.add(n))
    )

    const results = []
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || typeof layerData !== 'object') continue
        const graphs = layerGraphsToItems(layerData, layerName)
        const isVector = LayerTypeRegistry.category(layerData.type) === 'vector'
        if (!isVector && graphs.length === 0) continue
        const isOn = Boolean(L_.layers.on?.[layerName])
        const hasPrebuilt =
            graphs.length > 0 || multiParticipantSet.has(layerName)
        const customGraphsEnabled = isLayerCustomGraphsEnabled(layerData)
        // Show only layers with preset graphs or Custom Graphs enabled
        if (!hasPrebuilt && !customGraphsEnabled) continue

        const features = isVector ? extractLayerFeatures(layerName) : []
        const typeCfg = layerData.type
            ? LayerTypeRegistry.getConfig(layerData.type)
            : null
        results.push({
            layerName,
            name: layerName,
            displayName: layerData.display_name || layerName,
            isOn,
            customGraphsEnabled,
            featureCount: features.length,
            layerColor: typeCfg?.color || 'var(--color-vector, #245980)',
            layerIcon: typeCfg?.icon || 'mdi-vector-polygon',
            layerTypeLabel: typeCfg?.displayName || layerData.type || 'Vector',
            layerData,
            graphs,
        })
    }
    // Graph-enabled layers first, then active (ON) layers, then alphabetical
    results.sort((a, b) => {
        if (b.graphs.length !== a.graphs.length) {
            return b.graphs.length - a.graphs.length
        }
        if (a.isOn !== b.isOn) return a.isOn ? -1 : 1
        return a.displayName.localeCompare(b.displayName)
    })
    return results
}

async function activateMultiLayerGraph(mg) {
    if (!mg) return
    const token = ++navRequestToken
    navSelectedLayerName = mg.primaryLayerName
    for (const ln of mg.layerNames) {
        const ld = L_.layers?.data?.[ln]
        if (ld && !L_.layers.on?.[ln] && typeof L_.toggleLayer === 'function') {
            try {
                await L_.toggleLayer(ld)
            } catch (e) {}
            if (token !== navRequestToken) return
        }
    }
    await zoomToLayerExtent(mg.primaryLayerName, mg.primaryLayerData)
    if (token !== navRequestToken) return
    const graphItems = layerGraphsToItems(
        mg.primaryLayerData,
        mg.primaryLayerName
    )
    if (graphItems.length > 0) {
        const preservedMedia = (Viewer_.items || []).filter(
            (it) => classifyItemMode(it) !== 'graph'
        )
        const nextItems = [...preservedMedia, ...graphItems]
        const activeFeat = Viewer_.feature || L_.activeFeature?.feature || null
        const activeLayer = Viewer_.layer || L_.activeFeature?.layer || null
        Viewer_.setItems(nextItems, {
            feature: activeFeat,
            layer: activeLayer,
            initialIndex:
                preservedMedia.length +
                Math.min(mg.graphIndex || 0, graphItems.length - 1),
        })
    }
}

async function activateGraphLayer(entry, initialIndex = 0) {
    if (!entry) return
    const token = ++navRequestToken
    const layerName = entry.layerName || entry.name
    navSelectedLayerName = layerName
    if (!L_.layers.on?.[layerName] && typeof L_.toggleLayer === 'function') {
        try {
            await L_.toggleLayer(entry.layerData)
        } catch (e) {}
        if (token !== navRequestToken) return
    }
    await zoomToLayerExtent(layerName, entry.layerData)
    if (token !== navRequestToken) return
    const graphItems = applySessionOverridesToGraphItems(
        layerGraphsToItems(entry.layerData, layerName),
        layerName,
        entry.layerData
    )
    if (graphItems.length > 0) {
        const preservedMedia = (Viewer_.items || []).filter(
            (it) => classifyItemMode(it) !== 'graph'
        )
        const nextItems = [...preservedMedia, ...graphItems]
        const candidateFeat = Viewer_.feature || L_.activeFeature?.feature || null
        const candidateLayer = Viewer_.layer || L_.activeFeature?.layer || null
        Viewer_.setItems(nextItems, {
            feature: candidateFeat,
            layer: candidateLayer,
            initialIndex:
                preservedMedia.length +
                Math.min(initialIndex, graphItems.length - 1),
        })
    }
}

function hideActiveRendererForOverlay() {
    if (host) host.hideActive()
    imageHudVisible = false
    renderImageHud()
    if (Viewer_.rendererActions) Viewer_.rendererActions.empty()
    if (Viewer_.actionStrip) Viewer_.actionStrip.css('display', 'none')
}

function renderModeChooserOverlay() {
    if (!Viewer_.imageIntro) return
    const layerName = Viewer_.layer?.options?.layerName || null
    const layerData = layerName ? L_.layers?.data?.[layerName] : null
    const featureGraphable = Boolean(
        (Viewer_.items || []).some((it) => it?.type === 'graph') ||
            (layerData && isLayerGraphable(layerData, layerName))
    )
    const modes = computeVisibleModes(Viewer_.items || []).filter(
        (m) => m.id !== 'graph' || featureGraphable
    )
    const featureName = getFeatureDisplayName(Viewer_.feature)
    const layerDisplayName = getLayerDisplayLabel(layerName)

    if (!landingRoot) {
        landingRoot = createRoot(Viewer_.imageIntro[0])
    }
    landingRoot.render(
        React.createElement(ViewerModeChooser, {
            featureName,
            layerDisplayName,
            modes,
            onSelectMode: (modeId) => selectViewerMode(modeId),
        })
    )
    Viewer_.imageIntro.css('display', 'block')
}

function selectViewerMode(modeId) {
    if (!modeId) return
    const items = Viewer_.items || []
    if (Viewer_.feature) {
        const featLayerName = Viewer_.layer?.options?.layerName || null
        const featLayerData = featLayerName
            ? L_.layers?.data?.[featLayerName]
            : null
        const featSupportsGraph = Boolean(
            items.some((it) => it?.type === 'graph') ||
                (featLayerData && isLayerGraphable(featLayerData, featLayerName))
        )
        if (modeId !== 'graph' || featSupportsGraph) {
            savedPreferredMode = modeId
        }
    }
    activeMode = modeId
    showModeChooser = false
    modeFallbackInfo = null
    showingGraphLandingWithItems = false
    closeBuilderOverlay()

    const matchingIdx = items.findIndex((it) => classifyItemMode(it) === modeId)
    if (matchingIdx >= 0) {
        if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'none')
        Viewer_.setItems(items, {
            feature: Viewer_.feature || null,
            layer: Viewer_.layer || null,
            initialIndex: matchingIdx,
        })
        return
    }

    // No prebuilt items for this mode (e.g., GRAPH clicked on a media-only feature)
    if (modeId === 'graph') {
        const curLayerName =
            Viewer_.layer?.options?.layerName || navSelectedLayerName || null
        if (curLayerName && isCustomGraphOnlyLayer(curLayerName)) {
            openCustomGraphForLayer(curLayerName, {
                feature: Viewer_.feature || null,
                layer: Viewer_.layer || null,
                preserveMediaItems: items.filter(
                    (it) => classifyItemMode(it) !== 'graph'
                ),
            })
            return
        }
        showingGraphLandingWithItems = items.length > 0
        navSelectedLayerName = curLayerName
        hideActiveRendererForOverlay()
        renderGraphsLanding()
        if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'block')
        updateDropdown(items, Viewer_.lastImageId || 0)
    }
}

function navigateToLayersList() {
    navSelectedLayerName = null
    showModeChooser = false
    modeFallbackInfo = null
    activeMode = 'graph'
    closeBuilderOverlay()
    showingGraphLandingWithItems = Boolean(
        Viewer_.items && Viewer_.items.length > 0
    )
    hideActiveRendererForOverlay()
    renderGraphsLanding()
    if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'block')
    updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
}

function isCustomGraphOnlyLayer(layerName) {
    if (!layerName) return false
    const layerData = L_.layers?.data?.[layerName]
    if (!isLayerCustomGraphsEnabled(layerData)) return false
    if (layerGraphsToItems(layerData, layerName).length > 0) return false
    const multiLayerGraphs = collectMultiLayerGraphs()
    return !multiLayerGraphs.some((mg) => mg.layerNames.includes(layerName))
}

async function openCustomGraphForLayer(layerName, opts = {}) {
    if (!layerName) return
    const token = ++navRequestToken
    navSelectedLayerName = layerName
    const layerData = L_.layers?.data?.[layerName]
    if (
        layerData &&
        !L_.layers.on?.[layerName] &&
        typeof L_.toggleLayer === 'function'
    ) {
        try {
            await L_.toggleLayer(layerData)
        } catch (e) {}
        if (token !== navRequestToken) return
    }
    const allVec = collectMissionVectorLayers()
    const layerEntry = allVec.find((l) => l.name === layerName)
    let customItem = sessionCustomGraphs.get(layerName)
    if (!customItem) {
        const fieldInfo = inspectLayerFields(layerEntry?.features || [])
        const defCfg = buildDefaultConfigForType('scatter', fieldInfo) || {
            chartType: 'scatter',
        }
        const normalizedCfg = {
            ...defCfg,
            chartType: defCfg.chartType || 'scatter',
            type: defCfg.chartType || 'scatter',
            source: 'geojson',
            scope: defCfg.scope || 'layer',
            enableBrush:
                (defCfg.chartType || 'scatter') === 'scatter'
                    ? true
                    : defCfg.enableBrush,
        }
        customItem = {
            type: 'graph',
            graphId: `custom-${layerName}`,
            name: normalizedCfg.title || 'Custom Graph',
            layerName,
            config: normalizedCfg,
            custom: true,
        }
        sessionCustomGraphs.set(layerName, customItem)
    }
    const itemToShow = {
        ...customItem,
        config: { ...(customItem.config || {}) },
        openEditorOnShow: true,
    }
    const presetItems = applySessionOverridesToGraphItems(
        layerGraphsToItems(layerData, layerName),
        layerName,
        layerData
    ).filter((it) => it.graphId !== itemToShow.graphId)
    const mediaItems = Array.isArray(opts.preserveMediaItems)
        ? opts.preserveMediaItems
        : (Viewer_.items || []).filter((it) => classifyItemMode(it) !== 'graph')
    const nextItems = [...mediaItems, ...presetItems, itemToShow]
    const candidateFeat =
        opts.feature !== undefined
            ? opts.feature
            : Viewer_.feature || L_.activeFeature?.feature || null
    const candidateLayer =
        opts.layer !== undefined
            ? opts.layer
            : Viewer_.layer || L_.activeFeature?.layer || null
    Viewer_.setItems(nextItems, {
        feature: candidateFeat,
        layer: candidateLayer,
        initialIndex: nextItems.length - 1,
    })
}

async function soloVectorLayers(keepLayerNames = []) {
    if (typeof L_.toggleLayer !== 'function' || !L_.layers?.data) return
    const keep = new Set((keepLayerNames || []).filter(Boolean))
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || keep.has(layerName)) continue
        if (!L_.layers.on?.[layerName]) continue
        const uuid =
            typeof L_.asLayerUUID === 'function'
                ? L_.asLayerUUID(layerName)
                : null
        const leafletLayer =
            L_.layers?.layer?.[layerName] ||
            (uuid ? L_.layers?.layer?.[uuid] : null)
        const isFeatureLayer =
            typeof leafletLayer?.eachLayer === 'function' ||
            typeof leafletLayer?.getLayers === 'function' ||
            isLayerGraphable(layerData)
        if (!isFeatureLayer) continue
        try {
            await L_.toggleLayer(layerData)
        } catch (_e) {
            // ignore individual layer toggle failures
        }
    }
}

function navigateToLayerGraphs(layerName) {
    navSelectedLayerName = layerName || null
    showModeChooser = false
    modeFallbackInfo = null
    activeMode = 'graph'
    closeBuilderOverlay()
    if (layerName && isCustomGraphOnlyLayer(layerName)) {
        openCustomGraphForLayer(layerName)
        return
    }
    showingGraphLandingWithItems = Boolean(
        Viewer_.items && Viewer_.items.length > 0
    )
    hideActiveRendererForOverlay()
    renderGraphsLanding()
    if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'block')
    updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
}

let builderLayerDataUpdatedHandler = null

function teardownBuilderLayerListener() {
    if (builderLayerDataUpdatedHandler && typeof document !== 'undefined') {
        document.removeEventListener(
            'layerDataUpdated',
            builderLayerDataUpdatedHandler
        )
        builderLayerDataUpdatedHandler = null
    }
}

function closeBuilderOverlay() {
    const prevOnClose = builderState?.onClose
    teardownBuilderLayerListener()
    builderState = null
    if (builderRoot) {
        builderRoot.render(null)
    }
    if (Viewer_.builderOverlay) {
        Viewer_.builderOverlay
            .removeClass('docked')
            .css('display', 'none')
    }
    if (Viewer_.canvasArea) {
        Viewer_.canvasArea.removeClass('builderDocked')
    }
    if (
        Viewer_.imageIntro &&
        (!Viewer_.items ||
            Viewer_.items.length === 0 ||
            showingGraphLandingWithItems)
    ) {
        Viewer_.imageIntro.css('display', 'block')
    }
    if (host) host.resize()
    if (typeof prevOnClose === 'function') prevOnClose()
    updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
}

function renderActiveBuilder() {
    if (!Viewer_.builderOverlay || !builderState) return
    if (!builderRoot) {
        builderRoot = createRoot(Viewer_.builderOverlay[0])
    }
    builderRoot.render(
        React.createElement(GraphBuilderView, {
            ...builderState,
            key: builderState.resetVersion || 0,
        })
    )
}

function openBuilderOverlay(opts = {}) {
    if (!Viewer_.builderOverlay) return
    teardownBuilderLayerListener()
    const layers = collectMissionVectorLayers()
    const currentLayerName =
        opts.layerName ||
        opts.initialLayerName ||
        navSelectedLayerName ||
        Viewer_.items?.[Viewer_.lastImageId]?.layerName ||
        Viewer_.layer?.options?.layerName ||
        layers.find((l) => l.on && l.features.length > 0)?.name ||
        layers.find((l) => l.on)?.name ||
        layers[0]?.name ||
        null

    const isEditMode = Boolean(opts.isEditMode)
    if (!isEditMode && Viewer_.imageIntro) {
        Viewer_.imageIntro.css('display', 'none')
    }
    Viewer_.builderOverlay
        .toggleClass('docked', isEditMode)
        .css('display', 'flex')
    if (Viewer_.canvasArea) {
        Viewer_.canvasArea.toggleClass('builderDocked', isEditMode)
    }
    if (isEditMode && host) {
        setTimeout(() => host.resize(), 0)
    }

    const activeFeat = Viewer_.feature || L_.activeFeature?.feature || null
    const activeFeatLayer = Viewer_.layer || L_.activeFeature?.layer || null
    const activeFeatLayerName =
        activeFeatLayer?.options?.layerName ||
        L_.activeFeature?.layerName ||
        null

    builderState = {
        layers,
        initialLayerName: currentLayerName,
        initialConfig: opts.initialConfig || null,
        hasFeature: Boolean(activeFeat),
        selectedFeature: enrichFeatureForGraph(
            activeFeat,
            activeFeatLayerName || currentLayerName
        ),
        mapInstance: Viewer_.Map_?.map || null,
        featureLabel: getFeatureDisplayName(activeFeat),
        featureLayerName: activeFeatLayerName,
        isEditMode,
        isCustomGraph: Boolean(opts.isCustomGraph),
        resetVersion: opts.resetVersion || 0,
        onCancel: closeBuilderOverlay,
        onClose: opts.onClose,
        onEnsureLayerLoaded: async (layerName) => {
            const layerData = L_.layers?.data?.[layerName]
            if (
                layerData &&
                !L_.layers.on?.[layerName] &&
                typeof L_.toggleLayer === 'function'
            ) {
                try {
                    await L_.toggleLayer(layerData)
                } catch (e) {}
            }
            return collectMissionVectorLayers()
        },
        onLiveChange: (payload) => {
            if (typeof opts.onLiveChange === 'function') {
                opts.onLiveChange(payload)
            }
        },
        onApply: async ({ layerName, config }) => {
            closeBuilderOverlay()
            if (typeof opts.onApply === 'function') {
                opts.onApply({ layerName, config })
                return
            }
            const layerData = L_.layers?.data?.[layerName]
            if (
                layerData &&
                !L_.layers.on?.[layerName] &&
                typeof L_.toggleLayer === 'function'
            ) {
                try {
                    await L_.toggleLayer(layerData)
                } catch (e) {}
            }
            const normalizedCfg = {
                ...config,
                chartType: config.chartType || config.type || 'scatter',
                type: config.chartType || config.type || 'scatter',
                source:
                    config.source && config.source !== 'features'
                        ? config.source
                        : 'geojson',
            }
            const newItem = {
                type: 'graph',
                graphId: `adhoc-${Date.now()}`,
                name: normalizedCfg.title || `${normalizedCfg.chartType} Graph`,
                layerName,
                config: normalizedCfg,
                adhoc: true,
            }
            const nextItems = [...(Viewer_.items || []), newItem]
            Viewer_.setItems(nextItems, {
                feature: Viewer_.feature || null,
                layer: Viewer_.layer || null,
                initialIndex: nextItems.length - 1,
            })
        },
    }
    if (currentLayerName) {
        navSelectedLayerName = currentLayerName
    }
    if (typeof document !== 'undefined') {
        builderLayerDataUpdatedHandler = (e) => {
            if (!builderState) return
            const updatedLayer = e?.detail?.layerName
            if (!updatedLayer) return
            const activeLayer =
                builderState.initialLayerName || navSelectedLayerName
            if (
                updatedLayer === activeLayer ||
                builderState.layers?.some((l) => l.name === updatedLayer)
            ) {
                builderState = {
                    ...builderState,
                    layers: collectMissionVectorLayers(),
                }
                renderActiveBuilder()
            }
        }
        document.addEventListener(
            'layerDataUpdated',
            builderLayerDataUpdatedHandler
        )
    }
    renderActiveBuilder()
    updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
}

function renderGraphsLanding() {
    if (!Viewer_.imageIntro) return
    const multiLayerGraphs = collectMultiLayerGraphs()
    const layers = collectAllGraphableLayers(multiLayerGraphs)
    const selectedLayer = navSelectedLayerName
        ? layers.find((l) => l.layerName === navSelectedLayerName) || null
        : null
    if (navSelectedLayerName && !selectedLayer) {
        navSelectedLayerName = null
    }

    if (!landingRoot) {
        landingRoot = createRoot(Viewer_.imageIntro[0])
    }
    landingRoot.render(
        React.createElement(ViewerGraphsLanding, {
            layers,
            multiLayerGraphs,
            selectedLayer,
            onSelectLayer: async (entry) => {
                navSelectedLayerName = entry.layerName
                if (isCustomGraphOnlyLayer(entry.layerName)) {
                    await openCustomGraphForLayer(entry.layerName)
                    return
                }
                renderGraphsLanding()
                updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
            },
            onSelectGraph: (entry, idx) => activateGraphLayer(entry, idx),
            onSelectGraphSolo: async (entry, idx) => {
                await soloVectorLayers([entry.layerName])
                await activateGraphLayer(entry, idx)
            },
            onSelectMultiLayerGraph: (mg) => activateMultiLayerGraph(mg),
            onSelectMultiLayerGraphSolo: async (mg) => {
                await soloVectorLayers(mg.layerNames || [])
                await activateMultiLayerGraph(mg)
            },
            onOpenAdhoc: (layerName) => openCustomGraphForLayer(layerName),
            onOpenAdhocSolo: async (layerName) => {
                await soloVectorLayers([layerName])
                await openCustomGraphForLayer(layerName)
            },
        })
    )
}

var Viewer_ = {
    wasInitialized: false,
    viewer: $('#viewer'),
    images: [],
    items: [],
    feature: null,
    layer: null,
    imageDiv: null,
    url: null,
    ext: null,
    img: null,
    masterImg: null,
    w: null,
    h: null,
    northEast: null,
    southWest: null,
    bounds: null,
    zoomDiff: 3,
    imageViewer: null,
    imageViewerOverlay: null,
    imageViewerMap: null,
    imagePanorama: null,
    imageModel: null,
    imageIntro: null,
    photosphere: null,
    modelviewer: null,
    baseToolbar: null,
    chromeTop: null,
    tabStrip: null,
    splitToggleBtn: null,
    actionStrip: null,
    rendererActions: null,
    canvasArea: null,
    primaryPane: null,
    lookupPath: null,
    toolBar: null,
    toolBarSelector: null,
    toolBarLoading: null,
    toolBarhelp: null,
    lastImageId: null,
    Map_: null,
    _pendingRenderers: [],

    init: function () {
        this.viewer = $('#viewer')
        this.viewer.empty()
        topBarRoot = null
        imageHudVisible = false
        landingRoot = null
        builderRoot = null

        // Band 1: Unified Top Bar (React design-system Select + IconTextButtons)
        this.chromeTop = $('<div>').attr('id', 'viewerChromeTop')
        this.viewer.append(this.chromeTop)

        // Band 2: Renderer-Specific Action Strip
        this.actionStrip = $('<div>').attr('id', 'viewerActionStrip')
        this.rendererActions = $('<div>').attr('id', 'viewerRendererActions')
        this.actionStrip.append(this.rendererActions)
        this.viewer.append(this.actionStrip)

        // Band 3: Unobstructed Canvas Area
        this.canvasArea = $('<div>').attr('id', 'viewerCanvasArea')
        this.primaryPane = $('<div>').attr('id', 'viewerPrimaryPane')
        this.canvasArea.append(this.primaryPane)
        this.viewer.append(this.canvasArea)

        this.imageIntro = $('<div>')
            .attr('id', 'imageViewerIntro')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                overflow: 'auto',
            })
        this.primaryPane.append(this.imageIntro)

        this.builderOverlay = $('<div>')
            .attr('id', 'viewerBuilderOverlay')
            .css({ display: 'none' })
        this.canvasArea.append(this.builderOverlay)

        renderGraphsLanding()

        this.lookupPath = L_.missionPath + 'Data/mosaic_parameters.csv'

        buildToolBar()

        const hostApi = createHostApi()
        host = createViewerHost({
            onEmpty: () => {
                hostApi.setBaseToolbarVisible(false)
                mediaHeroActions = null
                if (Viewer_.rendererActions) Viewer_.rendererActions.empty()
                hostApi.setActionStripVisible(false)
                closeBuilderOverlay()
                renderGraphsLanding()
                hostApi.setIntroVisible(true)
                updateDropdown([], 0)
            },
            onBeforeShow: (item) => {
                if (Viewer_.Map_) {
                    Viewer_.Map_.rmNotNull(Viewer_.Map_.tempPhotosphereWedge)
                }
                mediaHeroActions = null
                if (Viewer_.rendererActions) Viewer_.rendererActions.empty()
                hostApi.setActionStripVisible(false)
                Viewer_.url = item.url || null
                if (
                    Object.prototype.hasOwnProperty.call(item, 'master') &&
                    item.master != null
                ) {
                    Viewer_.masterImg = item.master
                    if (!F_.isUrlAbsolute(Viewer_.masterImg)) {
                        Viewer_.masterImg =
                            '../../../../' + L_.missionPath + Viewer_.masterImg
                    }
                } else {
                    Viewer_.masterImg = null
                }
            },
            onMountRenderer: (renderer) => {
                renderer.mount?.(Viewer_.primaryPane, hostApi)
            },
        })

        // Register built-in renderers.
        host.registerRenderer(createGraphRenderer(defaultGraphRegistry))
        host.registerRenderer(createModelRenderer())
        host.registerRenderer(createPhotosphereRenderer())
        host.registerRenderer(createPDFRenderer())
        host.registerRenderer(createVideoRenderer())
        host.registerRenderer(createGifRenderer())
        host.registerRenderer(createImageRenderer())

        // Register any renderers queued before init().
        for (const r of this._pendingRenderers) {
            host.registerRenderer(r)
        }
        this._pendingRenderers = []

        // Eagerly mount OpenSeadragon so MeasureTool can bind handlers before
        // the first image is loaded.
        host.mountRenderer('image')

        if (typeof ResizeObserver !== 'undefined' && this.viewer[0]) {
            resizeObserver = new ResizeObserver(() => {
                Viewer_.invalidateSize()
            })
            resizeObserver.observe(this.viewer[0])
        }

        if (typeof L_.subscribeOnLayerToggle === 'function') {
            L_.subscribeOnLayerToggle('viewer_graphs_landing', () => {
                const isShowingLanding =
                    !showModeChooser &&
                    !isBuilderOpen() &&
                    (showingGraphLandingWithItems ||
                        !Viewer_.items ||
                        Viewer_.items.length === 0)
                if (isShowingLanding) {
                    renderGraphsLanding()
                    updateDropdown(Viewer_.items || [], Viewer_.lastImageId || 0)
                }
            })
        }

        this.wasInitialized = true
    },

    fina: function (map_) {
        Viewer_.Map_ = map_
    },

    registerRenderer: function (renderer) {
        if (host) {
            return host.registerRenderer(renderer)
        }
        this._pendingRenderers.push(renderer)
        return renderer
    },

    unregisterRenderer: function (id) {
        if (host) {
            return host.unregisterRenderer(id)
        }
        this._pendingRenderers = this._pendingRenderers.filter(
            (r) => r.id !== id
        )
        return true
    },

    getRenderer: function (id) {
        if (host) return host.getRenderer(id)
        return this._pendingRenderers.find((r) => r.id === id) || null
    },

    registerGraphType: function (typeDef) {
        return defaultGraphRegistry.registerGraphType(typeDef)
    },

    getGraphType: function (id) {
        return defaultGraphRegistry.getGraphType(id)
    },

    openLayerGraphs: async function (layerName) {
        if (!layerName) return
        const token = ++navRequestToken
        const layerData = L_.layers?.data?.[layerName]
        const curFeatLayer = Viewer_.layer?.options?.layerName || null
        if (curFeatLayer && curFeatLayer !== layerName) {
            Viewer_.items = []
            Viewer_.images = []
            Viewer_.feature = null
            Viewer_.layer = null
            Viewer_.lastImageId = null
        }
        if (
            layerData &&
            !L_.layers.on?.[layerName] &&
            typeof L_.toggleLayer === 'function'
        ) {
            try {
                await L_.toggleLayer(layerData)
            } catch (e) {}
            if (token !== navRequestToken) return
        }
        navigateToLayerGraphs(layerName)
    },

    clearImage: function () {
        navRequestToken += 1
        this.images = []
        this.items = []
        this.feature = null
        this.layer = null
        this.lastImageId = null
        showModeChooser = false
        showingGraphLandingWithItems = false
        modeFallbackInfo = null
        activeMode = 'graph'
        closeBuilderOverlay()
        if (host) {
            host.clear()
        } else {
            imageHudVisible = false
            renderImageHud()
            renderGraphsLanding()
            if (this.imageIntro) this.imageIntro.css('display', 'block')
        }
        updateDropdown([], 0)
        useUIStore.getState().setViewerFeatureSummary(0, 0)
    },

    // This sets the main image url that the shown image derives from.
    // This image can be any size as it won't ever be displayed.
    setMasterImage: function (m) {
        this.masterImg = m
    },

    // Generalized entry point for setting Viewer items (imagery, models,
    // graphs, etc.) with optional feature/layer context.
    setItems: function (items, ctx = {}) {
        const list = Array.isArray(items) ? items : []
        Viewer_.items = list
        Viewer_.images = list
        if (ctx.feature !== undefined) Viewer_.feature = ctx.feature
        if (ctx.layer !== undefined) Viewer_.layer = ctx.layer

        let initialIndex =
            typeof ctx.initialIndex === 'number' ? ctx.initialIndex : 0
        let setLocAfter = Boolean(ctx.setLocAfter)

        if (L_.FUTURES.viewerImg !== null) {
            initialIndex = L_.FUTURES.viewerImg
            setLocAfter = true
            L_.FUTURES.viewerImg = null
        }

        showModeChooser = false
        showingGraphLandingWithItems = false
        if (list[initialIndex]) {
            activeMode = classifyItemMode(list[initialIndex])
        } else {
            activeMode = 'graph'
        }
        if (Viewer_.imageIntro && list.length > 0) {
            Viewer_.imageIntro.css('display', 'none')
        }

        updateDropdown(list, initialIndex)

        Viewer_.lastImageId = initialIndex
        if (!this.wasInitialized || !host) return
        host.setItems(list, {
            ...ctx,
            feature: Viewer_.feature,
            layer: Viewer_.layer,
            initialIndex,
            setLocAfter,
        })
    },

    onFeatureDeselect: function () {
        this.feature = null
        this.layer = null
        useUIStore.getState().setViewerFeatureSummary(0, 0)
        if (isBuilderOpen() && builderState) {
            builderState = {
                ...builderState,
                hasFeature: false,
                selectedFeature: null,
                featureLabel: null,
                featureLayerName: null,
            }
            renderActiveBuilder()
            return
        }
        const activeItem =
            this.lastImageId != null ? this.items?.[this.lastImageId] : null
        const isActiveGraph = activeItem?.type === 'graph'
        const hasAdhoc = (this.items || []).some((it) => it?.adhoc)
        if (!hasAdhoc && !isActiveGraph) {
            this.clearImage()
        } else {
            this.highlight(null)
            if (isActiveGraph && host) {
                host.updateSelection(activeItem, {
                    feature: null,
                    layer: null,
                })
            }
        }
    },

    // Open the Viewer panel (if closed) and jump directly to a specific
    // media item index for the given feature/layer (used by InfoTool).
    openMediaItem: function (feature, layer, mediaIndex = 0) {
        if (!feature || !layer) return
        const pp = L_.UserInterface_?.getPanelPercents?.()
        if (pp && pp.viewer === 0 && L_.hasViewer) {
            L_.UserInterface_.openViewerPanel()
        }
        closeBuilderOverlay()
        navRequestToken += 1
        const layerName = layer?.options?.layerName || null
        const layerData = layerName ? L_.layers?.data?.[layerName] : null
        const enrichedFeature =
            enrichFeatureForGraph(feature, layerName, layer) || feature
        const images =
            L_.propertiesToImages(
                feature.properties,
                layer?.options?.metadata
                    ? layer.options.metadata.base_url || ''
                    : ''
            ) || []
        const graphItems = applySessionOverridesToGraphItems(
            layerGraphsToItems(layerData, layerName),
            layerName,
            layerData
        )
        const combined = [...images, ...graphItems]
        useUIStore
            .getState()
            .setViewerFeatureSummary(images.length, graphItems.length)
        if (images.length === 0) return
        const safeIdx = Math.min(
            Math.max(0, Number(mediaIndex) || 0),
            images.length - 1
        )
        modeFallbackInfo = null
        showModeChooser = false
        showingGraphLandingWithItems = false
        activeMode = classifyItemMode(images[safeIdx])
        Viewer_.setItems(combined, {
            feature: enrichedFeature,
            layer,
            initialIndex: safeIdx,
        })
    },

    // images is [ { 'url': '', 'name': '', 'isPanoramic': false }, ... ]
    // Combines feature imagery with any graphs configured on the layer.
    changeImages: function (feature, layer) {
        navRequestToken += 1
        const layerName = layer?.options?.layerName || null
        const enrichedFeature =
            enrichFeatureForGraph(feature, layerName, layer) || feature

        // If the docked Graph Editor is open, update the editor context,
        // live GraphRenderer selection, AND the clicked feature's media tabs
        // without clobbering the open graph or editor drawer.
        if (isBuilderOpen() && builderState) {
            Viewer_.feature = enrichedFeature
            Viewer_.layer = layer
            const layerData = layerName ? L_.layers?.data?.[layerName] : null
            const newMediaItems =
                L_.propertiesToImages(
                    feature.properties,
                    layer?.options?.metadata
                        ? layer.options.metadata.base_url || ''
                        : ''
                ) || []
            const layerGraphCount = layerGraphsToItems(
                layerData,
                layerName
            ).length
            useUIStore
                .getState()
                .setViewerFeatureSummary(newMediaItems.length, layerGraphCount)
            const prevItems = Viewer_.items || []
            const activeItem =
                Viewer_.lastImageId != null
                    ? prevItems[Viewer_.lastImageId]
                    : null
            const existingGraphItems = prevItems.filter(
                (it) => classifyItemMode(it) === 'graph'
            )
            const nextItems = [...newMediaItems, ...existingGraphItems]
            let nextIndex =
                activeItem != null ? nextItems.indexOf(activeItem) : -1
            if (nextIndex < 0) {
                nextIndex = nextItems.findIndex(
                    (it) => classifyItemMode(it) === 'graph'
                )
            }
            if (nextIndex < 0) nextIndex = 0
            Viewer_.items = nextItems
            Viewer_.images = nextItems
            Viewer_.lastImageId = nextItems.length > 0 ? nextIndex : null
            builderState = {
                ...builderState,
                hasFeature: Boolean(enrichedFeature),
                selectedFeature: enrichedFeature,
                featureLabel: getFeatureDisplayName(enrichedFeature),
                featureLayerName: layerName,
            }
            renderActiveBuilder()
            updateDropdown(nextItems, nextIndex)
            if (activeItem?.type === 'graph' && host) {
                host.updateSelection(activeItem, {
                    feature: enrichedFeature,
                    layer,
                })
            }
            return
        }

        const layerData = layerName ? L_.layers?.data?.[layerName] : null
        let images = L_.propertiesToImages(
            feature.properties,
            layer?.options?.metadata ? layer.options.metadata.base_url || '' : ''
        )
        const graphItems = applySessionOverridesToGraphItems(
            layerGraphsToItems(layerData, layerName),
            layerName,
            layerData
        )
        const combined = [...(images || []), ...graphItems]

        useUIStore
            .getState()
            .setViewerFeatureSummary((images || []).length, graphItems.length)

        // Don't refresh if the same exact point is clicked,
        // that's just annoying. So skip over it.
        if (
            Viewer_.feature &&
            (JSON.stringify(Viewer_.feature) === JSON.stringify(enrichedFeature) ||
                JSON.stringify(Viewer_.feature) === JSON.stringify(feature)) &&
            Viewer_.layer &&
            Viewer_.layer?.options?.layerName === layerName
        ) {
            return
        }

        const visibleModes = computeVisibleModes(combined)
        const currentItem =
            Viewer_.lastImageId != null
                ? Viewer_.items?.[Viewer_.lastImageId]
                : null

        const findBestIndexForMode = (modeId) => {
            if (
                modeId === 'graph' &&
                currentItem?.type === 'graph' &&
                currentItem.graphId
            ) {
                const sameGraphIdx = combined.findIndex(
                    (it) =>
                        it.type === 'graph' &&
                        it.graphId === currentItem.graphId
                )
                if (sameGraphIdx >= 0) return sameGraphIdx
            }
            return combined.findIndex((it) => classifyItemMode(it) === modeId)
        }

        const featureGraphable = isLayerGraphable(layerData, layerName)
        const featureModes = visibleModes.filter(
            (m) => m.id !== 'graph' || featureGraphable
        )

        // Case 1: 0 or 1 mode actually applies to this feature (skip chooser)
        if (featureModes.length <= 1) {
            modeFallbackInfo = null
            showModeChooser = false
            showingGraphLandingWithItems = false
            const soleMode = featureModes[0]?.id || 'graph'
            if (soleMode !== 'graph') {
                activeMode = soleMode
                const idx = Math.max(0, findBestIndexForMode(soleMode))
                Viewer_.setItems(combined, {
                    feature: enrichedFeature,
                    layer,
                    initialIndex: idx,
                })
                return
            }
            activeMode = 'graph'
            if (graphItems.length > 0) {
                const idx = Math.max(0, findBestIndexForMode('graph'))
                Viewer_.setItems(combined, {
                    feature: enrichedFeature,
                    layer,
                    initialIndex: idx,
                })
            } else if (layerName && isCustomGraphOnlyLayer(layerName)) {
                openCustomGraphForLayer(layerName, {
                    feature: enrichedFeature,
                    layer,
                })
            } else {
                Viewer_.items = []
                Viewer_.images = []
                Viewer_.feature = enrichedFeature
                Viewer_.layer = layer
                Viewer_.lastImageId = null
                navSelectedLayerName = layerName
                hideActiveRendererForOverlay()
                renderGraphsLanding()
                if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'block')
                updateDropdown([], 0)
            }
            return
        }

        // Case 2: 2+ modes available for this feature
        // 2a. First time hitting a multi-renderer feature -> show one-time chooser
        if (!savedPreferredMode) {
            Viewer_.items = combined
            Viewer_.images = combined
            Viewer_.feature = enrichedFeature
            Viewer_.layer = layer
            Viewer_.lastImageId = 0
            showModeChooser = true
            showingGraphLandingWithItems = false
            activeMode = null
            modeFallbackInfo = null
            hideActiveRendererForOverlay()
            renderModeChooserOverlay()
            updateDropdown(combined, 0)
            return
        }

        // 2b. Saved preference exists: use it if available, else temporary fallback
        //     without overwriting savedPreferredMode.
        const hasSavedMode = featureModes.some(
            (m) => m.id === savedPreferredMode
        )
        let targetMode = savedPreferredMode
        if (hasSavedMode) {
            modeFallbackInfo = null
        } else {
            const fallbackEntry =
                featureModes.find((m) => m.count > 0) || featureModes[0]
            targetMode = fallbackEntry.id
            modeFallbackInfo =
                savedPreferredMode === 'graph'
                    ? null
                    : {
                          preferredMode: savedPreferredMode,
                          preferredLabel: getModeMeta(savedPreferredMode).label,
                          fallbackMode: targetMode,
                          fallbackLabel: getModeMeta(targetMode).label,
                      }
        }

        const targetIdx = findBestIndexForMode(targetMode)
        if (targetIdx >= 0) {
            Viewer_.setItems(combined, {
                feature: enrichedFeature,
                layer,
                initialIndex: targetIdx,
            })
        } else if (targetMode === 'graph') {
            if (layerName && isCustomGraphOnlyLayer(layerName)) {
                openCustomGraphForLayer(layerName, {
                    feature: enrichedFeature,
                    layer,
                    preserveMediaItems: combined.filter(
                        (it) => classifyItemMode(it) !== 'graph'
                    ),
                })
                return
            }
            // Saved preference is 'graph', feature has media + 0 prebuilt graphs:
            // show Graphs landing for this layer while preserving
            // combined items so Band 1 media pills still switch immediately.
            Viewer_.items = combined
            Viewer_.images = combined
            Viewer_.feature = enrichedFeature
            Viewer_.layer = layer
            Viewer_.lastImageId = 0
            activeMode = 'graph'
            showModeChooser = false
            showingGraphLandingWithItems = true
            navSelectedLayerName = layerName
            hideActiveRendererForOverlay()
            renderGraphsLanding()
            if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'block')
            updateDropdown(combined, 0)
        }
    },

    changeImage: function (imageId, setLocAfter) {
        if (!this.wasInitialized || !host) return
        if (isBuilderOpen()) {
            closeBuilderOverlay()
        }
        Viewer_.lastImageId = imageId
        modeFallbackInfo = null
        showModeChooser = false
        showingGraphLandingWithItems = false
        if (Viewer_.items?.[imageId]) {
            activeMode = classifyItemMode(Viewer_.items[imageId])
        }
        if (Viewer_.imageIntro) Viewer_.imageIntro.css('display', 'none')
        updateDropdown(Viewer_.items, imageId)
        host.activateIndex(imageId, {
            feature: Viewer_.feature,
            layer: Viewer_.layer,
            setLocAfter: Boolean(setLocAfter),
        })
    },

    calculateBounds: function () {
        this.southWest = this.imageViewerMap.unproject(
            [0, this.h],
            this.imageViewerMap.getMaxZoom() - this.zoomDiff
        )
        this.northEast = this.imageViewerMap.unproject(
            [this.w, 0],
            this.imageViewerMap.getMaxZoom() - this.zoomDiff
        )
        this.bounds = new L.LatLngBounds(this.southWest, this.northEast)
    },

    highlight: function (layer) {
        if (host) {
            host.highlight(layer)
        }
    },

    invalidateSize: function () {
        if (
            this.wasInitialized &&
            !isBuilderOpen() &&
            !showModeChooser &&
            (!Viewer_.items || Viewer_.items.length === 0)
        ) {
            renderGraphsLanding()
            updateDropdown([], 0)
        }
        if (host) {
            host.resize()
        }
    },

    /**
     * Auto-loads layer- or viewport-scoped graphs from currently visible layers
     * so scientists can explore overview charts without an initial feature click.
     */
    loadDefaultLayerGraphs: function () {
        if (!this.wasInitialized || !L_.layers?.data) return false
        const items = []
        for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
            if (!L_.layers.on?.[layerName]) continue
            const graphItems = layerGraphsToItems(layerData, layerName).filter(
                (it) =>
                    it.config?.scope === 'layer' ||
                    it.config?.scope === 'viewport'
            )
            items.push(...graphItems)
        }
        if (items.length === 0) return false
        Viewer_.setItems(items, { feature: null, layer: null, initialIndex: 0 })
        return true
    },

    getLastImageId: function () {
        if (host) return host.getLastItemIndex()
        return Viewer_.lastImageId == null ? false : Viewer_.lastImageId
    },

    getLocation: function () {
        if (host) return host.getLocation()
        return false
    },
}

function renderImageHud() {
    // Image controls are rendered inline inside the Media Hero in ViewerTopBar
}

function getImageHeroCallbacks() {
    return {
        onZoomIn: () => {
            const vp = Viewer_.imageViewerMap?.viewport
            if (!vp) return
            vp.zoomBy(1.25)
            vp.applyConstraints()
        },
        onZoomOut: () => {
            const vp = Viewer_.imageViewerMap?.viewport
            if (!vp) return
            vp.zoomBy(0.8)
            vp.applyConstraints()
        },
        onHome: () => {
            Viewer_.imageViewerMap?.viewport?.goHome()
        },
        onRotationChange: (deg) => {
            Viewer_.imageViewerMap?.viewport?.setRotation(deg)
        },
        onFilterChange: ({ brightness, contrast, saturation }) => {
            const isDefault =
                brightness === 1 && contrast === 1 && saturation === 1
            $('#viewer .openseadragon-canvas').css({
                filter: isDefault
                    ? 'none'
                    : `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`,
            })
        },
    }
}

function buildToolBar() {
    $('#viewerToolBar').html('')

    const toolBarContainer = $('<div>')
        .attr('class', 'childpointerevents')
        .css({
            display: 'flex',
            'flex-direction': 'column',
            'align-items': 'flex-end',
            padding: '5px',
        })
    $('#viewerToolBar').append(toolBarContainer)
    Viewer_.toolBar = toolBarContainer

    Viewer_.baseToolbar = $('<div>').attr('class', 'viewerImageHudMount')
    if (Viewer_.primaryPane) {
        Viewer_.primaryPane.append(Viewer_.baseToolbar)
    } else {
        Viewer_.toolBar.append(Viewer_.baseToolbar)
    }
    renderImageHud()

    Viewer_.toolBarSelector = $('<div>')
        .attr('id', 'viewer_dropdownselector')
        .css('display', 'none')
    if (Viewer_.chromeTop) {
        Viewer_.chromeTop.find('#viewerChromeRight').prepend(Viewer_.toolBarSelector)
    } else {
        Viewer_.toolBar.prepend(Viewer_.toolBarSelector)
    }

    Viewer_.toolBarLoading = $('<div>')
        .attr('id', 'viewer_loading')
        .html('Loading')
    $('#viewer').append(Viewer_.toolBarLoading)

    Viewer_.toolBarhelp = $('<div>')
        .attr('id', 'viewer_Help')
        .html('Rotate - Left Click and Drag<br>Zoom - Mouse Wheel')
    Viewer_.toolBar.append(Viewer_.toolBarhelp)
}

function getLayerDisplayLabel(layerName) {
    if (!layerName) return null
    const data = L_.layers?.data?.[layerName]
    return data?.display_name || layerName
}

function updateDropdown(items, selectedIndex) {
    items = items || []
    if (!Viewer_.chromeTop) return

    const visibleModes = computeVisibleModes(items)
    const hasItems = items.length > 0
    const graphableLayerCount = collectAllGraphableLayers().length
    Viewer_.chromeTop.css('display', 'flex')

    if (
        typeof selectedIndex !== 'number' ||
        selectedIndex < 0 ||
        selectedIndex >= items.length
    ) {
        selectedIndex = 0
    }

    const effectiveMode = showModeChooser
        ? null
        : activeMode ||
          (items[selectedIndex]
              ? classifyItemMode(items[selectedIndex])
              : 'graph')

    const activeItem =
        showingGraphLandingWithItems || showModeChooser
            ? null
            : items[selectedIndex]

    // Breadcrumb trail for the Graph drill-down workflow:
    //   Step 1 (Pick Layer):          Layers
    //   Step 2 (Layer's Graphs):      ←  Layers / <Layer>
    //   Step 3a (Ad-Hoc Builder):     ←  Layers / <Layer> / Ad-Hoc
    //   Step 3b (Active Graph item):  ←  Layers / <Layer>   + [Graph Select]
    let breadcrumbs = []
    let onBack = null
    const builderOpen = isBuilderOpen()

    if (!showModeChooser && effectiveMode === 'graph') {
        if (builderOpen && !builderState?.isEditMode) {
            const bLayer =
                builderState?.initialLayerName || navSelectedLayerName || null
            const customOnly = isCustomGraphOnlyLayer(bLayer)
            breadcrumbs = [{ label: 'Layers', onClick: navigateToLayersList }]
            if (bLayer) {
                breadcrumbs.push(
                    customOnly
                        ? { label: getLayerDisplayLabel(bLayer) }
                        : {
                              label: getLayerDisplayLabel(bLayer),
                              onClick: () => navigateToLayerGraphs(bLayer),
                          }
                )
                onBack = customOnly
                    ? navigateToLayersList
                    : () => navigateToLayerGraphs(bLayer)
            } else {
                onBack = navigateToLayersList
            }
            breadcrumbs.push({ label: 'Custom Graph' })
        } else if (!hasItems || showingGraphLandingWithItems) {
            if (navSelectedLayerName) {
                breadcrumbs = [
                    { label: 'Layers', onClick: navigateToLayersList },
                    { label: getLayerDisplayLabel(navSelectedLayerName) },
                ]
                onBack = navigateToLayersList
            } else {
                breadcrumbs = [{ label: 'Layers' }]
                onBack = null
            }
        } else if (activeItem?.type === 'graph') {
            const activeLayerName =
                activeItem.layerName ||
                Viewer_.layer?.options?.layerName ||
                navSelectedLayerName ||
                null
            const customOnly = isCustomGraphOnlyLayer(activeLayerName)
            breadcrumbs = [{ label: 'Layers', onClick: navigateToLayersList }]
            if (activeLayerName) {
                breadcrumbs.push(
                    customOnly
                        ? { label: getLayerDisplayLabel(activeLayerName) }
                        : {
                              label: getLayerDisplayLabel(activeLayerName),
                              onClick: () =>
                                  navigateToLayerGraphs(activeLayerName),
                          }
                )
                onBack = customOnly
                    ? navigateToLayersList
                    : () => navigateToLayerGraphs(activeLayerName)
            } else {
                onBack = navigateToLayersList
            }
        }
    }

    // Scope Band 2 item Select to ONLY items belonging to the active mode
    const modeItems =
        showModeChooser ||
        showingGraphLandingWithItems ||
        (builderOpen && !builderState?.isEditMode) ||
        !effectiveMode
            ? []
            : items
                  .map((item, idx) => ({ item, idx }))
                  .filter(({ item }) => classifyItemMode(item) === effectiveMode)

    const hideActionDock = () => {
        if (Viewer_.actionStrip) {
            Viewer_.actionStrip
                .removeClass('viewerGraphHeroDock')
                .css('display', 'none')
        }
    }
    if (!showModeChooser && effectiveMode === 'graph' && (!activeItem || activeItem.type !== 'graph')) {
        hideActionDock()
    }

    let graphHeroMeta = null
    if (!showModeChooser && effectiveMode === 'graph') {
        const heroLayerName =
            (activeItem?.type === 'graph' && activeItem.layerName) ||
            (builderOpen && !builderState?.isEditMode && builderState?.initialLayerName) ||
            navSelectedLayerName ||
            (activeItem?.type === 'graph' && Viewer_.layer?.options?.layerName) ||
            null
        if (heroLayerName || activeItem?.type === 'graph') {
            const heroLayerData = heroLayerName
                ? L_.layers?.data?.[heroLayerName]
                : null
            const typeCfg = heroLayerData?.type
                ? LayerTypeRegistry.getConfig(heroLayerData.type)
                : null
            const isActiveGraph = Boolean(activeItem?.type === 'graph')
            const isCustomGraph = Boolean(activeItem?.custom)
            graphHeroMeta = {
                layerName: heroLayerName,
                layerDisplayName:
                    getLayerDisplayLabel(heroLayerName) ||
                    (activeItem?.name ? 'Multi-Layer' : 'Layer'),
                layerColor: typeCfg?.color || 'var(--color-vector, #245980)',
                layerIcon: typeCfg?.icon || 'mdi-vector-polygon',
                layerTypeLabel:
                    typeCfg?.displayName || heroLayerData?.type || 'Vector',
                isLayerOn: Boolean(
                    heroLayerName && L_.layers?.on?.[heroLayerName]
                ),
                isActiveGraph,
                isCustomGraph,
                customGraphsEnabled: Boolean(
                    heroLayerData && isLayerCustomGraphsEnabled(heroLayerData)
                ),
                onOpenCustomGraph: heroLayerName
                    ? () => openCustomGraphForLayer(heroLayerName)
                    : null,
                activeTitle:
                    activeItem?.name ||
                    (isCustomGraph ? 'Custom Graph' : null),
                onClickGraphs: navigateToLayersList,
                onClickLayer:
                    isActiveGraph &&
                    heroLayerName &&
                    !isCustomGraphOnlyLayer(heroLayerName)
                        ? () => navigateToLayerGraphs(heroLayerName)
                        : null,
            }
        }
    }

    let mediaHeroMeta = null
    if (
        !showModeChooser &&
        effectiveMode &&
        effectiveMode !== 'graph' &&
        modeItems.length > 0
    ) {
        const mediaLayerName = Viewer_.layer?.options?.layerName || null
        const mediaLayerData = mediaLayerName
            ? L_.layers?.data?.[mediaLayerName]
            : null
        const typeCfg = mediaLayerData?.type
            ? LayerTypeRegistry.getConfig(mediaLayerData.type)
            : null
        mediaHeroMeta = {
            mode: effectiveMode,
            layerName: mediaLayerName,
            layerDisplayName:
                getLayerDisplayLabel(mediaLayerName) || 'Layer',
            layerColor: typeCfg?.color || 'var(--color-vector, #245980)',
            layerIcon: typeCfg?.icon || 'mdi-vector-polygon',
            layerTypeLabel:
                typeCfg?.displayName || mediaLayerData?.type || 'Vector',
            featureName:
                getFeatureDisplayName(Viewer_.feature) ||
                activeItem?.name ||
                'Feature',
            imageHudVisible,
            imageHudResetToken,
            imageCallbacks: getImageHeroCallbacks(),
        }
    }

    if (!topBarRoot) {
        topBarRoot = createRoot(Viewer_.chromeTop[0])
    }
    topBarRoot.render(
        React.createElement(ViewerTopBar, {
            visibleModes,
            graphableLayerCount,
            activeMode: effectiveMode,
            savedPreferredMode,
            showModeChooser,
            modeFallbackInfo,
            onSelectMode: (modeId) => selectViewerMode(modeId),
            breadcrumbs,
            onBack,
            modeItems,
            activeIndex: selectedIndex,
            graphHeroMeta,
            graphHeroActions:
                graphHeroMeta?.isActiveGraph ? graphHeroActions : null,
            mediaHeroMeta,
            mediaHeroActions: mediaHeroMeta ? mediaHeroActions : null,
            onSelectItem: (idx) => {
                if (idx !== Viewer_.lastImageId) {
                    Viewer_.changeImage(idx)
                }
            },
        })
    )
}

export default Viewer_
