

import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import TimeControl from '@basics/TimeControl_/TimeControl'
import {
    deriveLegend,
    derivesLegend,
    LEGEND_LOADED_EVENT,
} from '@basics/Layers_/legend/LayerLegend'
import { PANEL_RESIZED_EVENT } from '@basics/UserInterface_/components/Panels/panelPlacement'
import Switch from '@design/components/Switch/Switch'
import {
    legendClassKeys,
    namesClass,
    setShownClasses,
    shownClasses,
    shownColorTable,
} from '@basics/Layers_/legend/classFilter'
import { dynamicStyleLegendEntries } from '@basics/Layers_/legend/dynamicStyleLegend'
import { RESTYLED_EVENT } from '@basics/Layers_/render/dynamicStyleRuntime'
import { getDynamicStyle } from '@basics/Layers_/render/layerDynamicStyle'
import { extractUnits, splitValueUnits } from './legendValueUnits'
import {
    resolveCandidateIndex,
    resolveCandidatePosition,
} from './legendHighlight'
import {
    parseNpy,
    distinctValues,
    entriesInView,
    categoriesInView,
    distinctPropertyValues,
    viewBoxes,
    boundsOfPoints,
    viewValuesUrl,
    cogViewEntriesUrls,
    distinctEntryIndexes,
} from './legendInView'
import Help from '@basics/UserInterface_/components/Help/Help'

const helpKey = 'LegendTool'

/** How long the map has to be still before the view's classes are re-read. */
const IN_VIEW_SETTLE_MS = 250

/** Points sampled along each side of a projected map to bound its view. */
const VIEW_SAMPLE_STEPS = 8

//Add the tool markup if you want to do it this way
var markup = [].join('\n')

var LegendTool = {
    height: 0,
    width: 200,
    activeLayerNames: null,
    MMWebGISInterface: null,
    targetId: null,
    made: false,
    displayOnStart: false,

    initialize: function () {
        const vars = L_.getToolVars('legend')

        if (L_.UserInterface_.isMobile === true) {
            const mapRect = document.getElementById('map').getBoundingClientRect()
            this.width = 'full'
            // Mobile bottom-sheet detents (fractions of map height), from small to large
            // Middle detent is the default open height
            this.heightDetents = [0.15, 0.25, 0.55]
            this.height = Math.round(mapRect.height * this.heightDetents[1])
        } else if (vars['width'] != null && !isNaN(parseInt(vars['width']))) {
            this.width = Math.max(100, parseInt(vars['width']))
        }

        this.displayOnStart = vars['displayOnStart']
        this.showHeadersInLegend = vars['showHeadersInLegend']
        // Narrow class legends to the entries on screen. The header's switch
        // starts from this.
        this.filterInView = vars['filterInView'] === true
    },
    make: function (targetId) {
        this.targetId =
            typeof targetId === 'string'
                ? targetId
                : '__LegendTool_missing_targetId'
        this.MMWebGISInterface = new interfaceWithMMWebGIS()
        this.activeLayerNames = []

        L_.subscribeOnLayerToggle('LegendTool', () => {
            this.MMWebGISInterface = new interfaceWithMMWebGIS()
        })

        // A dynamic style also changes without anyone asking - a pan re-measures
        // a current-view domain, and a geodataset's statistics arrive late.
        this._onRestyled = () => refreshLegends()
        document.addEventListener(RESTYLED_EVENT, this._onRestyled)
        // A layer's legend file arrives after the first draw on a slow load.
        document.addEventListener(LEGEND_LOADED_EVENT, this._onRestyled)
        // A horizontal scale fits its labels to the panel's width.
        window.addEventListener(PANEL_RESIZED_EVENT, this._onRestyled)

        // One listener, and it waits for the map to stop: a drag fires nothing
        // until it ends, and a run of small moves reads the view once.
        this._onMapMoved = () => {
            if (LegendTool.filterInView !== true) return
            clearTimeout(LegendTool._inViewTimeout)
            LegendTool._inViewTimeout = setTimeout(
                updateInView,
                IN_VIEW_SETTLE_MS
            )
        }
        Map_.map?.on('moveend', this._onMapMoved)

        // A new time window redraws a time-enabled layer where it sits, with
        // no move to say so. Its reload lands after its time is set, so the
        // view is read again once that has finished.
        TimeControl.subscribe('LegendTool', () => {
            if (LegendTool.filterInView !== true) return
            LegendTool._onMapMoved()
            setTimeout(() => {
                Promise.resolve(TimeControl._reloadPromise)
                    .catch(() => null)
                    .then(() => {
                        if (LegendTool.made === true) LegendTool._onMapMoved()
                    })
            }, 0)
        })
        this._onCogChanged = () => {
            if (this.made) refreshLegends()
        }
        document.addEventListener(
            'layersToolCogChanged',
            this._onCogChanged
        )

        this.made = true

        let _event = new CustomEvent('madeLegendTool', {
            detail: {
                made: true,
            },
        })
        document.dispatchEvent(_event)
    },
    destroy: function () {
        this.MMWebGISInterface.separateFromMMWebGIS()
        this.targetId = null
        L_.unsubscribeOnLayerToggle('LegendTool')
        document.removeEventListener(RESTYLED_EVENT, this._onRestyled)
        document.removeEventListener(LEGEND_LOADED_EVENT, this._onRestyled)
        window.removeEventListener(PANEL_RESIZED_EVENT, this._onRestyled)
        Map_.map?.off('moveend', this._onMapMoved)
        TimeControl.unsubscribe('LegendTool')
        clearTimeout(this._inViewTimeout)
        abortInViewReads()
        unmountInViewSwitch()
        this._editing = null
        document.removeEventListener(
            'layersToolCogChanged',
            this._onCogChanged
        )
        this.made = false
    },
    refreshLegends: refreshLegends,
    overwriteLegends: overwriteLegends,
    highlightEntries: highlightEntries,
    clearHighlightedEntries: clearHighlightedEntries,
}

//
function interfaceWithMMWebGIS() {
    this.separateFromMMWebGIS = function () {
        separateFromMMWebGIS()
    }

    LegendTool._cachedImages = {}
    legendPanel().find('img').each(function () {
        const src = $(this).attr('src')
        if (src) LegendTool._cachedImages[src] = $(this).detach()
    })

    separateFromMMWebGIS()

    LegendTool.tools = drawLegendHeader()

    //Add the markup to tools or do it manually
    //tools.html( markup );

    //Add event functions and whatnot
    //Draw legends
    LegendTool.refreshLegends()
    //Share everything. Don't take things that aren't yours.
    // Put things back where you found them.
    function separateFromMMWebGIS() {
        const tools = $(
            LegendTool.targetId ? `#${LegendTool.targetId}` : '#toolPanel'
        )
        tools.css('background', 'transparent')
        //Clear it
        tools.empty()

        if (L_.UserInterface_.isMobile === true) {
            const mobileTools = $('#tools')
            //Clear it
            mobileTools.empty()
        }
    }
}

