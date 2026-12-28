import $ from 'jquery'
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'
import Viewer_ from '@basics/Viewer_/Viewer_'
import {
    runInteractions,
    kindToInteractions,
} from '@basics/InteractionRunner/InteractionRunner'
import Dropy from '@external/Dropy/dropy'

import MetadataCapturer from '@basics/Layers_/capture/MetadataCapturer'
import Help from '@basics/UserInterface_/components/Help/Help'
import ConfirmationModal from '@basics/UserInterface_/components/ConfirmationModal/ConfirmationModal'

import TC_ from '@basics/ToolController_/ToolController_'
import tippy from 'tippy.js'

import './InfoTool.css'

const helpKey = 'InfoTool'

//Add the tool markup if you want to do it this way
// prettier-ignore
var markup = [
    "<div id='infoTool'>",
        "<div id='infoToolHeader'>",
            "<div class='left'>",
                "<div id='infoToolTitle'>Info</div>",
                Help.getComponent(helpKey),
                "<div id='infoToolEquiv' title='Number of overlapping features'></div>",
            "</div>",
            "<div class='right'>",
                "<div id='infoToolUnhideAll' title='Reshow All Hidden Features'>",
                    "<i class='mdi mdi-eye-check mdi-18px'></i>",
                "</div>",
                "<div id='infoToolHide' title='Hide/Show Feature'>",
                    "<i class='mdi mdi-eye mdi-18px'></i>",
                "</div>",
                "<div id='infoToolDownload' title='Copy Feature to Clipboard'>",
                    "<i class='mdi mdi-clipboard-outline mdi-18px'></i>",
                "</div>",
                "<div id='infoToolLocate' title='Locate on Map'>",
                    "<i class='mdi mdi-crosshairs-gps mdi-18px'></i>",
                "</div>",
            "</div>",
        "</div>",
        "<div id='infoToolSelected'>",
            "<div id='infoToolSelectedDropdown'></div>",
        "</div>",
        "<div id='infoToolSubTabs'>",
            "<button type='button' class='infoToolSubTab active' data-tab='properties'>",
                "<span>Properties</span>",
                "<span class='infoToolSubTabCount' id='infoToolPropsCount'>0</span>",
            "</button>",
            "<button type='button' class='infoToolSubTab' data-tab='mediaLinks'>",
                "<span>Media &amp; Links</span>",
                "<span class='infoToolSubTabCount' id='infoToolMediaLinksCount'>0</span>",
            "</button>",
        "</div>",
        "<div id='infoToolFilter'>",
            "<input type='text' placeholder='Filter'>",
            "<i class='mdi mdi-filter-variant mdi-18px'></i>",
            "<div id='infoToolShowHidden' title='Toggle Hidden Properties'>",
                "<i class='mdi mdi-book-outline mdi-18px'></i>",
            "</div>",
        "</div>",
        "<div id='infoToolSelectedGeoDataset'>",
            "<div id='infoToolSelectedGeoDatasetLeft'>",
                "<i class='mdi mdi-chevron-left mdi-18px'></i>",
            "</div>",
            "<div id='infoToolSelectedGeoDatasetDropdown'></div>",
            "<div id='infoToolSelectedGeoDatasetDropdownTotal'></div>",
            "<div id='infoToolSelectedGeoDatasetRight'>",
                "<i class='mdi mdi-chevron-right mdi-18px'></i>",
            "</div>",
        "</div>",
        "<div id='infoToolSelectedDataset'>",
            "<div id='infoToolSelectedDatasetLeft'>",
                "<i class='mdi mdi-chevron-left mdi-18px'></i>",
            "</div>",
            "<div id='infoToolSelectedDatasetDropdown'></div>",
            "<div id='infoToolSelectedDatasetDropdownTotal'></div>",
            "<div id='infoToolSelectedDatasetRight'>",
                "<i class='mdi mdi-chevron-right mdi-18px'></i>",
            "</div>",
        "</div>",
        "<div id='infoToolContent'>",
            "<ul id='infoToolData'></ul>",
            "<div id='infoToolMediaLinks'></div>",
            "<div id='infoToolNoneSelected'>No feature selected</div>",
        "</div>",
    "</div>"
].join('\n')

