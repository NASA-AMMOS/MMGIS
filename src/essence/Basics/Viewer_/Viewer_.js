import $ from 'jquery'
import F_ from '../Formulae_/Formulae_'
import L_ from '../Layers_/Layers_'

import Dropy from '../../../external/Dropy/dropy'

import { createViewerHost } from './ViewerHost'
import { createImageRenderer } from './renderers/ImageRenderer'
import { createPhotosphereRenderer } from './renderers/PhotosphereRenderer'
import { createModelRenderer } from './renderers/ModelRenderer'
import { createPDFRenderer } from './renderers/PDFRenderer'
import { createVideoRenderer } from './renderers/VideoRenderer'
import { createGifRenderer } from './renderers/GifRenderer'
import { createGraphRenderer } from './renderers/GraphRenderer'
import defaultGraphRegistry from './graph/GraphRegistry'
import { layerGraphsToItems } from './graph/GraphConfig'
import { renderGraphBuilder } from './graph/GraphBuilder'

import './Viewer_.css'

let L = window.L

let host = null
let splitRenderer = null
let splitMode = false
let splitGraphIndex = -1
let resizeObserver = null
let builderController = null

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

function getItemTag(item) {
    if (!item) return 'ITEM'
    if (item.type === 'graph') return 'GRAPH'
    if (item.isPanoramic) return '360'
    if (item.isModel) return '3D'
    const ext = item.url ? F_.getExtension(item.url).toLowerCase() : ''
    if (ext === 'pdf') return 'PDF'
    if (['mp4', 'webm', 'ogg', 'mov'].includes(ext)) return 'VID'
    if (ext === 'gif') return 'GIF'
    return 'IMG'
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
            if (!Viewer_.baseToolbar) return
            Viewer_.baseToolbar.css('display', visible ? 'flex' : 'none')
            if (Viewer_.actionStrip) {
                const hasCustom =
                    Viewer_.rendererActions &&
                    Viewer_.rendererActions.children().length > 0
                Viewer_.actionStrip.css(
                    'display',
                    visible || hasCustom ? 'flex' : 'none'
                )
            }
        },
        getActionSlot: () => Viewer_.rendererActions,
        setActionStripVisible: (visible) => {
            if (!Viewer_.actionStrip) return
            Viewer_.actionStrip.css('display', visible ? 'flex' : 'none')
        },
        setStatusBar: (leftHtml, rightEl) => {
            if (!Viewer_.statusBar) return
            if (!leftHtml && !rightEl) {
                Viewer_.statusBar.css('display', 'none')
                return
            }
            Viewer_.statusBar.css('display', 'flex')
            if (Viewer_.statusLeft) Viewer_.statusLeft.html(leftHtml || '')
            if (Viewer_.statusRight) {
                Viewer_.statusRight.empty()
                if (rightEl) Viewer_.statusRight.append(rightEl)
            }
        },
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
        openGraphEditor: (item, onApply, onLiveChange) => {
            openBuilderOverlay({
                initialLayerName:
                    item?.layerName ||
                    Viewer_.layer?.options?.layerName ||
                    null,
                initialConfig: item?.config || null,
                isEditMode: true,
                onApply,
                onLiveChange,
            })
        },
    }
}

function extractLayerFeatures(layerName) {
    if (!layerName) return []
    const uuid =
        typeof L_.asLayerUUID === 'function' ? L_.asLayerUUID(layerName) : null
    const leafletLayer =
        L_.layers?.layer?.[layerName] ||
        (uuid ? L_.layers?.layer?.[uuid] : null)
    const out = []
    const walk = (grp) => {
        if (!grp) return
        if (grp.feature) {
            out.push(grp.feature)
            return
        }
        if (typeof grp.eachLayer === 'function') {
            grp.eachLayer((sub) => walk(sub))
        }
    }
    walk(leafletLayer)
    if (out.length === 0 && Array.isArray(leafletLayer?._sourceGeoJSON?.features)) {
        return leafletLayer._sourceGeoJSON.features
    }
    return out
}

