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

import './Viewer_.css'

let L = window.L

let host = null
let resizeObserver = null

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
    }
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

        this.imageIntro = $('<div>')
            .attr('id', 'imageViewerIntro')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
            })
        this.viewer.append(this.imageIntro)

        const introMessage = $('<div>')
            .css({
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translateX(-50%) translateY(-50%)',
                width: '200px',
                'text-align': 'center',
            })
            .html('To begin, select any imagery- or graph-enabled feature.')
        this.imageIntro.append(introMessage)

        this.lookupPath = L_.missionPath + 'Data/mosaic_parameters.csv'

        buildToolBar()

        const hostApi = createHostApi()
        host = createViewerHost({
            onEmpty: () => {
                hostApi.setBaseToolbarVisible(false)
                hostApi.setIntroVisible(true)
            },
            onBeforeShow: (item) => {
                if (Viewer_.Map_) {
                    Viewer_.Map_.rmNotNull(Viewer_.Map_.tempPhotosphereWedge)
                }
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
                renderer.mount?.(Viewer_.viewer, hostApi)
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
        this.lastImageId = null
        if (host) {
            host.clear()
        } else {
            if (this.baseToolbar) this.baseToolbar.css('display', 'none')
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
    },

    // images is [ { 'url': '', 'name': '', 'isPanoramic': false }, ... ]
    // Combines feature imagery with any graphs configured on the layer.
    changeImages: function (feature, layer) {
        const layerName = layer?.options?.layerName || null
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
            (!Viewer_.items || Viewer_.items.length === 0)
        ) {
            this.loadDefaultLayerGraphs()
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
            display: 'flex',
            'flex-direction': 'column',
            'align-items': 'flex-end',
        })
    Viewer_.toolBar.append(Viewer_.baseToolbar)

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

    Viewer_.toolBarSelector = $('<div>').attr('id', 'viewer_dropdownselector')
    Viewer_.toolBar.prepend(Viewer_.toolBarSelector)

    Viewer_.toolBarLoading = $('<div>')
        .attr('id', 'viewer_loading')
        .html('Loading')
    $('#viewer').append(Viewer_.toolBarLoading)

    Viewer_.toolBarhelp = $('<div>')
        .attr('id', 'viewer_Help')
        .html('Rotate - Left Click and Drag<br>Zoom - Mouse Wheel')
    Viewer_.toolBar.append(Viewer_.toolBarhelp)
}

function updateDropdown(items, selectedIndex) {
    items = items || []

    const noImageryName = 'No Imagery'

    if (items.length === 0) {
        items = [{ name: noImageryName }]
        selectedIndex = 0
    } else if (
        typeof selectedIndex !== 'number' ||
        selectedIndex < 0 ||
        selectedIndex >= items.length
    ) {
        selectedIndex = 0
    }

    $('#viewer_dropdownselector').html(
        Dropy.construct(
            items.map((elm) => elm.name),
            items[selectedIndex].name,
            selectedIndex
        )
    )
    Dropy.init($('#viewer_dropdownselector'), function (idx) {
        Viewer_.changeImage(idx)
    })
}

export default Viewer_
