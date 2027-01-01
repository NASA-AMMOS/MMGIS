// Part of the LayersTool that deals with filtering

import $ from 'jquery'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'
import calls from '../../../../pre/calls'

import flat from 'flat'
import { booleanIntersects, booleanContains } from '@turf/turf'

const GeodatasetFilterer = {
    make: function (container, layerName) {},
    destroy: function (layerName) {},
    getAggregations: function (layerName) {
        return new Promise((resolve, reject) => {
            const layerData = L_.layers.data[layerName]
            // Then query, delete existing and remake
            const bounds = L_.Map_.map.getBounds()
            const body = {
                layer: layerData.url.split(':')[1],
                maxy: bounds._northEast.lat,
                maxx: bounds._northEast.lng,
                miny: bounds._southWest.lat,
                minx: bounds._southWest.lng,
                limit: 500,
            }

            if (layerData.time?.enabled === true) {
                body.starttime = layerData.time.start
                body.startProp = layerData.time.startProp
                body.endtime = layerData.time.end
                body.endProp = layerData.time.endProp
            }
            calls.api(
                'geodatasets_aggregations',
                body,
                function (data) {
                    if (data.status === 'success') {
                        resolve(data.aggregations)
                    } else {
                        console.warn(
                            `Failed to get geodataset aggregations for ${layerName}`
                        )
                        resolve({})
                    }
                },
                function () {
                    console.warn(
                        `Failed to query geodataset aggregations for ${layerName}`
                    )
                    resolve({})
                }
            )
        })
    },
    // Encodes a layer's filter as the geodatasets endpoints take it
    encode: function (filter) {
        const encoded = {}
        const { spatial, values, valuesOrder } = filter || {}
        if (
            spatial?.radius >= 0 &&
            spatial.center?.lat != null &&
            spatial.center?.lng != null
        )
            encoded.spatialFilter = `${spatial.center.lat},${spatial.center.lng},${spatial.radius}`

        const rules = (values || []).filter(Boolean)
        if (valuesOrder)
            rules.sort(
                (a, b) => valuesOrder.indexOf(a.id) - valuesOrder.indexOf(b.id)
            )
        if (rules.length > 0) {
            const filters = []
            rules.forEach((v) => {
                if (v.key != null && (v.op === 'isnull' || v.op === 'isnotnull'))
                    filters.push(`${v.key}+${v.op}+${v.type}+`)
                else if (v.value != null && v.key != null)
                    filters.push(
                        `${v.key}+${v.op === ',' ? 'in' : v.op}+${
                            v.type
                        }+${String(v.value).replaceAll(',', '$')}`
                    )
                else if (v.isGroup === true && v.op != null)
                    filters.push(`${v.op}`)
            })
            encoded.filters = filters.join(',')
        }
        return encoded
    },
    filter: function (layerName, filter, refreshFunction, skipRefresh) {
        L_.layers.data[layerName]._stopLoops = true
        L_.layers.data[layerName]._filter = filter
        L_.layers.data[layerName]._filterEncoded =
            GeodatasetFilterer.encode(filter)
        if (!skipRefresh) {
            return L_.Map_.refreshLayer(L_.layers.data[layerName], null, null, true)
        }
    },
    match: function (feature, filter) {
        if (filter.values.length === 0) return true

        // Perform the per row match
        for (let i = 0; i < filter.values.length; i++) {
            const v = filter.values[i]
            if (v && v.key != null) {
                let featureValue =
                    v.key === 'geometry.type'
                        ? feature.geometry.type
                        : F_.getIn(feature.properties, v.key)
                let filterValue = v.value

                // Handle isnull/isnotnull before any type coercion
                if (v.op === 'isnull') {
                    v.matches = featureValue == null
                    continue
                }
                if (v.op === 'isnotnull') {
                    v.matches = featureValue != null
                    continue
                }

                if (v.type === 'number' && v.op != ',')
                    filterValue = parseFloat(filterValue)
                else if (v.type === 'boolean') {
                    if (featureValue == null) featureValue = false
                    filterValue = filterValue == 'true'
                }

                if (featureValue != null) {
                    switch (v.op) {
                        case '=':
                            if (featureValue == filterValue) v.matches = true
                            else v.matches = false
                            break
                        case '!=':
                            if (featureValue != filterValue) v.matches = true
                            else v.matches = false
                            break
                        case ',':
                            if (filterValue != null) {
                                const stringFilterValue = filterValue + ''
                                const stringFeatureValue = featureValue + ''
                                if (
                                    stringFilterValue
                                        .split(',')
                                        .includes(stringFeatureValue)
                                )
                                    v.matches = true
                                else v.matches = false
                            } else v.matches = false
                            break
                        case '<':
                            if (
                                v.type === 'string'
                                    ? featureValue.localeCompare(filterValue) <
                                      0
                                    : featureValue < filterValue
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case '>':
                            if (
                                v.type === 'string'
                                    ? featureValue.localeCompare(filterValue) >
                                      0
                                    : featureValue > filterValue
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case '<=':
                            if (
                                v.type === 'string'
                                    ? featureValue.localeCompare(filterValue) <=
                                      0
                                    : featureValue <= filterValue
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case '>=':
                            if (
                                v.type === 'string'
                                    ? featureValue.localeCompare(filterValue) >=
                                      0
                                    : featureValue >= filterValue
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case 'contains':
                            if (
                                String(featureValue).indexOf(
                                    String(filterValue)
                                ) != -1
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case 'beginswith':
                            if (
                                String(featureValue).startsWith(
                                    String(filterValue)
                                )
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        case 'endswith':
                            if (
                                String(featureValue).endsWith(
                                    String(filterValue)
                                )
                            )
                                v.matches = true
                            else v.matches = false
                            break
                        default:
                            break
                    }
                    //if (!matches) return false
                } else {
                    v.matches = false
                }
            }
        }

        // Now group together all matching keys and process
        // Filter values with the same key are ORed together if = and ANDed if not
        // i.e. sol = 50, sol = 51 becomes sol == 50 OR sol == 51
        //      sol > 50, sol < 100 becomes sol > 50 AND sol < 100
        //      sol > 50, sol < 100, sol = 200 becomes (sol > 50 AND sol < 100) OR sol == 101
        const groupedValuesByKey = {}
        filter.values.forEach((v) => {
            if (v && v.key != null) {
                groupedValuesByKey[v.key] = groupedValuesByKey[v.key] || []
                groupedValuesByKey[v.key].push(v)
            }
        })

        const matches = []
        Object.keys(groupedValuesByKey).forEach((key) => {
            // For grouped values to pass, (all the >,< ANDed must be true) OR (all the rest ORed must be true)

            // To facilitate that, first group by operator
            const groupedValuesByOp = {}
            groupedValuesByKey[key].forEach((v) => {
                let op = v.op
                if (op === '<' || op === '>' || op === '<=' || op === '>=') op = '<>'

                groupedValuesByOp[op] = groupedValuesByOp[op] || []
                groupedValuesByOp[op].push(v)
            })

            const opMatches = []
            Object.keys(groupedValuesByOp).forEach((op) => {
                let match = null
                groupedValuesByOp[op].forEach((v) => {
                    if (op === '<>') {
                        if (match === null) match = true
                        match = match && v.matches
                    } else {
                        if (match === null) match = false
                        match = match || v.matches
                    }
                })
                opMatches.push(match)
            })
            // If at least one true, the op match passes
            matches.push(opMatches.includes(true))
        })

        // If all are true
        return matches.filter(Boolean).length === matches.length
    },
}

export default GeodatasetFilterer