function refreshLegends() {
    legendPanel().empty()

    // A layer turned off mid-edit comes back as it was, not still being edited.
    if (
        LegendTool._editing != null &&
        L_.layers.on[LegendTool._editing.uuid] !== true
    )
        LegendTool._editing = null

    function _refreshLegends(node, parent, depth) {
        let shift = LegendTool.showHeadersInLegend === true ? depth : 0
        for (let i in node) {
            let l = node[i].name
            if (L_.layers.on[l] == true) {
                if (L_.layers.data[l].type != 'header') {
                    // No legend yet: a type that derives one from how it is
                    // rendered (a COG's scale) gets asked for it.
                    if (L_.layers.data[l]?._legend === undefined)
                        deriveLegend(L_.layers.data[l])

                    // Check if there's a legend URL that points to an image
                    const legendURL = L_.layers.data[l]?.legend
                    if (legendURL && typeof legendURL === 'string') {
                        let isImageUrl = false

                        // First check for file extensions
                        const fileExtension = legendURL.toLowerCase().split('.').pop().split('?')[0] // Remove query params
                        const imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'tiff', 'tif', 'bmp', 'ico', 'avif']

                        if (imageExtensions.includes(fileExtension)) {
                            isImageUrl = true
                        } else if (['csv'].includes(fileExtension)) {
                            isImageUrl = false
                        } else {
                            // If no file extension and not a csv, check for image MIME types in URL parameters (e.g., WMS GetLegendGraphic)
                            try {
                                const url = new URL(legendURL)
                                const formatParam = url.searchParams.get('FORMAT') || url.searchParams.get('format')

                                if (formatParam) {
                                    const imageMimeTypes = [
                                        'image/png', 'image/jpeg', 'image/jpg', 'image/gif',
                                        'image/svg+xml', 'image/webp', 'image/tiff',
                                        'image/bmp', 'image/ico', 'image/avif'
                                    ]

                                    const decodedFormat = decodeURIComponent(formatParam).toLowerCase()
                                    if (imageMimeTypes.includes(decodedFormat)) {
                                        isImageUrl = true
                                    }
                                }
                            } catch (e) {
                                // URL parsing failed, treat as non-image
                                console.warn('Failed to parse legend URL:', legendURL)
                            }
                        }

                        if (isImageUrl) {
                            // Handle image legend directly
                            drawLegends(
                                LegendTool.tools,
                                legendURL, // Pass the URL string directly
                                l,
                                L_.layers.data[l].display_name,
                                L_.layers.opacity[l],
                                shift
                            )
                            continue; // Skip the CSV processing below
                        }
                    }

                    // A dynamic style is drawn from the same compiled rules
                    // the features are coloured by, so the legend shows the
                    // domain actually in use rather than the configured one.
                    const dynamicEntries = dynamicStyleLegendEntries(L_.layers.data[l])
                    const configured = L_.layers.data[l]?._legend
                    // An image legend can't be concatenated, so it's drawn on
                    // its own above the scale rather than replaced by it.
                    if (typeof configured === 'string' && dynamicEntries.length > 0) {
                        drawLegends(
                            LegendTool.tools,
                            configured,
                            l,
                            L_.layers.data[l].display_name,
                            L_.layers.opacity[l],
                            shift
                        )
                    }
                    const entries = Array.isArray(configured)
                        ? configured.concat(dynamicEntries)
                        : dynamicEntries.length > 0
                        ? dynamicEntries
                        : configured

                    if (entries != undefined) {
                        drawLegends(
                            LegendTool.tools,
                            entries,
                            l,
                            L_.layers.data[l].display_name,
                            L_.layers.opacity[l],
                            shift
                        )
                    }
                } else if (LegendTool.showHeadersInLegend === true) {
                        const haveLegends = L_.layers.data[l].sublayers
                            .map(i => i.name)
                            .filter(i => {
                                return ((L_.layers.data[i]._legend?.length > 0
                                    || getDynamicStyle(L_.layers.data[i]) != null
                                    || (L_.layers.data[i]?._legend === undefined
                                        && derivesLegend(L_.layers.data[i]))) && L_.layers.on[i])
                            })

                        if (haveLegends.length > 0) {
                            drawLegends(
                                LegendTool.tools,
                                L_.layers.data[l]?._legend,
                                l,
                                L_.layers.data[l].display_name,
                                L_.layers.opacity[l],
                                shift
                            )
                        }
                    }
            }

            if (node[i].sublayers)
                _refreshLegends(node[i].sublayers, node[i], depth + 1)
        }
    }

    _refreshLegends(L_.configData.layers, {}, 0)

    if (LegendTool.targetId) {
        const contentContainer = $(`#${LegendTool.targetId} #LegendTool`)
        if (contentContainer.length && contentContainer.children().length === 0) {
            contentContainer.append(
                $('<div>').css({
                    padding: '20px 14px',
                    color: 'var(--color-a4)',
                    fontSize: '13px',
                    fontStyle: 'italic',
                    textAlign: 'center',
                }).text('No active layers with legends')
            )
        }
    }

    reapplyHighlight()
    updateInView()
}

// Where the legends are drawn: the container the header was last drawn with.
// Not looked up by id or through the tool's target - on mobile the tool is
// handed no target and mounts in #tools, and its toolbar button there carries
// the id 'LegendTool' as well.
function legendPanel() {
    const panel = LegendTool._panel
    return panel != null && panel[0]?.isConnected === true ? panel : $()
}

// The legend rows a layer has drawn, keyed by layer.
function entryRowsByLayer(panel) {
    const rowsByLayer = new Map()
    panel.find('.legendEntry').each(function () {
        const row = $(this)
        const uuid = row.attr('data-legend-layer-uuid')
        if (!rowsByLayer.has(uuid)) rowsByLayer.set(uuid, [])
        rowsByLayer.get(uuid).push(row)
    })
    return rowsByLayer
}

function abortInViewReads() {
    const reads = LegendTool._inView || {}
    Object.keys(reads).forEach((uuid) => reads[uuid].controller?.abort())
    // Forgotten too, so turning the filter back on reads the view afresh.
    LegendTool._inView = {}
}

// The view as lon/lat bounds. A map that wraps (the default) is a box, which
// may run past the antimeridian. A projected one is not: its corners can all
// sit at one latitude around a pole, so it is bounded from points across it.
function viewBounds() {
    const map = Map_.map
    if (map.options.crs?.wrapLng != null) {
        const bounds = map.getBounds()
        return {
            west: bounds.getWest(),
            south: bounds.getSouth(),
            east: bounds.getEast(),
            north: bounds.getNorth(),
        }
    }

    const size = map.getSize()
    const points = []
    for (let i = 0; i <= VIEW_SAMPLE_STEPS; i++)
        for (let j = 0; j <= VIEW_SAMPLE_STEPS; j++) {
            try {
                points.push(
                    map.containerPointToLatLng([
                        (size.x * i) / VIEW_SAMPLE_STEPS,
                        (size.y * j) / VIEW_SAMPLE_STEPS,
                    ])
                )
            } catch (e) {
                // Outside what the projection covers.
            }
        }
    return boundsOfPoints(points, poleInView(map, size))
}

// The pole on screen, if the projection draws one as a point (a cylindrical
// projection stretches it along an edge, which bounds longitude as usual).
function poleInView(map, size) {
    for (const [pole, lat] of [
        ['north', 90],
        ['south', -90],
    ]) {
        try {
            const at = map.latLngToContainerPoint([lat, 0])
            const other = map.latLngToContainerPoint([lat, 120])
            if (![at.x, at.y, other.x, other.y].every((n) => isFinite(n)))
                continue
            if (Math.abs(at.x - other.x) > 1 || Math.abs(at.y - other.y) > 1)
                continue
            if (at.x >= 0 && at.x <= size.x && at.y >= 0 && at.y <= size.y)
                return pole
        } catch (e) {
            // Not a latitude this projection can place.
        }
    }
    return null
}

// The requests that say which of a raster layer's rows are under the view,
// or null if it isn't a layer that can be asked. A collection is asked for its
// values; a COG for the entries themselves (see legendInView).
function viewRequests(uuid, rows, boxes, options) {
    const layerObj = L_.layers.data[uuid]
    const span = boxes.reduce((sum, box) => sum + (box.east - box.west), 0)
    // Each box is sampled in proportion to its share of the map.
    const sized = boxes.map((box) =>
        Object.assign({}, options, {
            mapSize: {
                x: (options.mapSize.x * (box.east - box.west)) / span,
                y: options.mapSize.y,
            },
        })
    )

    let urls = boxes
        .map((box, i) => viewValuesUrl(layerObj, box, sized[i]))
        .filter((url) => url != null)
    if (urls.length > 0) return { urls, byEntry: false }

    const entries = rows.map(legendEntryOfRow)
    urls = []
    boxes.forEach((box, i) =>
        urls.push(
            ...cogViewEntriesUrls(
                L_.layers.layer[uuid]?._url,
                layerObj,
                box,
                entries,
                sized[i]
            )
        )
    )
    return urls.length > 0 ? { urls, byEntry: true } : null
}

// Everything the requests found, together, or null if any couldn't be read.
function readView(request, signal) {
    return Promise.all(
        request.urls.map((url) =>
            fetch(url, signal ? { signal } : undefined).then((response) => {
                // 204: the layer has nothing under this view.
                if (response.status === 204) return new Set()
                if (!response.ok) return null
                return response.arrayBuffer().then((buffer) => {
                    const npy = parseNpy(buffer)
                    if (npy == null) return null
                    return request.byEntry
                        ? distinctEntryIndexes(npy)
                        : distinctValues(npy)
                })
            })
        )
    )
        .then((found) => {
            if (found.some((set) => set == null)) return null
            const all = new Set()
            found.forEach((set) => set.forEach((value) => all.add(value)))
            return all
        })
        .catch(() => null)
}

