import $ from 'jquery'
import Sortable from 'sortablejs'
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import LayerTypeRegistry from '@basics/Layers_/registry/LayerTypeRegistry'
import LayerAttachmentRegistry from '@basics/Layers_/registry/LayerAttachmentRegistry'
import { deriveLegend } from '@basics/Layers_/legend/LayerLegend'
import {
    COLOR_ATTRIBUTES,
    DEFAULT_ATTRIBUTE,
    GROUP_STATS,
    attributeOf,
    groupStatDomain,
    propertyTypeOf,
    rulePropertyLabel,
    rulePropertyPath,
    ruleStatOf,
    styleableAttributes,
} from '@basics/Layers_/render/dynamicStyle'
import {
    getDomainMode,
    getDynamicStyle,
    getLayerDynamicStyleRules,
    getStatsFields,
    getViewedRules,
} from '@basics/Layers_/render/layerDynamicStyle'
import refreshLayer from '@basics/Layers_/lifecycle/refresh'
import {
    RESTYLED_EVENT,
    geodatasetOf,
    overrideDynamicStyle,
    overrideDynamicStyleRuleOf,
    propertyStats,
} from '@basics/Layers_/render/dynamicStyleRuntime'

import React from 'react'
import { createRoot } from 'react-dom/client'

import DataShaders from '@essence/services/DataShaders'
import DynamicStyleRamp from './components/DynamicStyleRamp'
import LayerInfoModal from './LayerInfoModal/LayerInfoModal'
import Filtering from '@basics/Layers_/Filtering/Filtering'
import Help from '@basics/UserInterface_/components/Help/Help'
import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'
import Toast from '@design/components/Toast/Toast'
import TimeUI from '@basics/TimeControl_/TimeUI'

import LegendTool from '../Legend/LegendTool.js'

import tippy from 'tippy.js'
import 'markjs'
import calls from '@pre/calls'
import * as tokml from '@maphubs/tokml'
import shpwrite from '@mapbox/shp-write'

import {
    evaluate_cmap,
    data as colormapData,
} from '@external/js-colormaps/js-colormaps.js'

import {
    isKmlUrl,
    fetchKmlAsGeoJSON,
} from '@basics/Layers_/capture/LayerCapturer'
import './LayersTool.css'

const helpKey = 'LayersTool'

// Neutral fallback when a layer type declares no manifest color.
const DEFAULT_LAYER_TYPE_COLOR = 'var(--color-a4)'

// Layer type indicator color, sourced from the plugin.json manifest (registry)
// rather than a hardcoded CSS var, so new/external types are colored too.
function getLayerTypeColor(type) {
    return LayerTypeRegistry.getConfig(type)?.color || DEFAULT_LAYER_TYPE_COLOR
}

/**
 * Generate the tool markup dynamically based on available layer types
 * @returns {string} HTML markup for the LayersTool
 */
function generateMarkup() {
    const availableTypes = getAvailableLayerTypes()

    // Define all possible filter icons with their properties
    const filterIcons = [
        {
            type: 'vector',
            title: 'Hide/Show Vector Layers',
            icon: 'mdi-vector-square',
        },
        {
            type: 'vectortile',
            title: 'Hide/Show VectorTile Layers',
            icon: 'mdi-grid',
        },
        {
            type: 'tile',
            title: 'Hide/Show Raster Layers',
            icon: 'mdi-map-outline',
        },
        {
            type: 'query',
            title: 'Hide/Show Query Layers',
            icon: 'mdi-binoculars',
        },
        {
            type: 'data',
            title: 'Hide/Show Data Layers',
            icon: 'mdi-file-table',
        },
        {
            type: 'model',
            title: 'Hide/Show Model Layers',
            icon: 'mdi-cube-outline',
        },
    ]

    // Generate filter icon HTML only for available types
    let filterIconsHtml = ''
    filterIcons.forEach((filter) => {
        if (availableTypes.has(filter.type)) {
            filterIconsHtml += `<div class="${filter.type}" type="${filter.type}" title="${filter.title}" style="--lt-color:${getLayerTypeColor(filter.type)};"><i class="mdi ${filter.icon} mdi-18px"></i></div>`
        }
    })

    // Always add the visible (eye) icon
    filterIconsHtml +=
        '<div class="visible" type="visible" title="Hide/Show Off Layers"><i class="mdi mdi-eye mdi-18px"></i></div>'

    // Add the "has filters" toggle icon
    filterIconsHtml +=
        '<div class="filtered" type="filtered" title="Show Only Layers With Active Filters"><i class="mdi mdi-filter mdi-18px"></i></div>'

    // prettier-ignore
    return [
        "<div id='layersTool'>",
            "<div id='layersToolHeader' class='mmgisToolHeader'>",
                "<div id='filterLayers'>",
                    "<div class='left'>",
                        '<div class="mmgisToolTitle">Layers</div>',
                        Help.getComponent(helpKey),
                    "</div>",
                    "<div class='right'>",
                        filterIconsHtml,
                    "</div>",
                "</div>",
                "<div id='searchLayers'>",
                    '<i class="mdi mdi-magnify mdi-18px"></i>',
                    "<input type='text' placeholder='Search Layers (# for tags)' />",
                    '<div id="clear"><i class="mdi mdi-close mdi-18px"></i></div>',
                    '<div id="restore"><i class="mdi mdi-restore mdi-18px"></i></div>',
                    '<div id="expand"><i class="mdi mdi-arrow-expand-vertical mdi-18px"></i></div>',
                    '<div id="collapse"><i class="mdi mdi-arrow-collapse-vertical mdi-18px"></i></div>',
                "</div>",
            "</div>",
            "<div id='layersToolContent'>",
                "<ul id='layersToolList'>",
                "</ul>",
            "</div>",
        "</div>",
    ].join('\n')
}

// These layers are a bit different and we need to account for that.
// Either they have no map data or not initial data
const quasiLayers = ['model', 'query', '3dtiles']
const DEPTH_SIZE = 13
const INDENT_COLOR = 'var(--color-a)'

// The default color ramp used for image layer types
const IMAGE_DEFAULT_COLOR_RAMP = 'binary'

// The default color ramp used for tile layer types
const TILE_DEFAULT_COLOR_RAMP = 'viridis'

// The default color ramp used for velocity layer types
const VELOCITY_DEFAULT_COLOR_RAMP = 'rdylbu_r'

// How a dynamic style's attributes read in the Layers Tool's attribute picker
const ATTRIBUTE_LABELS = {
    fillColor: 'Fill Color',
    color: 'Outline Color',
    fillOpacity: 'Fill Opacity',
    opacity: 'Outline Opacity',
    weight: 'Outline Weight',
    radius: 'Radius',
}

// Per-group and dataset-wide statistics are easy to confuse, so the Stat row
// says which it is. Free of markup characters: it is interpolated as a title.
const STAT_HELP =
    'Measured over the features that share a group, so Std Dev is how much values vary within the group rather than how unusual one feature is. To colour by distance from the average, keep Average and set the rule Domain to mean \u00b1 \u03c3.'

// How a group's statistics read in the Layers Tool
const STAT_LABELS = {
    min: 'Minimum',
    max: 'Maximum',
    avg: 'Average',
    sum: 'Sum',
    stddev: 'Std Dev',
}

// What a numeric attribute spans when a viewer aims a rule at one that was
// written for a colour, and so has no range of its own
const DEFAULT_RANGES = {
    fillOpacity: [0.1, 1],
    opacity: [0.1, 1],
    weight: [1, 8],
    radius: [3, 12],
}

var LayersTool = {
    height: 0,
    width: 350,
    vars: {},
    MMGISInterface: null,
    orderingHistory: [],
    _maxDepth: 0,
    // React roots for the dynamic style's ramp editors, by layer, so opening a
    // layer's settings twice doesn't leave one mounted over another.
    _dynamicStyleRoots: {},
    initialize: function () {
        //Get tool variables
        this.vars = L_.getToolVars('layers')

        // set custom width
        if (this.vars.width) {
            this.width = this.vars.width
        }

        if (L_.UserInterface_.isMobile === true) {
            const mapRect = document
                .getElementById('map')
                .getBoundingClientRect()
            this.width = 'full'
            // Mobile bottom-sheet detents (fractions of map height), from small to large
            // Middle detent is the default open height
            this.heightDetents = [0.4, 0.7, 0.9]
            this.height = Math.round(mapRect.height * this.heightDetents[1])
        }
    },
    finalize: function () {
        //Order layers from url
        if (L_.FUTURES.tools) {
            for (let t of L_.FUTURES.tools) {
                const tUrl = t.split('$')
                if (tUrl[0] === 'LayersTool') {
                    LayersTool.orderingHistory = []
                    const orderHistory = tUrl[1].split('.')
                    orderHistory.forEach((o) => {
                        const oSplit = o.split('-')
                        LayersTool.orderingHistory.push([
                            parseInt(oSplit[0]),
                            parseInt(oSplit[1]),
                            parseInt(oSplit[2]),
                        ])
                    })
                    break
                }
            }
        }
        if (LayersTool.orderingHistory.length > 0) {
            LayersTool.make(null, true)
            LayersTool.destroy()
        }

        Filtering.initialize()
    },
    make: function (t, fromInit) {
        this.MMGISInterface = new interfaceWithMMGIS(fromInit)
    },
    destroy: function () {
        Object.values(LayersTool._dynamicStyleRoots).forEach((byIndex) =>
            Object.values(byIndex).forEach((cached) => cached.root.unmount())
        )
        LayersTool._dynamicStyleRoots = {}
        this.MMGISInterface.separateFromMMGIS()
    },
    getUrlString: function () {
        if (LayersTool.orderingHistory.length === 0) return ''
        return LayersTool.orderingHistory
            .map((hist) => `${hist[0]}-${hist[1]}-${hist[2]}`)
            .join('.')
    },
    setHeader: function () {},
    toggleHeader: function (elmIndex) {
        var found = false
        var done = false
        var elmDepth = [0]
        var wasOn = [false]
        var currentHeaderIdx = 0

        $('#layersToolList > li').each(function () {
            if (done) return
            var t = $(this)
            if (t.attr('id') == elmIndex) {
                found = true
                elmDepth = [t.attr('depth')]
                wasOn = [t.attr('childrenon') == 'true']
                currentHeaderIdx = 0
                t.attr('childrenon', wasOn[currentHeaderIdx] ? 'false' : 'true')
                t.find('.headerChevron').toggleClass('mdi-chevron-right')
                t.find('.headerChevron').toggleClass('mdi-chevron-down')

                let _event = new CustomEvent('layersToolHeaderStateChange', {
                    detail: {
                        header_id: elmIndex.split('_')[1],
                        onState: wasOn[currentHeaderIdx] ? false : true,
                    },
                })
                document.dispatchEvent(_event)
            } else if (found) {
                if (t.attr('depth') <= elmDepth[currentHeaderIdx]) {
                    if (currentHeaderIdx <= 0) done = true
                    else {
                        while (t.attr('depth') <= elmDepth[currentHeaderIdx]) {
                            elmDepth.pop()
                            wasOn.pop()
                            currentHeaderIdx--

                            if (currentHeaderIdx < 0) {
                                done = true
                                break
                            }
                        }
                    }
                }
                if (!done) {
                    const nextDepth =
                        parseInt(t.attr('depth')) >
                        parseInt(elmDepth[currentHeaderIdx])

                    // Hide if collapsing whole group or not every header up to the point was false
                    if (
                        currentHeaderIdx === 0
                            ? wasOn[0] === true
                            : !wasOn.every((w) => w === false)
                    ) {
                        // hide
                        if (nextDepth) t.attr('on', 'false')
                        t.css('overflow', 'hidden')
                        t.css('height', '0')
                        t.css('margin-top', '0px')
                        t.css('margin-bottom', '0px')
                    } else {
                        // show
                        if (t.attr('on') == 'true' || nextDepth) {
                            t.css('height', 'auto')
                            t.css('margin-top', '1px')
                            t.css('margin-bottom', '1px')
                        }
                        if (nextDepth) t.attr('on', 'true')
                    }

                    if (t.attr('type') == 'header') {
                        const childrenon = t.attr('childrenon') == 'true'

                        // Only expand subheader if we're opening
                        elmDepth.push(t.attr('depth'))
                        wasOn.push(!childrenon)
                        currentHeaderIdx++

                        const chevron = t.find('.headerChevron')
                        if (childrenon) {
                            // arrow down
                            if (chevron.hasClass('mdi-chevron-right'))
                                chevron.removeClass('mdi-chevron-right')
                            if (!chevron.hasClass('mdi-chevron-down'))
                                chevron.addClass('mdi-chevron-down')
                        } else {
                            // arrow right
                            if (chevron.hasClass('mdi-chevron-down'))
                                chevron.removeClass('mdi-chevron-down')
                            if (!chevron.hasClass('mdi-chevron-right'))
                                chevron.addClass('mdi-chevron-right')
                        }
                    }
                }
            }
        })
    },
    populateCogScale: function (layerName) {
        let layer = L_.asLayerUUID(layerName)
        if (layer == null) return
        let units = ''
        layer = L_.layers.data[layer]
        if (layer == null) return
        if (L_.layers.layer[layer.name] === null) return

        // data layers use demtileurl; other layers use url
        const layerUrl = layer.url || layer.demtileurl || ''
        if (typeof layerUrl !== 'string') return
        if (
            !layerUrl.startsWith('stac-collection:') &&
            !layerUrl.startsWith('COG:') &&
            layer.type !== 'image' &&
            layer.type !== 'velocity' &&
            !(layer.type === 'data' && layer.variables?.shader?.ramps)
        )
            return
        if (
            layer.type !== 'data' &&
            layer.cogTransform !== true &&
            // A custom GDAL color table colors raw pixel values without the
            // COG transform, so it still yields a legend
            layer.cogColormapJson == null &&
            (layerUrl.startsWith('stac-collection:') ||
                layerUrl.startsWith('COG:') ||
                layer.type === 'image')
        )
            return
        if (
            layer.type === 'image' &&
            L_.layers.layer[layer.name].hasOwnProperty('georasters') &&
            L_.layers.layer[layer.name].georasters[0].numberOfRasters !== 1
        )
            return
        // set units to proper unit property
        if (layer.type === 'velocity') {
            if (layer.kind === 'particles') {
                units = layer.variables?.particles?.units ?? ''
            } else {
                units = layer.variables?.streamlines?.units ?? ''
            }
        } else if (layer.type === 'data') {
            units = layer.variables?.shader?.units ?? ''
        } else {
            units = layer.cogUnits
        }

        // A custom GDAL color table yields a discrete class legend instead
        // of a gradient sampled between the rescale min/max (which TiTiler
        // doesn't apply when a custom color table is set)
        const colortableLegend = LayersTool.cogColormapJsonToLegend(
            layer.cogColormapJson,
            units
        )
        if (colortableLegend != null) {
            L_.layers.data[layer.name]._legend = colortableLegend
            // The rescale gradation labels don't apply to a color table
            for (let i = 1; i < 8; i++) $(`[id=tileCogLegend_${i}]`).text('')
            $('#tileCogColormapMapLines').empty()
            return
        }

        let dynamicLegendConf = []
        const imgElement = document.getElementById(
            `titlerCogColormapImage_${L_.asLayerUUID(layerName)}`
        )
        const canvasElement = document.createElement('canvas')
        document.body.appendChild(canvasElement)
        canvasElement.style.display = 'none'
        canvasElement.width = 256
        canvasElement.height = 1
        const context = canvasElement.getContext('2d')
        if (
            imgElement &&
            imgElement.complete &&
            imgElement.naturalHeight !== 0 &&
            layer.type === 'tile'
        ) {
            context.drawImage(imgElement, 0, 0, 256, 1, 0, 0, 256, 1)
        }

        let min, max
        if (layer.type === 'data' && L_.layers.layer[layer.name]) {
            min = L_.layers.layer[layer.name].minValue
            max = L_.layers.layer[layer.name].maxValue
        } else {
            min =
                layer.currentCogMin == null
                    ? layer.cogMin == null
                        ? layer.variables?.streamlines?.minVelocity
                        : layer.cogMin
                    : layer.currentCogMin
            max =
                layer.currentCogMax == null
                    ? layer.cogMax == null
                        ? layer.variables?.streamlines?.maxVelocity
                        : layer.cogMax
                    : layer.currentCogMax
        }

        for (let i = 0; i < 9; i++) {
            let value =
                Math.round(F_.linearScale([0, 8], [min, max], i) * 100) / 100
            let label = `${
                Math.round(F_.linearScale([0, 8], [min, max], i) * 100) / 100
            }${units || ''}`
            if (i !== 0 && i !== 8) {
                // Match all id
                $(`[id=tileCogLegend_${i}]`).text(label)
            }

            let color
            if (layer.type === 'data' && layer.variables?.shader?.ramps) {
                const ramp =
                    layer.variables.shader.ramps[
                        L_.layers.layer[layer.name]?.rampIdx || 0
                    ] || layer.variables.shader.ramps[0]
                const t = i / 8
                const rampPos = t * (ramp.length - 1)
                const lo = Math.floor(rampPos)
                const hi = Math.min(lo + 1, ramp.length - 1)
                const frac = rampPos - lo
                const cLo = F_.hexToRGB(ramp[lo])
                const cHi = F_.hexToRGB(ramp[hi])
                if (cLo && cHi) {
                    const r = Math.round(cLo.r + (cHi.r - cLo.r) * frac)
                    const g = Math.round(cLo.g + (cHi.g - cLo.g) * frac)
                    const b = Math.round(cLo.b + (cHi.b - cLo.b) * frac)
                    color = `rgb(${r}, ${g}, ${b})`
                } else {
                    color = 'transparent'
                }
            } else if (
                imgElement &&
                imgElement.complete &&
                imgElement.naturalHeight !== 0 &&
                layer.type === 'tile'
            ) {
                const c = context.getImageData(
                    parseInt((255 / 9) * i),
                    0,
                    1,
                    1
                ).data
                color = `rgb(${c[0]}, ${c[1]}, ${c[2]})`
            } else if (
                layer.type === 'image' ||
                layer.type === 'velocity' ||
                !imgElement ||
                (imgElement &&
                    imgElement.naturalHeight === 0 &&
                    layer.type === 'tile')
            ) {
                const layerColormap = ['tile', 'image'].includes(layer.type)
                    ? layer.cogColormap
                    : layer?.variables?.streamlines?.colorScale
                let { colormap, reverse } = LayersTool.findJSColormap(
                    layer,
                    layerColormap
                )

                let scaledPixelValue
                if (min !== undefined && max !== undefined) {
                    // scale from 0 - 1
                    const range = max - min
                    scaledPixelValue = (value - min) / range
                    if (!(0 <= scaledPixelValue && scaledPixelValue <= 1)) {
                        if (scaledPixelValue <= 0) {
                            scaledPixelValue = 0
                        } else if (scaledPixelValue >= 1.0) {
                            scaledPixelValue = 1
                        }
                    }
                } else {
                    // If cog transform option is not turned on,
                    scaledPixelValue = i / 9
                    label = ''
                }

                const hex = evaluate_cmap(scaledPixelValue, colormap, reverse)
                const rgb = hex.join(',')
                color = `rgb(${rgb})`
            }

            dynamicLegendConf.push({
                color,
                strokecolor: null,
                shape: 'continuous',
                value: label,
            })
        }
        dynamicLegendConf = dynamicLegendConf.reverse()
        L_.layers.data[layer.name]._legend = dynamicLegendConf

        document.body.removeChild(canvasElement)

        $('#tileCogColormapMapLines').empty()
        for (let i = 0; i < 9; i++) {
            $('#tileCogColormapMapLines').append(
                `<li style="height: ${(1 / 9) * 100}%;"></li>`
            )
        }

        $('.tilerescalecogmin').val(min)
        $('.tilerescalecogmax').val(max)
    },
    findJSColormap: function (layer, layerColormap) {
        if (!['image', 'tile', 'velocity'].includes(layer.type)) return

        let colormap
        // Default to predefined values if the layer's colormap value is invalid
        if (layer.type === 'image') {
            colormap = layerColormap || IMAGE_DEFAULT_COLOR_RAMP
        } else if (layer.type === 'tile') {
            colormap = layerColormap || TILE_DEFAULT_COLOR_RAMP
        } else if (layer.type === 'velocity') {
            colormap = layerColormap || VELOCITY_DEFAULT_COLOR_RAMP
        }

        // js-colormaps data object only contains the non reversed color so we need to track if the color is reversed
        let reverse = false
        if (colormap.toLowerCase().endsWith('_r')) {
            colormap = colormap.substring(0, colormap.length - 2)
            reverse = true
        }

        let index = Object.keys(colormapData).findIndex((v) => {
            return v.toLowerCase() === colormap.toLowerCase()
        })

        if (index > -1) {
            colormap = Object.keys(colormapData)[index]
        }
        return { reverse, colormap }
    },
    // Builds a discrete legend (one entry per class or interval) from a
    // custom GDAL color table (the same JSON sent to TiTiler's `colormap`
    // param), for use as a layer's `_legend`. Fully-transparent entries
    // (e.g. nodata/fill values) are skipped. Returns null if there's no
    // usable color table.
    cogColormapJsonToLegend: function (cogColormapJson, units) {
        if (cogColormapJson == null) return null
        let table = cogColormapJson
        if (typeof table === 'string') {
            try {
                table = JSON.parse(table)
            } catch (e) {
                return null
            }
        }

        let entries = []
        if (Array.isArray(table)) {
            // Intervals: [[[min, max], [r, g, b, a]], ...]
            entries = table
                .filter((e) => Array.isArray(e) && Array.isArray(e[1]))
                .map((e) => ({
                    color: e[1],
                    value: Array.isArray(e[0])
                        ? `${e[0][0]} – ${e[0][1]}${units || ''}`
                        : '',
                }))
        } else if (typeof table === 'object') {
            // Discrete: { "value": [r, g, b, a], ... }
            entries = Object.keys(table)
                .filter((k) => Array.isArray(table[k]))
                .sort((a, b) => parseFloat(a) - parseFloat(b))
                .map((k) => ({
                    color: table[k],
                    value: `${k}${units || ''}`,
                }))
        }

        const legendConf = entries
            .filter((e) => (e.color[3] == null ? 255 : e.color[3]) > 0)
            .map((e) => {
                const a = e.color[3] != null ? e.color[3] / 255 : 1
                return {
                    color: `rgba(${e.color[0] || 0},${e.color[1] || 0},${
                        e.color[2] || 0
                    },${a})`,
                    strokecolor: null,
                    shape: 'square',
                    value: e.value,
                }
            })
        return legendConf.length > 0 ? legendConf : null
    },
    // Renders a custom GDAL color table (the same JSON sent to TiTiler's
    // `colormap` param) as a horizontal swatch strip for the layer legend.
    // Accepts a discrete value->RGBA map or a list of [[min,max],RGBA]
    // intervals. Returns null if there's no usable color table.
    cogColormapJsonToSwatches: function (cogColormapJson) {
        if (cogColormapJson == null) return null
        let table = cogColormapJson
        if (typeof table === 'string') {
            try {
                table = JSON.parse(table)
            } catch (e) {
                return null
            }
        }

        let colors = []
        if (Array.isArray(table)) {
            // Intervals: [[[min, max], [r, g, b, a]], ...]
            colors = table
                .map((entry) => (Array.isArray(entry) ? entry[1] : null))
                .filter((c) => Array.isArray(c))
        } else if (typeof table === 'object') {
            // Discrete: { "value": [r, g, b, a], ... }
            colors = Object.keys(table)
                .sort((a, b) => parseFloat(a) - parseFloat(b))
                .map((k) => table[k])
                .filter((c) => Array.isArray(c))
        }
        if (colors.length === 0) return null

        const swatches = colors.map((c) => {
            const a = c[3] != null ? c[3] / 255 : 1
            return `<div style="background: rgba(${c[0] || 0},${c[1] || 0},${
                c[2] || 0
            },${a}); height: 100%; margin: 0px; flex-grow: 1;"></div>`
        })

        return [
            '<div id="titlerCogColormapCSS">',
            swatches.join('\n'),
            '</div>',
        ].join('\n')
    },
    traverseHeaderLayersExpandedState: function (node, parent, depth) {
        for (var i = 0; i < node.length; i++) {
            if (node[i].type == 'header') {
                if (
                    (node[i].expanded && node[i].expanded === true) ||
                    (node[i].expanded === undefined &&
                        $(`#layersToolList > li#header_${parent.name}`).attr(
                            'childrenon'
                        ) === true)
                ) {
                    LayersTool.toggleHeader(`header_${node[i].name}`)
                }
            }

            if (node[i].sublayers)
                LayersTool.traverseHeaderLayersExpandedState(
                    node[i].sublayers,
                    node[i],
                    depth + 1
                )
        }
    },
}

