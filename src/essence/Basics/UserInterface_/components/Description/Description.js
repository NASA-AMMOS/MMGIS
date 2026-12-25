//The bottom left text that describes to the user the basic mmgis state
import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import F_ from '../../../Formulae_/Formulae_'
import LayerTypeRegistry from '../../../Layers_/registry/LayerTypeRegistry'
import { safeHTML } from '../../../../services/Sanitize'
import { booleanIntersects, bbox } from '@turf/turf'
import calls from '../../../../../pre/calls'
import TimeControl from '../../../TimeControl_/TimeControl'
import FeatureBar from './FeatureBar'
import useFeatureBarStore, { NAV_DEFAULT_FIELD } from './featureBarStore'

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
            if (!event.ctrlKey && !event.shiftKey) {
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
        if (typeof Description.Map_.activeLayer.getBounds === 'function')
            Description.Map_.map.fitBounds(
                Description.Map_.activeLayer.getBounds()
            )
        else if (Description.Map_.activeLayer._latlng)
            Description.Map_.map.panTo(Description.Map_.activeLayer._latlng)
    },
    navigate: async (direction) => {
        if (Description.L_.activeFeature) {
            Description.L_.selectFeature(
                Description.L_.activeFeature.layerName,
                Description.L_.activeFeature.feature,
                await Description.getFeatureDistance(
                    Description.L_.activeFeature,
                    useFeatureBarStore.getState().field,
                    direction
                )
            )
            Description.onNavigate()
        }
    },
    onNavigate() {
        if (Description.L_.activeFeature) {
            if (useFeatureBarStore.getState().panTo) Description.panToActive()
        } else {
            Description.clearDescription()
        }
    },
    getFeatureDistance: async (active, field, direction) => {
        return new Promise((resolve, reject) => {
            let passThrough = true

            if (active) {
                const layerName = Description.L_.asLayerUUID(active.layerName)
                const layer = Description.L_.layers.layer[layerName]
                const layerData = Description.L_.layers.data[layerName]

                const isTimeEnabled = layerData.time?.enabled === true
                const isDynamicExtent =
                    isTimeEnabled && layerData.variables.dynamicExtent === true

                const nav = useFeatureBarStore.getState()

                let sortedFields = false
                if (layer) {
                    let geojson

                    geojson = Description.L_.layers.layer[layerName].toGeoJSON(
                        Description.L_.GEOJSON_PRECISION
                    )

                    let features = geojson.features

                    let currentIdx = null

                    const activeFeatureGeom = active.layer.toGeoJSON(
                        Description.L_.GEOJSON_PRECISION
                    ).geometry

                    for (let i = 0; i < features.length; i++) {
                        if (
                            F_.isEqual(
                                activeFeatureGeom,
                                features[i].geometry,
                                true
                            )
                        ) {
                            if (
                                F_.isEqual(
                                    active.feature.properties,
                                    features[i].properties,
                                    true
                                )
                            ) {
                                currentIdx = i
                            }
                        }
                        features[i].properties._ =
                            features[i].properties._ || {}
                        features[i].properties._.id = i
                    }
                    if (currentIdx == null) return 0

                    const hasTimeBounds = nav.restrictToTime

                    let geomTypeRestriction = false
                    if (nav.restrictToGeometryType) {
                        geomTypeRestriction =
                            active?.feature?.geometry?.type || false
                    }
                    if (geomTypeRestriction) {
                        features = features.filter((f) => {
                            return geomTypeRestriction === f?.geometry?.type
                        })
                    }

                    // Limit to current map extent if checkbox is true
                    let hasBounds = false
                    const b = Description.Map_.map.getBounds()
                    const bounds = {
                        type: 'Feature',
                        properties: {},
                        geometry: {
                            type: 'Polygon',
                            coordinates: [
                                [
                                    [b._northEast.lng, b._northEast.lat],
                                    [b._southWest.lng, b._northEast.lat],
                                    [b._southWest.lng, b._southWest.lat],
                                    [b._northEast.lng, b._southWest.lat],
                                    [b._northEast.lng, b._northEast.lat],
                                ],
                            ],
                        },
                    }
                    if (nav.restrictToExtent) {
                        hasBounds = true
                        features = features.filter((f) => {
                            return booleanIntersects(bounds, f)
                        })
                    }

                    let minIndex = Infinity
                    let maxIndex = -Infinity
                    for (let i = 0; i < features.length; i++) {
                        let idx = features[i].properties._.id
                        if (idx < minIndex) minIndex = idx
                        if (idx > maxIndex) maxIndex = idx
                    }

                    // If time-geodataset layer and we're extending past it's limits in the client
                    if (isTimeEnabled) {
                        let offset = 0
                        if (
                            currentIdx == minIndex &&
                            (direction === 'previous' || direction === 'first')
                        ) {
                            offset = -1
                        } else if (
                            currentIdx === maxIndex &&
                            (direction === 'next' || direction === 'last')
                        ) {
                            offset = 1
                        }

                        if (hasBounds && hasTimeBounds) {
                            // If the user is restricting the query to within the
                            // map and existing time range, then we already have
                            // every feature and don't need to query more data
                        } else if (offset != 0) {
                            let geodatasetName = layerData.url
                            if (
                                geodatasetName.indexOf('geodatasets:') === 0 &&
                                isDynamicExtent
                            ) {
                                passThrough = false
                                geodatasetName = geodatasetName.replace(
                                    'geodatasets:',
                                    ''
                                )
                                const body = {
                                    layer: geodatasetName,
                                    id: active.feature.properties._.idx,
                                    orderBy:
                                        field === NAV_DEFAULT_FIELD
                                            ? null
                                            : field,
                                    offset:
                                        direction === 'first' ||
                                        direction === 'last'
                                            ? direction
                                            : offset,
                                    restrictToGeometryType: geomTypeRestriction,
                                }

                                if (hasBounds) {
                                    const c = bounds.geometry.coordinates
                                    body.minx = c[0][1][0]
                                    body.miny = c[0][2][1]
                                    body.maxx = c[0][0][0]
                                    body.maxy = c[0][0][1]
                                }

                                // Buffer out time
                                calls.api(
                                    'geodatasets_search',
                                    body,
                                    function (d) {
                                        if (d.body && d.body.length > 0) {
                                            Description._featureNavTimeUpdate(
                                                layerName,
                                                d.body[0],
                                                bounds,
                                                (f) => {
                                                    resolve(f)
                                                }
                                            )
                                        }
                                    }
                                )
                            } else {
                                // It's a regular time layer and we have all its data locally

                                // Use full geojson this time and refind currentIndex
                                if (
                                    isTimeEnabled &&
                                    !isDynamicExtent &&
                                    Description.L_._localTimeFilterCache[
                                        layerName
                                    ] != null
                                ) {
                                    features = L.geoJson({
                                        type: 'FeatureCollection',
                                        features:
                                            Description.L_
                                                ._localTimeFilterCache[
                                                layerName
                                            ].features,
                                    }).toGeoJSON(
                                        Description.L_.GEOJSON_PRECISION
                                    ).features

                                    currentIdx = null
                                    const aP = JSON.parse(
                                        JSON.stringify(
                                            active.feature.properties
                                        )
                                    )
                                    if (aP._ != null) delete aP._
                                    for (let i = 0; i < features.length; i++) {
                                        if (
                                            F_.isEqual(
                                                activeFeatureGeom,
                                                features[i].geometry,
                                                true
                                            )
                                        ) {
                                            const fP = features[i].properties
                                            if (fP._ != null) delete fP._
                                            if (F_.isEqual(aP, fP, true)) {
                                                currentIdx = i
                                            }
                                        }
                                        features[i].properties._ =
                                            features[i].properties._ || {}
                                        features[i].properties._.id = i
                                    }

                                    // Reapply restrictions in this case
                                    if (geomTypeRestriction) {
                                        features = features.filter((f) => {
                                            return (
                                                geomTypeRestriction ===
                                                f?.geometry?.type
                                            )
                                        })
                                    }

                                    if (hasBounds) {
                                        features = features.filter((f) => {
                                            return booleanIntersects(bounds, f)
                                        })
                                    }
                                }

                                if (
                                    field != null &&
                                    field != NAV_DEFAULT_FIELD
                                ) {
                                    features.sort((a, b) => {
                                        let sign = 1
                                        if (
                                            direction === 'previous' ||
                                            direction === 'first'
                                        )
                                            sign = -1
                                        const af = F_.getIn(
                                            a,
                                            `properties.${field}`,
                                            0
                                        )
                                        const bf = F_.getIn(
                                            b,
                                            `properties.${field}`,
                                            1
                                        )
                                        if (
                                            typeof af === 'string' ||
                                            typeof bf === 'string'
                                        ) {
                                            return af.localeCompare(bf) * sign
                                        } else return (af - bf) * sign
                                    })
                                    sortedFields = true
                                }

                                if (hasTimeBounds) {
                                    features = features.map((f) => {
                                        let startTime
                                        let endTime
                                        if (layerData.time.startProp) {
                                            startTime = F_.getIn(
                                                f.properties,
                                                layerData.time.startProp
                                            )
                                        }
                                        if (layerData.time.endProp) {
                                            endTime = F_.getIn(
                                                f.properties,
                                                layerData.time.endProp
                                            )
                                        }
                                        const currentStart = new Date(
                                            TimeControl.getStartTime()
                                        ).getTime()
                                        const currentEnd = new Date(
                                            TimeControl.getEndTime()
                                        ).getTime()

                                        startTime =
                                            startTime != null
                                                ? new Date(startTime).getTime()
                                                : null
                                        endTime =
                                            endTime != null
                                                ? new Date(endTime).getTime()
                                                : null

                                        if (
                                            startTime == null &&
                                            endTime == null
                                        ) {
                                            return false
                                        } else if (
                                            startTime == null &&
                                            endTime != null
                                        ) {
                                            if (
                                                endTime >= currentStart &&
                                                endTime <= currentEnd
                                            )
                                                return true
                                        } else if (
                                            startTime != null &&
                                            endTime == null
                                        ) {
                                            if (
                                                startTime >= currentStart &&
                                                startTime <= currentEnd
                                            )
                                                return true
                                        } else if (
                                            startTime != null &&
                                            endTime != null
                                        ) {
                                            if (
                                                !(
                                                    endTime < currentStart ||
                                                    startTime > currentEnd
                                                )
                                            )
                                                return true
                                        }
                                        return false
                                    })
                                }

                                // parse through leaflet to ensure matching precision
                                // Find feature
                                let nextFeature
                                if (direction === 'first')
                                    nextFeature = features[0]
                                else if (direction === 'last')
                                    nextFeature = features[features.length - 1]
                                else {
                                    for (
                                        let i = 0;
                                        i < features.length - 1;
                                        i++
                                    ) {
                                        if (
                                            features[i].properties &&
                                            features[i].properties._.id ===
                                                currentIdx
                                        ) {
                                            nextFeature =
                                                features[
                                                    i +
                                                        (sortedFields
                                                            ? 1
                                                            : direction ===
                                                              'previous'
                                                            ? -1
                                                            : 1)
                                                ]
                                            break
                                        }
                                    }
                                }

                                if (nextFeature) {
                                    Description._featureNavTimeUpdate(
                                        layerName,
                                        nextFeature,
                                        bounds
                                    )
                                }
                            }
                        }
                    }

                    if (passThrough === true) {
                        if (field != null && field != NAV_DEFAULT_FIELD) {
                            features.sort((a, b) => {
                                let sign = 1
                                if (
                                    direction === 'previous' ||
                                    direction === 'first'
                                )
                                    sign = -1
                                const af = F_.getIn(a, `properties.${field}`, 0)
                                const bf = F_.getIn(b, `properties.${field}`, 1)
                                if (
                                    typeof af === 'string' ||
                                    typeof bf === 'string'
                                ) {
                                    return af.localeCompare(bf) * sign
                                } else return (af - bf) * sign
                            })
                            sortedFields = true
                        }

                        let minFieldIndex = minIndex
                        let maxFieldIndex = maxIndex
                        if (sortedFields) {
                            if (
                                direction === 'previous' ||
                                direction === 'first'
                            ) {
                                minFieldIndex =
                                    features[features.length - 1].properties._
                                        .id
                                maxFieldIndex = features[0].properties._.id
                            } else {
                                minFieldIndex = features[0].properties._.id
                                maxFieldIndex =
                                    features[features.length - 1].properties._
                                        .id
                            }
                        }

                        if (
                            hasBounds &&
                            ((currentIdx == minFieldIndex &&
                                (direction === 'previous' ||
                                    direction === 'first')) ||
                                (currentIdx === maxFieldIndex &&
                                    (direction === 'next' ||
                                        direction === 'last')))
                        ) {
                            // Stop the selectFeature function from making a relative selection
                            // if we're already at one of its limits
                            resolve(0)
                            return
                        }
                        if (
                            !hasBounds &&
                            field === NAV_DEFAULT_FIELD &&
                            direction === 'previous'
                        ) {
                            resolve(-1)
                            return
                        }
                        if (
                            !hasBounds &&
                            field === NAV_DEFAULT_FIELD &&
                            direction === 'next'
                        ) {
                            resolve(1)
                            return
                        }

                        if (direction === 'first') {
                            resolve(minFieldIndex - currentIdx)
                            return
                        } else if (direction === 'last') {
                            resolve(maxFieldIndex - currentIdx)
                            return
                        } else {
                            for (let i = 0; i < features.length; i++) {
                                if (
                                    features[i].properties._.id === currentIdx
                                ) {
                                    const nextFeature =
                                        features[
                                            i +
                                                (sortedFields
                                                    ? 1
                                                    : direction === 'previous'
                                                    ? -1
                                                    : 1)
                                        ]
                                    if (nextFeature != null) {
                                        resolve(
                                            nextFeature.properties._.id -
                                                features[i].properties._.id
                                        )
                                    }
                                    return
                                }
                            }
                        }
                    }
                }
                if (passThrough) resolve(0)
            }
            if (passThrough) resolve(0)
        })
    },
    _featureNavTimeUpdate(layerName, feature, bounds, cb) {
        const f = feature

        const layerData = Description.L_.layers.data[layerName]

        // Make sure feature geometry is within screen bounds,
        // If not, we pan to is regardless of the checkbox
        if (!booleanIntersects(bounds, f)) {
            const bboxf = bbox(f)
            const southWest = new L.LatLng(bboxf[1], bboxf[0])
            const northEast = new L.LatLng(bboxf[3], bboxf[2])
            Description.Map_.map.fitBounds(
                new L.LatLngBounds(southWest, northEast)
            )
        }

        // Next adjust time
        let startTime
        let endTime
        if (layerData.time.startProp) {
            startTime = F_.getIn(f.properties, layerData.time.startProp)
        }
        if (layerData.time.endProp) {
            endTime = F_.getIn(f.properties, layerData.time.endProp)
        }
        const currentStart = new Date(TimeControl.getStartTime()).getTime()
        const currentEnd = new Date(TimeControl.getEndTime()).getTime()

        const desiredStart =
            startTime != null ? new Date(startTime).getTime() : currentStart
        const desiredEnd =
            endTime != null ? new Date(endTime).getTime() : currentEnd

        let nextStart =
            startTime != null && desiredStart < currentStart
                ? startTime
                : TimeControl.getStartTime()
        let nextEnd =
            endTime != null && desiredEnd > currentEnd
                ? endTime
                : TimeControl.getEndTime()

        // If this is an endTime only feature, account for bumping back the start if needed
        if (startTime == null && endTime != null && desiredEnd < currentStart) {
            nextStart = endTime
            nextEnd = TimeControl.getEndTime()
        }

        Description.L_.subscribeTimeLayerReloadFinish(layerName, () => {
            Description.L_.unsubscribeTimeLayerReloadFinish(layerName)
            cb(f)
            return
        })

        // Ignore the next dynamicExtent move thresholds
        if (
            layerData.variables?.dynamicExtent === true &&
            layerData.variables?.dynamicExtentMoveThreshold != null
        )
            layerData._ignoreDynamicExtentMoveThreshold = true
        // Disable active feature so that the layer reload doesn't reselect it
        Description.L_.setActiveFeature(null)
        TimeControl.setTime(nextStart, nextEnd)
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
            if (Description.L_.activeFeature == null)
                useFeatureBarStore.setState({ feature: null })
        }, 1000)
    },
}

export default Description