// True if a vector layer's rows can be matched to its features.
function vectorRowsNarrow(uuid, rows) {
    return (
        typeof L_.layers.layer[uuid]?.eachLayer === 'function' &&
        rows.some((row) => row.attr('data-legend-property'))
    )
}

// Read which classes are under the current view, for each class legend that
// is showing. A layer whose view hasn't changed is not asked again, and a read
// the map has since moved on from is cancelled.
function updateInView() {
    if (LegendTool._inView == null) LegendTool._inView = {}
    const reads = LegendTool._inView

    const panel = legendPanel()
    if (panel.length === 0 || !Map_.map) {
        abortInViewReads()
        return
    }

    const boxes = viewBoxes(viewBounds())
    const options = {
        mapSize: Map_.map.getSize(),
        stac: window.mmgisglobal?.options?.stac,
    }
    const requests = new Map()
    let narrows = false
    entryRowsByLayer(panel).forEach((rows, uuid) => {
        const request =
            boxes.length > 0 ? viewRequests(uuid, rows, boxes, options) : null
        if (request != null) requests.set(uuid, request)
        if (request != null || vectorRowsNarrow(uuid, rows)) narrows = true
    })

    // The switch is only offered while there is a class legend it would
    // narrow; a scale has no entries to leave out.
    if (LegendTool._narrows !== narrows) {
        LegendTool._narrows = narrows
        renderInViewSwitch()
    }

    if (LegendTool.filterInView !== true) {
        abortInViewReads()
        applyInView()
        return
    }

    Object.keys(reads).forEach((uuid) => {
        if (requests.has(uuid)) return
        reads[uuid].controller?.abort()
        delete reads[uuid]
    })
    requests.forEach((request, uuid) => {
        const key = request.urls.join(' ')
        if (reads[uuid]?.url === key) return

        reads[uuid]?.controller?.abort()
        const controller =
            typeof AbortController === 'function' ? new AbortController() : null
        // The last view's values stay up until this one's arrive.
        const read = {
            url: key,
            controller,
            values: reads[uuid]?.values,
            indexes: reads[uuid]?.indexes,
        }
        reads[uuid] = read
        readView(request, controller?.signal).then((found) => {
            if (reads[uuid] !== read) return
            // Unreadable: show the whole legend rather than a wrong one.
            read.values = request.byEntry ? null : found
            read.indexes = request.byEntry ? found : null
            applyInView()
        })
    })
    applyInView()
}

// True if a feature's layer is on screen. On a projected map lon/lat bounds
// don't describe the view, so it is tested where it is drawn instead.
function sublayerInView(sublayer, map, bounds, size) {
    if (bounds != null) {
        return typeof sublayer.getBounds === 'function'
            ? bounds.intersects(sublayer.getBounds())
            : typeof sublayer.getLatLng === 'function'
            ? bounds.contains(sublayer.getLatLng())
            : true
    }
    let corners = null
    if (typeof sublayer.getBounds === 'function') {
        const b = sublayer.getBounds()
        corners = [
            b.getSouthWest(),
            b.getSouthEast(),
            b.getNorthWest(),
            b.getNorthEast(),
            b.getCenter(),
        ]
    } else if (typeof sublayer.getLatLng === 'function')
        corners = [sublayer.getLatLng()]
    if (corners == null) return true
    try {
        const at = corners
            .map((latlng) => map.latLngToContainerPoint(latlng))
            .filter((p) => isFinite(p.x) && isFinite(p.y))
        if (at.length === 0) return false
        const xs = at.map((p) => p.x)
        const ys = at.map((p) => p.y)
        return (
            Math.max(...xs) >= 0 &&
            Math.min(...xs) <= size.x &&
            Math.max(...ys) >= 0 &&
            Math.min(...ys) <= size.y
        )
    } catch (e) {
        return true
    }
}

// The values the features of a vector layer in view hold, for each property
// its legend rows stand for, or null if the layer has no features to ask.
function vectorValuesInView(uuid, properties) {
    const leafletLayer = L_.layers.layer[uuid]
    if (
        properties.length === 0 ||
        leafletLayer == null ||
        typeof leafletLayer.eachLayer !== 'function' ||
        !Map_.map
    )
        return null
    const map = Map_.map
    const bounds = map.options.crs?.wrapLng != null ? map.getBounds() : null
    const size = map.getSize()
    const features = []
    leafletLayer.eachLayer((sublayer) => {
        if (sublayer?.feature == null) return
        if (sublayerInView(sublayer, map, bounds, size))
            features.push(sublayer.feature)
    })
    return distinctPropertyValues(features, properties)
}

// A row as the entry it was drawn from.
function legendEntryOfRow(row) {
    return {
        label: row.attr('data-legend-value'),
        propertyValue: row.attr('data-legend-property-value'),
    }
}

// Show a row or leave it out, and remember which, so a highlight that shows a
// left-out row can leave it out again afterwards.
function setRowInView(row, inView) {
    row.css('display', inView ? 'flex' : 'none')
    if (inView) row.removeAttr('data-legend-out-of-view')
    else row.attr('data-legend-out-of-view', 'true')
}

// Show only the rows whose class is under the view, and say how many that is.
function applyInView() {
    const panel = legendPanel()
    if (panel.length === 0) return
    const reads = LegendTool._inView || {}

    entryRowsByLayer(panel).forEach((allRows, uuid) => {
        const container = allRows[0].parent()
        let note = container.children('.legendInViewNote')
        const entryOf = legendEntryOfRow

        // Every class is offered while a layer's are being chosen.
        if (LegendTool._editing?.uuid === uuid) {
            allRows.forEach((row) => setRowInView(row, true))
            note.remove()
            return
        }

        // A raster's values are read from TiTiler; a vector's rows say which
        // feature property they stand for, and the features are asked.
        let rows = allRows
        let inView = null
        const values =
            LegendTool.filterInView === true ? reads[uuid]?.values : null
        const indexes =
            LegendTool.filterInView === true ? reads[uuid]?.indexes : null
        if (values != null) {
            inView = entriesInView(rows.map(entryOf), values)
        } else if (indexes != null) {
            inView = indexes
        } else if (LegendTool.filterInView === true) {
            // Rows with no property (a configured legend) can't be matched to
            // features, so they are left as they are.
            rows = allRows.filter((row) => row.attr('data-legend-property'))
            const properties = [
                ...new Set(rows.map((row) => row.attr('data-legend-property'))),
            ]
            const byProperty = vectorValuesInView(uuid, properties)
            if (byProperty != null) {
                // Each row is asked on its own: two rules on one property
                // both keep their row for a category.
                inView = new Set()
                rows.forEach((row, i) => {
                    const held = categoriesInView(
                        [entryOf(row)],
                        byProperty.get(row.attr('data-legend-property'))
                    )
                    if (held.has(0)) inView.add(i)
                })
            }
        }

        if (inView == null) {
            allRows.forEach((row) => setRowInView(row, true))
            note.remove()
            return
        }

        rows.forEach((row, i) => setRowInView(row, inView.has(i)))

        if (note.length === 0) {
            note = $('<div>')
                .attr('class', 'legendInViewNote')
                .css({
                    'font-size': '12px',
                    'font-style': 'italic',
                    'color': 'var(--color-a4)',
                    'padding': '0px 0px 6px 9px',
                })
                .appendTo(container)
        }
        note.text(
            inView.size === 0
                ? 'None in view'
                : `${inView.size} of ${rows.length} in view`
        )
    })

    // Rows were just put back as the view has them; the hovered one goes
    // back on top of that.
    const matches = LegendTool._lastMatches
    if (Array.isArray(matches) && matches.length > 0) highlightEntries(matches)
}

// The switch that narrows class legends to the view. It sits in the panel's
// header beside the close button; where the tool has no panel of its own
// (mobile), in the tool's own header.
function mountInViewSwitch(ownHeader) {
    const slot =
        L_.UserInterface_.isMobile !== true && LegendTool.targetId
            ? document.getElementById(
                  LegendTool.targetId.replace(
                      'toolContentSeparated_',
                      'toolHeaderActionsSeparated_'
                  )
              )
            : null
    const parent = slot || ownHeader
    if (parent == null) return
    if (LegendTool._inViewHost?.parentNode !== parent) {
        unmountInViewSwitch()
        LegendTool._inViewHost = document.createElement('div')
        LegendTool._inViewHost.id = 'LegendTool_inView'
        parent.appendChild(LegendTool._inViewHost)
        LegendTool._inViewRoot = createRoot(LegendTool._inViewHost)
    }
    renderInViewSwitch()
}