var InfoTool = {
    height: 0,
    width: 350,
    currentLayer: null,
    currentLayerName: null,
    info: null,
    variables: null,
    activeFeatureI: null,
    activeDatasetI: null,
    activeGeoDatasetI: null,
    featureLayers: [],
    filterString: '',
    activeTab: 'properties',
    hiddenShown: false,
    featureHidden: false,
    hiddenRootFields: ['_', 'style', 'images', 'coord_properties'],
    vars: {},
    MMGISInterface: null,
    initialize: function () {
        if (L_.UserInterface_.isMobile === true) {
            const mapRect = document
                .getElementById('map')
                .getBoundingClientRect()
            this.width = 'full'
            // Mobile bottom-sheet detents (fractions of map height), from small to large
            // Middle detent is the default open height
            this.heightDetents = [0.3, 0.5, 0.85]
            this.height = Math.round(mapRect.height * this.heightDetents[1])
        }
    },
    make: function () {
        this.MMGISInterface = new interfaceWithMMGIS()
    },
    destroy: function () {
        if (this.MMGISInterface) this.MMGISInterface.separateFromMMGIS()
    },
    getUrlString: function () {
        return ''
    },
    //We might get multiple features if vector layers overlap
    use: function (
        currentLayer,
        currentLayerName,
        features,
        variables,
        activeI,
        open,
        initialEvent,
        additional,
        featureLayers
    ) {
        let toolActive = $('#toolButtonInfo').hasClass('toolButtonActive')

        if (!open && toolActive) open = true

        //In the very least, update the info
        if (open && !toolActive) {
            $('#toolButtonInfo').click()
        }

        if (additional && additional.idx) activeI = additional.idx
        if (currentLayer != null && currentLayerName != null) {
            this.currentLayer = currentLayer
            this.currentLayerName = currentLayerName
            if (this.currentLayer.options == null) {
                this.currentLayer.options = {}
            }
            if (this.currentLayer.options.layerName == null) {
                this.currentLayer.options.layerName = this.currentLayerName
            }
            this.info = features
            this.variables = variables
            let activeIndex = activeI
            if (activeI == null) {
                let foundI = this.findFeature(currentLayer, features)
                activeIndex = foundI != -1 ? foundI : 0
            }
            this.activeFeatureI = activeIndex
            this.activeDatasetI = 0
            this.activeGeoDatasetI = 0
            this.initialEvent = initialEvent

            // Always highlight even if redundant

            // Maintain feature visibility state
            // Has to be on to click anyway
            InfoTool.featureHidden = false
            $('#infoToolHide > i').removeClass('mdi-eye-off')
            $('#infoToolHide > i').addClass('mdi-eye-on')
        }
        this.featureLayers = featureLayers || []

        if (open != true) return

        const divID =
            L_.UserInterface_.isMobile === true ? '#tools' : '#toolPanel'

        // MMGIS should always have a div with id 'tools'
        const toolsContainer = $(divID)
        toolsContainer.css('background', 'var(--color-a)')
        //Clear it
        toolsContainer.empty()
        //Add a semantic container
        const tools = $('<div>').css('height', '100%').html(markup)
        //Add the markup to tools or do it manually
        toolsContainer.append(tools)

        tippy('#infoToolSelected', {
            content: 'Select An Overlapping Feature (Shift + ⇆)',
            placement: 'right',
            theme: 'blue',
        })
        tippy('#infoToolSelectedGeoDataset', {
            content: 'Select An Associated Dataset (Ctrl/Cmd + ⇆)',
            placement: 'right',
            theme: 'blue',
        })
        tippy('#infoToolSelectedDataset', {
            content: 'Select An Associated Dataset (Ctrl/Cmd + ⇆)',
            placement: 'right',
            theme: 'blue',
        })

        Help.finalize(helpKey)
        TC_.injectCloseButton()

        $('#infoToolUnhideAll').css(
            'display',
            L_.toggledOffFeatures.length > 0 ? 'block' : 'none'
        )

        if (this.info == null || this.info.length == 0) {
            $('#infoToolHeader > .right').css('display', 'none')
            $('#infoToolSelected').css('display', 'none')
            $('#infoToolSubTabs').css('display', 'none')
            $('#infoToolSelectedDataset').css('display', 'none')
            $('#infoToolSelectedGeoDataset').css('display', 'none')
            $('#infoToolFilter').css('display', 'none')
            $('#infoToolMediaLinks').css('display', 'none').empty()
            $('#infoToolNoneSelected').css('display', 'block')
            return
        }

        $('#infoToolHeader > .right').css('display', 'inherit')
        $('#infoToolSelected').css('display', 'inherit')
        $('#infoToolFilter').css('display', 'inherit')
        $('#infoToolNoneSelected').css('display', 'none')

        // Update number of equivalent features
        if (this.info.length > 1) {
            $('#infoToolEquiv').text(
                `${this.activeFeatureI + 1} of ${this.info.length}`
            )
            $('#infoToolEquiv').css('display', 'block')
        } else {
            $('#infoToolEquiv').text(`1`)
            $('#infoToolEquiv').css('display', 'none')
        }

        // Populate Dropdown
        let nameItems = []
        for (let i = 0; i < this.info.length; i++) {
            if (!this.info[i].properties) {
                if (this.info[i].feature) this.info[i] = this.info[i].feature
            }
            let key = this.variables
                ? this.variables.useKeyAsName || 'name'
                : 'name'

            if (!(
                typeof this.info[i].properties[key] === 'string' ||
                typeof this.info[i].properties[key] === 'number'
            )) {
                const propKeys = Object.keys(this.info[i].properties)
                for (let j = 0; j < propKeys.length; j++) {
                    if (
                        typeof this.info[i].properties[propKeys[j]] ===
                            'string' ||
                        typeof this.info[i].properties[propKeys[j]] === 'number'
                    ) {
                        key = propKeys[j]
                        break
                    }
                }
            }
            const name =
                this.info[i].properties[key] != null
                    ? this.info[i].properties[key]
                    : 'Unk'

            nameItems.push(this.info.length > 1 ? `${i + 1}. ${name}` : name)
        }

        $('#infoToolSelectedDropdown').html(
            Dropy.construct(
                nameItems,
                `Feature${
                    this.info.length > 1 ? `s (${this.info.length})` : ''
                }`,
                this.activeFeatureI
            )
        )
        Dropy.init($('#infoToolSelectedDropdown'), function (idx) {
            InfoTool.selectedDropdownChange(idx)
        })

        InfoTool.createInfo()

        // Add button/icon/filter events

        // Copy to Clipboard
        $('#infoToolDownload').on('click', function () {
            const feature = L_.convertGeoJSONLngLatsToPrimaryCoordinates(
                InfoTool.info[InfoTool.activeFeatureI]
            )
            F_.copyToClipboard(JSON.stringify(feature, null, 2))

            const icon = $(this).find('i')
            icon.removeClass('mdi-clipboard-outline')
            icon.addClass('mdi-check-bold')
            icon.css('color', 'var(--color-green)')
            setTimeout(() => {
                icon.removeClass('mdi-check-bold')
                icon.css('color', 'inherit')
                icon.addClass('mdi-clipboard-outline')
            }, 3000)
        })

        // Locate
        $('#infoToolLocate').on('click', function () {
            try {
                if (typeof InfoTool.currentLayer.getBounds === 'function')
                    Map_.map.fitBounds(InfoTool.currentLayer.getBounds())
                else Map_.map.panTo(InfoTool.currentLayer._latlng)
            } catch (err) {}
        })

        // Unhide all hidden Features
        $('#infoToolUnhideAll').on('click', function () {
            ConfirmationModal.prompt(
                `You have hidden ${L_.toggledOffFeatures.length} feature(s).<br>Do you want to reveal them all?`,
                (proceed) => {
                    if (proceed) {
                        L_.unhideAllFeatures()
                        InfoTool.featureHidden = false
                        $('#infoToolHide > i').removeClass('mdi-eye-off')
                        $('#infoToolHide > i').addClass('mdi-eye')
                        if (L_.toggledOffFeatures)
                            $('#infoToolUnhideAll').css(
                                'display',
                                L_.toggledOffFeatures.length > 0
                                    ? 'block'
                                    : 'none'
                            )
                    }
                }
            )
        })

        // Hide/Show Feature
        $('#infoToolHide').on('click', function () {
            InfoTool.featureHidden = !InfoTool.featureHidden
            $(this).find('i').toggleClass('mdi-eye-off')
            $(this).find('i').toggleClass('mdi-eye')
            L_.toggleFeature(InfoTool.currentLayer, !InfoTool.featureHidden)
            if (L_.toggledOffFeatures)
                $('#infoToolUnhideAll').css(
                    'display',
                    L_.toggledOffFeatures.length > 0 ? 'block' : 'none'
                )
        })

        // Filter
        $('#infoToolFilter > input').on('input', function () {
            InfoTool.filterString = $(this).val()
            InfoTool.filterList()
        })

        // Toggle hidden
        $('#infoToolShowHidden').on('click', function () {
            InfoTool.hiddenShown = !InfoTool.hiddenShown
            $(this).find('i').toggleClass('mdi-book-outline')
            $(this).find('i').toggleClass('mdi-book-open-variant')
            InfoTool.createInfo()
        })

        $('#infoToolSubTabs .infoToolSubTab').on('click', function () {
            const tab = $(this).attr('data-tab')
            if (tab) InfoTool.setActiveTab(tab)
        })
    },
    setActiveTab: function (tab) {
        const nextTab = tab === 'mediaLinks' ? 'mediaLinks' : 'properties'
        InfoTool.activeTab = nextTab
        $('#infoToolSubTabs .infoToolSubTab').removeClass('active')
        $(
            `#infoToolSubTabs .infoToolSubTab[data-tab="${nextTab}"]`
        ).addClass('active')

        const isMedia = nextTab === 'mediaLinks'
        $('#infoToolData').css('display', isMedia ? 'none' : 'block')
        $('#infoToolFilter').css('display', isMedia ? 'none' : 'flex')
        $('#infoToolMediaLinks').css('display', isMedia ? 'flex' : 'none')
        $('#infoToolSelectedGeoDataset').css(
            'display',
            !isMedia && InfoTool.hasGeoDatasetMetadata ? 'flex' : 'none'
        )
        $('#infoToolSelectedDataset').css(
            'display',
            !isMedia && InfoTool.hasDataset ? 'flex' : 'none'
        )
    },
    createInfo: function () {
        $('#infoToolData').empty()
        $('#infoToolMediaLinks').empty()
        // Fill out Info
        const depthMultiplier = 10

        let lastWasAHeader = false
        let leafPropCount = 0
        const collectedLinks = []

        const geometryType = this.info[this.activeFeatureI].geometry.type
            ? this.info[this.activeFeatureI].geometry.type.toLowerCase()
            : null
        if (geometryType === 'point') {
            const names = L_.Coordinates.states[L_.Coordinates.mainType].names

            // Convert coords to main coordinate type; if already lnglat, don't reconvert
            const coords =
                L_.Coordinates.mainType === 'll'
                    ? this.info[this.activeFeatureI].geometry.coordinates
                    : L_.Coordinates.convertLngLat(
                          this.info[this.activeFeatureI].geometry
                              .coordinates[0],
                          this.info[this.activeFeatureI].geometry
                              .coordinates[1],
                          null,
                          true
                      )

            depthTraversal(
                {
                    Coordinates: {
                        [names[0]]: coords[0],
                        [names[1]]: coords[1],
                        Elevation:
                            this.info[this.activeFeatureI].geometry
                                .coordinates[2] || 'unk',
                    },
                },
                [],
                0
            )
        }

        let props = JSON.parse(
            JSON.stringify(this.info[this.activeFeatureI].properties)
        )
        if (!InfoTool.hiddenShown) {
            InfoTool.hiddenRootFields.forEach((element) => {
                delete props[element]
            })
        }
        if (geometryType === 'linestring' || geometryType === 'multilinestring')
            props.Metrics = {
                Length: F_.getFeatureLength(
                    this.info[this.activeFeatureI],
                    true
                ),
            }
        else if (geometryType === 'polygon')
            props.Metrics = {
                Perimeter: F_.getFeatureLength(
                    this.info[this.activeFeatureI],
                    true
                ),
                Area: F_.getFeatureArea(this.info[this.activeFeatureI], true),
            }

        InfoTool.hasGeoDatasetMetadata = props._geodataset != null
        if (InfoTool.hasGeoDatasetMetadata) {
            $('#infoToolSelectedGeoDataset').css('display', 'inherit')
            const geodatasetNames = []
            props._geodataset.results.forEach((d) => {
                let propSplit = props._geodataset.prop.split(',')
                let name = []
                for (let i = 0; i < propSplit.length; i++) {
                    name.push(F_.getIn(d, propSplit[i].split('.')))
                }
                geodatasetNames.push(
                    `${
                        propSplit[0] === '_.idx' ? 'ID' : propSplit[0]
                    }: ${name.join('_')}`
                )
            })
            $('#infoToolSelectedGeoDatasetDropdown').html(
                Dropy.construct(
                    geodatasetNames,
                    `GeoDataset`,
                    InfoTool.activeGeoDatasetI
                )
            )
            Dropy.init(
                $('#infoToolSelectedGeoDatasetDropdown'),
                function (idx) {
                    InfoTool.activeGeoDatasetI = idx
                    $('#infoToolSelectedGeoDatasetDropdownTotal').text(
                        `${InfoTool.activeGeoDatasetI + 1} of ${
                            geodatasetNames.length
                        }`
                    )
                    InfoTool.createInfo()
                }
            )
            $('#infoToolSelectedGeoDatasetDropdownTotal').text(
                `${InfoTool.activeGeoDatasetI + 1} of ${geodatasetNames.length}`
            )

            $('#infoToolSelectedGeoDatasetLeft').off('click')
            $('#infoToolSelectedGeoDatasetLeft').on('click', () => {
                if (InfoTool.activeGeoDatasetI > 0) {
                    InfoTool.activeGeoDatasetI--
                    InfoTool.createInfo()
                }
            })
            $('#infoToolSelectedGeoDatasetRight').off('click')
            $('#infoToolSelectedGeoDatasetRight').on('click', () => {
                if (InfoTool.activeGeoDatasetI < geodatasetNames.length - 1) {
                    InfoTool.activeGeoDatasetI++
                    InfoTool.createInfo()
                }
            })

            props.GeoDataset =
                props._geodataset.results[InfoTool.activeGeoDatasetI]
        } else {
            $('#infoToolSelectedGeoDataset').css('display', 'none')
        }

        InfoTool.hasDataset = props._dataset != null
        if (InfoTool.hasDataset) {
            $('#infoToolSelectedDataset').css('display', 'inherit')
            const datasetNames = []
            props._dataset.results.forEach((d, idx) => {
                const propKey = props._dataset.prop || ''
                const name = propKey
                    ? F_.getIn(d, propKey.split('.'))
                    : undefined
                if (name != null)
                    datasetNames.push(
                        `${propKey.split('.').slice(-1)}: ${name}`
                    )
                else datasetNames.push(`Row ${idx + 1}`)
            })
            $('#infoToolSelectedDatasetDropdown').html(
                Dropy.construct(
                    datasetNames,
                    `Dataset`,
                    InfoTool.activeDatasetI
                )
            )
            Dropy.init($('#infoToolSelectedDatasetDropdown'), function (idx) {
                InfoTool.activeDatasetI = idx
                $('#infoToolSelectedDatasetDropdownTotal').text(
                    `${InfoTool.activeDatasetI + 1} of ${datasetNames.length}`
                )
                InfoTool.createInfo()
            })
            $('#infoToolSelectedDatasetDropdownTotal').text(
                `${InfoTool.activeDatasetI + 1} of ${datasetNames.length}`
            )

            $('#infoToolSelectedDatasetLeft').off('click')
            $('#infoToolSelectedDatasetLeft').on('click', () => {
                if (InfoTool.activeDatasetI > 0) {
                    InfoTool.activeDatasetI--
                    InfoTool.createInfo()
                }
            })
            $('#infoToolSelectedDatasetRight').off('click')
            $('#infoToolSelectedDatasetRight').on('click', () => {
                if (InfoTool.activeDatasetI < datasetNames.length - 1) {
                    InfoTool.activeDatasetI++
                    InfoTool.createInfo()
                }
            })

            props.Dataset = props._dataset.results[InfoTool.activeDatasetI]
        } else {
            $('#infoToolSelectedDataset').css('display', 'none')
        }

        depthTraversal(
            props,
            0,
            [],
            this.vars.sortAlphabetically === false ? false : true
        )

        function depthTraversal(node, depth, path, sort) {
            path = path || []

            const keys = Object.keys(node)
            if (sort) keys.sort()

            let type = 'infoTool_property'
            if (InfoTool.hiddenRootFields.indexOf(path[0]) != -1)
                type = 'infoTool_hidden'
            else if (path[0] == 'Coordinates') type = 'infoTool_geometry'
            else if (path[0] == 'Metrics') type = 'infoTool_metrics'
            else if (path[0] == '_dataset') return
            else if (path[0] == '_geodataset') return

            for (var i = 0; i < keys.length; i++) {
                if (path.length == 0) {
                    if (InfoTool.hiddenRootFields.indexOf(keys[i]) != -1)
                        type = 'infoTool_hidden'
                    else if (keys[i] == 'Coordinates')
                        type = 'infoTool_geometry'
                    else if (keys[i] == 'Metrics') type = 'infoTool_metrics'
                    else type = 'infoTool_property'
                }

                if (keys[i] == '_dataset' || keys[i] == '_geodataset') {
                    // do nothing
                } else if (
                    typeof node[keys[i]] === 'object' &&
                    node[keys[i]] !== null
                ) {
                    // prettier-ignore
                    $('#infoToolData').append(
                        [
                            `<li class="${type}" style="margin-left: ${depth * depthMultiplier}px;" depth=${depth}>`,
                                '<div>',
                                    `${keys[i]}`,
                                '</div>',
                                '<div>',
                                '</div>',
                            '</li>'
                        ].join('\n'))
                    if (
                        !Array.isArray(node[keys[i]]) ||
                        node[keys[i]].length > 0
                    )
                        lastWasAHeader = true
                    depthTraversal(
                        node[keys[i]],
                        depth + 1,
                        path.concat([keys[i]])
                    )
                } else {
                    leafPropCount += 1
                    const val = node[keys[i]]
                    const isUrl = F_.isValidUrl(val)
                    if (isUrl) {
                        const pathLabel =
                            path.length > 0
                                ? `${path.join(' › ')} › ${keys[i]}`
                                : keys[i]
                        collectedLinks.push({
                            key: keys[i],
                            pathLabel,
                            url: String(val),
                        })
                    }
                    // prettier-ignore
                    $('#infoToolData').append(
                        [
                            `<li class="${type}"  style="margin-left: ${depth * depthMultiplier}px;" depth=${depth}>`,
                                '<div>',
                                    `${keys[i]}:`,
                                '</div>',
                                '<div>',
                                    isUrl ?
                                        `<a href="${val}" target="_blank" rel="noopener noreferrer">${val}</a><i class='mdi mdi-open-in-new mdi-14px' style='margin-left: 2px;'></i>`
                                        : val,
                                '</div>',
                            '</li>'
                        ].join('\n'))
                    lastWasAHeader = false
                }
            }
        }

        $('#infoToolData li').off('click')
        $('#infoToolData li').on('click', function () {
            $(this).toggleClass('expand')
        })

        // Build Media & Links tab (Feature Media when Viewer is enabled + property links; no graphs)
        const activeFeature = this.info[this.activeFeatureI]
        const activeLayer =
            this.featureLayers[this.activeFeatureI] || this.currentLayer
        const baseUrl = activeLayer?.options?.metadata?.base_url || ''
        const mediaItems =
            L_.hasViewer && activeFeature?.properties
                ? L_.propertiesToImages(activeFeature.properties, baseUrl) || []
                : []

        const escapeHtml = (str) =>
            String(str == null ? '' : str)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')

        const classifyMedia = (item) => {
            if (item?.isPanoramic) {
                return { label: '360°', icon: 'mdi-sphere', category: '360' }
            }
            if (item?.isModel) {
                return {
                    label: '3D Model',
                    icon: 'mdi-cube-outline',
                    category: 'model',
                }
            }
            const ext = item?.url
                ? F_.getExtension(item.url).toLowerCase()
                : ''
            if (item?.isVideo || ext === 'mp4' || ext === 'webm') {
                return {
                    label: 'Video',
                    icon: 'mdi-video-outline',
                    category: 'video',
                }
            }
            if (item?.isGif || ext === 'gif') {
                return {
                    label: 'GIF',
                    icon: 'mdi-file-gif-box',
                    category: 'gif',
                }
            }
            if (ext === 'pdf') {
                return {
                    label: 'PDF',
                    icon: 'mdi-file-pdf-box',
                    category: 'pdf',
                }
            }
            return {
                label: 'Image',
                icon: 'mdi-image-outline',
                category: 'image',
            }
        }

        const totalMediaLinks = mediaItems.length + collectedLinks.length
        $('#infoToolPropsCount').text(leafPropCount)
        $('#infoToolMediaLinksCount').text(totalMediaLinks)

        if (totalMediaLinks > 0) {
            $('#infoToolSubTabs').css('display', 'flex')
            const sectionsHtml = []

            if (mediaItems.length > 0) {
                const mediaRows = mediaItems
                    .map((item, idx) => {
                        const meta = classifyMedia(item)
                        const title =
                            item.name ||
                            (item.url
                                ? item.url.split('/').pop()
                                : `Media ${idx + 1}`)
                        return [
                            `<button type="button" class="infoToolFullRow infoToolMediaRow" data-media-idx="${idx}" title="Open in Viewer: ${escapeHtml(title)}">`,
                            `  <span class="infoToolRowIcon infoToolRowIconCat-${meta.category}"><i class="mdi ${meta.icon}"></i></span>`,
                            `  <span class="infoToolRowText">`,
                            `    <span class="infoToolRowTitle">${escapeHtml(title)}</span>`,
                            `    <span class="infoToolRowSub">${escapeHtml(meta.label)} · Open in Viewer</span>`,
                            `  </span>`,
                            `  <i class="mdi mdi-chevron-right infoToolRowTrail"></i>`,
                            `</button>`,
                        ].join('\n')
                    })
                    .join('\n')
                sectionsHtml.push(
                    [
                        `<div class="infoToolMLSection">`,
                        `  <div class="infoToolMLSectionHead"><span>Feature Media</span><span>${mediaItems.length}</span></div>`,
                        `  <div class="infoToolMLList">${mediaRows}</div>`,
                        `</div>`,
                    ].join('\n')
                )
            }

            if (collectedLinks.length > 0) {
                const linkRows = collectedLinks
                    .map((lk) => {
                        return [
                            `<a class="infoToolFullRow infoToolLinkRow" href="${escapeHtml(lk.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(lk.url)}">`,
                            `  <span class="infoToolRowIcon infoToolRowIconLink"><i class="mdi mdi-link-variant"></i></span>`,
                            `  <span class="infoToolRowText">`,
                            `    <span class="infoToolRowTitle">${escapeHtml(lk.pathLabel)}</span>`,
                            `    <span class="infoToolRowSub">${escapeHtml(lk.url)}</span>`,
                            `  </span>`,
                            `  <i class="mdi mdi-open-in-new infoToolRowTrail"></i>`,
                            `</a>`,
                        ].join('\n')
                    })
                    .join('\n')
                sectionsHtml.push(
                    [
                        `<div class="infoToolMLSection">`,
                        `  <div class="infoToolMLSectionHead"><span>Links</span><span>${collectedLinks.length}</span></div>`,
                        `  <div class="infoToolMLList">${linkRows}</div>`,
                        `</div>`,
                    ].join('\n')
                )
            }

            $('#infoToolMediaLinks').html(sectionsHtml.join('\n'))
            $('#infoToolMediaLinks .infoToolMediaRow').on('click', function () {
                const idx = parseInt($(this).attr('data-media-idx'), 10)
                if (!isNaN(idx)) {
                    Viewer_.openMediaItem(activeFeature, activeLayer, idx)
                }
            })

            InfoTool.setActiveTab(InfoTool.activeTab)
        } else {
            $('#infoToolSubTabs').css('display', 'none')
            InfoTool.setActiveTab('properties')
        }

        $('#infoToolFilter > input').val(InfoTool.filterString)
        if (InfoTool.filterString.length > 0) {
            InfoTool.filterList()
        }
    },
    findFeature: function (l, featureArray) {
        if (l.feature && featureArray) {
            let f = JSON.stringify(l.feature)
            for (let i = 0; i < featureArray.length; i++) {
                if (JSON.stringify(featureArray[i]) == f) {
                    return i
                }
            }
        }
        return -1
    },
    filterList: function () {
        const filterString = InfoTool.filterString.toLowerCase()
        $('#infoToolData > li').each(function (idx) {
            let show = false
            $(this)
                .find('div')
                .each(function (idx2) {
                    if (
                        $(this).text().toLowerCase().indexOf(filterString) != -1
                    )
                        show = true
                })
            if (filterString == null || filterString.length == 0) show = true
            $(this).css('display', show ? 'flex' : 'none')

            const currentDepth = parseInt($(this).attr('depth'))
            // Show all parents too even if they don't match
            if (show && currentDepth != 0) {
                let hit0 = false
                $(this)
                    .prevAll()
                    .each(function (idx3) {
                        if (
                            parseInt($(this).attr('depth')) < currentDepth &&
                            !hit0
                        )
                            $(this).css('display', 'flex')
                        if (!hit0 && $(this).attr('depth') == 0) hit0 = true
                    })
            }
        })
    },
    clearInfo: function () {
        this.currentLayer = null
        this.currentLayerName = null
        this.info = null
        this.variables = null
        this.activeFeatureI = null

        // Clear the InfoTools data
        $('#infoToolData').empty()
        $('#infoToolMediaLinks').css('display', 'none').empty()
        $('#infoToolHeader > .right').css('display', 'none')
        $('#infoToolSelected').css('display', 'none')
        $('#infoToolSubTabs').css('display', 'none')
        $('#infoToolSelectedDataset').css('display', 'none')
        $('#infoToolSelectedGeoDataset').css('display', 'none')
        $('#infoToolFilter').css('display', 'none')
        $('#infoToolNoneSelected').css('display', 'block')
    },
    selectedDropdownChange: function (idx) {
        let e = JSON.parse(JSON.stringify(InfoTool.initialEvent))
        MetadataCapturer.populateMetadata(
            InfoTool.featureLayers[idx] || InfoTool.currentLayer,
            async () => {
                const layerName = InfoTool.currentLayerName
                const layerData = L_.layers.data[layerName] || {}
                const pipeline =
                    layerData.interactions?.click ||
                    kindToInteractions(layerData.kind || 'none').click

                L_.clearFeatureAttachments()

                const ctx = {
                    Map_,
                    feature: InfoTool.info[idx],
                    layer: InfoTool.featureLayers[idx] || InfoTool.currentLayer,
                    layerName,
                    layerData,
                    layerVar: layerData.variables || {},
                    event: e,
                    eventType: 'click',
                    additional: { idx: idx },
                    stop: false,
                    state: {
                        preFeatures: InfoTool.info,
                        lastFeatureLayers: InfoTool.featureLayers[idx]
                            ? InfoTool.featureLayers
                            : null,
                    },
                }

                await runInteractions(pipeline, ctx)
            }
        )
    },
    hotKeyEvents: function (event) {
        if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
            // Shift
            // Nav Overlap
            if (event.key === 'ArrowLeft') {
                if (InfoTool.activeFeatureI > 0)
                    InfoTool.selectedDropdownChange(InfoTool.activeFeatureI - 1)
            } else if (event.key === 'ArrowRight') {
                if (InfoTool.activeFeatureI < InfoTool.info.length - 1)
                    InfoTool.selectedDropdownChange(InfoTool.activeFeatureI + 1)
            }
        } else if ((event.ctrlKey || event.metaKey) && !event.shiftKey) {
            // Ctrl/Cmd
            if (InfoTool.hasDataset) {
                // Nav Dataset
                if (event.key === 'ArrowLeft') {
                    $('#infoToolSelectedDatasetLeft').trigger('click')
                } else if (event.key === 'ArrowRight') {
                    $('#infoToolSelectedDatasetRight').trigger('click')
                }
            } else if (InfoTool.hasGeoDatasetMetadata) {
                // Nav Geodataset
                if (event.key === 'ArrowLeft') {
                    $('#infoToolSelectedGeoDatasetLeft').trigger('click')
                } else if (event.key === 'ArrowRight') {
                    $('#infoToolSelectedGeoDatasetRight').trigger('click')
                }
            }
        }
    },
}

//
function interfaceWithMMGIS() {
    this.separateFromMMGIS = function () {
        separateFromMMGIS()
    }

    InfoTool.vars = L_.getToolVars('info')

    //Add event functions and whatnot
    InfoTool.use(
        null,
        null,
        InfoTool.info,
        InfoTool.variables,
        null,
        true,
        null,
        null,
        InfoTool.featureLayers
    )

    document.addEventListener('keydown', InfoTool.hotKeyEvents)

    //Share everything. Don't take things that aren't yours.
    // Put things back where you found them.
    function separateFromMMGIS() {
        document.removeEventListener('keydown', InfoTool.hotKeyEvents)
    }
}

//Other functions

export default InfoTool