function collectMissionGraphLayers() {
    if (!L_.layers?.data) return []
    const results = []
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || typeof layerData !== 'object') continue
        const graphs = layerGraphsToItems(layerData, layerName)
        if (graphs.length > 0) {
            results.push({
                name: layerName,
                displayName: layerData.display_name || layerName,
                on: Boolean(L_.layers.on?.[layerName]),
                layerData,
                graphs,
            })
        }
    }
    return results
}

function collectMissionVectorLayers() {
    if (!L_.layers?.data) return []
    const results = []
    for (const [layerName, layerData] of Object.entries(L_.layers.data)) {
        if (!layerData || typeof layerData !== 'object') continue
        if (!['vector', 'vectortile', 'query'].includes(layerData.type)) continue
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

async function activateGraphLayer(entry) {
    if (!entry) return
    if (!L_.layers.on?.[entry.name] && typeof L_.toggleLayer === 'function') {
        try {
            await L_.toggleLayer(entry.layerData)
        } catch (e) {}
    }
    await zoomToLayerExtent(entry.name, entry.layerData)
    const graphItems = layerGraphsToItems(entry.layerData, entry.name)
    if (graphItems.length > 0) {
        Viewer_.setItems(graphItems, {
            feature: null,
            layer: null,
            initialIndex: 0,
        })
    }
}

function closeBuilderOverlay() {
    builderController = null
    if (Viewer_.builderOverlay) {
        Viewer_.builderOverlay
            .removeClass('docked')
            .css('display', 'none')
            .empty()
    }
    if (Viewer_.canvasArea) {
        Viewer_.canvasArea.removeClass('builderDocked')
    }
    if (host) host.resize()
}

function openBuilderOverlay(opts = {}) {
    if (!Viewer_.builderOverlay) return
    const layers = collectMissionVectorLayers()
    const currentLayerName =
        opts.initialLayerName ||
        Viewer_.items?.[Viewer_.lastImageId]?.layerName ||
        Viewer_.layer?.options?.layerName ||
        layers.find((l) => l.on && l.features.length > 0)?.name ||
        layers.find((l) => l.on)?.name ||
        layers[0]?.name ||
        null

    const isEditMode = Boolean(opts.isEditMode)
    Viewer_.builderOverlay
        .toggleClass('docked', isEditMode)
        .css('display', 'flex')
        .empty()
    if (Viewer_.canvasArea) {
        Viewer_.canvasArea.toggleClass('builderDocked', isEditMode)
    }
    if (isEditMode && host) {
        setTimeout(() => host.resize(), 0)
    }

    builderController = renderGraphBuilder(Viewer_.builderOverlay, {
        layers,
        initialLayerName: currentLayerName,
        initialConfig: opts.initialConfig || null,
        hasFeature: Boolean(Viewer_.feature),
        featureLabel: getFeatureDisplayName(Viewer_.feature),
        featureLayerName: Viewer_.layer?.options?.layerName || null,
        isEditMode,
        onCancel: closeBuilderOverlay,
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
    })
}

function renderGraphsLanding() {
    if (!Viewer_.imageIntro) return
    Viewer_.imageIntro.empty()
    const graphLayers = collectMissionGraphLayers()
    const vectorLayers = collectMissionVectorLayers()

    const wrap = $('<div>').attr('class', 'viewerLanding')
    if (graphLayers.length > 0) {
        wrap.append(
            $('<div>')
                .attr('class', 'viewerLandingTitle')
                .text(`Graph-Enabled Layers (${graphLayers.length})`)
        )
        wrap.append(
            $('<div>')
                .attr('class', 'viewerLandingSub')
                .text(
                    'Click a layer to turn it on, zoom to its full extent, and open its graphs.'
                )
        )
        const list = $('<div>').attr('class', 'viewerLandingList')
        graphLayers.forEach((entry) => {
            const types = Array.from(
                new Set(entry.graphs.map((g) => g.config?.type || 'graph'))
            ).join(', ')
            const row = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerLandingRow')
                .on('click', () => activateGraphLayer(entry))
            const left = $('<div>').attr('class', 'viewerLandingRowInfo')
            left.append(
                $('<div>')
                    .attr('class', 'viewerLandingRowName')
                    .text(entry.displayName)
            )
            left.append(
                $('<div>')
                    .attr('class', 'viewerLandingRowMeta')
                    .text(
                        `${entry.graphs.length} ${
                            entry.graphs.length === 1 ? 'graph' : 'graphs'
                        } · ${types}`
                    )
            )
            const badge = $('<span>')
                .attr(
                    'class',
                    'viewerLandingBadge ' + (entry.on ? 'on' : 'off')
                )
                .text(entry.on ? 'ON · Zoom →' : 'OFF · Turn On & Zoom →')
            row.append(left, badge)
            list.append(row)
        })
        wrap.append(list)
    } else {
        wrap.append(
            $('<div>')
                .attr('class', 'viewerLandingSub')
                .text('Select any imagery- or graph-enabled feature on the map.')
        )
    }

    if (vectorLayers.length > 0) {
        const actions = $('<div>').attr('class', 'viewerLandingActions')
        actions.append(
            $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerActBtn gold')
                .css({ width: '100%', padding: '6px 10px' })
                .text('+ Build Ad-Hoc Graph from Any Layer')
                .on('click', () => openBuilderOverlay())
        )
        wrap.append(actions)
    }

    Viewer_.imageIntro.append(wrap)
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
    splitPane: null,
    splitPaneSelect: null,
    splitPaneBody: null,
    statusBar: null,
    statusLeft: null,
    statusRight: null,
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

        // Band 1: Unified Item Tab Strip
        this.chromeTop = $('<div>').attr('id', 'viewerChromeTop')
        this.tabStrip = $('<div>').attr('id', 'viewerTabStrip')
        const chromeRight = $('<div>').attr('id', 'viewerChromeRight')
        this.splitToggleBtn = $('<button>')
            .attr('id', 'viewerSplitToggle')
            .attr('type', 'button')
            .attr('class', 'viewerActBtn')
            .attr('title', 'Toggle 2-Pane Split Graphs')
            .text('2-Pane')
            .css('display', 'none')
            .on('click', () => {
                toggleSplitMode()
            })
        this.newGraphBtn = $('<button>')
            .attr('id', 'viewerNewGraphBtn')
            .attr('type', 'button')
            .attr('class', 'viewerActBtn gold')
            .attr('title', 'Build an ad-hoc graph from any vector or query layer')
            .text('+ Graph')
            .on('click', () => {
                openBuilderOverlay()
            })
        chromeRight.append(this.newGraphBtn, this.splitToggleBtn)
        this.chromeTop.append(this.tabStrip).append(chromeRight)
        this.viewer.append(this.chromeTop)

        // Band 2: Renderer-Specific Action Strip
        this.actionStrip = $('<div>').attr('id', 'viewerActionStrip')
        this.rendererActions = $('<div>').attr('id', 'viewerRendererActions')
        this.actionStrip.append(this.rendererActions)
        this.viewer.append(this.actionStrip)

        // Band 3: Unobstructed Canvas Area (1-Pane or 2-Pane Split)
        this.canvasArea = $('<div>').attr('id', 'viewerCanvasArea')
        this.primaryPane = $('<div>').attr('id', 'viewerPrimaryPane')
        this.splitPane = $('<div>').attr('id', 'viewerSplitPane')
        const splitHdr = $('<div>').attr('id', 'viewerSplitPaneHeader')
        this.splitPaneSelect = $('<select>').attr('id', 'viewerSplitPaneSelect')
        this.splitPaneSelect.on('change', () => {
            const idx = Number(this.splitPaneSelect.val())
            if (Number.isFinite(idx)) {
                splitGraphIndex = idx
                renderSplitPane()
            }
        })
        const splitClose = $('<button>')
            .attr('type', 'button')
            .attr('class', 'viewerActBtn')
            .html('&times;')
            .attr('title', 'Close Split Pane')
            .on('click', () => {
                setSplitMode(false)
            })
        splitHdr.append(this.splitPaneSelect).append(splitClose)
        this.splitPaneBody = $('<div>').attr('id', 'viewerSplitPaneBody')
        this.splitPane.append(splitHdr).append(this.splitPaneBody)
        this.canvasArea.append(this.primaryPane).append(this.splitPane)
        this.viewer.append(this.canvasArea)

        // Band 4: Shared Bottom Status Bar
        this.statusBar = $('<div>').attr('id', 'viewerStatusBar')
        this.statusLeft = $('<div>').attr('id', 'viewerStatusLeft')
        this.statusRight = $('<div>').attr('id', 'viewerStatusRight')
        this.statusBar.append(this.statusLeft).append(this.statusRight)
        this.viewer.append(this.statusBar)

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
                if (Viewer_.rendererActions) Viewer_.rendererActions.empty()
                hostApi.setActionStripVisible(false)
                hostApi.setStatusBar(null, null)
                closeBuilderOverlay()
                renderGraphsLanding()
                hostApi.setIntroVisible(true)
                updateDropdown([], 0)
                setSplitMode(false)
            },
            onBeforeShow: (item) => {
                if (Viewer_.Map_) {
                    Viewer_.Map_.rmNotNull(Viewer_.Map_.tempPhotosphereWedge)
                }
                if (Viewer_.rendererActions) Viewer_.rendererActions.empty()
                hostApi.setActionStripVisible(false)
                hostApi.setStatusBar(
                    item
                        ? `<span>${item.name || 'Item'}</span>`
                        : null,
                    null
                )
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

    clearImage: function () {
        this.images = []
        this.items = []
        this.feature = null
        this.layer = null
        this.lastImageId = null
        closeBuilderOverlay()
        if (host) {
            host.clear()
        } else {
            if (this.baseToolbar) this.baseToolbar.css('display', 'none')
            renderGraphsLanding()
            if (this.imageIntro) this.imageIntro.css('display', 'block')
        }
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
        refreshSplitControls(list, initialIndex)
        if (splitMode) renderSplitPane()
    },

    onFeatureDeselect: function () {
        this.feature = null
        this.layer = null
        if (isBuilderOpen() && builderController) {
            builderController.updateSelection({
                hasFeature: false,
                featureLabel: null,
                featureLayerName: null,
            })
            return
        }
        const hasAdhoc = (this.items || []).some((it) => it?.adhoc)
        if (!hasAdhoc) {
            this.clearImage()
        } else {
            this.highlight(null)
        }
    },

    // images is [ { 'url': '', 'name': '', 'isPanoramic': false }, ... ]
    // Combines feature imagery with any graphs configured on the layer.
    changeImages: function (feature, layer) {
        const layerName = layer?.options?.layerName || null

        // If the Ad-Hoc Graph Builder is open, update its live selection context
        // instead of clobbering the Viewer behind the builder overlay.
        if (isBuilderOpen() && builderController) {
            Viewer_.feature = feature
            Viewer_.layer = layer
            builderController.updateSelection({
                hasFeature: Boolean(feature),
                featureLabel: getFeatureDisplayName(feature),
                featureLayerName: layerName,
            })
            return
        }

        const layerData = layerName ? L_.layers?.data?.[layerName] : null
        let images = L_.propertiesToImages(
            feature.properties,
            layer?.options?.metadata ? layer.options.metadata.base_url || '' : ''
        )
        const graphItems = layerGraphsToItems(layerData, layerName)
        const combined = [...(images || []), ...graphItems]

        // Don't refresh if the same exact point is clicked,
        // that's just annoying. So skip over it.
        if (
            Viewer_.feature &&
            JSON.stringify(Viewer_.feature) === JSON.stringify(feature) &&
            Viewer_.layer &&
            Viewer_.layer?.options?.layerName === layerName
        ) {
            return
        }

        // If the user is currently viewing a graph from the same layer, keep
        // that graph selected across feature clicks so canReuse updates
        // highlight/selection smoothly instead of jumping back to index 0.
        let initialIndex = 0
        const currentItem =
            Viewer_.lastImageId != null
                ? Viewer_.items?.[Viewer_.lastImageId]
                : null
        if (currentItem?.type === 'graph' && currentItem.graphId) {
            const matchingIdx = combined.findIndex(
                (it) =>
                    it.type === 'graph' && it.graphId === currentItem.graphId
            )
            if (matchingIdx >= 0) {
                initialIndex = matchingIdx
            }
        }

        Viewer_.setItems(combined, { feature, layer, initialIndex })
    },

    changeImage: function (imageId, setLocAfter) {
        if (!this.wasInitialized || !host) return
        Viewer_.lastImageId = imageId
        updateDropdown(Viewer_.items, imageId)
        host.activateIndex(imageId, {
            feature: Viewer_.feature,
            layer: Viewer_.layer,
            setLocAfter: Boolean(setLocAfter),
        })
        refreshSplitControls(Viewer_.items, imageId)
        if (splitMode) renderSplitPane()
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
        if (splitMode && splitRenderer) {
            splitRenderer.highlight?.(layer)
        }
    },

    invalidateSize: function () {
        if (
            this.wasInitialized &&
            (!Viewer_.items || Viewer_.items.length === 0)
        ) {
            renderGraphsLanding()
            updateDropdown([], 0)
        }
        if (host) {
            host.resize()
        }
        if (splitMode && splitRenderer) {
            splitRenderer.resize?.()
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

    Viewer_.baseToolbar = $('<div>')
        .attr('class', 'osd-custom-buttons')
        .css({
            display: 'none',
            'flex-direction': 'row',
            'align-items': 'center',
        })
    if (Viewer_.actionStrip) {
        Viewer_.actionStrip.prepend(Viewer_.baseToolbar)
    } else {
        Viewer_.toolBar.append(Viewer_.baseToolbar)
    }

    // prettier-ignore
    Viewer_.baseToolbar.append($('<div>')
        .attr('id', 'osd-settings')
        .css({
            'display': 'flex',
            'width': 'auto',
            'padding': '0px 6px'
        })
        .html(
            [
                '<div>',
                    "<div id='Viewer_Settings' class='mmgisButton3' title='Link' style='height: unset; line-height: 24px; margin: unset; padding-left: unset; padding-right: unset; border-radius: unset;'>",
                        "<i class='mdi mdi-tune mdi-18px'></i>",
                    '</div>',
                    "<div id='Viewer_SettingsSettings' class='mmgisButton3' style='height: unset; line-height: 24px; margin: unset; padding-left: unset; padding-right: unset; border-radius: unset;'>",
                        "<i class='mdi mdi-menu-down mdi-18px'></i>",
                    '</div>',
                    "<div id='Viewer_SettingsReset' class='mmgisButton3' style='display: none; height: unset; line-height: 24px; margin: unset; padding-left: unset; padding-right: unset; border-radius: unset;'>",
                        "<i class='mdi mdi-refresh mdi-18px'></i>",
                    '</div>',
                    "<div id='Viewer_SettingsSettingsPanel' style='display: none; position: absolute; top: 100%; right: 0; background: var(--color-a); width: 42px;'>",
                        '<ul style="position: absolute; left: 0; list-style-type: none; margin: 0; padding: 8px 8px 5px 8px; border-radius: 3px; width: 220px; background: var(--color-a);">',
                            '<li style="height: 19px; line-height: 19px;">',
                                '<div style="display: flex; justify-content: space-between;">',
                                    '<div style="font-size: 13px;">Rotation</div>',
                                    '<input class="viewer_rotationslider slider2" style="background: var(--color-a3); width: 120px;" type="range" min="0" max="360" step="1" value="0" default="0">',
                                '</div>',
                            '</li>',
                            '<li style="height: 19px; line-height: 19px;">',
                                '<div style="display: flex; justify-content: space-between;">',
                                    '<div style="font-size: 13px;">Brightness</div>',
                                    '<input class="viewer_filterslider viewer_filterslider_brightness slider2" style="background: var(--color-a3); width: 120px;" type="range" min="0.25" max="2" step="0.05" value="1" default="1">',
                                '</div>',
                            '</li>',
                            '<li style="height: 19px; line-height: 19px;">',
                                '<div style="display: flex; justify-content: space-between;">',
                                    '<div style="font-size: 13px;">Contrast</div>',
                                    '<input class="viewer_filterslider viewer_filterslider_contrast slider2" style="background: var(--color-a3); width: 120px;" type="range" min="0.25" max="6" step="0.05" value="1" default="1">',
                                '</div>',
                            '</li>',
                            '<li style="height: 19px; line-height: 19px;">',
                                '<div style="display: flex; justify-content: space-between;">',
                                    '<div style="font-size: 13px;">Saturation</div>',
                                    '<input class="viewer_filterslider viewer_filterslider_saturate slider2" style="background: var(--color-a3); width: 120px;" type="range" min="0" max="2" step="0.05" value="1" default="1">',
                                '</div>',
                            '</li>',
                        '</ul>',
                    '</div>',
                '<div>',
            ].join('')
        ))

    Viewer_.baseToolbar.append(
        $('<div>')
            .attr('id', 'osd-zoomin')
            .html("<i class='mdi mdi-plus mdi-18px'></i>")
    )
    Viewer_.baseToolbar.append(
        $('<div>')
            .attr('id', 'osd-zoomout')
            .html("<i class='mdi mdi-minus mdi-18px'></i>")
    )
    Viewer_.baseToolbar.append(
        $('<div>')
            .attr('id', 'osd-home')
            .html("<i class='mdi mdi-home-variant-outline mdi-18px'></i>")
    )

    $('#Viewer_SettingsSettings, #Viewer_Settings').click(function () {
        const display = $('#Viewer_SettingsSettingsPanel').css('display')
        if (display === 'none') {
            $('#Viewer_SettingsSettingsPanel').css('display', 'inherit')
            $('#Viewer_SettingsReset').css('display', 'inline')
        } else {
            $('#Viewer_SettingsSettingsPanel').css('display', 'none')
            $('#Viewer_SettingsReset').css('display', 'none')
        }
    })

    $('.viewer_rotationslider').on('input', function () {
        Viewer_.imageViewerMap.viewport.setRotation($(this).val())
    })
    $('#Viewer_SettingsReset').on('click', function () {
        $('.viewer_rotationslider').val(0)
        Viewer_.imageViewerMap.viewport.setRotation(0)

        $('.viewer_filterslider_brightness').val(1)
        $('.viewer_filterslider_contrast').val(1)
        $('.viewer_filterslider_saturate').val(1)
        $('#viewer .openseadragon-canvas').css({
            filter: 'brightness(1) contrast(1) saturate(1)',
        })
    })
    $('.viewer_filterslider').on('input', function () {
        const brightness = $(this).hasClass('viewer_filterslider_brightness')
            ? $(this).val()
            : $('.viewer_filterslider_brightness').val()
        const contrast = $(this).hasClass('viewer_filterslider_contrast')
            ? $(this).val()
            : $('.viewer_filterslider_contrast').val()
        const saturation = $(this).hasClass('viewer_filterslider_saturate')
            ? $(this).val()
            : $('.viewer_filterslider_saturate').val()

        $('#viewer .openseadragon-canvas').css({
            filter:
                'brightness(' +
                brightness +
                ') contrast(' +
                contrast +
                ') saturate(' +
                saturation +
                ')',
        })
    })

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

function getGraphItemIndices(items) {
    const indices = []
    ;(items || []).forEach((it, idx) => {
        if (it && it.type === 'graph') indices.push(idx)
    })
    return indices
}

function refreshSplitControls(items, selectedIndex) {
    if (!Viewer_.splitToggleBtn) return
    const graphIndices = getGraphItemIndices(items)
    const activeItem = items?.[selectedIndex]
    const canSplit =
        graphIndices.length >= 2 && activeItem && activeItem.type === 'graph'
    Viewer_.splitToggleBtn.css('display', canSplit ? 'inline-flex' : 'none')
    Viewer_.splitToggleBtn.toggleClass('active', splitMode && canSplit)
    Viewer_.splitToggleBtn.text(splitMode && canSplit ? '1-Pane' : '2-Pane')
    if (!canSplit && splitMode) {
        setSplitMode(false)
        return
    }
    if (canSplit && Viewer_.splitPaneSelect) {
        if (
            splitGraphIndex < 0 ||
            splitGraphIndex === selectedIndex ||
            !graphIndices.includes(splitGraphIndex)
        ) {
            splitGraphIndex =
                graphIndices.find((idx) => idx !== selectedIndex) ??
                graphIndices[0]
        }
        Viewer_.splitPaneSelect.empty()
        graphIndices.forEach((idx) => {
            const it = items[idx]
            Viewer_.splitPaneSelect.append(
                $('<option>')
                    .attr('value', String(idx))
                    .text(it.name || `Graph ${idx + 1}`)
                    .prop('selected', idx === splitGraphIndex)
            )
        })
    }
}

function setSplitMode(enabled) {
    splitMode = Boolean(enabled)
    if (Viewer_.splitPane) {
        Viewer_.splitPane.css('display', splitMode ? 'flex' : 'none')
    }
    if (!splitMode && splitRenderer) {
        splitRenderer.hide?.()
    }
    if (splitMode) {
        renderSplitPane()
    }
    refreshSplitControls(Viewer_.items, Viewer_.lastImageId)
    setTimeout(() => {
        if (host) host.resize()
        if (splitMode && splitRenderer) splitRenderer.resize?.()
    }, 10)
}

function toggleSplitMode() {
    setSplitMode(!splitMode)
}

function renderSplitPane() {
    if (!splitMode || !Viewer_.splitPaneBody) return
    const item = Viewer_.items?.[splitGraphIndex]
    if (!item || item.type !== 'graph') return
    if (!splitRenderer) {
        splitRenderer = createGraphRenderer(defaultGraphRegistry, {
            isSplitPane: true,
        })
        splitRenderer.mount(Viewer_.splitPaneBody, {
            getMap: () => Viewer_.Map_,
            setLoading: () => {},
            setIntroVisible: () => {},
            setBaseToolbarVisible: () => {},
            selectFeature: (feature, layer) => {
                if (feature && layer) Viewer_.changeImages(feature, layer)
            },
        })
    }
    splitRenderer.show(item, {
        feature: Viewer_.feature,
        layer: Viewer_.layer,
    })
}

let dragTabIndex = -1

function moveItemTab(fromIdx, toIdx) {
    const items = Viewer_.items
    if (
        !Array.isArray(items) ||
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= items.length ||
        toIdx >= items.length
    ) {
        return
    }
    const activeItem = items[Viewer_.lastImageId]
    const splitItem =
        splitGraphIndex >= 0 ? items[splitGraphIndex] : null

    const [moved] = items.splice(fromIdx, 1)
    items.splice(toIdx, 0, moved)
    Viewer_.images = items

    const nextActive = Math.max(0, items.indexOf(activeItem))
    Viewer_.lastImageId = nextActive
    if (splitItem) {
        splitGraphIndex = items.indexOf(splitItem)
    }
    if (host) {
        host.items = items
        host.activeIndex = nextActive
    }
    updateDropdown(items, nextActive)
    refreshSplitControls(items, nextActive)
}

function updateDropdown(items, selectedIndex) {
    items = items || []

    const hasItems = items.length > 0
    const graphLayers = !hasItems ? collectMissionGraphLayers() : []
    const vectorLayers = !hasItems ? collectMissionVectorLayers() : []
    const showChrome = hasItems || graphLayers.length > 0 || vectorLayers.length > 0
    if (Viewer_.chromeTop) {
        Viewer_.chromeTop.css('display', showChrome ? 'flex' : 'none')
    }

    const noImageryName = 'No Imagery'
    const displayItems = hasItems ? items : [{ name: noImageryName }]
    if (
        typeof selectedIndex !== 'number' ||
        selectedIndex < 0 ||
        selectedIndex >= displayItems.length
    ) {
        selectedIndex = 0
    }

    // Render VSCode-style Band 1 item tabs (drag-and-drop reorderable)
    if (Viewer_.tabStrip) {
        Viewer_.tabStrip.empty()
        if (!hasItems && (graphLayers.length > 0 || vectorLayers.length > 0)) {
            const landingTab = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerTabItem active')
                .attr('title', 'Graph-enabled layers and ad-hoc graph builder')
                .on('click', () => {
                    closeBuilderOverlay()
                    renderGraphsLanding()
                })
            landingTab.append(
                $('<span>').attr('class', 'viewerTabTag').text('GRAPH')
            )
            landingTab.append($('<span>').text('Graphs'))
            Viewer_.tabStrip.append(landingTab)
        } else if (hasItems) {
            items.forEach((elm, idx) => {
                const btn = $('<button>')
                    .attr('type', 'button')
                    .attr('draggable', items.length > 1 ? 'true' : 'false')
                    .attr(
                        'class',
                        'viewerTabItem' + (idx === selectedIndex ? ' active' : '')
                    )
                    .attr(
                        'title',
                        (elm.name || `Item ${idx + 1}`) +
                            (items.length > 1 ? ' (drag to reorder)' : '')
                    )
                    .on('click', () => {
                        if (idx !== Viewer_.lastImageId) {
                            Viewer_.changeImage(idx)
                        }
                    })
                    .on('dragstart', (e) => {
                        dragTabIndex = idx
                        btn.addClass('dragging')
                        if (e.originalEvent?.dataTransfer) {
                            e.originalEvent.dataTransfer.effectAllowed = 'move'
                            e.originalEvent.dataTransfer.setData(
                                'text/plain',
                                String(idx)
                            )
                        }
                    })
                    .on('dragend', () => {
                        dragTabIndex = -1
                        Viewer_.tabStrip
                            .find('.viewerTabItem')
                            .removeClass('dragging dragOver')
                    })
                    .on('dragover', (e) => {
                        if (dragTabIndex < 0 || dragTabIndex === idx) return
                        e.preventDefault()
                        btn.addClass('dragOver')
                    })
                    .on('dragleave', () => {
                        btn.removeClass('dragOver')
                    })
                    .on('drop', (e) => {
                        e.preventDefault()
                        btn.removeClass('dragOver')
                        if (dragTabIndex >= 0 && dragTabIndex !== idx) {
                            const from = dragTabIndex
                            dragTabIndex = -1
                            moveItemTab(from, idx)
                        }
                    })
                btn.append(
                    $('<span>')
                        .attr('class', 'viewerTabTag')
                        .text(getItemTag(elm))
                )
                btn.append($('<span>').text(elm.name || `Item ${idx + 1}`))
                Viewer_.tabStrip.append(btn)
            })
        }
    }

    // Show compact Dropy overflow selector when >4 items
    const showOverflow = items.length > 4
    $('#viewer_dropdownselector')
        .css('display', showOverflow ? 'block' : 'none')
        .html(
            Dropy.construct(
                displayItems.map((elm) => elm.name),
                displayItems[selectedIndex].name,
                selectedIndex
            )
        )
    Dropy.init($('#viewer_dropdownselector'), function (idx) {
        Viewer_.changeImage(idx)
    })
}

export default Viewer_