function unmountInViewSwitch() {
    LegendTool._inViewRoot?.unmount()
    LegendTool._inViewHost?.remove()
    LegendTool._inViewRoot = null
    LegendTool._inViewHost = null
}

function renderInViewSwitch() {
    if (LegendTool._inViewRoot == null) return
    const on = LegendTool.filterInView === true
    LegendTool._inViewRoot.render(
        LegendTool._narrows === true ? (
            <label
                title="Show only the classes in the current map view"
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    margin: '0px 8px 0px 0px',
                    fontSize: '12px',
                    lineHeight: '16px',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    color: on ? 'var(--color-f)' : 'var(--color-a4)',
                }}
            >
                In view
                <Switch
                    checked={on}
                    aria-label="Show only the classes in the current map view"
                    onCheckedChange={(checked) => {
                        LegendTool.filterInView = checked
                        renderInViewSwitch()
                        updateInView()
                    }}
                />
            </label>
        ) : null
    )
}

// A redraw builds fresh rows, so a highlight has to be put back.
function reapplyHighlight() {
    const matches = LegendTool._lastMatches
    if (Array.isArray(matches) && matches.length > 0) highlightEntries(matches)
}

// The legends parameter should be an array of objects, where each object must contain
// the following keys: legend, layerUUID, display_name, opacity.
// The value for the legend key should be in the same format as what is stored in the
// layers data under the `_legend` key (i.e. `L_.layers.data[layerName]._legend`).
// layerUUID and display_name should be strings and opacity should be a number between 0 and 1.
function overwriteLegends(legends) {
    if (!Array.isArray(legends)) {
        console.warn('legends parameter must be an array.', legends)
        return
    }

    if (legends.length < 1) {
        console.warn('legends array is empty.', legends)
        return
    }

    var tools = drawLegendHeader()

    for (let l in legends) {
        const { legend, layerUUID, display_name, opacity } = legends[l]
        if (!legend || !layerUUID || !display_name || !opacity) {
            console.warn('Unable to overwrite legends in LegendTool.', legends)
            return
        }
        drawLegends(tools, legend, layerUUID, display_name, opacity)
    }

    reapplyHighlight()
}

// Applied inline because the rows themselves are styled inline.
const HIGHLIGHT_CSS = {
    'background': 'var(--color-a1)',
    'box-shadow': 'inset 3px 0px 0px 0px var(--color-mmgis)',
    'border-radius': '2px',
}
const UNHIGHLIGHT_CSS = {
    'background': '',
    'box-shadow': '',
    'border-radius': '',
}

// The arrow's thickness across the ramp, and how far it reaches back from it.
const MARKER_SIZE = 11
const MARKER_ARROW = 7

// Light the entries a hovered pixel resolved to, as [{ layerUUID, value }].
// An empty array clears the legend.
function highlightEntries(matches) {
    // Kept so a legend redrawn under a resting cursor comes back lit.
    LegendTool._lastMatches = Array.isArray(matches) ? matches : []

    const panel = legendPanel()
    if (panel.length === 0) return

    const wantedByLayer = new Map()
    if (Array.isArray(matches)) {
        matches.forEach((m) => {
            if (m == null || m.layerUUID == null) return
            const candidates = (
                Array.isArray(m.value) ? m.value : [m.value]
            ).filter((v) => v != null && v !== '')
            if (candidates.length === 0) return
            if (!wantedByLayer.has(m.layerUUID)) {
                wantedByLayer.set(m.layerUUID, candidates)
            }
        })
    }

    // Discrete rows: light the resolved one, put the layer's others back.
    const rowsByLayer = new Map()
    panel.find('.legendEntry').each(function () {
        const row = $(this)
        const uuid = row.attr('data-legend-layer-uuid')
        if (!rowsByLayer.has(uuid)) rowsByLayer.set(uuid, [])
        rowsByLayer.get(uuid).push(row)
    })

    rowsByLayer.forEach((rows, uuid) => {
        const entries = rows.map((row) => ({
            label: row.attr('data-legend-value'),
            propertyValue: row.attr('data-legend-property-value'),
        }))
        // Rows require an exact match; nearest would light an unrelated row.
        const index = wantedByLayer.has(uuid)
            ? resolveCandidateIndex(entries, wantedByLayer.get(uuid), false)
            : -1
        rows.forEach((row, i) => {
            row.css(i === index ? HIGHLIGHT_CSS : UNHIGHLIGHT_CSS)
            // A class under the cursor is in view, even if the view's sample
            // stepped over it - but only shown while it is under the cursor.
            if (row.attr('data-legend-out-of-view') === 'true')
                row.css('display', i === index ? 'flex' : 'none')
        })
    })

    // Continuous scales: no row to light, so the band is marked on the ramp.
    panel.find('.legendScale').each(function () {
        const scale = $(this)
        const uuid = scale.attr('data-legend-layer-uuid')
        let values = []
        let propertyValues = []
        try {
            values = JSON.parse(scale.attr('data-legend-values') || '[]')
            propertyValues = JSON.parse(
                scale.attr('data-legend-property-values') || '[]'
            )
        } catch (e) {
            values = []
            propertyValues = []
        }
        const entries = values.map((label, i) => ({
            label: label,
            propertyValue: propertyValues[i],
        }))

        // Interpolated between stops, not snapped to one, so the mark stays
        // level with the Identifier's readout.
        const position = wantedByLayer.has(uuid)
            ? resolveCandidatePosition(entries, wantedByLayer.get(uuid))
            : null
        let marker = scale.children('.legendScaleMarker')
        if (position == null || values.length === 0) {
            marker.remove()
            return
        }

        const horizontal =
            scale.attr('data-legend-orientation') === 'horizontal'
        if (marker.length === 0) {
            marker = $('<div>')
                .attr('class', 'legendScaleMarker')
                .css({
                    'position': 'absolute',
                    // Inverted against whatever it lands on, so it reads over
                    // the panel and over the labels it may cross.
                    'mix-blend-mode': 'difference',
                    'pointer-events': 'none',
                    // The labels are painted after the ramp, so the arrow has
                    // to be lifted over them.
                    'z-index': '20',
                })
                .append($('<div>').attr('class', 'legendScaleMarkerArrow'))
                .appendTo(scale)
        }

        // Points back at the ramp from the labelled side, centred on the value.
        const along = `${Math.min(Math.max(position, 0), 1) * 100}%`
        const half = MARKER_SIZE / 2
        marker.css(
            horizontal
                ? { 'top': '100%', 'bottom': 'auto', 'left': along, 'right': 'auto', 'width': `${MARKER_SIZE}px`, 'height': `${MARKER_ARROW}px`, 'margin-left': `${-half}px`, 'margin-top': '0px' }
                : { 'left': '100%', 'right': 'auto', 'top': along, 'bottom': 'auto', 'height': `${MARKER_SIZE}px`, 'width': `${MARKER_ARROW}px`, 'margin-top': `${-half}px`, 'margin-left': '0px' }
        )
        marker.children('.legendScaleMarkerArrow').css(
            horizontal
                ? { 'position': 'absolute', 'top': '0px', 'left': '0px', 'width': '0px', 'height': '0px', 'border-left': `${half}px solid transparent`, 'border-right': `${half}px solid transparent`, 'border-bottom': `${MARKER_ARROW}px solid #ffffff`, 'border-top': 'none' }
                : { 'position': 'absolute', 'left': '0px', 'top': '0px', 'width': '0px', 'height': '0px', 'border-top': `${half}px solid transparent`, 'border-bottom': `${half}px solid transparent`, 'border-right': `${MARKER_ARROW}px solid #ffffff`, 'border-left': 'none' }
        )
    })
}

function clearHighlightedEntries() {
    highlightEntries([])
}

// Start choosing which of a layer's classes are drawn. Nothing is ticked the
// first time; after that it starts from the last choice.
function startClassEdit(uuid) {
    LegendTool._editing = {
        uuid,
        picked: new Set(shownClasses(L_.layers.data[uuid]) || []),
    }
    refreshLegends()
}

// Stop choosing. With `apply`, the layer's tiles are asked for again with only
// the ticked classes in their color table; all of them, or none, is the whole
// table.
function finishClassEdit(apply, choosable) {
    const editing = LegendTool._editing
    LegendTool._editing = null
    if (apply === true && editing != null) {
        const keys = [...editing.picked]
        showClasses(editing.uuid, keys.length >= choosable ? null : keys)
    }
    refreshLegends()
}

