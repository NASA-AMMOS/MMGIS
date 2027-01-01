//The bottom left text that describes to the user the basic mmgis state
import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import F_ from '../../../Formulae_/Formulae_'
import LayerTypeRegistry from '../../../Layers_/registry/LayerTypeRegistry'
import { safeHTML } from '../../../../services/Sanitize'
import { booleanIntersects, bbox, bboxPolygon } from '@turf/turf'
import calls from '../../../../../pre/calls'
import TimeControl from '../../../TimeControl_/TimeControl'
import FeatureBar from './FeatureBar'
import useFeatureBarStore, { NAV_DEFAULT_FIELD } from './featureBarStore'
import { findStep, usesArrowKeys } from './featureStepping'
import { sameFeature } from '../../../Layers_/features/identity'

const STEP_ID = 'Description_step'
const STEP_TIMEOUT = 15000
const NAV_OPTIONS = [
    'field',
    'restrictToExtent',
    'restrictToTime',
    'restrictToGeometryType',
]

const Description = {
    inited: false,
    waitingOnUpdate: false,
    L_: null,
    _infoAlreadyGone: false,
    init: function (mission, site, Map_, L_) {
        this.L_ = L_
        this.Map_ = Map_
        this.descInfoCont = $('.mainInfo')

        createRoot(document.querySelector('.mainDescription')).render(
            <FeatureBar
                getLayers={Description.getFeatureLayers}
                onNavigate={Description.navigate}
                onPan={Description.panToActive}
            />
        )

        document.addEventListener('keydown', function (event) {
            if (
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey &&
                !event.metaKey &&
                !usesArrowKeys(event.target)
            ) {
                if (event.key === 'ArrowLeft') {
                    Description.navigate('previous')
                } else if (event.key === 'ArrowRight') {
                    Description.navigate('next')
                }
            }
        })

        this.inited = true
        if (this.waitingOnUpdate) this.updateInfo()
    },
    getFeatureLayers(layerName) {
        const layer = Description.L_.layers.layer[layerName]
        return (layer?.getLayers?.() || []).filter((l) => l.feature)
    },
    panToActive() {
        if (!Description.L_.activeFeature) return
        if (typeof Description.Map_.activeLayer.getBounds === 'function')
            Description.Map_.map.fitBounds(
                Description.Map_.activeLayer.getBounds()
            )
        else if (Description.Map_.activeLayer._latlng)
            Description.Map_.map.panTo(Description.Map_.activeLayer._latlng)
    },
    _panToFeature(feature) {
        const [west, south, east, north] = bbox(feature)
        if (west === east && south === north)
            Description.Map_.map.panTo([south, west], { animate: false })
        else
            Description.Map_.map.fitBounds(
                [
                    [south, west],
                    [north, east],
                ],
                { animate: false }
            )
    },
    navigate: async (direction) => {
        const { L_ } = Description
        const active = L_.activeFeature
        if (!active || Description._step) return

        const controller = new AbortController()
        const { signal } = controller
        const step = { active, controller, signal }
        Description._step = step
        L_.subscribeOnLayerToggle(STEP_ID, (layerName, isOn) => {
            if (!isOn && layerName === L_.asLayerUUID(active.layerName))
                Description._cancelStep()
        })
        try {
            const feature = await Description._getStepFeature(step, direction)
            if (feature && !signal.aborted) {
                await Description._select(step, feature)
                if (
                    !signal.aborted &&
                    !step.hasPanned &&
                    useFeatureBarStore.getState().panTo
                )
                    Description._panToFeature(feature)
            }
        } finally {
            if (Description._step === step) Description._endStep()
        }
        if (!L_.activeFeature) Description.clearDescription()
    },
    _endStep() {
        Description._step = null
        Description.L_.unsubscribeOnLayerToggle(STEP_ID)
    },
    _cancelStep() {
        const step = Description._step
        if (!step) return
        Description._endStep()
        step.controller.abort()
    },
    // Resolves with a promise's value, or null if it takes too long or the step
    // was canceled
    _settle(promise, signal) {
        return new Promise((resolve) => {
            const finish = (value) => {
                clearTimeout(timeout)
                signal.removeEventListener('abort', cancel)
                resolve(value)
            }
            const cancel = () => finish(null)
            const timeout = setTimeout(cancel, STEP_TIMEOUT)
            signal.addEventListener('abort', cancel)
            if (signal.aborted) cancel()
            promise.then(finish, cancel)
        })
    },
    // Some layers only finish selecting a feature once they get its properties
    _select(step, feature) {
        step.target = feature
        const selected = new Promise((resolve) => (step.onSelected = resolve))
        Description.L_.selectFeature(step.active.layerName, feature)
        return Description._settle(selected, step.signal)
    },
    // Selecting or clearing anything else cancels the step in progress
    _onActiveFeature(layer) {
        const step = Description._step
        if (!step || step.isClearing) return
        const isFeature = (feature) =>
            feature != null &&
            layer?.feature != null &&
            layer.options?.layerName ===
                Description.L_.asLayerUUID(step.active.layerName) &&
            (layer.feature === feature ||
                sameFeature(layer.feature.properties, feature.properties) ||
                Description._isSame(layer.feature, feature))
        if (isFeature(step.target)) step.onSelected()
        // Layer reloads reselect the active feature
        else if (step.isLoading || !isFeature(step.active.feature))
            Description._cancelStep()
    },
    // Finds the feature to step to, loading it first if needed
    _getStepFeature: async (step, direction) => {
        const { active, signal } = step
        const { L_, Map_ } = Description
        const nav = useFeatureBarStore.getState()
        const layerName = L_.asLayerUUID(active.layerName)
        const layerData = L_.layers.data[layerName]
        const geometryType = nav.restrictToGeometryType
            ? active.feature.geometry?.type
            : null
        const b = Map_.map.getBounds()
        const bounds = bboxPolygon([
            b.getWest(),
            b.getSouth(),
            b.getEast(),
            b.getNorth(),
        ])
        const layers = Description.getFeatureLayers(layerName)

        // The browser only has some of these features, so ask the server
        if (
            layerData.time?.enabled === true &&
            (layerData.variables?.dynamicExtent === true ||
                layerData.time.type === 'requery') &&
            layerData.url?.startsWith('geodatasets:')
        ) {
            const id = active.feature.properties?._?.idx
            if (id == null) return null
            const { matches, encoded, isLocal } = await Description._getFilter(layerName)
            const search = Description._searchStep({
                layer: layerData.url.replace('geodatasets:', ''),
                id,
                offset: { previous: -1, next: 1 }[direction] || direction,
                orderBy: nav.field === NAV_DEFAULT_FIELD ? null : nav.field,
                restrictToGeometryType: geometryType,
                noDuplicates: layerData.variables?.noDuplicates === true,
                filters: encoded.filters,
                spatialFilter: encoded.spatialFilter,
                // What the layer's own request leaves out only applies to the
                // features left once duplicates are removed
                afterNoDuplicates: [
                    (layerData.variables?.dynamicExtent !== true ||
                        layerData._filterEncoded?.filters) &&
                        'bounds',
                    isLocal && 'filters',
                ]
                    .filter(Boolean)
                    .join(','),
                ...(nav.restrictToExtent && {
                    minx: b.getWest(),
                    miny: b.getSouth(),
                    maxx: b.getEast(),
                    maxy: b.getNorth(),
                }),
                ...(nav.restrictToTime && {
                    starttime: TimeControl.getStartTime(),
                    endtime: TimeControl.getEndTime(),
                }),
            })
            const feature = await Description._settle(search, signal)
            const navNow = useFeatureBarStore.getState()
            if (
                signal.aborted ||
                !feature ||
                !matches(feature) ||
                feature.properties._.idx === id ||
                NAV_OPTIONS.some((option) => navNow[option] !== nav[option])
            )
                return null
            const isLoaded = Description._isLoaded(layerName, feature)
            return isLoaded && booleanIntersects(bounds, feature)
                ? feature
                : Description._loadFeature(layerName, feature, bounds, step)
        }

        // A local time layer keeps the features outside of the time range
        const all =
            layerData.time?.enabled === true && !nav.restrictToTime
                ? L_._localTimeFilterCache[layerName]?.features
                : null
        const matchesFilter = all
            ? (await Description._getFilter(layerName)).matches
            : () => true

        // Features without a usable time are never shown
        const { startProp, endProp } = layerData.time || {}
        const isDate = (value) => value && !isNaN(new Date(value))
        const isLoadable = ({ properties }) => {
            const start = startProp && F_.getIn(properties, startProp)
            return (
                isDate(F_.getIn(properties, endProp)) && (!start || isDate(start))
            )
        }

        const isAllowed = (feature) =>
            (geometryType == null || feature.geometry?.type === geometryType) &&
            (!nav.restrictToExtent || booleanIntersects(bounds, feature)) &&
            matchesFilter(feature) &&
            (!all || isLoadable(feature))
        const stepIn = (features, currentIdx) =>
            currentIdx === -1
                ? null
                : features[
                      findStep(
                          features,
                          currentIdx,
                          direction,
                          nav.field,
                          isAllowed
                      )
                  ]

        const loaded = layers.map((l) => l.feature)
        if (all) {
            const feature = stepIn(
                all,
                all.indexOf(Description._findSame(all, active.feature, loaded))
            )
            if (!feature) return null
            return (
                Description._findSame(loaded, feature, all) ||
                Description._loadFeature(layerName, feature, bounds, step)
            )
        }

        let currentIdx = layers.indexOf(active.layer)
        if (currentIdx === -1)
            currentIdx = loaded.findIndex(
                (f) =>
                    f === active.feature ||
                    sameFeature(f.properties, active.feature.properties)
            )
        return stepIn(loaded, currentIdx)
    },
    // The layer's filter from the LayersTool, both as a function and as encoded
    // for the server
    _getFilter: async (layerName) => {
        // Imported here since these depend on this module
        const [
            { default: Filtering },
            { default: LocalFilterer },
            { default: GeodatasetFilterer },
        ] = await Promise.all([
            import('../../../Layers_/Filtering/Filtering'),
            import('../../../../services/LocalFilterer'),
            import('../../../Layers_/Filtering/GeodatasetFilterer'),
        ])
        // The server already filtered what this layer has loaded
        const applied = Description.L_.layers.data[layerName]._filterEncoded
        if (applied) return { matches: () => true, encoded: applied }

        const filter = Filtering.filters[layerName]
        const encoded = GeodatasetFilterer.encode(filter)
        if (encoded.spatialFilter) {
            // The browser filters by true distance but the server by web
            // mercator meters, which are longer away from the equator
            const { lat, lng } = filter.spatial.center
            const scale = Math.cos((lat * Math.PI) / 180)
            encoded.spatialFilter = `${lat},${lng},${filter.spatial.radius / scale}`
        }
        return {
            matches: (feature) =>
                filter == null || LocalFilterer.matches(feature, filter),
            encoded,
            isLocal: true,
        }
    },
    // Finds a feature's copy in another list. Identical features are told apart
    // by their position among each other.
    _findSame(features, feature, from) {
        const isSame = (f) => Description._isSame(f, feature)
        const nth = from.filter(isSame).indexOf(feature)
        return features.filter(isSame)[Math.max(nth, 0)]
    },
    _isLoaded(layerName, feature) {
        return Description.getFeatureLayers(layerName).some((l) =>
            sameFeature(l.feature.properties, feature.properties)
        )
    },
    _searchStep(body) {
        return new Promise((resolve) => {
            calls.api(
                'geodatasets_search',
                body,
                (d) => resolve(d?.body?.[0]),
                () => resolve(null)
            )
        })
    },
    // Compares without what the map adds to a feature's properties
    _isSame(a, b) {
        const strip = ({ geometry, properties }) => {
            const { _, style, ...rest } = properties || {}
            return { geometry, properties: rest }
        }
        return F_.isEqual(strip(a), strip(b), true)
    },
    // Moves the map and time range as needed for the layer to load a feature.
    // Reselects the active feature if it couldn't be loaded.
    _loadFeature: async (layerName, feature, bounds, step) => {
        const { L_ } = Description
        const { active, signal } = step
        const layerData = L_.layers.data[layerName]
        const { startProp, endProp } = layerData.time

        let start = TimeControl.getStartTime()
        let end = TimeControl.getEndTime()
        const { start_time, end_time } = feature.properties._ || {}
        const times =
            start_time != null || end_time != null
                ? // A geodataset's own times, which its time range is matched to
                  [start_time, end_time]
                      .filter((t) => t != null)
                      .map((t) => new Date(Number(t)).toISOString())
                : [startProp, endProp]
                      .map((prop) => prop && F_.getIn(feature.properties, prop))
                      .filter(Boolean)
        times.forEach((t) => {
            if (new Date(t) < new Date(start)) start = t
            // The time range is in whole seconds
            if (new Date(t) > new Date(end))
                end = new Date(
                    Math.ceil(new Date(t).getTime() / 1000) * 1000
                ).toISOString()
        })

        // The layer's time range ends at the time cursor
        const hasNewTime = times.some(
            (t) =>
                new Date(t) < new Date(layerData.time.start) ||
                new Date(t) > new Date(layerData.time.end)
        )

        const isDynamicExtent = layerData.variables?.dynamicExtent === true
        const reloaded = isDynamicExtent
            ? Description._waitForFeature(layerName, feature, signal)
            : null

        // Ignore the next dynamicExtent move thresholds
        if (
            isDynamicExtent &&
            layerData.variables.dynamicExtentMoveThreshold != null
        )
            layerData._ignoreDynamicExtentMoveThreshold = true
        // Disable active feature so that the layer reload doesn't reselect it
        step.isClearing = true
        L_.setActiveFeature(null)
        step.isClearing = false
        step.isLoading = true

        const isOutside = !booleanIntersects(bounds, feature)
        if (isOutside || useFeatureBarStore.getState().panTo) {
            Description._panToFeature(feature)
            step.hasPanned = true
        }
        // Moving the map already reloads dynamicExtent layers
        if (hasNewTime || !isDynamicExtent || !isOutside)
            TimeControl.setTime(start, end)

        let loaded
        if (isDynamicExtent) loaded = await reloaded
        else {
            await Description._settle(TimeControl._reloadPromise, signal)
            const features = Description.getFeatureLayers(layerName).map(
                (l) => l.feature
            )
            loaded =
                features.find((f) =>
                    sameFeature(f.properties, feature.properties)
                ) ||
                Description._findSame(
                    features,
                    feature,
                    L_._localTimeFilterCache[layerName]?.features || []
                )
        }

        if (signal.aborted) return null
        if (!loaded) await Description._select(step, active.feature)
        return loaded
    },
    // Resolves once a dynamicExtent layer has loaded a feature.
    // Any layer's reload notifies, so check that it was the right one.
    async _waitForFeature(layerName, feature, signal) {
        const { L_ } = Description
        const layerData = L_.layers.data[layerName]
        const onFail = (layerData._onDynamicExtentFail = () => found(null))
        let found
        const reloaded = new Promise((resolve) => {
            found = resolve
            L_.subscribeTimeLayerReloadFinish(STEP_ID, () => {
                if (Description._isLoaded(layerName, feature)) resolve(feature)
            })
        })
        const loaded = await Description._settle(reloaded, signal)
        // Unless the next step is already waiting
        if (layerData._onDynamicExtentFail === onFail) {
            L_.unsubscribeTimeLayerReloadFinish(STEP_ID)
            delete layerData._onDynamicExtentFail
        }
        return loaded
    },
    updateInfo(force, forceFeature, skipRequery) {
        if (force !== true) {
            this.waitingOnUpdate = false
            if (!this.inited) {
                this.waitingOnUpdate = true
                return
            }
        }

        this.descInfoCont.html('')

        let infos = []

        for (let layer in this.L_.layers.data) {
            let l = this.L_.layers.data[layer]
            if (
                this.L_.layers.on[layer] === true &&
                this.L_.layers.layer[layer] &&
                l.hasOwnProperty('variables') &&
                l.variables.hasOwnProperty('info') &&
                l.variables.info.hasOwnProperty('length')
            ) {
                let layers = this.L_.layers.layer[layer]._layers

                if (
                    Object.keys(layers).length === 0 &&
                    this.L_.layers.data[layer].variables.dynamicExtent
                ) {
                    let geodatasetName = this.L_.layers.data[layer].url
                    if (
                        skipRequery !== true &&
                        geodatasetName.indexOf('geodatasets:') === 0
                    ) {
                        geodatasetName = geodatasetName.replace(
                            'geodatasets:',
                            ''
                        )

                        calls.api(
                            'geodatasets_search',
                            {
                                layer: geodatasetName,
                                last: true,
                            },
                            function (d) {
                                Description.updateInfo(
                                    false,
                                    d?.body?.[0],
                                    true
                                )
                            },
                            function (d) {}
                        )
                        return
                    }
                }
                let newInfo = ''

                for (let i = 0; i < l.variables.info.length; i++) {
                    let which = 0
                    which =
                        l.variables.info[i].which != null &&
                        !isNaN(l.variables.info[i].which)
                            ? Math.max(
                                  Math.min(
                                      which,
                                      Object.keys(layers).length - 1
                                  ),
                                  0
                              )
                            : Object.keys(layers).length - 1
                    let feature =
                        forceFeature ||
                        layers[Object.keys(layers)[which]]?.feature
                    if (feature == null) {
                        continue
                    }

                    let infoText = safeHTML(
                        F_.bracketReplace(
                            l.variables.info[i].value,
                            feature.properties
                        )
                    )
                    let lat = !isNaN(feature.geometry.coordinates[1])
                        ? feature.geometry.coordinates[1]
                        : null
                    let lng = !isNaN(feature.geometry.coordinates[0])
                        ? feature.geometry.coordinates[0]
                        : null

                    newInfo +=
                        '<div lat="' +
                        lat +
                        '" lng="' +
                        lng +
                        '" tabindex="' +
                        (301 + i) +
                        '">'
                    if (l.variables.info[i].icon)
                        newInfo +=
                            "<i class='mdi mdi-" +
                            F_.escapeHtml(l.variables.info[i].icon) +
                            " mdi-18px'></i>"
                    newInfo += '<div>' + infoText + '</div></div>'

                    // Go initially
                    if (Description._infoAlreadyGone == false) {
                        if (l.variables.info[i].go == true) {
                            if (lat != null && lng != null) {
                                Description.Map_.map.setView(
                                    [lat, lng],
                                    Description.Map_.mapScaleZoom ||
                                        Description.Map_.map.getZoom()
                                )
                            }
                            Description._infoAlreadyGone = true
                        }
                    }
                }
                if (newInfo.length > 0) infos.push(newInfo)
            }
        }
        this.descInfoCont.html(infos.join('\n'))

        this.descInfoCont.css('display', 'flex')
        $('.mainInfo').animate(
            {
                opacity: 1,
            },
            80
        )

        $('.mainInfo > div').on('click', function () {
            let lat = $(this).attr('lat')
            let lng = $(this).attr('lng')

            if (lat != null && lng != null && lat != 'null' && lng != 'null') {
                Description.Map_.map.setView(
                    [lat, lng],
                    Description.Map_.mapScaleZoom ||
                        Description.Map_.map.getZoom()
                )
            }
        })
        Description._infoAlreadyGone = true
    },
    updatePoint: function (activeLayer) {
        Description._onActiveFeature(activeLayer)
        const layerData = this.L_.layers.data[activeLayer?.options?.layerName]
        if (layerData == null || !activeLayer.feature) return

        const properties = activeLayer.feature.properties || {}
        const isNameable = (key) =>
            typeof properties[key] === 'string' ||
            typeof properties[key] === 'number'
        let key = activeLayer.useKeyAsName || 'name'
        if (!isNameable(key)) key = Object.keys(properties).find(isNameable) || key

        useFeatureBarStore.setState({
            feature: {
                activeLayer,
                layerName: activeLayer.options.layerName,
                layerLabel: layerData.display_name || layerData.name,
                color:
                    LayerTypeRegistry.getConfig(layerData.type)?.color ||
                    'var(--color-a4)',
                geometryType: activeLayer.feature.geometry?.type,
                timeEnabled: layerData.time?.enabled === true,
                key,
                name: String(properties[key] ?? ''),
                links: Description._getLinks(layerData, activeLayer.feature),
            },
        })
    },
    _getLinks(layerData, feature) {
        if (!layerData.variables) return []
        const links = (layerData.variables.links || []).map((l) => ({
            name: l.name,
            href: F_.bracketReplace(l.link, feature.properties, l.replace),
        }))

        // STAC features also link to their data assets
        // https://github.com/radiantearth/stac-spec/blob/master/commons/assets.md#assets
        if (feature.stac_version)
            Object.entries(feature.assets || {}).forEach(([key, asset]) => {
                if (!asset?.roles || asset.roles.includes('data'))
                    links.push({ name: asset?.title || key, href: asset?.href })
            })

        return links
            .filter((l) => l.href != null && l.href !== '')
            .map(({ name, href }) => ({
                name: String(name || href),
                href,
                target: F_.cleanString(String(name || href)),
            }))
    },
    clearDescription: function () {
        // Use delay timeout to avoid flickering in the case the next feature needs to be loaded
        clearTimeout(Description._clearDescTimeout)
        Description._clearDescTimeout = setTimeout(() => {
            if (
                Description.L_.activeFeature == null &&
                !Description._step
            )
                useFeatureBarStore.setState({ feature: null, open: false })
        }, 1000)
    },
}

export default Description