//
function interfaceWithMMGIS(fromInit) {
    this.separateFromMMGIS = function () {
        separateFromMMGIS()
    }

    const divID = L_.UserInterface_.isMobile === true ? '#tools' : '#toolPanel'

    const toolsContainer = $(divID)
    //Clear it
    toolsContainer.empty()
    //Add a semantic container
    const tools = $('<div>').attr('id', 'layersTool').css({
        display: 'flex',
        'flex-flow': 'column',
        overflow: 'hidden',
        height: '100%',
    })
    toolsContainer.append(tools)

    if (fromInit) tools.css('display', 'none')
    //Add the markup to tools or do it manually
    tools.html(generateMarkup())

    Help.finalize(helpKey)

    let headerI = 0

    LayersTool._maxDepth = 0

    //This is where the layers list is created in the tool panel.
    depthTraversal(L_.configData.layers, {}, 0)

    function depthTraversal(node, parent, depth) {
        LayersTool._maxDepth = Math.max(LayersTool._maxDepth, depth)
        for (var i = 0; i < node.length; i++) {
            const escapedLayerName = F_.escapeHtml(node[i].name)
            const escapedParentName = F_.escapeHtml(parent.name)
            const escapedDisplayName = F_.escapeHtml(node[i].display_name)
            let currentOpacity
            let currentBrightness
            let currentContrast
            let currentSaturation
            let currentBlend
            let defaultBrightness
            let defaultContrast
            let defaultSaturation
            let defaultBlend
            //Build layerExport
            var layerExport
            switch (node[i].type) {
                case 'vector':
                case 'query':
                    // prettier-ignore
                    layerExport = [
                        /*
                        '<ul>',
                            L_.Coordinates.mainType != 'll' ? ['<li>',
                                '<div class="layersToolExportGeoJSON">',
                                    `<div>Export GeoJSON (${L_.Coordinates.getMainTypeName()})</div>`,
                                '</div>',
                            '</li>'].join('\n') : '',
                            '<li>',
                                '<div class="layersToolExportSourceGeoJSON">',
                                    `<div>Export GeoJSON ${L_.Coordinates.mainType != 'll' ? '(lonlat)' : '' }</div>`,
                                '</div>',
                            '</li>',
                            L_.Coordinates.mainType != 'll' ? ['<li>',
                                '<div class="layersToolExportKML">',
                                    `<div>Export KML (${L_.Coordinates.getMainTypeName()})</div>`,
                                '</div>',
                            '</li>'].join('\n') : '',
                            '<li>',
                                '<div class="layersToolExportSourceKML">',
                                    `<div>Export KML ${L_.Coordinates.mainType != 'll' ? '(lonlat)' : '' }</div>`,
                                '</div>',
                            '</li>',
                        '</ul>',
                        */
                        '<ul>',
                            `<li class="layersToolExport">`,
                                `<div><i class='mdi mdi-download mdi-14px'></i><div>Export</div></div>`,
                                '<div>',
                                    '<div>Format</div>',
                                    '<select class="layersToolExportFormat dropdown">',
                                        '<option value="geojson" selected>GeoJSON</option>',
                                        '<option value="kml">KML</option>',
                                        '<option value="shp">SHP</option>',
                                    '</select>',
                                '</div>',
                                node[i]?.variables?.dynamicExtent === true ? ['<div>',
                                    '<div>Extent</div>',
                                    '<select class="layersToolExportExtent dropdown">',
                                        '<option value="local" selected>Current Extent</option>',
                                        (node[i]?.variables?.getFeaturePropertiesOnClick === true && node[i]?._lastGeodatasetRequestBody != null) ? '<option value="raw-extent" selected>Current Extent w/ Props</option>' : null,
                                        '<option value="raw">Entire File</option>',
                                    '</select>',
                                '</div>',].join('\n') : '',
                                L_.Coordinates.mainType != 'll' ? [
                                '<div>',
                                    '<div>Coords</div>',
                                    '<select class="layersToolExportCoords dropdown">',
                                        '<option value="source" selected>Source Coordinates</option>',
                                        `<option value="${L_.Coordinates.mainType}">Converted (${L_.Coordinates.mainType})</option>`,
                                    '</select>',
                                '</div>'] .join('\n') : '',
                                '<div><div class="layersToolExportGo mmgisButton5">Export</div></div>',
                            `</li>`,
                        '</ul>',
                    ].join('\n')
                    break
                case 'data':
                case 'tile':
                    layerExport = ''
                    // Add download URL for raster layers
                    if (node[i].hasOwnProperty('variables')) {
                        if (node[i].variables.hasOwnProperty('downloadURL')) {
                            layerExport = [
                                '<ul>',
                                '<li>',
                                '<div class="layersToolExportSourceGeoJSON">',
                                `<div><a href="` +
                                    node[i].variables.downloadURL +
                                    `" target="_blank">Download Data</a></div>`,
                                '</div>',
                                '</li>',
                                '</ul>',
                            ].join('\n')
                        }
                    }
                    break
                case 'video':
                    // Use downloadURL if available, otherwise fallback to main URL
                    const videoDownloadUrl =
                        node[i].hasOwnProperty('variables') &&
                        node[i].variables.hasOwnProperty('downloadURL')
                            ? node[i].variables.downloadURL
                            : node[i].url

                    layerExport = [
                        '<ul>',
                        '<li>',
                        '<div class="layersToolExportSourceGeoJSON">',
                        `<div><a href="` +
                            videoDownloadUrl +
                            `" target="_blank">Download Video</a></div>`,
                        '</div>',
                        '</li>',
                        '</ul>',
                    ].join('\n')
                    break
                default:
                    layerExport = ''
            }

            // Build timeDisplay
            var timeDisplay = ''
            if (node[i].time != null) {
                if (node[i].time.enabled == true) {
                    // Determine if we have data extent info to display
                    const hasDataExtent =
                        node[i].time.dataStartTime || node[i].time.dataEndTime
                    const dataExtentDisplay = hasDataExtent
                        ? [
                              '<li class="layerDataExtentTitle">',
                              '<div>Data Time Extent</div>',
                              '<div class="setGlobalTimeFromExtent" data-layername="' +
                                  node[i].name +
                                  '" title="Set Global Time to Data Extent">',
                              "<i class='mdi mdi-crosshairs-gps mdi-18px'></i>",
                              '</div>',
                              '</li>',
                              '<li>',
                              '<div>',
                              '<div>Data Start Time</div>',
                              '<label class="dataStartTime ' +
                                  F_.getSafeName(node[i].name) +
                                  '">' +
                                  (node[i].time.dataStartTime || 'Not Set') +
                                  '</label>',
                              '</div>',
                              '</li>',
                              '<li>',
                              '<div>',
                              '<div>Data End Time</div>',
                              '<label class="dataEndTime ' +
                                  F_.getSafeName(node[i].name) +
                                  '">' +
                                  (node[i].time.dataEndTime || 'Not Set') +
                                  '</label>',
                              '</div>',
                              '</li>',
                          ].join('\n')
                        : ''

                    // prettier-ignore
                    timeDisplay = [
                        '<ul>',
                            '<li class="layerTimeTitle">',
                                '<div>Time</div>',
                            '</li>',
                            dataExtentDisplay,
                            (
                                node[i].time.refreshIntervalEnabled === true
                            ) ?
                            [
                            '<li>',
                                '<div>',
                                '<div>Auto-Refreshes Every</div>',
                                '<label class="autoRefreshInterval ' +
                                    F_.getSafeName(node[i].name) +
                                    '">' +
                                    (node[i].time.refreshIntervalAmount || 60) +
                                    ' Seconds</label>',
                                '</div>',
                            '</li>'
                            ].join('\n')
                            : null,
                        '</ul>',
                    ].join('\n')
                }
            }

            function additionalSettingsJSColormapHelper(colormap, reverse) {
                let additionalSettings = colormapData[colormap].colors.map(
                    (hex) => {
                        let rgb = hex
                            .map((v) => {
                                return Math.floor(v * 255)
                            })
                            .join(',')
                        return `<div style="background: rgb(${rgb}); width: 20px; height: 100%; margin: 0px; flex-grow: 1;"></div>`
                    }
                )

                if (reverse === true) {
                    additionalSettings.reverse()
                }

                additionalSettings = [
                    '<div id="titlerCogColormapCSS">',
                    additionalSettings.join('\n'),
                    '</div>',
                ].join('\n')

                return additionalSettings
            }

            //Build settings object
            var settings
            let additionalSettings = ''
            switch (node[i].type) {
                case 'vector':
                case 'vectortile':
                    settings = getVectorLayerSettings(node[i].name)
                    break
                case 'tile':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    currentBrightness =
                        node[i]?.style?.brightness != null
                            ? node[i].style.brightness
                            : 1
                    defaultBrightness = currentBrightness
                    currentContrast =
                        node[i]?.style?.contrast != null
                            ? node[i].style.contrast
                            : 1
                    defaultContrast = currentContrast
                    currentSaturation =
                        node[i]?.style?.saturation != null
                            ? node[i].style.saturation
                            : 1
                    defaultSaturation = currentSaturation
                    currentBlend =
                        node[i]?.style?.blend != null
                            ? node[i].style.blend
                            : 'none'
                    defaultBlend = currentBlend

                    if (L_.layers.filters[node[i].name]) {
                        let f = L_.layers.filters[node[i].name]

                        currentBrightness =
                            f['brightness'] == null
                                ? currentBrightness
                                : parseFloat(f['brightness'])
                        currentContrast =
                            f['contrast'] == null
                                ? currentContrast
                                : parseFloat(f['contrast'])
                        currentSaturation =
                            f['saturate'] == null
                                ? currentSaturation
                                : parseFloat(f['saturate'])
                        currentBlend =
                            f['mix-blend-mode'] == null
                                ? currentBlend
                                : f['mix-blend-mode']
                    }

                    additionalSettings = ''
                    let expressionSettings = ''

                    // Check if layer supports expressions (COG or STAC)
                    const supportsExpressions =
                        typeof node[i].url === 'string' &&
                        (node[i].url.split(':')[0] === 'stac-collection' ||
                            node[i].url.split(':')[0] === 'COG')

                    // Add expression editor if cogExpressionEditable is true and layer supports expressions
                    if (
                        supportsExpressions &&
                        node[i].cogExpressionEditable === true
                    ) {
                        // Check currentCogExpression first (runtime value), then fall back to cogExpression (configured value)
                        const currentExpression =
                            node[i].currentCogExpression ||
                            node[i].cogExpression ||
                            ''
                        // prettier-ignore
                        expressionSettings = [
                            '<div class="layerSettingsTitle">',
                                '<div>Band Math Expression</div>',
                                `<div class="tileexpressionreset" title="Reset Expression to Default" layername="${escapedLayerName}">`,
                                    '<i class="mdi mdi-restore mdi-18px"></i>',
                                '</div>',
                            '</div>',
                            `<li class="tileCogExpression">`,
                                '<div>',
                                    `<input class="tileexpression" layername="${escapedLayerName}" type="text" value="${F_.escapeHtml(currentExpression)}" placeholder="e.g., b1*2 or (b1+b2)/2">`,
                                    '<div class="expression-buttons">',
                                        `<button class="tileexpressionapply" layername="${escapedLayerName}">Apply</button>`,
                                    '</div>',
                                '</div>',
                                '<div>',
                                    '<div class="expression-helper-text">Use bX for bands (e.g., b1, b2). Supports math operators: +, -, *, /, () for grouping. For RGB output: b1;b2;b3. Legacy asset_bX is accepted and mapped to bX.</div>',
                                    `<div class="expression-stac-info" data-layername="${escapedLayerName}"></div>`,
                                '</div>',
                            '</li>',
                        ].join('\n')
                    }

                    if (node[i].cogTransform === true && supportsExpressions) {
                        let { colormap, reverse } =
                            LayersTool.findJSColormap(
                                node[i],
                                node[i].cogColormap
                            )

                        const cogColortableSwatches =
                            LayersTool.cogColormapJsonToSwatches(
                                node[i].cogColormapJson
                            )

                        if (cogColortableSwatches != null) {
                            // A custom GDAL color table supersedes the named colormap
                            additionalSettings = cogColortableSwatches
                        } else if (window.mmgisglobal.WITH_TITILER === 'true') {
                            // prettier-ignore
                            additionalSettings = [
                                `<img id="titlerCogColormapImage_${escapedLayerName}" src="${window.location.origin}${(
                                            window.location.pathname || ''
                                        ).replace(/\/$/g, '')}/titiler/colorMaps/${node[i].cogColormap?.toLowerCase() || TILE_DEFAULT_COLOR_RAMP}?f=png"
                                data-colormap="${colormap}" data-colormap-reverse="${reverse}"></img>`,
                            ].join('\n')
                        } else {
                            additionalSettings =
                                additionalSettingsJSColormapHelper(
                                    colormap,
                                    reverse
                                )
                        }

                        // prettier-ignore
                        additionalSettings = [
                            '<div class="layerSettingsTitle">',
                                '<div>COG Settings</div>',
                                `<div class="resetCog" title="Reset COG Settings" layername="${escapedLayerName}">`,
                                    '<i class="mdi mdi-restore mdi-18px"></i>',
                                '</div>',
                            '</div>',
                            `<li class="tileCogMax">`,
                                '<div>',
                                    '<div>Rescale Max Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmax' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="max" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMax : node[i].cogMax)}" default="255">`,
                                        node[i].cogUnits != null ? `<div class='tileCogUnits'>${F_.escapeHtml(node[i].cogUnits)}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<li id="tileCogLegend_7" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_6" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_5" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_4" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_3" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_2" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_1" class="tileCogLegend">-</li>',
                            `<li class="tileCogMin">`,
                                '<div>',
                                    '<div>Rescale Min Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmin' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="min" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMin : node[i].cogMin)}" default="0">`,
                                        node[i].cogUnits != null ? `<div class='tileCogUnits'>${F_.escapeHtml(node[i].cogUnits)}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<div class="tileCogColor">',
                                `<li class="tileCogColormap">`,
                                    `<div class="tileCogColormapMap">`,
                                        additionalSettings,
                                        `<ul id="tileCogColormapMapLines"></ul>`,
                                    `</div>`,
                                '</li>',
                            '</div>',
                            expressionSettings
                        ].join('\n')
                    } else if (expressionSettings) {
                        // If only expression settings (no COG transform), just show expression editor
                        additionalSettings = expressionSettings
                    }
                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Brightness</div>',
                                    '<input class="tilefilterslider slider2" filter="brightness" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="3" step="0.05" value="' + currentBrightness + '" default="' + defaultBrightness + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Contrast</div>',
                                    '<input class="tilefilterslider slider2" filter="contrast" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="4" step="0.05" value="' + currentContrast + '" default="' + defaultContrast + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Saturation</div>',
                                    '<input class="tilefilterslider slider2" filter="saturate" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="4" step="0.05" value="' + currentSaturation + '" default="' + defaultSaturation + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Blend</div>',
                                    '<select class="tileblender dropdown" layername="' + escapedLayerName + '" defaultBlend="' + defaultBlend + '">',
                                        '<option value="unset"' + (currentBlend == 'none' ? ' selected' : '') + '>None</option>',
                                        '<option value="color"' + (currentBlend == 'color' ? ' selected' : '') + '>Color</option>',
                                        //'<option value="color-burn">Color Burn</option>',
                                        //'<option value="color-dodge">Color Dodge</option>',
                                        //'<option value="darken">Darken</option>',
                                        //'<option value="difference">Difference</option>',
                                        //'<option value="exclusion">Exclusion</option>',
                                        //'<option value="hard-light">Hard Light</option>',
                                        //'<option value="hue">Hue</option>',
                                        //'<option value="lighten">Lighten</option>',
                                        //'<option value="luminosity">Luminosity</option>',
                                        //'<option value="multiply">Multiply</option>',
                                        '<option value="overlay"' + (currentBlend == 'overlay' ? ' selected' : '') + '>Overlay</option>',
                                        //'<option value="saturation">Saturation</option>',
                                        //'<option value="screen">Screen</option>',
                                        //'<option value="soft-light" ' + (currentBlend == 'soft-light' ? ' selected' : '') + '>Soft Light</option>',
                                    '</select>',
                                '</div>',
                            '</li>',
                            additionalSettings,
                            /*
                            '<li>',
                                '<div>',
                                    '<div>Hue</div>',
                                    '<input class="tilefilterslider slider2" filter="hue-rotate"  unit="deg" layername="' + escapedLayerName + '" type="range" min="0" max="3.60" step="0.1" value="0" default="0">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Invert</div>',
                                    '<input class="tilefilterslider slider2" filter="invert"  unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.05" value="0" default="0">',
                                '</div>',
                            '</li>',
                            */
                        '</ul>'
                    ].join('\n')
                    break
                case 'data':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    currentBlend = 'none'
                    if (L_.layers.filters[node[i].name]) {
                        let f = L_.layers.filters[node[i].name]

                        currentBlend =
                            f['mix-blend-mode'] == null
                                ? 'none'
                                : f['mix-blend-mode']
                    }

                    additionalSettings = ''
                    const shader = F_.getIn(node[i], 'variables.shader')

                    if (
                        shader &&
                        DataShaders[shader.type] &&
                        typeof DataShaders[shader.type].getHTML === 'function'
                    ) {
                        // prettier-ignore
                        additionalSettings = [
                            DataShaders[shader.type].getHTML(node[i].name, shader)
                        ].join('\n')
                    }

                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Blend</div>',
                                    '<select class="tileblender dropdown" layername="' + escapedLayerName + '">',
                                        '<option value="unset"' + (currentBlend == 'none' ? ' selected' : '') + '>None</option>',
                                        '<option value="color"' + (currentBlend == 'color' ? ' selected' : '') + '>Color</option>',
                                        '<option value="overlay"' + (currentBlend == 'overlay' ? ' selected' : '') + '>Overlay</option>',
                                    '</select>',
                                '</div>',
                            '</li>',
                            additionalSettings,
                        '</ul>'
                    ].join('\n')
                    break
                case 'netcdf':
                case 'stac':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    currentBlend = 'none'
                    if (L_.layers.filters[node[i].name]) {
                        let f = L_.layers.filters[node[i].name]

                        currentBlend =
                            f['mix-blend-mode'] == null
                                ? 'none'
                                : f['mix-blend-mode']
                    }

                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Blend</div>',
                                    '<select class="tileblender dropdown" layername="' + escapedLayerName + '">',
                                        '<option value="unset"' + (currentBlend == 'none' ? ' selected' : '') + '>None</option>',
                                        '<option value="color"' + (currentBlend == 'color' ? ' selected' : '') + '>Color</option>',
                                        '<option value="overlay"' + (currentBlend == 'overlay' ? ' selected' : '') + '>Overlay</option>',
                                    '</select>',
                                '</div>',
                            '</li>',
                            node[i].type === 'stac' ? getStacSearchSettings(node[i], escapedLayerName) : '',
                        '</ul>'
                    ].join('\n')
                    break
                case 'model':
                case 'query':
                case 'velocity':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    if (node[i].kind === 'streamlines') {
                        let { colormap, reverse } = LayersTool.findJSColormap(
                            node[i],
                            node[i].variables?.streamlines?.colorScale
                        )

                        if (window.mmgisglobal.WITH_TITILER === 'true') {
                            // prettier-ignore
                            additionalSettings = [
                                `<img id="titlerCogColormapImage_${escapedLayerName}" src="${window.location.origin}${(
                                            window.location.pathname || ''
                                        ).replace(/\/$/g, '')}/titiler/colorMaps/${node[i].variables?.streamlines?.colorScale?.toLowerCase() || VELOCITY_DEFAULT_COLOR_RAMP}?f=png"
                                data-colormap="${colormap}" data-colormap-reverse="${reverse}"></img>`,
                            ].join('\n')
                        } else {
                            additionalSettings =
                                additionalSettingsJSColormapHelper(
                                    colormap,
                                    reverse
                                )
                        }

                        // prettier-ignore
                        additionalSettings = [
                            '<div class="layerSettingsTitle">',
                                '<div>Color Settings</div>',
                                `<div class="resetCog" title="Reset Color Settings" layername="${escapedLayerName}">`,
                                    '<i class="mdi mdi-restore mdi-18px"></i>',
                                '</div>',
                            '</div>',
                            `<li class="tileCogMax">`,
                                '<div>',
                                    '<div>Rescale Max Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmax' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="max" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMax : node[i].variables?.streamlines?.maxVelocity)}" default="255">`,
                                        node[i].variables?.streamlines?.units != null ? `<div class='tileCogUnits'>${node[i].variables?.streamlines?.units}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<li id="tileCogLegend_7" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_6" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_5" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_4" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_3" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_2" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_1" class="tileCogLegend">-</li>',
                            `<li class="tileCogMin">`,
                                '<div>',
                                    '<div>Rescale Min Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmin' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="min" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMin : node[i].variables?.streamlines?.minVelocity)}" default="0">`,
                                        node[i].variables?.streamlines?.units != null ? `<div class='tileCogUnits'>${node[i].variables?.streamlines?.units}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<div class="tileCogColor">',
                                `<li class="tileCogColormap">`,
                                    `<div class="tileCogColormapMap">`,
                                        additionalSettings,
                                        `<ul id="tileCogColormapMapLines"></ul>`,
                                    `</div>`,
                                '</li>',
                            '</div>'
                        ].join('\n')
                    }

                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            additionalSettings,
                    ].join('\n')
                    break
                case 'image':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    if (
                        node[i].cogTransform === true &&
                        typeof node[i].url === 'string' &&
                        L_.layers.layer[node[i].name] &&
                        L_.layers.layer[node[i].name].georasters &&
                        L_.layers.layer[node[i].name].georasters[0]
                            .numberOfRasters === 1
                    ) {

                        let { colormap, reverse } =
                            LayersTool.findJSColormap(
                                node[i],
                                node[i].cogColormap
                            )

                        const cogColortableSwatches =
                            LayersTool.cogColormapJsonToSwatches(
                                node[i].cogColormapJson
                            )

                        if (cogColortableSwatches != null) {
                            // A custom GDAL color table supersedes the named colormap
                            additionalSettings = cogColortableSwatches
                        } else if (window.mmgisglobal.WITH_TITILER === 'true') {
                            // prettier-ignore
                            additionalSettings = [
                                `<img id="titlerCogColormapImage_${escapedLayerName}" src="${window.location.origin}${(
                                            window.location.pathname || ''
                                        ).replace(/\/$/g, '')}/titiler/colorMaps/${node[i].cogColormap?.toLowerCase() || IMAGE_DEFAULT_COLOR_RAMP}?f=png"
                                data-colormap="${colormap}" data-colormap-reverse="${reverse}"></img>`,
                            ].join('\n')
                        } else {
                            additionalSettings =
                                additionalSettingsJSColormapHelper(
                                    colormap,
                                    reverse
                                )
                        }

                        // prettier-ignore
                        additionalSettings = [
                            '<div class="layerSettingsTitle">',
                                '<div>COG Settings</div>',
                                `<div class="resetCog" title="Reset COG Settings" layername="${escapedLayerName}">`,
                                    '<i class="mdi mdi-restore mdi-18px"></i>',
                                '</div>',
                            '</div>',
                            `<li class="tileCogMax">`,
                                '<div>',
                                    '<div>Rescale Max Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmax' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="max" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMax : node[i].cogMax)}" default="255">`,
                                        node[i].cogUnits != null ? `<div class='tileCogUnits'>${F_.escapeHtml(node[i].cogUnits)}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<li id="tileCogLegend_7" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_6" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_5" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_4" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_3" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_2" class="tileCogLegend">-</li>',
                            '<li id="tileCogLegend_1" class="tileCogLegend">-</li>',  
                            `<li class="tileCogMin">`,
                                '<div>',
                                    '<div>Rescale Min Value</div>',
                                    '<div>',
                                        `<input class='tilerescalecogmin' style="width: 120px; border: none; height: 28px; margin: 1px 0px;" layername="${escapedLayerName}" parameter="min" type="number" value="${F_.escapeHtml(node[i].currentCogMin != null ? node[i].currentCogMin : node[i].cogMin)}" default="0">`,
                                        node[i].cogUnits != null ? `<div class='tileCogUnits'>${node[i].cogUnits}</div>`: '',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<div class="tileCogColor">',
                                `<li class="tileCogColormap">`,
                                    `<div class="tileCogColormapMap">`,
                                        additionalSettings,
                                        `<ul id="tileCogColormapMapLines"></ul>`,
                                    `</div>`,
                                '</li>',
                            '</div>'
                        ].join('\n')
                    }

                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            additionalSettings,
                    ]

                    /*
                    let min = null, max = null
                    if (node[i].variables && node[i].variables.image) {
                        min = node[i].variables.image.defaults[1].min
                        max = node[i].variables.image.defaults[1].max
                        if (min !== null && max !== null) {
                            settings = [
                                    settings.join('\n'),
                                    '<li>',
                                        '<div>',
                                            '<div>Min</div>',
                                            '<div>',
                                                '<div v="' + (min || "0") + "," + (max || "255") + '" pick="imagerangepick" class="picker imagerange stylevalue" style="float: right;">' + (min || "0") + " ➝ " + (max || "255") + '</div>',
                                                '<div class="picking imagerangepick small visibilityRangePicker" style="display: true">',
                                                    '<div id="image-slider-range-' + escapedLayerName + '" class="svelteSlider" style="width: 130px; overflow: hidden; margin-right: -5px; height: 100%;"></div>',
                                                '</div>',
                                            '</div>',
                                        '</div>',
                                    '</li>',
                            ]
                        }
                    }
*/
                    settings = [settings.join('\n'), '</ul>'].join('\n')
                    break
                case 'video':
                    currentOpacity = L_.getLayerOpacity(node[i].name)
                    if (currentOpacity == null)
                        currentOpacity = L_.layers.opacity[node[i].name]

                    // Video filter settings (reuse variables declared earlier)
                    currentBrightness =
                        node[i]?.style?.brightness != null
                            ? node[i].style.brightness
                            : 1
                    defaultBrightness = currentBrightness
                    currentContrast =
                        node[i]?.style?.contrast != null
                            ? node[i].style.contrast
                            : 1
                    defaultContrast = currentContrast
                    currentSaturation =
                        node[i]?.style?.saturation != null
                            ? node[i].style.saturation
                            : 1
                    defaultSaturation = currentSaturation

                    if (L_.layers.filters[node[i].name]) {
                        let f = L_.layers.filters[node[i].name]

                        currentBrightness =
                            f['brightness'] == null
                                ? currentBrightness
                                : parseFloat(f['brightness'])
                        currentContrast =
                            f['contrast'] == null
                                ? currentContrast
                                : parseFloat(f['contrast'])
                        currentSaturation =
                            f['saturate'] == null
                                ? currentSaturation
                                : parseFloat(f['saturate'])
                    }

                    // prettier-ignore
                    settings = [
                        '<ul>',
                            '<li>',
                                '<div>',
                                    '<div>Opacity</div>',
                                    '<input class="transparencyslider slider2" layername="' + escapedLayerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[node[i].name] + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Brightness</div>',
                                        '<input class="tilefilterslider slider2" filter="brightness" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="3" step="0.05" value="' + currentBrightness + '" default="' + defaultBrightness + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Contrast</div>',
                                    '<input class="tilefilterslider slider2" filter="contrast" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="4" step="0.05" value="' + currentContrast + '" default="' + defaultContrast + '">',
                                '</div>',
                            '</li>',
                            '<li>',
                                '<div>',
                                    '<div>Saturation</div>',
                                    '<input class="tilefilterslider slider2" filter="saturate" unit="%" layername="' + escapedLayerName + '" type="range" min="0" max="4" step="0.05" value="' + currentSaturation + '" default="' + defaultSaturation + '">',
                                '</div>',
                            '</li>',
                            '<li class="videoControls" data-layername="' + escapedLayerName + '">',
                                '<div>',
                                    '<div>Video Controls</div>',
                                    '<div class="videoControlButtons">',
                                        '<button class="videoPlayPause mmgisButton5" title="Play/Pause"><i class="mdi mdi-play"></i></button>',
                                        '<button class="videoRestart mmgisButton5" title="Restart"><i class="mdi mdi-restart"></i></button>',
                                        '<button class="videoMute mmgisButton5" title="Mute/Unmute"><i class="mdi mdi-volume-off"></i></button>',
                                    '</div>',
                                '</div>',
                            '</li>',
                            '<li class="videoControls" data-layername="' + escapedLayerName + '">',
                                '<div class="videoScrubBar">',
                                    '<div class="videoScrubContainer">',
                                        '<div class="videoScrubTrack">',
                                            '<div class="videoScrubProgress"></div>',
                                            '<input type="range" class="videoScrubSlider" min="0" max="100" value="0" step="0.1" title="Video Progress">',
                                        '</div>',
                                    '</div>',
                                    '<div class="videoTimeDisplay">',
                                        '<span class="videoCurrentTime">0:00</span>&nbsp;/ <span class="videoDuration">0:00</span>',
                                    '</div>',
                                '</div>',
                            '</li>',
                        '</ul>',
                    ].join('\n')
                    break
                default:
                    settings = ''
            }

            //Build and add layer object
            switch (node[i].type) {
                case 'header':
                    // prettier-ignore
                    $('#layersToolList').append(
                        [
                            `<li class="layersToolHeader" id="header_${escapedLayerName}" name="${escapedLayerName}" type="${node[i].type}" depth="${depth}" childrenon="true" style="margin-bottom: 1px;">`,
                                `<div class="title" id="headerstart" style="border-left: ${depth * DEPTH_SIZE}px solid ${INDENT_COLOR};">`,
                                    '<div class="layersToolColor ' + node[i].type + '" style="--lt-color:' + getLayerTypeColor(node[i].type) + ';">',
                                        '<i class="mdi mdi-drag-vertical mdi-12px"></i>',
                                    '</div>',
                                    '<div>',
                                        '<i class="headerChevron mdi mdi-chevron-down mdi-24px"></i>',
                                    '</div>',
                                    `<div class="layerName" title="${escapedDisplayName}">`,
                                        escapedDisplayName,
                                    '</div>',
                                    '<div class="layerCount">',
                                        (node[i].sublayers ? node[i].sublayers.length : '0'),
                                    '</div>',
                                    '<div title="Information" class="LayersToolInfo" id="layerinfo' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-information-outline mdi-18px" name="layerinfo"></i>',
                                    '</div>',
                                    `<div class="headerPowerState ${'on'}" title="Toggle all on inner-layers on or off.">`,
                                        '<i class="mdi mdi-power-off mdi-18px"></i>',
                                    '</div>',
                                '</div>',
                            '</li>',
                        ].join('\n'))
                    headerI++
                    break
                default:
                    // prettier-ignore
                    $('#layersToolList').append(
                        [
                            '<li id="LayersTool' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" class="' + ((!quasiLayers.includes(node[i].type) && L_.layers.layer[node[i].name] == null) ? 'layernotfound' : '') + '" type="' + node[i].type + '" on="true" depth="' + depth + '" name="' + escapedLayerName + '" parent="' + escapedParentName + '"  style="margin-bottom: 1px;">',
                                `<div class="title" id="layerstart${F_.getSafeName(node[i].name)}" style="border-left: ${depth * DEPTH_SIZE}px solid ${INDENT_COLOR};">`,
                                    '<div class="layersToolColor ' + node[i].type + '" style="--lt-color:' + getLayerTypeColor(node[i].type) + ';">',
                                        '<i class="mdi mdi-drag-vertical mdi-12px"></i>',
                                    '</div>',
                                    '<div class="checkboxcont">',
                                        '<div class="checkbox ' + (L_.layers.on[node[i].name] ? 'on' : 'off') + '"></div>',
                                    '</div>',
                                    `<div class="layerName" title="${escapedDisplayName}">`,
                                        escapedDisplayName,
                                    '</div>',
                                    '<div class="refreshWarning" title="Layer refresh failed. Using cached data." style="display: none;">',
                                        '<i class="mdi mdi-alert mdi-18px"></i>',
                                    '</div>',
                                    node[i].type === 'vector' ?
                                    ['<div class="reload" title="Reload Layer">',
                                        '<i class="mdi mdi-refresh mdi-18px"></i>',
                                    '</div>'].join('\n')
                                    : null,
                                    (layerExport != '') ? ['<div title="Download" class="layerDownload" id="layerexport' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-download mdi-18px" name="layerexport"></i>',
                                    '</div>'].join('\n') : '',
                                    '<div title="Settings" class="gears" id="layersettings' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-tune mdi-18px" name="layersettings"></i>',
                                    '</div>',
                                    '<div title="Locate" class="locate" id="layerlocate' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-crosshairs-gps mdi-18px" name="layerlocate"></i>',
                                    '</div>',
                                    '<div title="Information" class="LayersToolInfo" id="layerinfo' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-information-outline mdi-18px" name="layerinfo"></i>',
                                    '</div>',
                                    (timeDisplay != '') ? ['<div class="time" id="timesettings' + F_.escapeHtml(F_.getSafeName(node[i].name)) + '" stype="' + node[i].type + '" layername="' + escapedLayerName + '">',
                                        '<i class="mdi mdi-clock mdi-18px" name="timesettings" style="color:' + node[i].time.status + '"></i>',
                                    '</div>'].join('\n') : '',
                                '</div>',
                                '<div class="layerExport ' + node[i].type + '">',
                                    layerExport,
                                '</div>',
                                '<div class="timeDisplay settings ' + node[i].type + '">',
                                    timeDisplay,
                                '</div>',
                                '<div class="settings settingsmain' + node[i].type + '">',
                                    '<div class="layerSettingsTitle">',
                                        '<div>Layer Settings</div>',
                                        '<div class="reset" title="Reset Settings">',
                                            '<i class="mdi mdi-restore mdi-18px"></i>',
                                        '</div>',
                                    '</div>',
                                    settings,
                                '</div>',
                            '</li>',
                        ].join('\n')
                    )

                    //Attach DataShader events
                    if (node[i].type === 'data') {
                        const shader = F_.getIn(node[i], 'variables.shader')
                        if (
                            shader &&
                            DataShaders[shader.type] &&
                            typeof DataShaders[shader.type].attachEvents ===
                                'function'
                        )
                            DataShaders[shader.type].attachEvents(
                                node[i].name,
                                shader
                            )
                    }

                    // Types whose legend comes from how they're rendered
                    // (a COG's scale, a shader's ramp) derive it themselves.
                    deriveLegend(node[i])

                    break
            }

            if (window.mmgisglobal.WITH_TITILER === 'true') {
                // Check if TiTiler images loaded
                if ($(`#titlerCogColormapImage_${node[i].name}`).length) {
                    $(`#titlerCogColormapImage_${node[i].name}`).on(
                        'error',
                        function () {
                            // Fallback to colormap JS library
                            var t = $(this).first()
                            t.parent().prepend(
                                additionalSettingsJSColormapHelper(
                                    t.data('colormap'),
                                    t.data('colormap-reverse')
                                )
                            )
                            t.remove()
                        }
                    )
                }
            }

            if (node[i].sublayers)
                depthTraversal(node[i].sublayers, node[0], depth + 1)
        }
    }

    async function toggleLayer(checkbox) {
        if (checkbox.hasClass('loading')) {
            console.warn(
                'LayersTool - Cannot toggle layer that is still loading.'
            )
            return
        }

        let li = checkbox.parent().parent().parent()
        if (li.attr('type') !== 'header') {
            const layerName = li.attr('name')

            checkbox.addClass('loading')
            L_.setGlobalLoading(layerName)
            await L_.toggleLayer(L_.layers.data[layerName])
            checkbox.removeClass('loading')
            L_.setGlobalLoaded(layerName)

            if (
                quasiLayers.includes(li.attr('type')) ||
                L_.layers.layer[layerName]
            ) {
                // Set class based on actual state (idempotent — safe with
                // the onLayerToggle subscription that also syncs the class)
                const isOn = L_.layers.on[layerName] === true
                checkbox.toggleClass('on', isOn).toggleClass('off', !isOn)
            } else if (
                !quasiLayers.includes(li.attr('type')) &&
                L_.layers.layer[layerName] == null
            )
                li.addClass('layernotfound')

            if (!checkbox.hasClass('on')) li.removeClass('gears_on')

            if (checkbox.hasClass('on')) {
                if (
                    L_.layers.attachments[layerName] &&
                    Object.keys(L_.layers.attachments[layerName]).length > 0 &&
                    // The dynamic style and its stats have headings of their
                    // own, drawn before the layer is on; neither is the one
                    // being looked for - the Composite Layers heading is.
                    !$(
                        `#LayersTool${F_.getSafeName(
                            layerName
                        )} .sublayerHeading:not(.dynamicStyleHeading):not(.statsRow)`
                    ).length
                ) {
                    // refresh settings
                    const mainSettings = $(
                        `#LayersTool${F_.getSafeName(layerName)} > .settingsmainvector`
                    )
                    if (mainSettings) {
                        mainSettings.html(getVectorLayerSettings(layerName))
                        setSublayerEvents()
                        // The markup is new, so the ramp editor's React root
                        // is now pointing at a node that has been thrown away.
                        mountDynamicStyleRamps(layerName)
                        mountDynamicStyleTips(layerName)
                    }
                }
            }

            // Dispatch `layerVisibilityChange` event
            let _event = new CustomEvent('layerVisibilityChange', {
                detail: {
                    layer: L_.layers.data[layerName],
                    layerName,
                    visible: L_.layers.on[layerName],
                },
            })
            document.dispatchEvent(_event)
        }
    }
    //Add event functions and whatnot
    //Makes layers clickable on and off
    $('#layersToolList > li > .title .checkbox').on('click', function () {
        // First, find all parents header (if any), and set power state to on again
        const elm = $(this).parent().parent().parent()
        const elmIdx = $('#layersToolList > li').index(elm)
        const elmDepth = parseInt(elm.attr('depth'))
        // We need exactly one depth for each depth above elmDepth to 0
        const depthsChecklist = {}
        const listLis = $('#layersToolList').children('li').get()
        $(listLis.reverse()).each(function (idx, item) {
            idx = listLis.length - 1 - idx
            if (idx < elmIdx && $(item).attr('type') === 'header') {
                const depth = parseInt($(item).attr('depth'))
                if (depth < elmDepth && depthsChecklist[depth] == null) {
                    depthsChecklist[depth] = true
                    // Switch power state
                    $(item).find('.headerPowerState').addClass('on')
                    $(item).find('.headerPowerState i').removeClass('mdi-power')
                    $(item)
                        .find('.headerPowerState i')
                        .addClass('mdi-power-off')
                }
            }
        })

        // Then toggle as normal
        toggleLayer($(this))
    })

    setSublayerEvents()

    // Initialize refresh warning icons for layers that already have failed refreshes
    Object.keys(L_.layers.refreshFailed).forEach((layerName) => {
        if (L_.layers.refreshFailed[layerName]) {
            const safeName = F_.getSafeName(layerName)
            const layerElement = $(`#LayersTool${safeName}`)
            const warningIcon = layerElement.find('.refreshWarning')
            warningIcon.css('display', 'flex')
        }
    })

    // Collapse header
    $('.layersToolHeader').on('click', function () {
        LayersTool.toggleHeader($(this).attr('id'))
    })
    // Toggle between all-off and previous-on states
    // Power state switches back to on if any inner layer is toggled (done elsewhere)
    $('.headerPowerState').on('click', function (e) {
        e.stopPropagation()

        const wasOn = $(this).hasClass('on')
        const headElm = $(this).parent().parent()
        const name = headElm.attr('name')
        const elmIdx = $('#layersToolList > li').index(headElm)
        const elmDepth = parseInt(headElm.attr('depth'))

        if (wasOn) {
            // Then turn off
            LayersTool._header_states = LayersTool._header_states || {}
            LayersTool._header_states[name] = []
            // Iterate every layer below
            let stillUnder = true
            $('#layersToolList')
                .children('li')
                .each(function (idx, item) {
                    if (idx > elmIdx) {
                        if (stillUnder && $(item).attr('depth') > elmDepth) {
                            // Save state and then turn off
                            if (
                                L_.layers.on[$(item).attr('name')] &&
                                $(item).attr('type') !== 'header'
                            ) {
                                LayersTool._header_states[name].push(
                                    $(item).attr('name')
                                )
                                toggleLayer($(item).find('.title .checkbox'))
                            }
                        } else {
                            stillUnder = false
                        }
                    }
                })
            // Finally switch power state
            $(this).removeClass('on')
            $(this).find('i').removeClass('mdi-power-off')
            $(this).find('i').addClass('mdi-power')
        } else {
            // Then turn on
            if (LayersTool._header_states && LayersTool._header_states[name]) {
                LayersTool._header_states[name].forEach((layerName) => {
                    toggleLayer(
                        $(
                            `#LayersTool${F_.getSafeName(layerName)} .title .checkbox`
                        )
                    )
                })
            }

            // Finally switch power state
            $(this).addClass('on')
            $(this).find('i').removeClass('mdi-power')
            $(this).find('i').addClass('mdi-power-off')
        }
    })

    //Enables the export dialogue box
    $('.layerName, .layerDownload').on('click', function () {
        var li = $(this).parent().parent()
        if (li.attr('type') == 'header') return
        var wasOn = li.hasClass('download_on')
        $('.layerDownload').parent().parent().removeClass('download_on')
        $('.gears').parent().parent().removeClass('gears_on')
        if (!wasOn) li.addClass('download_on')
    })
    //Enables the setting dialogue box
    $('.layerName, .gears').on('click', async function () {
        const li = $(this).parent().parent()
        const type = li.attr('type')
        const layerName = li.attr('name')
        if (type === 'header') return

        const wasOn = li.hasClass('gears_on')
        $('.layerDownload').parent().parent().removeClass('download_on')
        $('.gears').parent().parent().removeClass('gears_on')
        if (!wasOn) li.addClass('gears_on')

        // The dynamic style's controls describe the features the layer holds
        // now - which properties it has, what it's currently coloured by - so
        // they're built when the panel is opened rather than with the list.
        if (!wasOn) refreshDynamicStyleSettings(layerName)

        // Fetch STAC asset/band info if applicable
        if (!wasOn && type === 'tile') {
            const layerUUID = L_.asLayerUUID(layerName)
            const layerData = L_.layers.data[layerUUID]

            // Check if this is a STAC collection layer with expression editing enabled
            if (
                layerData.url?.startsWith('stac-collection:') &&
                layerData.cogExpressionEditable === true
            ) {
                const collectionName = layerData.url
                    .split('stac-collection:')[1]
                    .split('?')[0]

                // Fetch STAC items (lazy load on first open)
                const stacUrl = `${window.location.origin}${(
                    window.location.pathname || ''
                ).replace(
                    /\/$/g,
                    ''
                )}/stac/collections/${collectionName}/items?limit=1`

                fetch(stacUrl)
                    .then((response) => response.json())
                    .then((data) => {
                        if (data.features && data.features.length > 0) {
                            const assets = data.features[0].assets
                            const bandList = []

                            // Parse each asset and its bands, combining into asset_band format
                            for (const [assetName, assetData] of Object.entries(
                                assets
                            )) {
                                const bands = assetData['eo:bands'] || []

                                // Combine asset name with band name
                                if (bands.length > 0) {
                                    bands.forEach((b) => {
                                        const fullBandName = `${assetName}_${b.name}`
                                        const description = b.description
                                            ? ` (${b.description})`
                                            : ''
                                        bandList.push(
                                            `<div class="stac-band-item">${fullBandName}${description}</div>`
                                        )
                                    })
                                } else {
                                    bandList.push(
                                        `<div class="stac-band-item">${assetName} (no band info)</div>`
                                    )
                                }
                            }

                            // Update the info display
                            const infoDiv = li.find(
                                `.expression-stac-info[data-layername="${layerName}"]`
                            )
                            if (bandList.length > 0) {
                                infoDiv.html(
                                    `<div class="stac-header">Available Assets:</div>${bandList.join(
                                        ''
                                    )}`
                                )
                                infoDiv.show()
                            }
                        }
                    })
                    .catch((err) => {
                        // Silently fail - don't show the section
                        console.warn('Failed to fetch STAC asset info:', err)
                    })
            }
        }

        //Support Filtering 1
        if (['vector', 'query'].includes(type)) {
            Filtering.destroy()
        }

        // Turn layer on if off
        const checkbox = $(this).parent().find('.checkboxcont .checkbox')
        if (!checkbox.hasClass('on')) await toggleLayer(checkbox)

        //Support Filtering 2
        if (!wasOn) {
            if (['vector', 'query'].includes(type)) {
                if (!wasOn) Filtering.make($(this).parent().parent(), layerName)
            }
        }

        LayersTool.populateCogScale(layerName)
        LegendTool.refreshLegends()
    })

    // Locates/zooms to fill extent of layer
    $('#layersTool .locate').on('click', function (e) {
        e.stopPropagation()
        const layerName = $(this).attr('layername')
        const data = L_.layers.data[layerName]
        const layer = L_.layers.layer[layerName]

        if (!data || !layer) {
            Toast.warning('Unable to locate layer.', 4000)
            return
        }

        if (L_.layers.on[layerName] !== true) {
            Toast.warning('Please turn the layer on before locating.', 4000)
            return
        }

        try {
            if (typeof layer.getBounds === 'function') {
                Map_.map.fitBounds(layer.getBounds())
            } else if (data.boundingBox) {
                Map_.map.fitBounds([
                    [data.boundingBox[1], data.boundingBox[0]],
                    [data.boundingBox[3], data.boundingBox[2]],
                ])
            } else {
                Toast.warning('Unable to locate layer.', 4000)
                return
            }
        } catch (err) {
            Toast.warning('Unable to locate layer.', 4000)
            return
        }
    })

    // Set global time to layer's data extent
    $('#layersTool').on('click', '.setGlobalTimeFromExtent', function (e) {
        e.stopPropagation()
        const layerName = $(this).attr('data-layername')
        const layerUUID = L_.asLayerUUID(layerName)
        const layerData = L_.layers.data[layerUUID]

        if (
            layerData &&
            layerData.time &&
            layerData.time.dataStartTime &&
            layerData.time.dataEndTime
        ) {
            // Convert ISO strings to timestamps
            const startTime = new Date(layerData.time.dataStartTime).getTime()
            const endTime = new Date(layerData.time.dataEndTime).getTime()

            // Update TimeUI with the layer's data extent
            TimeUI.updateTimes(startTime, endTime, endTime)

            Toast.info('Global time set to layer extent.', 3000)
        } else {
            Toast.error('Layer data extent not configured!', 3000)
        }
    })

    //Enables the time dialogue box
    $('.LayersToolInfo').on('click', function (e) {
        e.stopPropagation()
        const layerName = $(this).attr('layername')
        LayerInfoModal.open(layerName)
    })
    //Enables the time dialogue box
    $('.layerName, .time').on('click', function () {
        var li = $(this).parent().parent()
        if (li.attr('type') == 'header') return
        var wasOn = li.hasClass('time_on')
        $('.time').parent().parent().removeClass('time_on')
        if (!wasOn) li.addClass('time_on')
    })

    $('.layersToolExportGo').on('click', function () {
        const li = $(this).parent().parent().parent().parent().parent()

        const layerUUID = li.attr('name')
        const layerData = L_.layers.data[layerUUID] || {}
        const layerDisplayName = layerData.display_name || layerUUID

        let format = li.find('.layersToolExportFormat')
        if (format) format = format.val() || 'geojson'
        else format = 'geojson'
        let extent = li.find('.layersToolExportExtent')
        if (extent) extent = extent.val() || 'local'
        else extent = 'local'
        let coords = li.find('.layersToolExportCoords')
        if (coords) coords = coords.val() || 'source'
        else coords = 'source'

        if (L_.layers.layer[layerUUID] === false) {
            Toast.warning('Please turn layer on before exporting.', 6000)
            return
        }

        const download = (geojson) => {
            let filename = layerDisplayName

            if (coords != 'source')
                geojson = L_.convertGeoJSONLngLatsToPrimaryCoordinates(geojson)

            switch (format) {
                case 'geojson':
                    F_.downloadObject(geojson, filename, '.geojson')
                    break
                case 'kml':
                    const kml = tokml(
                        F_.geoJSONForceSimpleStyleSpec(
                            geojson,
                            true,
                            L_.layers.data[layerUUID]?.style,
                            layerData.useKeyAsName
                        ),
                        {
                            name: layerData.useKeyAsName || false,
                            description: 'Generated by MMGIS',
                            timestamp:
                                layerData.time?.enabled === true
                                    ? layerData.time.endProp || null
                                    : null,
                            simplestyle: true,
                        }
                    )
                    F_.downloadObject(kml, filename, '.kml', 'xml')
                    break
                case 'shp':
                    const folder = filename

                    calls.api(
                        'proj42wkt',
                        {
                            proj4: window.mmgisglobal.customCRS.projString,
                        },
                        (data) => {
                            shpwrite
                                .zip(geojson, {
                                    outputType: 'blob',
                                    prj: data,
                                })
                                .then((content) => {
                                    saveAs(content, `${folder}.zip`)
                                })
                        },
                        function (err) {
                            Toast.warning(
                                `Failed to generate shapefile's .prj.`,
                                6000
                            )
                        }
                    )
                    break
                default:
            }
        }

        const urlSplitRaw = (layerData.url || '').split(':')
        const urlSplit = (layerData.url || '').toLowerCase().split(':')

        if (extent === 'raw') {
            if (urlSplit[0] === 'geodatasets') {
                calls.api(
                    'geodatasets_get',
                    {
                        layer: urlSplitRaw[1],
                        type: 'geojson',
                    },
                    (data) => {
                        download(data.body)
                    },
                    (data) => {
                        Toast.error(
                            `Failed to download ${layerDisplayName}.`,
                            6000
                        )
                        console.warn(
                            'ERROR: ' +
                                data.status +
                                ' in LayersTool geodatasets_get:' +
                                layerDisplayName +
                                ' /// ' +
                                data.message
                        )
                        return
                    }
                )
            } else {
                let layerUrl = L_.getUrl(
                    layerData.type,
                    layerData.url,
                    layerData
                )
                if (isKmlUrl(layerUrl)) {
                    fetchKmlAsGeoJSON(
                        layerUrl,
                        (data) => {
                            download(data)
                        },
                        (jqXHR, textStatus, errorThrown) => {
                            console.warn(
                                'ERROR! ' +
                                    textStatus +
                                    ' in ' +
                                    layerUrl +
                                    ' /// ' +
                                    errorThrown
                            )
                        }
                    )
                } else {
                    $.getJSON(layerUrl, function (data) {
                        if (data.hasOwnProperty('Features')) {
                            data.features = data.Features
                            delete data.Features
                        }

                        download(data)
                    }).fail(function (jqXHR, textStatus, errorThrown) {
                        console.warn(
                            'ERROR! ' +
                                textStatus +
                                ' in ' +
                                layerUrl +
                                ' /// ' +
                                errorThrown
                        )
                    })
                }
            }
        } else if (extent == 'raw-extent') {
            const body = JSON.parse(
                JSON.stringify(layerData._lastGeodatasetRequestBody)
            )

            if (body._source != null) {
                delete body._source
            }
            if (body.noDuplicates != null) {
                delete body.noDuplicates
            }

            calls.api(
                'geodatasets_get',
                body,
                (data) => {
                    download(data)
                },
                (data) => {
                    Toast.error(`Failed to download ${layerDisplayName}.`, 6000)
                    console.warn(
                        'ERROR: ' +
                            data.status +
                            ' in LayersTool geodatasets_get:' +
                            layerDisplayName +
                            ' /// ' +
                            data.message
                    )
                    return
                }
            )
        } else {
            let geojson = L_.layers.layer[layerUUID].toGeoJSON(
                L_.GEOJSON_PRECISION
            )
            download(geojson)
        }
    })

    //Refresh settings
    $('.reload').on('click', function () {
        const li = $(this).parent().parent()
        let layer = li.attr('name')
        layer = L_.asLayerUUID(layer)
        layer = L_.layers.data[layer]
        if (L_.layers.layer[layer.name] === null) return

        if (layer.type === 'tile') {
        } else {
            if (layer.controlled !== true)
                try {
                    Map_.refreshLayer(layer)
                } catch (err) {}
        }
    })

    //Refresh settings
    $('.reset').on('click', function () {
        const li = $(this).parent().parent().parent()

        L_.setLayerOpacity(li.attr('name'), 1)
        li.find('.transparencyslider').val(1)

        L_.setLayerFilter(li.attr('name'), 'clear')

        li.find('.tilefilterslider').each(function () {
            $(this).val($(this).attr('default'))
        })

        let defaultBlend =
            li.find('.tileblender').attr('defaultBlend') || 'unset'
        if (defaultBlend == 'none') defaultBlend = 'unset'
        li.find('.tileblender').val(defaultBlend)

        // Settings includes how the layer is coloured, so this undoes the
        // dynamic style panel too.
        resetDynamicStyle(li.attr('name'))
    })

    $('.resetCog').on('click', function () {
        let layer = $(this).attr('layername')
        layer = L_.asLayerUUID(layer)
        layer = L_.layers.data[layer]

        if (L_.layers.layer[layer.name] === null) return

        layer.currentCogMin = layer.cogMin
        layer.currentCogMax = layer.cogMax

        $(this)
            .parent()
            .parent()
            .find('.tilerescalecogmin')
            .val(layer.currentCogMin)
        $(this)
            .parent()
            .parent()
            .find('.tilerescalecogmax')
            .val(layer.currentCogMax)

        if (layer.type === 'tile') {
            L_.layers.layer[layer.name].refresh(null, true, {
                currentCogMin: layer.currentCogMin,
                currentCogMax: layer.currentCogMax,
            })

            // Also update Cesium if Globe exists
            if (
                L_.Globe_ &&
                L_.Globe_.litho &&
                L_.Globe_.litho.updateLayerCogParameters
            ) {
                L_.Globe_.litho.updateLayerCogParameters(layer.name, {
                    currentCogMin: layer.currentCogMin,
                    currentCogMax: layer.currentCogMax,
                })
            }
        } else if (layer.type === 'image') {
            // TODO FIXME DOUBLE CHECK
            updateImageRange(
                layer.name,
                layer.currentCogMin == null
                    ? layer.cogMin || 0
                    : layer.currentCogMin,
                layer.currentCogMax == null
                    ? layer.cogMax || 255
                    : layer.currentCogMax
            )
        }

        LayersTool.populateCogScale(layer.name)
        LegendTool.refreshLegends()
    })

    // Expression Apply button handler
    $('.tileexpressionapply').on('click', function () {
        let layerName = $(this).attr('layername')
        let layerUUID = L_.asLayerUUID(layerName)
        let layer = L_.layers.data[layerUUID]

        if (L_.layers.layer[layer.name] === null) return

        // Get the expression value from the input - look for it in the closest li.tileCogExpression
        const expressionInput = $(this)
            .closest('li.tileCogExpression')
            .find('.tileexpression')
        const newExpression = expressionInput.val().trim()

        // Update the layer's currentCogExpression (runtime value) in the layer data
        layer.currentCogExpression = newExpression

        // Also update in the original layers configuration if it exists
        if (L_.layers.data[layerUUID]) {
            L_.layers.data[layerUUID].currentCogExpression = newExpression
        }

        // Refresh the layer to apply the expression, passing it as an update option
        if (layer.type === 'tile') {
            L_.layers.layer[layer.name].refresh(null, true, {
                currentCogExpression: newExpression,
            })

            // Also update Cesium
            if (
                L_.Globe_ &&
                L_.Globe_.litho &&
                L_.Globe_.litho.updateLayerCogParameters
            ) {
                L_.Globe_.litho.updateLayerCogParameters(layer.name, {
                    currentCogExpression: newExpression,
                })
            }
        } else if (layer.type === 'image') {
            L_.layers.layer[layer.name].refresh(null, true, {
                currentCogExpression: newExpression,
            })
        }

        // Refresh legends in case they're affected
        LegendTool.refreshLegends()
    })

    // Expression Reset button handler
    $('.tileexpressionreset').on('click', function () {
        let layerName = $(this).attr('layername')
        let layerUUID = L_.asLayerUUID(layerName)
        const layerData = L_.layers.data[layerUUID]

        if (L_.layers.layer[layerData.name] === null) return

        // Get the original/configured expression (cogExpression is never modified, only currentCogExpression is)
        const originalExpression = layerData.cogExpression || ''

        // Reset currentCogExpression to the original/configured expression
        // Setting it to null/undefined will make the system fall back to cogExpression
        layerData.currentCogExpression = null

        // Update the input field - the reset button is in the title, find the next li.tileCogExpression
        $(this)
            .closest('.layerSettingsTitle')
            .next('li.tileCogExpression')
            .find('.tileexpression')
            .val(originalExpression)

        // Refresh the layer, passing currentCogExpression as null to use the original
        if (layerData.type === 'tile') {
            L_.layers.layer[layerData.name].refresh(null, true, {
                currentCogExpression: null,
            })

            // Also update Cesium
            if (
                L_.Globe_ &&
                L_.Globe_.litho &&
                L_.Globe_.litho.updateLayerCogParameters
            ) {
                L_.Globe_.litho.updateLayerCogParameters(layerData.name, {
                    currentCogExpression: null,
                })
            }
        } else if (layerData.type === 'image') {
            L_.layers.layer[layerData.name].refresh(null, true, {
                currentCogExpression: null,
            })
        }

        // Refresh legends
        LegendTool.refreshLegends()
    })

    //Applies slider values to map layers
    $('.tilefilterslider').on('input', function () {
        var val = $(this).val()
        L_.setLayerFilter(
            $(this).attr('layername'),
            $(this).attr('filter'),
            $(this).val()
        )
        $(this)
            .parent()
            .find('span')
            .text(parseInt(val * 100) + $(this).attr('unit'))
    })

    $('.tileblender').on('change', function () {
        L_.setLayerFilter(
            $(this).attr('layername'),
            'mix-blend-mode',
            $(this).val()
        )
    })

    // Video control event handlers
    $('.videoPlayPause').on('click', function () {
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()
            const icon = $(this).find('i')
            if (video.paused) {
                video.play()
                icon.removeClass('mdi-play').addClass('mdi-pause')
            } else {
                video.pause()
                icon.removeClass('mdi-pause').addClass('mdi-play')
            }
        }
    })

    $('.videoRestart').on('click', function () {
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()
            video.currentTime = 0
            if (!video.paused) {
                video.play()
            }
        }
    })

    $('.videoMute').on('click', function () {
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()

            const icon = $(this).find('i')
            if (video.muted) {
                video.muted = false
                icon.removeClass('mdi-volume-off').addClass('mdi-volume-high')
                $(this).addClass('unmuted')
            } else {
                video.muted = true
                icon.removeClass('mdi-volume-high').addClass('mdi-volume-off')
                $(this).removeClass('unmuted')
            }
        }
    })

    // Video scrub bar event handlers
    let wasPausedBeforeScrubbing = {}

    $('.videoScrubSlider').on('mousedown', function () {
        // Start of scrub - pause if playing
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()
            wasPausedBeforeScrubbing[layerName] = video.paused
            if (!video.paused) {
                video.pause()
            }
        }
    })

    $('.videoScrubSlider').on('input', function () {
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()
            const slider = $(this)
            const controls = $(this).closest('.videoControls')
            const progressBar = controls.find('.videoScrubProgress')
            const percentage = slider.val()
            const newTime = (percentage / 100) * video.duration

            if (!isNaN(newTime) && isFinite(newTime)) {
                video.currentTime = newTime
                progressBar.css('width', percentage + '%')
            }
        }
    })

    $('.videoScrubSlider').on('mouseup', function () {
        // End of scrub - resume if was playing before
        const layerName = $(this)
            .closest('.videoControls')
            .attr('data-layername')
        const videoLayer = L_.layers.layer[layerName]
        if (videoLayer && videoLayer.getElement) {
            const video = videoLayer.getElement()
            if (!wasPausedBeforeScrubbing[layerName]) {
                video.play()
            }
            delete wasPausedBeforeScrubbing[layerName]
        }
    })

    // Helper function to format time in MM:SS format
    function formatVideoTime(seconds) {
        if (!isFinite(seconds) || isNaN(seconds)) return '0:00'
        const minutes = Math.floor(seconds / 60)
        const secs = Math.floor(seconds % 60)
        return `${minutes}:${secs.toString().padStart(2, '0')}`
    }

    // Update scrub bar and time display for all video layers
    function updateVideoScrubBars() {
        $('.videoControls').each(function () {
            const layerName = $(this).attr('data-layername')
            const videoLayer = L_.layers.layer[layerName]

            if (videoLayer && videoLayer.getElement) {
                const video = videoLayer.getElement()
                const controls = $(this)
                const slider = controls.find('.videoScrubSlider')
                const progressBar = controls.find('.videoScrubProgress')
                const currentTimeSpan = controls.find('.videoCurrentTime')
                const durationSpan = controls.find('.videoDuration')

                if (video && video.duration && isFinite(video.duration)) {
                    const percentage =
                        (video.currentTime / video.duration) * 100
                    slider.val(percentage)
                    progressBar.css('width', percentage + '%')

                    currentTimeSpan.text(formatVideoTime(video.currentTime))
                    durationSpan.text(formatVideoTime(video.duration))
                }
            }
        })
    }

    // Synchronize button states with actual video element states
    function syncVideoButtonStates() {
        $('.videoControls').each(function () {
            const layerName = $(this).attr('data-layername')
            const videoLayer = L_.layers.layer[layerName]

            if (videoLayer && videoLayer.getElement) {
                const video = videoLayer.getElement()
                const controls = $(this)
                const playButton = controls.find('.videoPlayPause')
                const playButtonIcon = playButton.find('i')
                if (video) {
                    // Sync play button state
                    if (video.paused) {
                        playButtonIcon
                            .removeClass('mdi-pause')
                            .addClass('mdi-play')
                        playButton.removeClass('playing')
                    } else {
                        playButtonIcon
                            .removeClass('mdi-play')
                            .addClass('mdi-pause')
                        playButton.addClass('playing')
                    }
                }
            }
        })
    }

    // Update scrub bars periodically while videos are playing
    setInterval(() => {
        updateVideoScrubBars()
        syncVideoButtonStates()
    }, 100)

    $('.tilerescalecogmin').on('change', function () {
        let layer = $(this).attr('layername')
        layer = L_.asLayerUUID(layer)
        layer = L_.layers.data[layer]
        if (L_.layers.layer[layer.name] === null) return
        layer.currentCogMin = Math.min(
            parseFloat($(this).val()),
            layer.currentCogMax == null
                ? layer.cogMax || 255
                : layer.currentCogMax
        )
        $('.tilerescalecogmin').val(layer.currentCogMin)

        if (layer.type === 'tile') {
            L_.layers.layer[layer.name].refresh(null, true, {
                currentCogMin: layer.currentCogMin,
            })

            // Also update Cesium
            if (
                L_.Globe_ &&
                L_.Globe_.litho &&
                L_.Globe_.litho.updateLayerCogParameters
            ) {
                L_.Globe_.litho.updateLayerCogParameters(layer.name, {
                    currentCogMin: layer.currentCogMin,
                })
            }
        } else if (layer.type === 'image') {
            updateImageRange(
                layer.name,
                layer.currentCogMin,
                layer.currentCogMax == null
                    ? layer.cogMax || 255
                    : layer.currentCogMax
            )
        } else if (layer.type === 'velocity') {
            updateVelocityRange(
                layer.name,
                layer.currentCogMin,
                layer.currentCogMax == null
                    ? layer.cogMax || 255
                    : layer.currentCogMax
            )
        }

        LayersTool.populateCogScale(layer.name)
        LegendTool.refreshLegends()
    })
    $('.tilerescalecogmax').on('change', function () {
        let layer = $(this).attr('layername')
        layer = L_.asLayerUUID(layer)
        layer = L_.layers.data[layer]
        if (L_.layers.layer[layer.name] === null) return
        layer.currentCogMax = Math.max(
            parseFloat($(this).val()),
            layer.currentCogMin == null
                ? layer.cogMin || 0
                : layer.currentCogMin
        )
        $('.tilerescalecogmax').val(layer.currentCogMax)
        if (layer.type === 'tile') {
            L_.layers.layer[layer.name].refresh(null, true, {
                currentCogMax: layer.currentCogMax,
            })

            // Also update Cesium
            if (
                L_.Globe_ &&
                L_.Globe_.litho &&
                L_.Globe_.litho.updateLayerCogParameters
            ) {
                L_.Globe_.litho.updateLayerCogParameters(layer.name, {
                    currentCogMax: layer.currentCogMax,
                })
            }
        } else if (layer.type === 'image') {
            updateImageRange(
                layer.name,
                layer.currentCogMin == null
                    ? layer.cogMin || 0
                    : layer.currentCogMin,
                layer.currentCogMax
            )
        } else if (layer.type === 'velocity') {
            updateVelocityRange(
                layer.name,
                layer.currentCogMin == null
                    ? layer.cogMin || 0
                    : layer.currentCogMin,
                layer.currentCogMax
            )
        }
        LayersTool.populateCogScale(layer.name)
        LegendTool.refreshLegends()
    })

    let tags = []
    Object.keys(L_.layers.data).forEach((l) => {
        if (L_.layers.data[l].tags) tags = tags.concat(L_.layers.data[l].tags)
    })
    // Remove duplicates, nulls and ""
    tags = tags.filter((c, idx) => {
        if (c == null || c === '') return false
        return tags.indexOf(c) === idx
    })

    $('#searchLayers > input').autocomplete({
        lookup: tags,
        lookupLimit: 400,
        minChars: 1,
        transformResult: function (response, originalQuery) {
            response.suggestions = []
            if (originalQuery[0] === '#') {
                const queryWithoutHash = originalQuery.substring(1)

                tags.forEach((tag) => {
                    if (
                        queryWithoutHash === '' ||
                        tag.toLowerCase().indexOf(queryWithoutHash) != -1
                    ) {
                        response.suggestions.push({ value: tag, data: null })
                    }
                })
            }
            return response
        },
        onSelect: function (event) {
            $('#searchLayers > input')
                .val(`#${event.value}`)
                .trigger('input')
                .trigger('blur')
        },
    })

    tippy('#searchLayers > input', {
        content:
            'Search layers by Name and Description. Prefix with # to search over tags.',
        placement: 'right',
        theme: 'blue',
    })

    $('#searchLayers > input').on('input', function () {
        $('#searchLayers > #expand').click()
        const filterString = $(this).val().toLowerCase()

        if (filterString == null || filterString == '')
            $('#searchLayers > #clear').removeClass('shown')
        else $('#searchLayers > #clear').addClass('shown')

        markAll()
        function getThats() {
            let thats = []
            $('#layersToolList > li').each(function () {
                if ($(this).attr('type') != 'header') {
                    if (filterString == null || filterString == '') {
                        $(this).css('height', 'auto')
                        $(this).css('margin-top', '1px')
                        $(this).css('margin-bottom', '1px')
                        //Mark
                        $(this).unmark()
                    } else {
                        thats.push(this)
                    }
                }
            })
            return thats
        }

        function markAll() {
            let thats = getThats()
            //look through name and highlight
            thats.forEach((that) => {
                $(that).unmark({
                    done: function () {
                        $(that).markRegExp(new RegExp(filterString, 'i'), {
                            done: function () {
                                if ($(that).find('mark').length == 0) {
                                    $(that).css('height', 0)
                                    $(that).css('margin-top', '0px')
                                    $(that).css('margin-bottom', '0px')
                                } else {
                                    $(that).css('height', 'auto')
                                    $(that).css('margin-top', '1px')
                                    $(that).css('margin-bottom', '1px')
                                }
                            },
                        })
                    },
                })

                const layerName = $(that).attr('name')
                const layerObj = L_.layers.data[layerName]

                if (layerObj) {
                    //Look at description
                    if (
                        layerObj.description &&
                        layerObj.description.indexOf(filterString) != -1
                    ) {
                        $(that).css('height', 'auto')
                        $(that).css('margin-top', '1px')
                        $(that).css('margin-bottom', '1px')
                    }
                    //look at tag
                    if (layerObj.tags) {
                        const filterStringWords = filterString.split(' ')
                        filterStringWords.forEach((word) => {
                            if (word[0] === '#') {
                                const filterTag = word.substring(1)
                                for (let i = 0; i < layerObj.tags.length; i++) {
                                    if (
                                        layerObj.tags[i]
                                            .toLowerCase()
                                            .indexOf(filterTag) != -1
                                    ) {
                                        $(that).css('height', 'auto')
                                        $(that).css('margin-top', '1px')
                                        $(that).css('margin-bottom', '1px')
                                        break
                                    }
                                }
                            }
                        })
                    }
                }
            })
        }
    })
    $('#searchLayers > #clear').on('click', function () {
        $('#searchLayers > input').val('').trigger('input')
    })
    $('#searchLayers > #expand').on('click', function () {
        $('#layersToolList > li').each(function () {
            if (
                $(this).attr('type') == 'header' &&
                $(this).attr('childrenon') == 'false'
            ) {
                LayersTool.toggleHeader($(this).attr('id'))
            }
        })
    })

    $('#searchLayers > #collapse').on('click', function () {
        // Collapse deepest first
        for (let depth = LayersTool._maxDepth; depth >= 0; depth--) {
            $(`#layersToolList > li[type="header"][depth="${depth}"]`).each(
                function () {
                    if (
                        $(this).attr('type') == 'header' &&
                        $(this).attr('childrenon') == 'true'
                    ) {
                        LayersTool.toggleHeader($(this).attr('id'))
                    }
                }
            )
        }
    })

    $('#searchLayers > #restore').on('click', function () {
        // Collapse all layers
        $('#searchLayers > #collapse').click()

        // Expand individual headers based on its configuration settings
        LayersTool.traverseHeaderLayersExpandedState(
            L_.configData.layers,
            {},
            0
        )
    })

    $('#filterLayers .right > div').on('click', function () {
        $(this).toggleClass('on')
        var isOn = $(this).hasClass('on')
        var type = $(this).attr('type')
        const ons = {
            vector: $('#filterLayers .right > .vector').hasClass('on'),
            vectortile: $('#filterLayers .right > .vectortile').hasClass('on'),
            tile: $('#filterLayers .right > .tile').hasClass('on'),
            query: $('#filterLayers .right > .query').hasClass('on'),
            data: $('#filterLayers .right > .data').hasClass('on'),
            model: $('#filterLayers .right > .model').hasClass('on'),
            visible: $('#filterLayers .right > .visible').hasClass('on'),
            filtered: $('#filterLayers .right > .filtered').hasClass('on'),
        }
        $('#layersToolList > li').each(function () {
            if ($(this).attr('type') !== 'header') {
                if (type === 'visible') {
                    var layerOn = $(this).find('.checkbox').hasClass('on')
                    if (isOn) {
                        if (layerOn) $(this).removeClass('forceOff2')
                        else $(this).addClass('forceOff2')
                    } else $(this).removeClass('forceOff2')
                } else if (type === 'filtered') {
                    if (isOn) {
                        const layerName = $(this).attr('name')
                        const hasFilter = layerHasActiveFilter(layerName)
                        if (hasFilter) $(this).removeClass('forceOff3')
                        else $(this).addClass('forceOff3')
                    } else $(this).removeClass('forceOff3')
                } else {
                    if (
                        !ons.vector &&
                        !ons.vectortile &&
                        !ons.tile &&
                        !ons.query &&
                        !ons.data &&
                        !ons.model
                    )
                        $(this).removeClass('forceOff')
                    else {
                        const liType = $(this).attr('type')
                        if (ons[liType]) $(this).removeClass('forceOff')
                        else $(this).addClass('forceOff')
                    }
                }
            }
        })
    })

    // Make it all sortable
    function sortOnStart(e) {
        const type = $(e.item).attr('type')
        LayersTool._drag_oldDepth = parseInt($(e.item).attr('depth'))
        const oldIdx = e.oldIndex

        LayersTool._drag_lisToMoveUnderHeader = []
        if (type === 'header') {
            let stillUnder = true
            $('#layersToolList')
                .children('li')
                .each(function (idx, item) {
                    if (idx > oldIdx) {
                        if (
                            stillUnder &&
                            $(item).attr('depth') > LayersTool._drag_oldDepth
                        )
                            LayersTool._drag_lisToMoveUnderHeader.push(item)
                        else {
                            stillUnder = false
                        }
                    }
                })
        }
    }
    function sortOnChange(e) {
        // In here we want to change the indentation of our dragged layer to match
        // the indentation of the layer above (on none if at top)
        LayersTool._drag_newDepth = 0
        LayersTool._drag_headerState = 0
        if (e.newIndex > 0) {
            // We need to look for the next VISIBLE above element
            let aboveElm
            let upIdx = e.newIndex
            if (e.downward === true) upIdx++

            while (upIdx >= 0) {
                aboveElm = $(`#layersToolList > li:nth-child(${upIdx})`)
                if (aboveElm.attr('on') !== 'false') upIdx = 0
                upIdx--
            }
            if (aboveElm.length > 0) {
                LayersTool._drag_newDepth = parseInt(aboveElm.attr('depth'))
                const type = aboveElm.attr('type')

                if (
                    (e.afterHeader === 0 &&
                        aboveElm.attr('childrenon') === 'false') ||
                    (e.afterHeader === 1 &&
                        aboveElm.attr('childrenon') === 'true')
                ) {
                    // toggle header because it's in the opposite state than history requires
                    LayersTool.toggleHeader(aboveElm.attr('id'))
                }

                if (type === 'header') {
                    if (aboveElm.attr('childrenon') === 'true') {
                        LayersTool._drag_newDepth++
                        LayersTool._drag_headerState = 2
                    } else {
                        LayersTool._drag_headerState = 1
                    }
                }
            }
        }

        // If header and open, depth++
        $(e.item).attr('depth', LayersTool._drag_newDepth)
        $(e.item)
            .find('.title')
            .css({
                'border-left': `${
                    LayersTool._drag_newDepth * DEPTH_SIZE
                }px solid ${INDENT_COLOR}`,
            })

        return true
    }
    function sortOnEnd(e) {
        const type = $(e.item).attr('type')
        // Sortable will place before all hidden layers, we want it always to be after
        // Move to the end of all hidden / on="false" layers
        let downIdx = e.newIndex + 1
        let keepGoing = true
        let nextElm
        let afterElm
        const totalLayers = $(`#layersToolList > li`).length

        nextElm = $(`#layersToolList > li:nth-child(${e.newIndex})`)
        if (
            nextElm.attr('type') === 'header' &&
            nextElm.attr('childrenon') === 'false'
        ) {
            downIdx++
        }
        while (e.newIndex > 0 && keepGoing) {
            nextElm = $(`#layersToolList > li:nth-child(${downIdx})`)
            if (nextElm.length > 0) {
                if (
                    downIdx >= totalLayers ||
                    parseInt(nextElm.css('height')) > 0
                ) {
                    afterElm = $(
                        `#layersToolList > li:nth-child(${
                            downIdx + (downIdx >= totalLayers ? 0 : -1)
                        })`
                    )
                    keepGoing = false
                } else {
                    downIdx++
                }
            } else {
                keepGoing = false
            }
        }
        if (afterElm) {
            $(e.item).insertAfter(afterElm)
        } else $(`#layersToolList`).prepend($(e.item))

        if (type === 'header') {
            // If a header was moved, now move everything under it along with it
            // If a user drags a header into its own contents, nothing must happen
            // Inner layers must shift depth along with header depth
            if (LayersTool._drag_lisToMoveUnderHeader.length > 0) {
                let curItem = e.item
                LayersTool._drag_lisToMoveUnderHeader.forEach((item) => {
                    let depth = parseInt($(item).attr('depth'))
                    depth +=
                        LayersTool._drag_newDepth - LayersTool._drag_oldDepth
                    $(item).insertAfter($(curItem))
                    $(item).attr('depth', depth)
                    $(item)
                        .find('.title')
                        .css({
                            'border-left': `${depth * DEPTH_SIZE}px solid ${INDENT_COLOR}`,
                        })
                    curItem = item
                })
            }
        }
        if (e.ignoreHistory !== true)
            LayersTool.orderingHistory.push([
                e.oldIndex,
                e.newIndex,
                LayersTool._drag_headerState,
            ])
        if (e.ignoreFinalOrder !== true) {
            // Set reorder in data model
            const newLayersOrdered = []
            $('#layersToolList')
                .children('li')
                .each(function () {
                    if (
                        $(this).attr('type') !== 'header' &&
                        $(this).attr('name') != null
                    )
                        newLayersOrdered.push($(this).attr('name'))
                })
            L_.reorderLayers(newLayersOrdered)
        }
    }

    LayersTool.orderingHistory.forEach((hist, idx) => {
        const oldIdx = hist[0]
        const newIdx = hist[1]
        const afterHeader = hist[2]
        const upward = oldIdx > newIdx
        const item = $(`#layersToolList > li:nth-child(${oldIdx + 1})`)
        sortOnStart({ item: item, oldIndex: oldIdx })
        sortOnChange({
            item: item,
            oldIndex: oldIdx,
            newIndex: newIdx + (upward ? 0 : 1),
            afterHeader: afterHeader,
        })
        sortOnEnd({
            item: item,
            oldIndex: oldIdx,
            newIndex: newIdx + (upward ? 0 : 1),
            ignoreHistory: true,
            ignoreFinalOrder: fromInit
                ? idx !== LayersTool.orderingHistory.length - 1
                : true,
        })
    })

    const listToSort = document.getElementById('layersToolList')
    Sortable.create(listToSort, {
        animation: 150,
        easing: 'cubic-bezier(0.39, 0.575, 0.565, 1)',
        handle: '.layersToolColor',
        onStart: sortOnStart,
        onChange: sortOnChange,
        onEnd: sortOnEnd,
    })

    //Start collapsed
    if (LayersTool.vars.expanded !== true) {
        $('#searchLayers > #collapse').click()
        // Expand individual headers based on its configuration settings
        LayersTool.traverseHeaderLayersExpandedState(
            L_.configData.layers,
            {},
            0
        )
    }

    // Sublayer things

    /**
     * The dynamic style's runtime controls: what a viewer may change about how
     * a layer is coloured without being an admin, and without it outliving the
     * session. Only shown for a layer that has a dynamic style to change.
     */
    function getDynamicStyleSettings(layerName) {
        const layerObj = L_.layers.data[L_.asLayerUUID(layerName)]
        const dynamicStyle = layerObj?.variables?.dynamicStyle
        if (
            !Array.isArray(dynamicStyle?.rules) ||
            dynamicStyle.enabled !== true
        )
            return ''
        const rules = getViewedRules(layerObj)
        // Where an admin didn't leave the style open to being re-aimed, the
        // section says what the layer is styled by without offering to change
        // it.
        if (dynamicStyle.userSettable === false)
            return getDynamicStyleListing(rules)

        const mode = getDomainMode(layerObj)
        const name = F_.escapeHtml(layerName)
        // A geodataset holds back most of its features, so a scale without
        // stored statistics is only over what is loaded. A categorical rule
        // spans no range, and a group statistic is bounded by its field's
        // numbers - except a sum, which nothing stored bounds.
        const partiallyLoaded = geodatasetOf(layerObj) != null
        const missesDatasetNumbers = (rule) => {
            if (propertyTypeOf(rule) === 'stats')
                return (
                    groupStatDomain(
                        layerObj?._fieldStats?.[rule.property],
                        ruleStatOf(rule)
                    ) == null
                )
            return (
                propertyStats(layerObj, rulePropertyPath(rule))?.scope !==
                'dataset'
            )
        }
        const unmeasured =
            mode !== 'dataset' || !partiallyLoaded
                ? []
                : rules
                      .filter(
                          (rule) =>
                              rule?.enabled !== false &&
                              !isCategoricalNow(layerName, rule)
                      )
                      .filter(missesDatasetNumbers)
                      .map((rule) => rulePropertyLabel(rule))

        // prettier-ignore
        return [
            '<div class="sublayerHeading dynamicStyleRow dynamicStyleHeading">',
                '<div class="dynamicStyleHeadingTitle">',
                    '<div>Dynamic Style</div>',
                    `<div class="dynamicStyleReset mmgisHoverBlue" layername="${name}" title="Style this layer the way it was configured again, undoing the changes made here."><i class="mdi mdi-restore mdi-18px"></i></div>`,
                '</div>',
            '</div>',
            '<div class="sublayer dynamicStyleRow">',
                '<div title="Whether the colour scale is stretched over the whole dataset - so a feature\'s colour means the same wherever you are - or over just what is currently in view, which re-stretches the ramp as you pan.">Domain</div>',
                '<div style="display: flex;">',
                    `<select class="dropdown dynamicStyleDomain" layername="${name}">`,
                        `<option value="dataset"${mode === 'dataset' ? ' selected' : ''}>Whole dataset</option>`,
                        `<option value="view"${mode === 'view' ? ' selected' : ''}>Current view</option>`,
                    '</select>',
                '</div>',
            '</div>',
            unmeasured.length === 0 ? '' : [
            `<div class="sublayer dynamicStyleRow dynamicStyleNote" data-tippy-content="A geodataset is measured over every feature it has at ingest, and Recompute Statistics in Configure measures one that predates that - for its numeric fields. Reload the page for a recompute to reach it.">`,
                `<div>No dataset-wide numbers for ${F_.escapeHtml(unmeasured.join(', '))} - scaled over what is loaded.</div>`,
            '</div>'].join('\n'),
            rules.map((rule, index) =>
                getDynamicStyleRuleSettings(layerName, rule, index)
            ).join('\n'),
        ].join('\n')
    }

    /**
     * The rules as a list: what each styles by and the attribute it drives.
     * What a viewer sees of a style they can't change.
     */
    function getDynamicStyleListing(rules) {
        const listed = rules.filter((rule) => rule?.enabled !== false)
        if (listed.length === 0) return ''
        // prettier-ignore
        return [
            '<div class="sublayerHeading dynamicStyleRow dynamicStyleHeading">',
                '<div class="dynamicStyleHeadingTitle">',
                    '<div>Dynamic Style</div>',
                '</div>',
            '</div>',
            listed.map((rule) =>
                [
                '<div class="sublayer dynamicStyleRow dynamicStyleRuleListed">',
                    `<div title="${F_.escapeHtml(rulePropertyLabel(rule))}">${F_.escapeHtml(rulePropertyLabel(rule))}</div>`,
                    `<div>${F_.escapeHtml(ATTRIBUTE_LABELS[rule.attribute || DEFAULT_ATTRIBUTE] || rule.attribute)}</div>`,
                '</div>',
                ].join('\n')
            ).join('\n'),
        ].join('\n')
    }

    /**
     * One rule's controls, under a heading naming what it styles by and a
     * switch for whether it styles at all. An admin writes the rules; a viewer
     * chooses which of them to look through and adjusts those.
     */
    function getDynamicStyleRuleSettings(layerName, rule, index) {
        const name = F_.escapeHtml(layerName)
        const isStats = propertyTypeOf(rule) === 'stats'
        const on = rule?.enabled !== false
        const byValue = isCategoricalNow(layerName, rule)

        // prettier-ignore
        return [
            '<div class="sublayer dynamicStyleRow dynamicStyleRuleHeading">',
                `<div title="Styles ${F_.escapeHtml(ATTRIBUTE_LABELS[rule.attribute || DEFAULT_ATTRIBUTE] || 'the fill')} by ${F_.escapeHtml(rulePropertyLabel(rule))}.">${F_.escapeHtml(rulePropertyLabel(rule))}</div>`,
                '<div class="checkboxcont">',
                    `<div class="checkbox dynamicStyleRuleEnabled ${on ? 'on' : 'off'}" layername="${name}" ruleindex="${index}" title="Whether this rule styles the layer."></div>`,
                '</div>',
            '</div>',
            !on ? '' : [
            !isStats ? '' : [
            '<div class="sublayer dynamicStyleRow dynamicStyleRuleRow">',
                '<div class="dynamicStyleLabelInfo">',
                    'Stat',
                    '<i class="mdi mdi-information-outline mdi-18px dynamicStyleStatInfo"></i>',
                '</div>',
                '<div style="display: flex;">',
                    `<select class="dropdown dynamicStyleStat" layername="${name}" ruleindex="${index}">`,
                        GROUP_STATS.map((s) =>
                            `<option value="${s}"${s === ruleStatOf(rule) ? ' selected' : ''}>${STAT_LABELS[s]}</option>`
                        ).join('\n'),
                    '</select>',
                '</div>',
            '</div>'].join('\n'),
            '<div class="sublayer dynamicStyleRow dynamicStyleRuleRow">',
                '<div title="The style attribute the property drives. Colours take a ramp; the others take a range of numbers.">Styles</div>',

                '<div style="display: flex;">',
                    `<select class="dropdown dynamicStyleAttribute" layername="${name}" ruleindex="${index}">`,
                        // Only what this rule can still produce: a value table
                        // of colours has no weight to give.
                        styleableAttributes(rule).map((a) =>
                            `<option value="${a}"${a === (rule.attribute || DEFAULT_ATTRIBUTE) ? ' selected' : ''}>${ATTRIBUTE_LABELS[a] || a}</option>`
                        ).join('\n'),
                    '</select>',
                '</div>',
            '</div>',
            // A numeric attribute spans two numbers rather than a ramp, so
            // those are what there is to aim.
            byValue || COLOR_ATTRIBUTES.includes(rule.attribute || DEFAULT_ATTRIBUTE) ? '' : [
            '<div class="sublayer dynamicStyleRow dynamicStyleRuleRow dynamicStyleRangeRow">',
                `<div title="What the property's lowest and highest values come out as. A lower 'to' than 'from' reverses the scale.">${ATTRIBUTE_LABELS[rule.attribute] || 'Style'}</div>`,
                '<div class="dynamicStyleRangeInputs">',
                    `<input class="dynamicStyleRange" layername="${name}" ruleindex="${index}" bound="low" type="number" step="any" value="${F_.escapeHtml(rangeOf(rule)[0])}" title="What the lowest value looks like.">`,
                    '<div>to</div>',
                    `<input class="dynamicStyleRange" layername="${name}" ruleindex="${index}" bound="high" type="number" step="any" value="${F_.escapeHtml(rangeOf(rule)[1])}" title="What the highest value looks like.">`,
                '</div>',
            '</div>'].join('\n'),
            // The ramp is picked from its colours rather than its name, and
            // its bins are draggable, so this part is React - mounted into
            // here by mountDynamicStyleRamps once the markup is in the page.
            byValue || !COLOR_ATTRIBUTES.includes(rule.attribute || DEFAULT_ATTRIBUTE) ? '' :
            `<div class="dynamicStyleRow dynamicStyleRuleRow dynamicStyleRampMount" layername="${name}" ruleindex="${index}"></div>`,
            ].join('\n'),
        ].join('\n')
    }

    /**
     * Whether a rule maps values one by one rather than over a scale - written
     * as categorical, or aimed at a text property and mapped from its values.
     */
    function isCategoricalNow(layerName, rule) {
        if (rule?.type === 'categorical') return true
        const layerObj = L_.layers.data[L_.asLayerUUID(layerName)]
        const path = rulePropertyPath(rule)
        return getLayerDynamicStyleRules(layerObj).some(
            (compiled) => compiled.property === path && compiled.categorical
        )
    }

    /** The two numbers a numeric rule spans, falling back to the attribute's. */
    function rangeOf(rule) {
        const range = Array.isArray(rule?.range) ? rule.range : []
        const fallback = DEFAULT_RANGES[
            rule?.attribute || DEFAULT_ATTRIBUTE
        ] || [0, 1]
        return [
            Number.isFinite(parseFloat(range[0])) ? range[0] : fallback[0],
            Number.isFinite(parseFloat(range[1])) ? range[1] : fallback[1],
        ]
    }

    /**
     * What the layer knows about the numbers behind its styling: a geodataset's
     * statistics over every feature it has, or a measure of the features in
     * hand for anything else. Shown for the properties the layer styles by,
     * which are the ones a viewer is being asked to reason about.
     */
    function getStatsSettings(layerName) {
        const layerObj = L_.layers.data[L_.asLayerUUID(layerName)]
        if (getDynamicStyle(layerObj) == null) return ''
        // An admin may decide the numbers are more than a viewer needs.
        if (layerObj?.variables?.dynamicStyle?.showStats === false) return ''

        const rows = []
        const seen = new Set()
        getViewedRules(layerObj).forEach((rule) => {
            // Each rule is measured over what it actually colours by, so a
            // Stats rule reports the group summaries rather than the field.
            const path = rulePropertyPath(rule)
            if (path === '' || seen.has(path)) return
            seen.add(path)
            const stats = propertyStats(layerObj, path)
            if (stats == null) return
            // What the numbers were measured over, in the Domain's own words.
            const over = {
                dataset: 'Whole dataset',
                view: 'Current view',
                loaded: 'Loaded',
            }[stats.scope]
            // prettier-ignore
            rows.push([
                '<div class="sublayer statsRow statsProperty">',
                    `<div>${F_.escapeHtml(rulePropertyLabel(rule))}</div>`,
                    `<div>${over}</div>`,
                '</div>',
                statRow('Min', stats.min),
                statRow('Max', stats.max),
                statRow('Average', stats.avg),
                statRow('Std Dev', stats.stddev),
                statRow('Count', stats.count, 0),
                statRow('Nulls', stats.nullCount, 0),
            ].join('\n'))
        })
        if (rows.length === 0) return ''

        return [
            '<div class="sublayerHeading statsRow">Stats</div>',
            rows.join('\n'),
        ].join('\n')
    }

    function statRow(label, value, decimals) {
        if (value == null || !Number.isFinite(value)) return ''
        const shown =
            decimals === 0
                ? String(Math.round(value))
                : String(parseFloat(value.toPrecision(6)))
        return [
            '<div class="sublayer statsRow statsValueRow">',
            `<div>${label}</div>`,
            `<div class="statsValue">${shown}</div>`,
            '</div>',
        ].join('\n')
    }

    /**
     * The min/max a rule's scale resolved to, so its bin boundaries can be
     * labelled with data values rather than fractions.
     */
    function compiledDomainOf(layerObj, rule) {
        const path = rulePropertyPath(rule)
        const attribute = attributeOf(rule)
        return (
            getLayerDynamicStyleRules(layerObj).find(
                (c) => c.property === path && c.attribute === attribute
            )?.domain || null
        )
    }

    /**
     * Draw the ramp picker and bin editor into the mount point the settings
     * markup left for them, replacing any previous one.
     */
    function mountDynamicStyleRamps(layerName) {
        const uuid = L_.asLayerUUID(layerName)
        const layerObj = L_.layers.data[uuid]
        const rules = getViewedRules(layerObj)
        const mounts = $(
            `#LayersTool${F_.getSafeName(
                layerName
            )} > .settingsmainvector .dynamicStyleRampMount`
        )

        // The settings markup is regenerated whenever the layer is toggled, and
        // a rule that stops wanting a ramp leaves no mount at all, so a cached
        // root can be pointing at a node no longer in the page.
        const kept = {}
        mounts.each(function () {
            const index = parseInt($(this).attr('ruleindex'), 10)
            const rule = rules[index]
            if (rule == null) return
            kept[index] = true
            const byIndex = LayersTool._dynamicStyleRoots[uuid] || {}
            LayersTool._dynamicStyleRoots[uuid] = byIndex
            const cached = byIndex[index]
            let root = cached?.root
            if (cached != null && cached.mount !== this) {
                cached.root.unmount()
                root = null
            }
            if (root == null) root = createRoot(this)
            byIndex[index] = { root: root, mount: this }
            root.render(
                <DynamicStyleRamp
                    ramp={rule.ramp || 'viridis'}
                    bins={rule.discrete ? rule.bins || 5 : 0}
                    stops={rule.stops}
                    domain={compiledDomainOf(layerObj, rule)}
                    onChange={(patch) => {
                        overrideDynamicStyleRuleOf(uuid, index, patch)
                        mountDynamicStyleRamps(layerName)
                    }}
                />
            )
        })
        unmountDynamicStyleRamps(uuid, kept)
    }

    /**
     * Give the dynamic style and stats markup its tooltips. Fresh markup means
     * fresh elements, so any tippy on the old ones went with them.
     */
    function mountDynamicStyleTips(layerName) {
        const settings = `#LayersTool${F_.getSafeName(
            layerName
        )} > .settingsmainvector`
        tippy(`${settings} .dynamicStyleStatInfo`, {
            content: STAT_HELP,
            placement: 'left',
            theme: 'blue',
            maxWidth: 260,
        })
        tippy(`${settings} .dynamicStyleNote`, {
            placement: 'left',
            theme: 'blue',
            maxWidth: 260,
        })
    }

    /** Drop the roots of this layer's ramps that are no longer in the page. */
    function unmountDynamicStyleRamps(uuid, kept) {
        const byIndex = LayersTool._dynamicStyleRoots[uuid]
        if (byIndex == null) return
        Object.keys(byIndex).forEach((index) => {
            if (kept != null && kept[index]) return
            byIndex[index].root.unmount()
            delete byIndex[index]
        })
        if (Object.keys(byIndex).length === 0)
            delete LayersTool._dynamicStyleRoots[uuid]
    }

    /**
     * Style a layer the way it was configured again. Null rather than the
     * configured values: an override that isn't there is the only thing that
     * can't drift from the config.
     */
    function resetDynamicStyle(layerName) {
        if (layerName == null) return
        overrideDynamicStyle(layerName, null)
        refreshDynamicStyleSettings(layerName)
    }

    /**
     * Rebuild a layer's dynamic style controls in place, against the features
     * it holds now.
     */
    function refreshDynamicStyleSettings(layerName) {
        const uuid = L_.asLayerUUID(layerName)
        const settings = $(
            `#LayersTool${F_.getSafeName(layerName)} > .settingsmainvector`
        )
        const opacity = settings.find('.transparencyslider').parent()
        if (opacity.length === 0) return
        unmountDynamicStyleRamps(uuid, null)
        settings.find('.statsRow').remove()
        settings.find('.dynamicStyleRow').remove()
        opacity.after(
            [
                getDynamicStyleSettings(layerName),
                getStatsSettings(layerName),
            ].join('\n')
        )
        setSublayerEvents()
        mountDynamicStyleRamps(layerName)
        mountDynamicStyleTips(layerName)
    }

    /**
     * Redraw only the statistics a layer reports — a restyle changes what they
     * are measured over, not the controls above them, which may be being typed
     * into.
     */
    function refreshStatsSettings(layerName) {
        const settings = $(
            `#LayersTool${F_.getSafeName(layerName)} > .settingsmainvector`
        )
        const rows = settings.find('.statsRow')
        const markup = getStatsSettings(layerName)
        if (rows.length === 0) {
            // The section has no place to go until the block is rebuilt, and
            // rebuilding it for nothing would disturb the controls above.
            if (markup !== '' && settings.find('.dynamicStyleRow').length > 0)
                refreshDynamicStyleSettings(layerName)
            return
        }
        rows.slice(1).remove()
        rows.first().replaceWith(markup)
        if (markup !== '') mountDynamicStyleTips(layerName)
    }

    // A stac layer searches for the scenes under the map centre as the map is
    // panned; these let a user pause that and search by hand instead.
    function getStacSearchSettings(layerData, escapedLayerName) {
        const panning =
            layerData._stacPanSearch != null
                ? layerData._stacPanSearch !== false
                : layerData.variables?.stacSearchOnPan !== false

        const clicking =
            (layerData._stacSearchMode ?? layerData.variables?.stacSearchMode) === 'click'
        const keeping =
            layerData._stacKeepFootprints != null
                ? layerData._stacKeepFootprints === true
                : layerData.variables?.stacKeepFootprints === true
        const hidden =
            layerData._stacHideFootprints != null
                ? layerData._stacHideFootprints === true
                : layerData.variables?.stacHideFootprints === true

        // prettier-ignore
        const panOnly = clicking ? ' style="display:none"' : ''
        return [
            '<li>',
                '<div>',
                    '<div title="When on, a click on the map searches the point you clicked and moving the map does not search. A click on a footprint opens that scene instead.">Search by click</div>',
                    '<div class="checkbox small stacclicksearch ' + (clicking ? 'on' : 'off') + '" layername="' + escapedLayerName + '"></div>',
                '</div>',
            '</li>',
            '<li class="stacpanonly"' + panOnly + '>',
                '<div>',
                    '<div title="When off, the footprints on the map stay put as you pan. Use Search here to search the centre of the map.">Search while panning</div>',
                    '<div class="checkbox small stacpansearch ' + (panning ? 'on' : 'off') + '" layername="' + escapedLayerName + '"></div>',
                '</div>',
            '</li>',
            '<li>',
                '<div>',
                    '<div title="When on, each search adds its scenes to the footprints already on the map instead of replacing them (up to 500).">Keep footprints</div>',
                    '<div class="checkbox small stackeepfootprints ' + (keeping ? 'on' : 'off') + '" layername="' + escapedLayerName + '"></div>',
                '</div>',
            '</li>',
            '<li>',
                '<div>',
                    '<div>Clear footprints</div>',
                    '<div class="stacIcon stacclearfootprints" layername="' + escapedLayerName + '" title="Remove all the footprints from the map. The next search fills it again."><i class="mdi mdi-eraser mdi-18px"></i></div>',
                '</div>',
            '</li>',
            '<li>',
                '<div>',
                    '<div title="Draw the scene footprints. Hidden footprints cannot be hovered or clicked.">Show footprints</div>',
                    '<div class="checkbox small stachidefootprints ' + (hidden ? 'off' : 'on') + '" layername="' + escapedLayerName + '"></div>',
                '</div>',
            '</li>',
            '<li class="stacpanonly"' + panOnly + '>',
                '<div>',
                    '<div>Search here</div>',
                    '<div class="stacIcon stacsearchhere" layername="' + escapedLayerName + '" title="Search for the scenes under the centre of the map now"><i class="mdi mdi-magnify mdi-18px"></i></div>',
                '</div>',
            '</li>',
        ].join('\n')
    }

    function getVectorLayerSettings(layerName) {
        let currentOpacity = L_.getLayerOpacity(layerName)
        if (currentOpacity == null)
            currentOpacity = L_.layers.opacity[layerName]

        // prettier-ignore
        return [
                '<ul>',
                    '<li>',
                        '<div>',
                            '<div>Opacity</div>',
                                '<input class="transparencyslider slider2" layername="' + layerName + '" type="range" min="0" max="1" step="0.01" value="' + currentOpacity + '" default="' + L_.layers.opacity[layerName] + '">',
                            '</div>',
                            getDynamicStyleSettings(layerName),
                            getStatsSettings(layerName),
                            L_.layers.attachments[layerName] ? `<div class="sublayerHeading">Composite Layers</div>` : null,
                            L_.layers.attachments[layerName] ? Object.keys(L_.layers.attachments[layerName]).map(function(s) {
                                return L_.layers.attachments[layerName][s] === false ? '' : [
                                    '<div class="sublayer">',
                                        `<div title="${L_.layers.attachments[layerName][s].title || LayerAttachmentRegistry.describe(LayerAttachmentRegistry.idForSublayerKey(s)).description}">${F_.prettifyName(s)}</div>`,
                                        '<div style="display: flex;">',
                                            L_.layers.attachments[layerName][s].layer?.dropdown ? [
                                                `<select class="dropdown sublayerDropdown" layername="${layerName}" sublayername="${s}">`,
                                                    L_.layers.attachments[layerName][s].layer?.dropdown.map((d) =>
                                                        `<option value="${d}"${(d === L_.layers.attachments[layerName][s].layer?.dropdownValue  ? ' selected' : '')}>${d}</option>`
                                                    ).join('\n'),
                                                '</select>'
                                            ].join('\n') : null,
                                            L_.layers.attachments[layerName][s].opacity != null ? `<input class="sublayeropacityslider slider2" layername="${layerName}" sublayername="${s}" type="range" min="0" max="1" step="0.01" value="${L_.layers.attachments[layerName][s].opacity}" style="width: 76px;"></input>` : null,
                                            '<div class="checkboxcont">',
                                                `<div class="checkbox small ${(L_.layers.attachments[layerName][s].on ? 'on' : 'off')}" layername="${layerName}" sublayername="${s}" style="margin: 7px 0px 7px 10px;"></div>`,
                                            '</div>',
                                        '</div>',
                                    '</div>'
                                ].join('\n')
                            }).join('\n') : null,
                        '</div>',
                    '</li>',
                '</ul>',
            ].join('\n')
    }

    function updateImageRange(layerName, vMin, vMax) {
        const layer = L_.layers.layer[layerName]
        const layerData = L_.layers.data[layerName]
        if (vMin == null || vMax == null) return

        const imageInfo = F_.getIn(L_.layers.data[layerName], 'variables.image')

        layer.currentCogMin = vMin
        layer.currentCogMax = vMax

        $('.imagerange.stylevalue').text(vMin + ' ➝ ' + vMax)
        $('.imagerange.stylevalue').attr('v', vMin + ',' + vMax)
        var range = vMax - vMin

        var { colormap, reverse } = LayersTool.findJSColormap(
            layerData,
            layerData.cogColormap
        )

        const hideNoDataValue = F_.getIn(
            L_.layers.data[layerName],
            'variables.hideNoDataValue'
        )

        let pixelValuesToColorFn = (values) => {
            let georaster = layer.options.georaster
            var pixelValue = values[0] // single band

            // don't return a color
            if (
                georaster.noDataValue != null &&
                georaster.noDataValue === pixelValue
            ) {
                if (hideNoDataValue) {
                    return null
                }

                // Handle the case where we do not want to hide noDataValue
                return [0, 0, 0]
            }

            // scale from 0 - 1
            var scaledPixelValue = (pixelValue - vMin) / range
            if (!(scaledPixelValue >= 0 && scaledPixelValue <= 1)) {
                if (imageInfo && imageInfo.fillMinMax) {
                    if (scaledPixelValue <= 0) {
                        scaledPixelValue = 0
                    } else if (scaledPixelValue >= 1.0) {
                        scaledPixelValue = 1
                    }
                } else {
                    return null
                }
            }

            return evaluate_cmap(
                scaledPixelValue,
                colormap || IMAGE_DEFAULT_COLOR_RAMP,
                reverse
            )
        }

        // Clear the cache so when zooming in/out, the old pixel colors are not cached
        layer.clearCache()
        layer.updateColors(pixelValuesToColorFn)
    }

    function updateVelocityRange(layerName, vMin, vMax) {
        const layer = L_.layers.layer[layerName]
        const layerData = L_.layers.data[layerName]
        if (vMin == null || vMax == null) return

        layer.options.minVelocity = vMin
        layer.options.maxVelocity = vMax
        // Need to remove and re-add layer to refresh colors
        Map_.map.removeLayer(layer)
        layer.addTo(Map_.map)
    }

    function setSublayerEvents() {
        //Applies slider values to map layers
        $('.transparencyslider').off('input')
        $('.transparencyslider').on('input', function () {
            const texttransp = $(this).val()
            L_.setLayerOpacity($(this).attr('layername'), texttransp)
            $(this)
                .parent()
                .find('span')
                .text(parseInt(texttransp * 100) + '%')
        })

        $('.stacpansearch').off('click')
        $('.stacpansearch').on('click', function () {
            const layerData = L_.layers.data[L_.asLayerUUID($(this).attr('layername'))]
            if (layerData == null) return
            const on = !$(this).hasClass('on')
            layerData._stacPanSearch = on
            $(this).toggleClass('on', on).toggleClass('off', !on)
            // Catch up: the map may have moved while it was paused.
            if (on) Map_.refreshLayer(layerData)
        })

        $('.stacclicksearch').off('click')
        $('.stacclicksearch').on('click', function () {
            const layerData = L_.layers.data[L_.asLayerUUID($(this).attr('layername'))]
            if (layerData == null) return
            const on = !$(this).hasClass('on')
            layerData._stacSearchMode = on ? 'click' : 'pan'
            $(this).toggleClass('on', on).toggleClass('off', !on)
            // "Search while panning" and "Search here" only mean something in pan mode.
            $(this).closest('ul').find('.stacpanonly').toggle(!on)
            // Back to panning: search the centre of the map now, so it is not left stale.
            if (!on) {
                layerData._stacSearchOnce = true
                Map_.refreshLayer(layerData)
            }
        })

        $('.stackeepfootprints').off('click')
        $('.stackeepfootprints').on('click', function () {
            const layerData = L_.layers.data[L_.asLayerUUID($(this).attr('layername'))]
            if (layerData == null) return
            const on = !$(this).hasClass('on')
            layerData._stacKeepFootprints = on
            $(this).toggleClass('on', on).toggleClass('off', !on)
            // Turning it off drops what was kept right away, rather than at the next pan.
            if (!on) {
                layerData._stacSearchOnce = true
                Map_.refreshLayer(layerData)
            }
        })

        $('.stacclearfootprints').off('click')
        $('.stacclearfootprints').on('click', function () {
            const layerData = L_.layers.data[L_.asLayerUUID($(this).attr('layername'))]
            if (layerData == null) return
            // Empty the map and forget what was kept. Nothing is searched here: the
            // next pan (or, in click mode, the next click) fills it again.
            layerData._stacClearKept = true
            layerData._stacSearchOnce = false
            layerData._stacClickPoint = null
            L_.clearVectorLayer(layerData.name)
        })

        $('.stachidefootprints').off('click')
        $('.stachidefootprints').on('click', function () {
            const layerName = L_.asLayerUUID($(this).attr('layername'))
            const layerData = L_.layers.data[layerName]
            if (layerData == null) return
            const show = !$(this).hasClass('on')
            layerData._stacHideFootprints = !show
            $(this).toggleClass('on', show).toggleClass('off', !show)
            // The stac layer type restyles its footprints whenever opacity is applied.
            L_.setLayerOpacity(layerName, L_.layers.opacity[layerName])
        })

        $('.stacsearchhere').off('click')
        $('.stacsearchhere').on('click', function () {
            const layerData = L_.layers.data[L_.asLayerUUID($(this).attr('layername'))]
            if (layerData == null) return
            layerData._stacSearchOnce = true
            Map_.refreshLayer(layerData)
        })

        $('#layersToolList > li > .settings .sublayer .dropdown').off('change')
        $('#layersToolList > li > .settings .sublayer .dropdown').on(
            'change',
            function () {
                const layerName = $(this).attr('layername')
                const sublayerName = $(this).attr('sublayername')
                $(this).val()

                if (
                    L_.layers.attachments[layerName] &&
                    L_.layers.attachments[layerName][sublayerName]
                ) {
                    const l = L_.layers.attachments[layerName][sublayerName]
                    l.layer.dropdownFunc(
                        layerName,
                        sublayerName,
                        Map_,
                        $(this).val()
                    )
                }
            }
        )

        // The dynamic style's runtime controls. Each one only changes how the
        // layer is looked at for this session, so it restyles what's drawn
        // rather than writing anything or re-fetching the data.
        // The legend follows the restyle itself, so it isn't refreshed here.
        const restyleFrom = (el, override) => {
            overrideDynamicStyle($(el).attr('layername'), override)
        }

        $('.dynamicStyleDomain').off('change')
        $('.dynamicStyleDomain').on('change', function () {
            restyleFrom(this, { domain: $(this).val() })
            // The stats describe the same features the domain does, so they are
            // measured over a different set now.
            refreshStatsSettings($(this).attr('layername'))
        })

        $('.dynamicStyleReset').off('click')
        $('.dynamicStyleReset').on('click', function () {
            resetDynamicStyle($(this).attr('layername'))
        })

        const ruleIndexOf = (el) => parseInt($(el).attr('ruleindex'), 10)

        $('.dynamicStyleRuleEnabled').off('click')
        $('.dynamicStyleRuleEnabled').on('click', function () {
            const layerName = $(this).attr('layername')
            const layerObj = L_.layers.data[L_.asLayerUUID(layerName)]
            const asked = getStatsFields(layerObj)
            overrideDynamicStyleRuleOf(layerName, ruleIndexOf(this), {
                enabled: $(this).hasClass('off'),
            })
            // A rule switched on may style by a group statistic the layer
            // never asked the server for.
            if (getStatsFields(layerObj).some((f) => !asked.includes(f)))
                refreshLayer(layerObj)
            refreshDynamicStyleSettings(layerName)
        })

        $('.dynamicStyleStat').off('change')
        $('.dynamicStyleStat').on('change', function () {
            overrideDynamicStyleRuleOf(
                $(this).attr('layername'),
                ruleIndexOf(this),
                {
                    stat: $(this).val(),
                }
            )
        })

        $('.dynamicStyleAttribute').off('change')
        $('.dynamicStyleAttribute').on('change', function () {
            const layerName = $(this).attr('layername')
            const attribute = $(this).val()
            const index = ruleIndexOf(this)
            // A numeric attribute maps through a range, and a range belongs to
            // the attribute it was aimed at - keeping weight's span would have
            // it sizing radii - so switching starts from the new one's.
            const patch = { attribute: attribute }
            if (!COLOR_ATTRIBUTES.includes(attribute))
                patch.range = DEFAULT_RANGES[attribute]
            overrideDynamicStyleRuleOf(layerName, index, patch)
            // The ramp only belongs to a colour, so the controls themselves
            // change shape.
            refreshDynamicStyleSettings(layerName)
        })

        $('.dynamicStyleRange').off('change')
        $('.dynamicStyleRange').on('change', function () {
            const layerName = $(this).attr('layername')
            const index = ruleIndexOf(this)
            const value = parseFloat($(this).val())
            if (!Number.isFinite(value)) {
                // An empty or unreadable box means the rule keeps what it had.
                refreshDynamicStyleSettings(layerName)
                return
            }
            const rules = getViewedRules(
                L_.layers.data[L_.asLayerUUID(layerName)]
            )
            const range = rangeOf(rules[index]).map((v) => parseFloat(v))
            range[$(this).attr('bound') === 'low' ? 0 : 1] = value
            overrideDynamicStyleRuleOf(layerName, index, { range: range })
        })

        $(
            '#layersToolList > li > .settings .sublayer .sublayeropacityslider'
        ).off('input')
        $(
            '#layersToolList > li > .settings .sublayer .sublayeropacityslider'
        ).on('input', function () {
            const opacity = parseFloat($(this).val())
            const layerName = $(this).attr('layername')
            const sublayerName = $(this).attr('sublayername')
            L_.setSublayerOpacity(layerName, sublayerName, opacity)
        })
        //Makes sublayers clickable on and off
        // Only a sublayer's own box: a dynamic style rule's switch is a
        // checkbox in a .sublayer row too, and has its own handler.
        $(
            '#layersToolList > li > .settings .sublayer .checkbox[sublayername]'
        ).off('click')
        $(
            '#layersToolList > li > .settings .sublayer .checkbox[sublayername]'
        ).on('click', async function () {
            const layerName = $(this).attr('layername')
            const sublayerName = $(this).attr('sublayername')

            await L_.toggleSublayer(layerName, sublayerName)

            if (
                L_.layers.attachments[layerName] &&
                L_.layers.attachments[layerName][sublayerName]
            ) {
                if (L_.layers.attachments[layerName][sublayerName].on)
                    $(this).addClass('on')
                else $(this).removeClass('on')
            }
        })
    }

    // Listen for layer refresh status changes
    const handleRefreshStatusChange = (event) => {
        const { layerName, failed } = event.detail
        const safeName = F_.getSafeName(layerName)
        const layerElement = $(`#LayersTool${safeName}`)
        const warningIcon = layerElement.find('.refreshWarning')

        if (failed) {
            warningIcon.css('display', 'flex')
        } else {
            warningIcon.css('display', 'none')
        }
    }

    document.addEventListener(
        'layerRefreshStatusChanged',
        handleRefreshStatusChange
    )

    // A pan, a time change or late statistics restretch a scale without anyone
    // asking, and the stats readout describes it.
    const handleRestyled = (event) => {
        const restyled = event?.detail?.layer
        if (restyled == null) return
        const uuid = L_.asLayerUUID(restyled)
        // The panel is keyed by the name in the layer tree, which is the
        // display name when layers are addressed by uuid.
        $('#layersToolList li[name]').each(function () {
            const name = $(this).attr('name')
            if (L_.asLayerUUID(name) === uuid) refreshStatsSettings(name)
        })
    }
    document.addEventListener(RESTYLED_EVENT, handleRestyled)

    // Sync checkbox UI when a layer is toggled externally (e.g., by Search)
    L_.subscribeOnLayerToggle('LayersTool', function (layerName, isNowOn) {
        const safeName = F_.getSafeName(layerName)
        const checkbox = $(`#LayersTool${safeName} .title .checkbox`)
        if (checkbox.length === 0) return
        if (isNowOn && !checkbox.hasClass('on')) {
            checkbox.removeClass('off').addClass('on')
        } else if (!isNowOn && checkbox.hasClass('on')) {
            checkbox.removeClass('on').addClass('off')
        }
    })

    //Share everything. Don't take things that aren't yours.
    // Put things back where you found them.
    function separateFromMMGIS() {
        document.removeEventListener(
            'layerRefreshStatusChanged',
            handleRefreshStatusChange
        )
        document.removeEventListener(RESTYLED_EVENT, handleRestyled)
        L_.unsubscribeOnLayerToggle('LayersTool')
    }
}

//Other functions

/**
 * Check if a vector layer has any active filters (value or spatial)
 * @param {string} layerName
 * @returns {boolean}
 */
function layerHasActiveFilter(layerName) {
    const ld = L_.layers.data[layerName]
    if (!ld || ld.type !== 'vector') return false

    // Geodataset-backed filter
    if (ld._filterEncoded) {
        if (ld._filterEncoded.filters) return true
        if (ld._filterEncoded.spatialFilter) return true
    }

    // Local vector filter via Filtering module
    const f = Filtering.filters[layerName]
    if (f) {
        if (f.values && f.values.some((v) => v && !v.isGroup && v.type != null))
            return true
        if (f.spatial && f.spatial.center != null) return true
    }

    return false
}

/**
 * Get a Set of all layer types that exist in the current configuration
 * @returns {Set<string>} Set of layer type strings (e.g., 'vector', 'tile', 'query')
 */
function getAvailableLayerTypes() {
    const types = new Set()

    // Iterate through all layers in the configuration
    if (L_.layers && L_.layers.dataFlat) {
        L_.layers.dataFlat.forEach((layer) => {
            if (layer && layer.type && layer.type !== 'header') {
                types.add(layer.type)
            }
        })
    }

    return types
}

export default LayersTool