function showClasses(uuid, keys) {
    const layerObj = L_.layers.data[uuid]
    if (layerObj == null) return
    setShownClasses(layerObj, keys)
    L_.layers.layer[uuid]?.refresh?.(null, false, {
        cogColormapJson: shownColorTable(layerObj),
    })
}

// A small text button for a legend's title row.
function legendAction(text, title, strong, onClick) {
    return $('<div>')
        .attr({ role: 'button', tabindex: '0', title })
        .css({
            'cursor': 'pointer',
            'user-select': 'none',
            'color': strong ? 'var(--color-mmgis)' : 'var(--color-a4)',
        })
        .text(text)
        .on('click', onClick)
        .on('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return
            e.preventDefault()
            onClick()
        })
}

function drawLegendHeader() {
    //MMWebGIS should always have a div with id 'tools'
    let divID = '#toolPanel'

    if (L_.UserInterface_.isMobile === true) {
        divID = '#tools'
    } else if (LegendTool.targetId) {
        divID = `#${LegendTool.targetId}`
    }

    const tools = $(divID)
    tools.css('background', 'transparent')
    //Clear it
    tools.empty()
    
    const legendHeader = $('<div>').attr('class', 'mmgisToolHeader')
        .html([
            "<div>",
                "<div>",
                    "<div class='mmgisToolTitle'>Legend</div>",
                    Help.getComponent(helpKey),
                "</div>",
            "</div>",
        ].join(''))
    tools.append(legendHeader)
    Help.finalize(helpKey)

    mountInViewSwitch(legendHeader.children('div').get(0))

    //Add a semantic container
    const legendContainer = $('<div>')
        .attr('id', 'LegendTool')
        .css({
            'color': 'var(--color-a6)',
            'height': 'calc(100% - 40px)',
            'max-height': 'calc(100vh - 189px)',
            'overflow-y': 'auto',
            'overflow-x': 'hidden'
        })
    tools.append(legendContainer)
    LegendTool._panel = legendContainer

    return legendContainer
}

function drawLegends(tools, _legend, layerUUID, display_name, opacity, shift) {
    if (tools == null) return

    const layerConfig  = L_.layers.data[layerUUID]

    const isHeader = layerConfig.type === 'header'

    // Orientation of the legend, 'vertical' (default) or 'horizontal'
    const orientation = layerConfig.variables?.legendOrientation || 'vertical'

    // If option to hide layer name in legend is checked in the configuration
    const hideLegendLayerName = layerConfig.variables?.hideLegendLayerName || false

    var c = $('<div>')
        .attr('class', 'mmgisScrollbar')
        .css({
            'width': '100%',
            'display': 'inline-block',
            'padding-top': '5px',
            'padding-right': '12px',
            'padding-left': shift > 0 ? `${shift * 16}px` : '',
            'border-bottom': isHeader ? '' : '1px solid var(--color-i)'
        })
    tools.append(c)

    const rowDiv = $('<div>').attr('class', 'row')
    const legendTitle = $('<p>')
        .css({
            'font-size': '13px',
            'color': 'var(--color-f)',
            'margin-bottom': isHeader ? '' : '5px',
            'padding-left': '9px',
            'font-weight': isHeader ? 'bold' : ''
        })
        .text(hideLegendLayerName ? '' : display_name)
    rowDiv.append(legendTitle)
    c.append(rowDiv)

    // Render the layer's units as a small chip on the right of the title row.
    // Horizontal legends strip units from the per-tick labels and show them once
    // here, in the title row, so the chip can't overlap the title text.
    const addTitleUnits = (units) => {
        if (!units || rowDiv.find('.legendUnits').length > 0) return
        rowDiv.css({ 'display': 'flex', 'align-items': 'flex-start' })
        legendTitle.css({ 'flex': '1 1 auto', 'min-width': '0', 'margin-right': '8px' })
        rowDiv.append(
            $('<div>')
                .attr('class', 'legendUnits')
                .css({
                    'font-size': '12px',
                    'color': 'var(--color-f)',
                    'white-space': 'nowrap',
                    'background': 'var(--color-k)',
                    'padding': '2px 6px',
                    'border-radius': '2px',
                    'margin-left': 'auto',
                    'flex-shrink': '0'
                })
                .text(units)
        )
    }

    if (isHeader) return

    // A classified raster's named classes can be narrowed to a chosen few:
    // the layer is then drawn from a color table of only those.
    const classKeys = legendClassKeys(_legend, layerConfig.cogColormapJson)
    const choosable = new Set(classKeys.filter((key) => key != null)).size
    // Offered where the classes have names; a row that is only its number is
    // then chosen like the rest, so it never outstays its class on the map.
    const named = classKeys.filter(
        (key, d) => key != null && namesClass(_legend[d])
    ).length
    const canChoose =
        choosable >= 2 &&
        named >= 1 &&
        typeof L_.layers.layer[layerUUID]?.refresh === 'function'
    const editing =
        canChoose && LegendTool._editing?.uuid === layerUUID
            ? LegendTool._editing
            : null
    const shown = canChoose && editing == null ? shownClasses(layerConfig) : null

    if (canChoose) {
        rowDiv.css({ 'display': 'flex', 'align-items': 'flex-start' })
        legendTitle.css({ 'flex': '1 1 auto', 'min-width': '0', 'margin-right': '8px' })
        const actions = $('<div>')
            .attr('class', 'legendClassActions')
            .css({
                'display': 'flex',
                'gap': '10px',
                'margin-left': 'auto',
                'flex-shrink': '0',
                'font-size': '12px',
                'line-height': '19px',
                'white-space': 'nowrap',
            })
        rowDiv.append(actions)
        if (editing != null) {
            // On a line of their own: a narrow panel has no room beside the
            // layer's name for three of them.
            rowDiv.css('flex-wrap', 'wrap')
            actions.css({
                'width': '100%',
                'justify-content': 'flex-end',
                'margin-bottom': '5px',
            })
            actions.append(
                $('<div>')
                    .attr('class', 'legendClassCount')
                    .css({ 'color': 'var(--color-a4)', 'font-style': 'italic' })
                    .text(`${editing.picked.size} chosen`),
                legendAction('Cancel', 'Leave the layer as it was', false, () =>
                    finishClassEdit(false)
                ),
                legendAction('Done', 'Show only the chosen classes on the map', true, () =>
                    finishClassEdit(true, choosable)
                )
            )
        } else {
            if (shown != null)
                actions.append(
                    legendAction('Show all', 'Show every class on the map again', false, () => {
                        showClasses(layerUUID, null)
                        refreshLegends()
                    })
                )
            actions.append(
                legendAction('Edit', 'Choose which classes to show on the map', shown != null, () =>
                    startClassEdit(layerUUID)
                )
            )
        }
    }

    let legendEntries = []
    let lastShape = ''

    // Check if _legend is an image URL (string)
    if (typeof _legend === 'string') {
        // Render image directly
        const imageContainer = $('<div>')
            .attr('class', 'legend-image-container')
            .css({
                'display': 'flex',
                'justify-content': 'center',
                'width': '100%',
                'box-sizing': 'border-box',
                'margin': '4px 0',
                'padding': '4px 8px',
                'overflow': 'hidden'
            })
        c.append(imageContainer)

        const resolvedSrc = _legend.startsWith('http') ? _legend : L_.missionPath + _legend
        const legendImage = LegendTool._cachedImages?.[resolvedSrc]
            ? LegendTool._cachedImages[resolvedSrc].css('opacity', opacity)
            : $('<img>')
                .attr('src', resolvedSrc)
                .attr('alt', `Legend for ${display_name}`)
                .css({
                    // Scale any supplied image down to fit the panel; smaller images stay
                    // at their natural size and center. Lets users drop in any legend image
                    // without pre-sizing it to the panel width.
                    'max-width': '100%',
                    'max-height': '220px',
                    'height': 'auto',
                    'background-color': 'white',
                    'border': '1px solid var(--color-i)',
                    'border-radius': '3px',
                    'opacity': opacity
                })
                .on('error', function() {
                    // Handle image load error, bound to the <img> where 'error' fires.
                    const errorDiv = $('<div>')
                        .css({
                            'color': '#ff6b6b',
                            'padding': '8px',
                            'text-align': 'center',
                            'font-size': '12px'
                        })
                        .text('Failed to load legend.')
                    $(this.parentNode).append(errorDiv)
                    $(this).remove()
                })
        imageContainer.append(legendImage)

        return // Exit early since we've rendered the image
    }

    for (let d in _legend) {
        // Skip legend entries that should be hidden from the legend
        if (_legend[d].hideFromLegend === true) {
            continue
        }
        // A class left out of the map is left out of its legend.
        if (shown != null && classKeys[d] != null && !shown.has(classKeys[d])) {
            continue
        }

        var shape = _legend[d].shapeImage && _legend[d].shapeImage.trim()
            ? _legend[d].shapeImage : _legend[d].shapeIcon && _legend[d].shapeIcon.trim()
            ? _legend[d].shapeIcon : _legend[d].shape
        if (shape == 'continuous' || shape == 'discreet') {
            if (lastShape != shape || _legend[d].scaleTitle) {
                if (legendEntries.length > 0) {
                    pushScale(legendEntries)
                    legendEntries = []
                }
            }
            drawScaleTitle(_legend[d].scaleTitle)
            legendEntries.push({
                color: _legend[d].color,
                shape: shape,
                value: _legend[d].value,
                propertyValue: _legend[d].propertyValue,
            })
            lastShape = shape
        } else {

            // finalize discreet and continuous
            if (legendEntries.length > 0) {
                pushScale(legendEntries)
                legendEntries = []
            }
            drawScaleTitle(_legend[d].scaleTitle)
            var r = $('<div>')
                .attr('class', 'row legendEntry')
                // Keyed so another tool can address this entry.
                .attr('data-legend-layer-uuid', layerUUID)
                .attr('data-legend-value', _legend[d].value == null ? '' : String(_legend[d].value))
                .attr('data-legend-property-value', _legend[d].propertyValue == null ? '' : String(_legend[d].propertyValue))
                .attr('data-legend-property', _legend[d].property == null ? '' : String(_legend[d].property))
                .css({
                    'display': 'flex',
                    'margin': orientation === 'horizontal' ? '0px 8px 8px 0px' : '0px 0px 8px 9px',
                    'flex-direction': orientation === 'horizontal' ? 'row' : 'row'
                })
            c.append(r)

            if (editing != null && classKeys[d] != null) {
                const key = classKeys[d]
                const box = $('<input>')
                    .attr({ 'type': 'checkbox', 'aria-label': `Show ${_legend[d].value}` })
                    .prop('checked', editing.picked.has(key))
                    .css({
                        'margin': '3px 7px 0px 0px',
                        'flex-shrink': '0',
                        'cursor': 'pointer',
                        'accent-color': 'var(--color-mmgis)',
                    })
                r.append(box)
                r.css('cursor', 'pointer').on('click', (e) => {
                    const on =
                        e.target === box[0]
                            ? box.prop('checked')
                            : !editing.picked.has(key)
                    if (on) editing.picked.add(key)
                    else editing.picked.delete(key)
                    box.prop('checked', on)
                    c.find('.legendClassCount').text(`${editing.picked.size} chosen`)
                })
            }

            if (
                shape == 'circle' ||
                shape == 'square' ||
                shape == 'rect'
            ) {
                // A dynamic style may drive a weight, a radius or an opacity,
                // in which case the swatch shows that rather than a colour.
                const swatchOpacity =
                    _legend[d].swatchOpacity != null
                        ? _legend[d].swatchOpacity * opacity
                        : opacity
                const swatchSize =
                    _legend[d].swatchSize != null
                        ? `${_legend[d].swatchSize}px`
                        : '18px'
                switch (shape) {
                    case 'circle':
                        const circleShape = $('<div>')
                            .attr('class', layerUUID + '_legendshape')
                            .css({
                                'width': swatchSize,
                                'height': swatchSize,
                                'margin': `${(18 - parseFloat(swatchSize)) / 2}px 0px`,
                                'background': _legend[d].color,
                                'opacity': swatchOpacity,
                                'border': `1px solid ${_legend[d].strokecolor}`,
                                'border-radius': '50%',
                                'position': 'relative',
                                'cursor': 'crosshair'
                            })
                            .attr('title', _legend[d].value)
                        r.append(circleShape)
                        break
                    case 'square':
                        const squareShape = $('<div>')
                            .attr('class', layerUUID + '_legendshape')
                            .css({
                                'width': '18px',
                                'height': '18px',
                                'background': _legend[d].color,
                                'opacity': swatchOpacity,
                                'border': `1px solid ${_legend[d].strokecolor}`,
                                'position': 'relative',
                                'cursor': 'crosshair'
                            })
                            .attr('title', _legend[d].value)
                        r.append(squareShape)
                        break
                    case 'rect':
                        // A weight rule's swatch is a line of that weight.
                        const rectHeight =
                            _legend[d].swatchHeight != null
                                ? _legend[d].swatchHeight
                                : 8
                        const rectShape = $('<div>')
                            .attr('class', layerUUID + '_legendshape')
                            .css({
                                'width': '18px',
                                'height': `${rectHeight}px`,
                                'margin': `${(18 - rectHeight) / 2}px 0px`,
                                'background': _legend[d].color,
                                'opacity': swatchOpacity,
                                'border': `1px solid ${_legend[d].strokecolor}`,
                                'position': 'relative',
                                'cursor': 'crosshair'
                            })
                            .attr('title', _legend[d].value)
                        r.append(rectShape)
                        break
                    default:
                }
            } else if (String(shape).toLowerCase().match(/\.(jpeg|jpg|gif|png|svg|webp)$/) != null) {
                // Image markers
                const imageMarker = $('<div>')
                    .attr('class', layerUUID + '_legendcustom')
                    .css({
                        'width': '24px',
                        'height': '24px',
                        'background': _legend[d].color,
                        'opacity': opacity,
                        'border': `1px solid ${_legend[d].strokecolor}`,
                        'background-image': `url(${shape.startsWith("http")
                            ? shape : L_.missionPath + shape})`,
                        'background-size': 'contain',
                        'background-repeat': 'no-repeat',
                        'position': 'relative',
                        'cursor': 'crosshair'
                    })
                    .attr('title', _legend[d].value)
                r.append(imageMarker)
            } else { // try using shape from Material Design Icon (mdi) library    
                const iconContainer = $('<div>')
                    .attr('class', layerUUID + '_legendicon')
                    .css({
                        'width': '18px',
                        'height': '18px',
                        'position': 'relative',
                        'cursor': 'crosshair'
                    })
                    .attr('title', _legend[d].value)
                r.append(iconContainer)

                const iconElement = $('<i>')
                    .attr('class', 'mdi mdi-18px mdi-' + shape)
                    .css({
                        'color': _legend[d].color,
                        'opacity': opacity,
                        'border': `1px solid ${_legend[d].strokecolor}`
                    })
                iconContainer.append(iconElement)
            }

            const legendLabel = $('<div>')
                .css({
                    'margin-left': orientation === 'horizontal' ? '8px' : '5px',
                    'height': '100%',
                    'line-height': '19px',
                    'font-size': '14px',
                    'overflow': 'hidden',
                    'white-space': 'nowrap',
                    'max-width': orientation === 'horizontal' ? 'none' : '270px',
                    'text-overflow': 'ellipsis'
                })
                .attr('title', _legend[d].value)
                .text(_legend[d].value)
            r.append(legendLabel)
        }
    }
    if (legendEntries.length > 0) {
        pushScale(legendEntries)
        legendEntries = []
    }

    // The property a dynamic style's scale describes — the layer's title says
    // which layer, this says what its colours mean.
    function drawScaleTitle(scaleTitle) {
        if (!scaleTitle) return
        c.append(
            $('<div>')
                .attr('class', 'row')
                .css({
                    'font-size': '12px',
                    'color': 'var(--color-a4)',
                    'padding-left': '9px',
                    'margin-bottom': '3px',
                    'overflow': 'hidden',
                    'white-space': 'nowrap',
                    'text-overflow': 'ellipsis'
                })
                .attr('title', scaleTitle)
                .text(scaleTitle)
        )
    }

    function pushScale(legendEntries) {
        var r = $('<div>')
            .attr('class', 'row')
            .css({
                'display': 'flex',
                'flex-direction': 'column',
                'margin': orientation === 'horizontal' ? '8px 0px 8px 0px' : '0px 0px 8px 8px',
                'width': '100%', // Ensure full width
                'position': 'relative' // Add relative positioning for absolute positioned children
            })
        c.append(r)

        // Container for gradient and labels
        var legendContainer = $('<div>')
            .css({
                'display': 'flex',
                'flex-direction': orientation === 'horizontal' ? 'column' : 'row',
                'align-items': orientation === 'horizontal' ? 'flex-start' : 'center',
                'gap': orientation === 'horizontal' ? '4px' : '8px',
                'width': orientation === 'horizontal' ? '100%' : 'auto', // Fit the legend panel width
                'max-width': orientation === 'horizontal' ? '100%' : 'none', // Never exceed the panel width
                'box-sizing': 'border-box',
                'padding-left': orientation === 'horizontal' ? '8px' : '0px' // Add left padding to align with vertical legends
            })
        r.append(legendContainer)

        // Calculate gradient width based on container width and number of sections
        const gradientWidth = orientation === 'horizontal' ? '100%' : '19px'

        var gradient = $('<div>')
            .css({
                'width': gradientWidth,
                'height': orientation === 'horizontal' ? '19px' : (19 * legendEntries.length + 'px'),
                'border': '1px solid black',
                'flex-shrink': '0',
                'position': 'relative',
                'cursor': 'crosshair'
            })
        legendContainer.append(gradient)

        // For horizontal legends, ensure data is in ascending order (min to max)
        // Source data is typically in descending order, so we reverse it for horizontal display
        if (orientation === 'horizontal') {
            legendEntries = [...legendEntries].reverse()
        }

        // Values in paint order: entry i covers the band i/n to (i+1)/n.
        gradient
            .addClass('legendScale')
            .attr('data-legend-layer-uuid', layerUUID)
            .attr('data-legend-orientation', orientation)
            .attr(
                'data-legend-values',
                JSON.stringify(
                    legendEntries.map((entry) =>
                        entry.value == null ? '' : String(entry.value)
                    )
                )
            )
            .attr(
                'data-legend-property-values',
                JSON.stringify(
                    legendEntries.map((entry) =>
                        entry.propertyValue == null
                            ? ''
                            : String(entry.propertyValue)
                    )
                )
            )

        // Start with all legend entries, reduce labels if needed for horizontal legends
        let visibleLabels = legendEntries

        // Calculate available width per label in horizontal mode.
        // Measure from #LegendTool (already in the DOM) rather than legendContainer
        // (not yet appended), so the measured width is consistent on first render and
        // on subsequent legend toggles. Falls back to 240 if the panel isn't found.
        const panelNode = legendPanel()[0]
        const measuredWidth = panelNode ? Math.floor($(panelNode).width()) : 0
        const containerWidth = orientation === 'horizontal' ? (measuredWidth > 0 ? measuredWidth : 240) : 'auto'

        // Consistent font size for horizontal labels (no per-legend shrinking)
        const HORIZONTAL_LABEL_FONT_PX = 14

        // Fixed right-side reserve for the last (centered) label, matching the 8px
        // left padding. Constant so every horizontal bar ends up the same width and
        // left-aligned; the container's own 12px right padding gives the last label
        // extra room to overhang without clipping.
        const HORIZONTAL_END_RESERVE = 8

        // For horizontal legends, thin the labels to an evenly-spaced subset. Aim for a
        // consistent target tick count across legends, preferring divisions of the range
        // that land on clean, symmetric values, and only reduce the count when the labels
        // would actually overlap (real text widths measured via canvas).
        if (orientation === 'horizontal' && visibleLabels.length > 2) {
            let measureText
            try {
                const mctx = document.createElement('canvas').getContext('2d')
                mctx.font = `${HORIZONTAL_LABEL_FONT_PX}px Roboto, sans-serif`
                measureText = (s) => mctx.measureText(String(s)).width
            } catch (e) {
                measureText = (s) => String(s).length * 7
            }
            const gap = 12 // minimum space between adjacent labels
            const targetTicks = 5 // preferred number of labels, for consistency across legends
            const n = visibleLabels.length

            // Evenly-spaced indices for a given number of intervals (ticks = intervals + 1)
            const evenIndices = (intervals) => {
                const step = (n - 1) / intervals
                const out = []
                for (let k = 0; k <= intervals; k++) out.push(Math.round(k * step))
                return [...new Set(out)]
            }
            // Do these labels fit without overlapping? Labels are evenly spaced along the
            // bar, so the center-to-center spacing just needs to clear the widest label + gap.
            const fits = (idxs) => {
                const intervals = idxs.length - 1
                if (intervals < 1) return true
                const widest = Math.max(...idxs.map((ix) => measureText(visibleLabels[ix].value)))
                return containerWidth / intervals >= widest + gap
            }

            // First choice: the most ticks (up to the target) whose interval count divides the
            // range evenly — these give clean values (e.g. 0, 100, 200, 300, 400) and a
            // consistent count across same-sized legends.
            let chosen = null
            for (let intervals = Math.min(targetTicks - 1, n - 1); intervals >= 1; intervals--) {
                if ((n - 1) % intervals !== 0) continue
                const idxs = evenIndices(intervals)
                if (fits(idxs)) { chosen = idxs; break }
            }
            // Fallback (range doesn't divide evenly): rounded even spacing that still fits.
            if (!chosen) {
                for (let ticks = Math.min(targetTicks, n); ticks >= 2; ticks--) {
                    const idxs = evenIndices(ticks - 1)
                    if (ticks === 2 || fits(idxs)) { chosen = idxs; break }
                }
            }
            if (chosen) {
                const keep = new Set(chosen)
                visibleLabels = legendEntries.filter((_, index) => keep.has(index))
            }
        }

        // Indent the bar 9px so it lines up with the layer title, and reserve a fixed
        // strip on the right for the last (centered) label. Constant padding keeps
        // every legend's bar the same width and start.
        if (orientation === 'horizontal' && legendEntries[0]?.shape === 'continuous') {
            legendContainer.css({
                'padding-left': '9px',
                'padding-right': `${HORIZONTAL_END_RESERVE}px`,
            })
        }

        const calculateFontSize = () => {
            // Horizontal labels are already thinned to fit, so keep a fixed, consistent
            // size instead of shrinking per-legend (which looked uneven).
            return orientation === 'horizontal' ? HORIZONTAL_LABEL_FONT_PX : 14
        }

        const fontSize = calculateFontSize()

        var values = $('<div>')
            .css({
                'display': (orientation === 'horizontal' && legendEntries[0].shape === 'continuous') ? 'block' : 'flex',
                'flex-direction': orientation === 'horizontal' ? 'row' : 'column',
                'justify-content': 'flex-start', // Left justify
                'width': orientation === 'horizontal' ? '100%' : 'auto',
                'height': orientation === 'horizontal' ? 'auto' : (19 * visibleLabels.length + 'px'),
                'gap': orientation === 'horizontal' ? '0' : '0',
                'position': 'relative',
                'padding-left': '0px', // bar-end reserve is handled by legendContainer
                'padding-right': '0px',
                'padding-bottom': (orientation === 'horizontal' && legendEntries[0].shape === 'continuous') ? '12px' : '0px'
            })
        legendContainer.append(values)

        // Create gradient using all legend entries for accurate color representation
        var gradientArray = []
        for (let i = 0; i < legendEntries.length; i++) {
            if (legendEntries[i].shape == 'continuous') {
                let color = legendEntries[i].color
                if (i === 0)
                    color += ' ' + (1 / legendEntries.length) * 50 + '%'
                else if (i === legendEntries.length - 1)
                    color += ' ' + (100 - (1 / legendEntries.length) * 50) + '%'
                gradientArray.push(color)
            } else {
                gradientArray.push(
                    legendEntries[i].color +
                        ' ' +
                        (i / legendEntries.length) * 100 +
                        '%'
                )
                gradientArray.push(
                    legendEntries[i].color +
                        ' ' +
                        ((i + 1) / legendEntries.length) * 100 +
                        '%'
                )
            }
        }

        // Add tick marks only for continuous legends
        if (legendEntries.length > 0 && legendEntries[0].shape === 'continuous') {
            for (let i = 0; i < visibleLabels.length; i++) {
                // Calculate position for this tick mark
                // For continuous legends, find the index in legendEntries
                const originalIndex = legendEntries.findIndex(item => 
                    item.value === visibleLabels[i].value && item.color === visibleLabels[i].color)
                let tickPosition
                if (originalIndex !== -1) {
                    tickPosition = originalIndex / (legendEntries.length - 1)
                } else {
                    tickPosition = i / (visibleLabels.length - 1)
                }

                // Create tick mark
                const tickMark = $('<div>')
                    .css({
                        'position': 'absolute',
                        'background': 'white',
                        'mix-blend-mode': 'difference',
                        'pointer-events': 'none',
                        'z-index': '10'
                    })
                gradient.append(tickMark)

                if (orientation === 'horizontal') {
                    // Horizontal tick marks
                    tickMark.css({
                        'width': '1px',
                        'height': '3px',
                        'left': `${tickPosition * 100}%`,
                        'top': '0px',
                        'transform': 'translateX(-50%)'
                    })

                    // Add a bottom tick mark for better visibility
                    const bottomTickMark = $('<div>')
                        .css({
                            'position': 'absolute',
                            'width': '1px',
                            'height': '3px',
                            'background': 'white',
                            'mix-blend-mode': 'difference',
                            'pointer-events': 'none',
                            'z-index': '10',
                            'left': `${tickPosition * 100}%`,
                            'bottom': '0px',
                            'transform': 'translateX(-50%)'
                        })
                    gradient.append(bottomTickMark)
                } else {
                    // Vertical tick marks
                    tickMark.css({
                        'width': '3px',
                        'height': '1px',
                        'top': `${tickPosition * 100}%`,
                        'left': '0px',
                        'transform': 'translateY(-50%)'
                    })

                    // Add a right tick mark for better visibility
                    const rightTickMark = $('<div>')
                        .css({
                            'position': 'absolute',
                            'width': '3px',
                            'height': '1px',
                            'background': 'white',
                            'mix-blend-mode': 'difference',
                            'pointer-events': 'none',
                            'z-index': '10',
                            'top': `${tickPosition * 100}%`,
                            'right': '0px',
                            'transform': 'translateY(-50%)'
                        })
                    gradient.append(rightTickMark)
                }
            }
            
            // Show units once, as a chip in the title row. The per-tick labels have
            // units stripped, and the title row never overlaps the bar or its labels.
            if (orientation === 'horizontal') {
                const values = visibleLabels.map(item => item.value)
                const { units } = extractUnits(values)
                addTitleUnits(units)
            }
        }
        
        // Units chip for non-continuous horizontal legends, same title-row placement.
        if (orientation === 'horizontal' && (legendEntries.length === 0 || legendEntries[0].shape !== 'continuous')) {
            const values = visibleLabels.map(item => item.value)
            const { units } = extractUnits(values)
            addTitleUnits(units)
        }

        // Create labels using only the visible subset
        for (let i = 0; i < visibleLabels.length; i++) {
            // Determine if this is first or last label
            const isFirstOrLast = i === 0 || i === visibleLabels.length - 1
            
            const { number } = splitValueUnits(visibleLabels[i].value)
            
            // For horizontal legends, show only numbers (units are displayed separately above)
            let displayText
            if (orientation === 'horizontal') {
                displayText = number
            } else {
                // For vertical legends, show numbers only except for the first and last labels which keep units
                if (i === 0 || i === visibleLabels.length - 1) {
                    displayText = visibleLabels[i].value // Keep full value with units for first and last labels
                } else {
                    displayText = number // Show only number for intermediate labels
                }
            }

            // Calculate the same position as the tick marks
            let labelPosition
            if (visibleLabels[i].shape === 'continuous') {
                // For continuous legends, find the index in legendEntries
                const originalIndex = legendEntries.findIndex(item => 
                    item.value === visibleLabels[i].value && item.color === visibleLabels[i].color)
                if (originalIndex !== -1) {
                    labelPosition = originalIndex / (legendEntries.length - 1)
                } else {
                    labelPosition = i / (visibleLabels.length - 1)
                }
            } else {
                labelPosition = i / (visibleLabels.length - 1)
            }

            let v = $('<div>')
                .css({
                    'margin': '0',
                    'padding': '0',
                    'height': '19px',
                    'line-height': '19px',
                    'font-size': `${fontSize}px`,
                    'white-space': 'nowrap',
                    'overflow': 'hidden',
                    'text-overflow': 'ellipsis'
                })
                .attr('title', visibleLabels[i].value) // Keep full value in tooltip
                .text(displayText)
            values.append(v)

            if (orientation === 'horizontal' && visibleLabels[i].shape === 'continuous') {
                // Left-align the first label so it sits with the bar's left edge,
                // center the rest on their ticks. The fixed right reserve gives the last
                // centered label room, so the bar stays left-aligned and full-reserve width.
                const isFirst = i === 0
                v.css({
                    'position': 'absolute',
                    'left': `${labelPosition * 100}%`,
                    'transform': isFirst ? 'translateX(0)' : 'translateX(-50%)',
                    'text-align': isFirst ? 'left' : 'center',
                    'width': 'auto',
                    'max-width': '80px' // Prevent overlap
                })
            } else if (orientation === 'horizontal') {
                // For non-continuous horizontal legends, use original layout
                v.css({
                    'position': 'relative',
                    'text-align': visibleLabels[i].shape === 'continuous' ?
                        (i === 0 ? 'left' : i === visibleLabels.length - 1 ? 'right' : 'center') :
                        'center',
                    'width': `${100/visibleLabels.length}%`
                })
            } else {
                // For vertical legends, keep original positioning
                v.css({
                    'position': 'relative',
                    'text-align': 'left',
                    'width': 'auto'
                })
            }
        }

        gradient.css(
            'background',
            orientation === 'horizontal'
                ? 'linear-gradient(to right, ' + gradientArray.join(',') + ')'
                : 'linear-gradient(to bottom, ' + gradientArray.join(',') + ')'
        )

        // Add hover functionality for gradient legends
        const tooltip = $('<div>')
            .css({
                'position': 'absolute',
                'background': 'rgba(0, 0, 0, 0.8)',
                'color': 'white',
                'padding': '4px 8px',
                'border-radius': '4px',
                'font-size': '12px',
                'pointer-events': 'none',
                'z-index': '1000',
                'visibility': 'hidden',
                'white-space': 'nowrap'
            })
        gradient.append(tooltip)

        gradient
            .on('mousemove', function(event) {
                const rect = this.getBoundingClientRect()
                let position, value
                
                if (orientation === 'horizontal') {
                    const x = event.clientX - rect.left
                    position = x / rect.width
                } else {
                    const y = event.clientY - rect.top
                    position = y / rect.height // Top = min (index 0), bottom = max (index max)
                }
                
                // Clamp position between 0 and 1
                position = Math.max(0, Math.min(1, position))
                
                // Calculate the value based on position
                if (legendEntries[0].shape === 'continuous') {
                    // For continuous legends, interpolate between values
                    const index = position * (legendEntries.length - 1)
                    const lowerIndex = Math.floor(index)
                    const upperIndex = Math.ceil(index)
                    const fraction = index - lowerIndex
                    
                    if (lowerIndex === upperIndex) {
                        // Prioritize propertyValue, if it exists, over value
                        value = legendEntries[lowerIndex].propertyValue || legendEntries[lowerIndex].value
                    } else {
                        // Interpolate between continuous values
                        const lowerValue = parseFloat(legendEntries[lowerIndex].propertyValue || legendEntries[lowerIndex].value) || 0
                        const upperValue = parseFloat(legendEntries[upperIndex].propertyValue || legendEntries[upperIndex].value) || 0
                        const interpolatedValue = lowerValue + (upperValue - lowerValue) * fraction
                        value = interpolatedValue.toFixed(3).replace(/\.?0+$/, '') // Remove trailing zeros
                    }
                } else {
                    // For discrete legends, map position to discrete bands
                    const bandIndex = Math.floor(position * legendEntries.length)
                    const clampedIndex = Math.min(bandIndex, legendEntries.length - 1)
                    value = legendEntries[clampedIndex].propertyValue || legendEntries[clampedIndex].value
                }
                
                tooltip.text(value)

                // Keep the tooltip within the bar so the panel edge never clips it.
                // visibility:hidden still has layout, so outerWidth is measurable.
                const tipW = tooltip.outerWidth() || 0
                let left = (event.clientX - rect.left) - 15
                left = Math.max(0, Math.min(left, rect.width - tipW))

                tooltip.css({
                    'visibility': 'visible',
                    'left': left + 'px',
                    'top': (event.clientY - rect.top - 30) + 'px'
                })
            })
            .on('mouseleave', function() {
                tooltip.css('visibility', 'hidden')
            })
    }
}

//Other functions

export default LegendTool
