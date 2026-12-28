import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import * as echarts from 'echarts'
import L_ from '../../Layers_/Layers_'
import {
    Button,
    Checkbox,
    Chip,
    Collapsible,
    IconButton,
    Select,
    Toggle,
    Tooltip,
} from '../../../../design-system/components'
import {
    inspectLayerFields,
    evaluateChartCompatibility,
    buildDefaultConfigForType,
    CHART_ICONS,
} from '../graph/GraphBuilder'
import {
    featuresToRows,
    selectScopedFeatures,
    getMapViewportBounds,
} from '../graph/GraphDataAdapters'
import defaultGraphRegistry from '../graph/GraphRegistry'
import GraphAdvancedOptions, {
    countActiveMoreOptions,
} from './GraphAdvancedOptions'

function formatFieldLabel(name) {
    if (name === '$lon') return 'Longitude'
    if (name === '$lat') return 'Latitude'
    if (name === '$depth') return 'Depth'
    if (name === '$id') return 'Feature ID'
    return name
}

function getFieldBadge(name, fields) {
    if (!fields) return ''
    if (name?.startsWith('$')) return 'coord'
    if (fields.temporal?.includes(name)) return 'date'
    if (fields.numeric?.includes(name)) return 'num'
    if (fields.categorical?.includes(name)) return 'text'
    return ''
}

function getChartFieldSpec(chartType) {
    switch (chartType) {
        case 'scatter':
            return {
                x: { key: 'xField', label: 'X Axis', pool: 'numCoord' },
                y: { key: 'yField', label: 'Y Axis', pool: 'numCoord' },
                color: {
                    key: 'colorField',
                    label: 'Color',
                    pool: 'all',
                    noneLabel: 'Match Map Style',
                },
                more: [
                    { key: 'seriesField', label: 'Split By', pool: 'cat', optional: true },
                    { key: 'sizeField', label: 'Size By', pool: 'numCoord', optional: true },
                    { key: 'labelField', label: 'Label', pool: 'all', optional: true },
                ],
            }
        case 'line':
            return {
                x: { key: 'xField', label: 'X Axis', pool: 'all' },
                y: { key: 'yField', label: 'Y Axis', pool: 'numCoord' },
                color: {
                    key: 'seriesField',
                    label: 'Series / Color',
                    pool: 'cat',
                    noneLabel: 'Single Series',
                },
                more: [],
            }
        case 'histogram':
            return {
                x: { key: 'valueField', label: 'Value Field', pool: 'numCoord' },
                y: null,
                color: null,
                more: [],
            }
        case 'bar':
            return {
                x: { key: 'groupBy', label: 'Category', pool: 'all' },
                y: { key: 'yField', label: 'Value (opt.)', pool: 'numCoord', optional: true },
                color: null,
                more: [],
            }
        case 'boxplot':
            return {
                x: { key: 'groupBy', label: 'Group By', pool: 'cat', optional: true },
                y: { key: 'valueField', label: 'Value Field', pool: 'numCoord' },
                color: {
                    key: 'seriesField',
                    label: 'Split By',
                    pool: 'cat',
                    noneLabel: 'None',
                },
                more: [],
            }
        case 'pie':
            return {
                x: { key: 'categoryField', label: 'Category', pool: 'cat' },
                y: { key: 'valueField', label: 'Value (Sum, opt.)', pool: 'numCoord', optional: true },
                color: null,
                more: [],
            }
        case 'polar':
            return {
                x: { key: 'angleField', label: 'Angle (0–360°)', pool: 'numCoord' },
                y: { key: 'valueField', label: 'Magnitude', pool: 'numCoord', optional: true },
                color: null,
                more: [],
            }
        case 'parallel':
            return {
                x: null,
                y: null,
                isMultiAxis: true,
                color: {
                    key: 'colorField',
                    label: 'Color By',
                    pool: 'all',
                    noneLabel: 'Match Map Style',
                },
                more: [
                    { key: 'seriesField', label: 'Split By', pool: 'cat', optional: true },
                    { key: 'labelField', label: 'Row Label', pool: 'cat', optional: true },
                ],
            }
        case 'radar':
            return {
                x: null,
                y: null,
                isMultiAxis: true,
                color: {
                    key: 'labelField',
                    label: 'Series Label',
                    pool: 'cat',
                    noneLabel: '(Feature ID)',
                },
                more: [],
            }
        case 'sunburst':
            return {
                x: { key: 'categoryField', label: 'Inner Ring', pool: 'cat' },
                y: {
                    key: 'subCategoryField',
                    label: 'Outer Ring (opt.)',
                    pool: 'cat',
                    optional: true,
                },
                color: {
                    key: 'valueField',
                    label: 'Size By',
                    pool: 'numCoord',
                    noneLabel: 'Count',
                },
                more: [],
            }
        case 'sankey':
            return {
                x: { key: 'sourceField', label: 'Source Stage', pool: 'cat' },
                y: { key: 'targetField', label: 'Target Stage', pool: 'cat' },
                color: {
                    key: 'valueField',
                    label: 'Flow Weight',
                    pool: 'numCoord',
                    noneLabel: 'Count',
                },
                more: [],
            }
        case 'heatmap':
            return {
                x: { key: 'xField', label: 'X Axis', pool: 'all' },
                y: { key: 'yField', label: 'Y Axis', pool: 'all' },
                color: {
                    key: 'valueField',
                    label: 'Intensity',
                    pool: 'numCoord',
                    noneLabel: 'Count',
                },
                more: [],
            }
        default:
            return {
                x: { key: 'xField', label: 'X Axis', pool: 'all' },
                y: { key: 'yField', label: 'Y Axis', pool: 'numCoord' },
                color: null,
                more: [],
            }
    }
}

/**
 * Option A: Live Split Preview + Swap X/Y
 * Built exclusively with MMGIS src/design-system Base UI components.
 */
export default function GraphBuilderView({
    layers: initialLayers = [],
    initialLayerName = null,
    initialConfig = null,
    hasFeature = false,
    selectedFeature = null,
    mapInstance = null,
    featureLabel = null,
    featureLayerName = null,
    isEditMode = false,
    isCustomGraph = false,
    onEnsureLayerLoaded,
    onLiveChange,
    onCancel,
}) {
    const [layers, setLayers] = useState(initialLayers)
    const [loadingLayer, setLoadingLayer] = useState(false)
    const [moreOpen, setMoreOpen] = useState(false)
    const [viewportTick, setViewportTick] = useState(0)
    const previewElRef = useRef(null)
    const previewChartRef = useRef(null)
    const userChoseFlatRowsRef = useRef(false)
    const lastAutoFeatRef = useRef(null)

    useEffect(() => {
        setLayers(initialLayers)
    }, [initialLayers])

    const selectedLayerName = initialLayerName || layers[0]?.name || ''

    const currentLayer = useMemo(
        () => layers.find((l) => l.name === selectedLayerName) || layers[0] || null,
        [layers, selectedLayerName]
    )

    const isSelectedFeatureInLayer = Boolean(
        selectedFeature &&
            (!featureLayerName ||
                featureLayerName === selectedLayerName ||
                L_.asLayerUUID?.(featureLayerName) ===
                    L_.asLayerUUID?.(selectedLayerName))
    )
    const activeLayerFeature = isSelectedFeatureInLayer ? selectedFeature : null
    const hasLayerFeature = Boolean(hasFeature && isSelectedFeatureInLayer)

    const wantedFeatureScopeRef = useRef(initialConfig?.scope === 'feature')

    const [scope, setScope] = useState(() => {
        const s = initialConfig?.scope || 'layer'
        return s === 'feature' && !hasLayerFeature ? 'layer' : s
    })

    useEffect(() => {
        if (scope === 'feature' && !hasLayerFeature) {
            setScope('layer')
        } else if (
            scope !== 'feature' &&
            hasLayerFeature &&
            wantedFeatureScopeRef.current
        ) {
            setScope('feature')
        }
    }, [hasLayerFeature, scope])

    const [config, setConfig] = useState(() => {
        const type = initialConfig?.chartType || initialConfig?.type || 'scatter'
        const initFields = inspectLayerFields(
            currentLayer?.features || [],
            currentLayer?.layerData,
            { arrayProperty: initialConfig?.arrayProperty || null }
        )
        return buildDefaultConfigForType(type, initFields, {
            ...(initialConfig || {}),
            scope: initialConfig?.scope || 'layer',
        })
    })

    const inspectionFeatures = useMemo(() => {
        const base = currentLayer?.features || []
        if (activeLayerFeature) {
            return [activeLayerFeature, ...base]
        }
        return base
    }, [currentLayer, activeLayerFeature])

    const fields = useMemo(
        () =>
            inspectLayerFields(inspectionFeatures, currentLayer?.layerData, {
                arrayProperty: config.arrayProperty || null,
            }),
        [inspectionFeatures, currentLayer, config.arrayProperty]
    )

    const chartType = config.chartType || config.type || 'scatter'

    const handleArrayPropertyChange = useCallback(
        (nextVal) => {
            const arrayProperty =
                nextVal && nextVal !== '__none__' ? nextVal : null
            userChoseFlatRowsRef.current = !arrayProperty
            const nextFields = inspectLayerFields(
                inspectionFeatures,
                currentLayer?.layerData,
                { arrayProperty }
            )
            const nextCfg = buildDefaultConfigForType(chartType, nextFields, {
                scope,
                arrayProperty,
                includeZero: config.includeZero,
            })
            if (!arrayProperty) delete nextCfg.arrayProperty
            setConfig(nextCfg)
            if (isEditMode && typeof onLiveChange === 'function') {
                onLiveChange({
                    layerName: selectedLayerName,
                    config: { ...nextCfg, scope },
                })
            }
        },
        [
            inspectionFeatures,
            currentLayer,
            selectedLayerName,
            chartType,
            scope,
            config.includeZero,
            isEditMode,
            onLiveChange,
        ]
    )

    // When a single feature is selected in Feature scope (or has newly-loaded _dataset.results),
    // auto-pick its best expandable row source so clicking a feature with an array,
    // coord_properties, or linked Postgres dataset plots immediately.
    useEffect(() => {
        if (!activeLayerFeature) return
        if (lastAutoFeatRef.current !== activeLayerFeature) {
            lastAutoFeatRef.current = activeLayerFeature
            userChoseFlatRowsRef.current = false
        }
        const featFields = inspectLayerFields(
            [activeLayerFeature],
            currentLayer?.layerData,
            { arrayProperty: config.arrayProperty || null }
        )
        const populatedSources = (featFields.rowSources || []).filter(
            (rs) => rs.populated
        )
        if (
            scope === 'feature' &&
            !config.arrayProperty &&
            !userChoseFlatRowsRef.current &&
            populatedSources.length > 0
        ) {
            const preferred =
                populatedSources.find((rs) => rs.id === '_dataset.results') ||
                populatedSources.find((rs) => rs.id === '$coord_properties') ||
                populatedSources[0]
            if (preferred) {
                const nextFields = inspectLayerFields(
                    [activeLayerFeature],
                    currentLayer?.layerData,
                    { arrayProperty: preferred.id }
                )
                const nextCfg = buildDefaultConfigForType(
                    chartType,
                    nextFields,
                    {
                        scope: 'feature',
                        arrayProperty: preferred.id,
                        includeZero: config.includeZero,
                    }
                )
                setConfig(nextCfg)
            }
        } else if (
            config.arrayProperty === '_dataset.results' &&
            populatedSources.some((rs) => rs.id === '_dataset.results')
        ) {
            const validNames = new Set(featFields.all.map((f) => f.name))
            const needsRefresh =
                (config.xField && !validNames.has(config.xField)) ||
                (config.yField && !validNames.has(config.yField))
            if (needsRefresh) {
                const nextCfg = buildDefaultConfigForType(
                    chartType,
                    featFields,
                    {
                        scope,
                        arrayProperty: '_dataset.results',
                        includeZero: config.includeZero,
                    }
                )
                setConfig(nextCfg)
            }
        }
    }, [
        activeLayerFeature,
        scope,
        currentLayer,
        config.arrayProperty,
        config.xField,
        config.yField,
        config.includeZero,
        chartType,
    ])

    // Auto-load OFF layer or wait for an ON layer whose features are still fetching asynchronously
    useEffect(() => {
        let cancelled = false
        let timer = null
        if (
            currentLayer &&
            currentLayer.features.length === 0 &&
            typeof onEnsureLayerLoaded === 'function'
        ) {
            setLoadingLayer(true)
            let attempts = 0
            const checkLayer = () => {
                if (cancelled) return
                Promise.resolve(onEnsureLayerLoaded(currentLayer.name)).then(
                    (updated) => {
                        if (cancelled) return
                        if (Array.isArray(updated)) {
                            const fresh = updated.find(
                                (l) => l.name === currentLayer.name
                            )
                            if (fresh && fresh.features.length > 0) {
                                setLayers(updated)
                                const f = inspectLayerFields(
                                    fresh.features,
                                    fresh.layerData
                                )
                                setConfig((prev) =>
                                    buildDefaultConfigForType(
                                        prev.chartType || prev.type || 'scatter',
                                        f,
                                        { scope }
                                    )
                                )
                                setLoadingLayer(false)
                                return
                            }
                        }
                        attempts += 1
                        if (attempts < 20) {
                            timer = setTimeout(checkLayer, 350)
                        } else {
                            setLoadingLayer(false)
                        }
                    }
                )
            }
            checkLayer()
        }
        return () => {
            cancelled = true
            if (timer) clearTimeout(timer)
        }
    }, [currentLayer?.name]) // eslint-disable-line react-hooks/exhaustive-deps

    const compatList = useMemo(
        () => evaluateChartCompatibility({ fields, scope }),
        [fields, scope]
    )

    const primaryCharts = useMemo(() => {
        const order = [
            'scatter',
            'line',
            'bar',
            'histogram',
            'heatmap',
            'boxplot',
            'pie',
            'radar',
            'sunburst',
            'parallel',
            'sankey',
            'polar',
        ]
        const rankOf = (id) => {
            const idx = order.indexOf(id)
            return idx === -1 ? order.length : idx
        }
        const list = Array.isArray(compatList) ? [...compatList] : []
        return list.filter(Boolean).sort((a, b) => rankOf(a.id) - rankOf(b.id))
    }, [compatList])

    const pushLive = (nextCfg, nextScope, nextLayer = selectedLayerName) => {
        if (isEditMode && typeof onLiveChange === 'function') {
            onLiveChange({
                layerName: nextLayer,
                config: { ...nextCfg, scope: nextScope },
            })
        }
    }

    const handleScopeChange = (newScope) => {
        if (!newScope || (newScope === 'feature' && !hasLayerFeature)) return
        wantedFeatureScopeRef.current = newScope === 'feature'
        setScope(newScope)
        let nextCfg = { ...config, scope: newScope }
        // Reset auto-selected dataset/feature row source when returning to layer/viewport scope
        if (
            newScope !== 'feature' &&
            config.arrayProperty &&
            (config.arrayProperty === '_dataset.results' ||
                config.arrayProperty === '_geodataset.results')
        ) {
            const flatFields = inspectLayerFields(
                inspectionFeatures,
                currentLayer?.layerData,
                { arrayProperty: null }
            )
            nextCfg = buildDefaultConfigForType(chartType, flatFields, {
                scope: newScope,
                includeZero: config.includeZero,
            })
            delete nextCfg.arrayProperty
        }
        setConfig(nextCfg)
        pushLive(nextCfg, newScope)
    }

    const handleSelectChart = (ctId) => {
        const validFieldNames = new Set([
            ...(fields.all || []).map((f) => f.name),
            ...(fields.virtual || ['$lon', '$lat']),
        ])
        const targetSpec = getChartFieldSpec(ctId)
        const numCoordNames = new Set([
            ...(fields.numeric || []),
            ...(fields.virtual || ['$lon', '$lat']),
        ])
        const targetXValid =
            targetSpec.x?.pool === 'numCoord' ? numCoordNames : validFieldNames
        const targetYValid =
            targetSpec.y?.pool === 'numCoord' ? numCoordNames : validFieldNames
        const preserveX =
            config.xField && targetXValid.has(config.xField)
                ? config.xField
                : undefined
        const preserveY =
            config.yField &&
            targetYValid.has(config.yField) &&
            !(ctId === 'bar' && config.yField.startsWith('$'))
                ? config.yField
                : undefined
        const nextCfg = buildDefaultConfigForType(ctId, fields, {
            scope,
            xField: preserveX,
            yField: preserveY,
            arrayProperty: config.arrayProperty || undefined,
            includeZero: config.includeZero || undefined,
        })
        if (ctId === 'bar' && !preserveY) {
            delete nextCfg.yField
            nextCfg.aggregate = 'count'
        }
        if (
            (ctId === 'scatter' || ctId === 'line') &&
            nextCfg.xField &&
            nextCfg.xField === nextCfg.yField
        ) {
            const altX = (fields.numeric || []).find(
                (n) => n !== nextCfg.yField
            )
            if (altX) nextCfg.xField = altX
        }
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const handleFieldChange = (key, val) => {
        const cleanVal = val === '__none__' || !val ? undefined : val
        const nextCfg = { ...config, [key]: cleanVal }
        if (chartType === 'line' && key === 'yField') {
            if (Array.isArray(nextCfg.yFields) && nextCfg.yFields.length > 0) {
                const rest = nextCfg.yFields.filter((f) => f !== cleanVal)
                nextCfg.yFields = cleanVal ? [cleanVal, ...rest] : rest
                if (nextCfg.yFields.length <= 1) delete nextCfg.yFields
            }
        }
        if (chartType === 'line' && key === 'seriesField' && cleanVal) {
            delete nextCfg.yFields
            nextCfg.dualYAxis = false
        }
        if (chartType === 'bar' && key === 'yField') {
            nextCfg.aggregate = cleanVal
                ? nextCfg.aggregate && nextCfg.aggregate !== 'count'
                    ? nextCfg.aggregate
                    : 'mean'
                : 'count'
        }
        if (chartType === 'bar' && key === 'aggregate') {
            nextCfg.aggregate = cleanVal || 'mean'
        }
        if (chartType === 'pie' && key === 'valueField') {
            nextCfg.aggregate = cleanVal ? 'sum' : 'count'
        }
        if (chartType === 'polar') {
            if (key === 'angleField') nextCfg.xField = cleanVal
            if (key === 'valueField') nextCfg.yField = cleanVal
        }
        if (chartType === 'sunburst') {
            const prevH = Array.isArray(nextCfg.hierarchyFields)
                ? [...nextCfg.hierarchyFields]
                : [nextCfg.categoryField, nextCfg.subCategoryField].filter(Boolean)
            if (key === 'categoryField') {
                prevH[0] = cleanVal
            } else if (key === 'subCategoryField') {
                if (cleanVal) prevH[1] = cleanVal
                else prevH.splice(1, 1)
            }
            const cleaned = prevH.filter(Boolean)
            if (cleaned.length > 0) nextCfg.hierarchyFields = cleaned
        }
        if (chartType === 'sankey') {
            const prevS = Array.isArray(nextCfg.stageFields)
                ? [...nextCfg.stageFields]
                : [nextCfg.sourceField, nextCfg.targetField].filter(Boolean)
            if (key === 'sourceField') prevS[0] = cleanVal
            else if (key === 'targetField') prevS[1] = cleanVal
            nextCfg.stageFields = prevS.filter(Boolean)
            nextCfg.hierarchyFields = nextCfg.stageFields
        }
        if (key === 'groupBy') {
            nextCfg.categoryField = cleanVal
            nextCfg.xField = cleanVal
        }
        if (key === 'categoryField' && chartType !== 'sunburst') {
            nextCfg.groupBy = cleanVal
            nextCfg.xField = cleanVal
        }
        // Keep title synced for default ad-hoc titles
        const xVal =
            nextCfg.xField ||
            nextCfg.angleField ||
            nextCfg.sourceField ||
            nextCfg.valueField ||
            nextCfg.groupBy ||
            nextCfg.categoryField
        const yVal = nextCfg.yField || nextCfg.targetField
        if (!initialConfig?.title) {
            if (chartType === 'histogram' && xVal) {
                nextCfg.title = `${formatFieldLabel(xVal)} Distribution`
            } else if (xVal && yVal) {
                nextCfg.title = `${formatFieldLabel(xVal)} vs ${formatFieldLabel(yVal)}`
            }
        }
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const handleToggleMultiAxisField = (fieldName, checked) => {
        if (chartType === 'parallel') {
            const rawDims = Array.isArray(config.dimensions)
                ? config.dimensions
                : Array.isArray(config.fields)
                ? config.fields
                : (fields.numeric || []).slice(0, 6)
            const dimObjs = rawDims
                .map((d) =>
                    typeof d === 'string'
                        ? { field: d }
                        : d && typeof d === 'object' && d.field
                        ? d
                        : null
                )
                .filter(Boolean)
            let nextDims
            if (checked) {
                nextDims = dimObjs.some((d) => d.field === fieldName)
                    ? dimObjs
                    : [...dimObjs, { field: fieldName }]
            } else {
                nextDims = dimObjs.filter((d) => d.field !== fieldName)
            }
            if (nextDims.length < 2) return
            const nextCfg = {
                ...config,
                dimensions: nextDims,
                fields: nextDims.map((d) => d.field),
            }
            setConfig(nextCfg)
            pushLive(nextCfg, scope)
            return
        }
        const current = Array.isArray(config.fields)
            ? config.fields
            : Array.isArray(config.indicators)
            ? config.indicators
            : (fields.numeric || []).slice(0, 6)
        let next = checked
            ? Array.from(new Set([...current, fieldName]))
            : current.filter((f) => f !== fieldName)
        const minAxes = chartType === 'radar' ? 3 : 2
        if (next.length < minAxes) return
        const nextCfg = {
            ...config,
            fields: next,
            ...(chartType === 'radar' ? { indicators: next } : {}),
        }
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const fieldSpec = getChartFieldSpec(chartType)

    const canSwapXY = (() => {
        if (!['scatter', 'line', 'heatmap'].includes(chartType)) return false
        if (!fieldSpec.x || !fieldSpec.y) return false
        const curX = config[fieldSpec.x.key]
        const curY = config[fieldSpec.y.key]
        if (!curX || !curY) return false
        const numCoord = new Set([
            ...(fields.numeric || []),
            ...(fields.virtual || ['$lon', '$lat']),
        ])
        if (fieldSpec.y.pool === 'numCoord' && !numCoord.has(curX)) return false
        if (fieldSpec.x.pool === 'numCoord' && !numCoord.has(curY)) return false
        return true
    })()

    const handleSwapXY = () => {
        if (!canSwapXY) return
        const xKey = fieldSpec.x.key
        const yKey = fieldSpec.y.key
        const nextCfg = {
            ...config,
            [xKey]: config[yKey],
            [yKey]: config[xKey],
            xLabel: config.yLabel,
            yLabel: config.xLabel,
            xUnit: config.yUnit,
            yUnit: config.xUnit,
            invertX: Boolean(config.invertY),
            invertY: Boolean(config.invertX),
            xType: config.yType,
            yType: config.xType,
            xMin: config.yMin,
            xMax: config.yMax,
            yMin: config.xMin,
            yMax: config.xMax,
            referenceX: config.referenceY,
            referenceY: config.referenceX,
            ...(chartType === 'heatmap'
                ? { xBins: config.yBins, yBins: config.xBins }
                : {}),
        }
        ;[
            'xLabel',
            'yLabel',
            'xUnit',
            'yUnit',
            'xType',
            'yType',
            'xMin',
            'xMax',
            'yMin',
            'yMax',
            'referenceX',
            'referenceY',
            'xBins',
            'yBins',
        ].forEach((k) => {
            if (nextCfg[k] === undefined || nextCfg[k] === '') delete nextCfg[k]
        })
        if (!initialConfig?.title) {
            nextCfg.title = `${formatFieldLabel(nextCfg[xKey])} vs ${formatFieldLabel(
                nextCfg[yKey]
            )}`
        }
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const buildFieldOptions = (pool, optional, noneLabel = '(None)') => {
        let names = []
        if (pool === 'numCoord') {
            names = [...(fields.numeric || []), ...(fields.virtual || ['$lon', '$lat'])]
        } else if (pool === 'cat') {
            names = [...(fields.categorical || []), ...(fields.numeric || [])]
        } else {
            names = [
                ...(fields.numeric || []),
                ...(fields.categorical || []),
                ...(fields.temporal || []),
                ...(fields.virtual || ['$lon', '$lat']),
            ]
        }
        const unique = Array.from(new Set(names))
        const opts = unique.map((n) => {
            const badge = getFieldBadge(n, fields)
            const label = formatFieldLabel(n)
            return { value: n, label: badge ? `${label} (${badge})` : label }
        })
        if (optional) {
            return [{ value: '__none__', label: noneLabel }, ...opts]
        }
        return opts
    }

    // Re-filter features when map pans, zooms, or resizes while Viewport scope is active
    useEffect(() => {
        if (isEditMode || scope !== 'viewport' || !mapInstance?.on) return
        const onViewportChange = () => setViewportTick((t) => t + 1)
        mapInstance.on('moveend', onViewportChange)
        mapInstance.on('zoomend', onViewportChange)
        mapInstance.on('resize', onViewportChange)
        let ro = null
        const mapEl =
            typeof mapInstance.getContainer === 'function'
                ? mapInstance.getContainer()
                : null
        if (mapEl && typeof ResizeObserver !== 'undefined') {
            ro = new ResizeObserver(onViewportChange)
            ro.observe(mapEl)
        }
        return () => {
            if (typeof mapInstance.off === 'function') {
                mapInstance.off('moveend', onViewportChange)
                mapInstance.off('zoomend', onViewportChange)
                mapInstance.off('resize', onViewportChange)
            }
            if (ro) ro.disconnect()
        }
    }, [isEditMode, scope, mapInstance])

    const scopedFeatures = useMemo(() => {
        const allFeatures = currentLayer?.features || []
        if (allFeatures.length === 0) return []
        const bounds =
            scope === 'viewport' ? getMapViewportBounds(mapInstance) : null
        return selectScopedFeatures({
            scope,
            activeFeature: selectedFeature,
            layerFeatures: allFeatures,
            bounds,
        })
    }, [currentLayer, scope, selectedFeature, mapInstance, viewportTick]) // eslint-disable-line react-hooks/exhaustive-deps

    const featCount = scopedFeatures.length

    // Live ECharts graph — fills remaining vertical space above bottom options
    useEffect(() => {
        if (isEditMode) return
        const el = previewElRef.current
        if (!el) return
        if (!previewChartRef.current) {
            previewChartRef.current = echarts.init(el)
        }
        const chart = previewChartRef.current
        if (featCount === 0) {
            chart.clear()
            return
        }
        try {
            const rows = featuresToRows(scopedFeatures, config)
            const data = { kind: 'table', rows }
            const option = defaultGraphRegistry.buildOption(
                chartType,
                data,
                {},
                { ...config, title: '' }
            )
            if (option) {
                const isCartesian = Boolean(option.xAxis && option.yAxis)
                const chartOption = {
                    ...option,
                    title: undefined,
                    ...(isCartesian
                        ? {
                              grid: {
                                  ...(option.grid || {}),
                                  left: 60,
                                  right: option.visualMap ? 60 : 20,
                                  top: option.legend ? 36 : 20,
                                  bottom: Array.isArray(option.dataZoom) && option.dataZoom.length > 1 ? 68 : 44,
                                  containLabel: true,
                              },
                          }
                        : {}),
                }
                chart.setOption(chartOption, true)
                chart.resize()
            }
        } catch {
            chart.clear()
        }
    }, [isEditMode, scopedFeatures, config, chartType, featCount])

    // Keep ECharts canvas sized to fill available vertical space
    useEffect(() => {
        if (isEditMode) return
        const el = previewElRef.current
        if (!el || typeof ResizeObserver === 'undefined') return
        const ro = new ResizeObserver(() => {
            if (previewChartRef.current) {
                previewChartRef.current.resize()
            }
        })
        ro.observe(el)
        return () => ro.disconnect()
    }, [isEditMode])

    useEffect(() => {
        return () => {
            if (previewChartRef.current) {
                previewChartRef.current.dispose()
                previewChartRef.current = null
            }
        }
    }, [])

    const xOptions = fieldSpec.x
        ? buildFieldOptions(fieldSpec.x.pool, fieldSpec.x.optional)
        : []
    const yOptions = fieldSpec.y
        ? buildFieldOptions(fieldSpec.y.pool, fieldSpec.y.optional)
        : []
    const colorOptions = fieldSpec.color
        ? buildFieldOptions(
              fieldSpec.color.pool,
              true,
              fieldSpec.color.noneLabel || 'Match Map Style'
          )
        : []

    const rawX = fieldSpec.x ? config[fieldSpec.x.key] : null
    const rawY = fieldSpec.y ? config[fieldSpec.y.key] : null
    const xVal = fieldSpec.x
        ? rawX && xOptions.some((o) => o.value === rawX)
            ? rawX
            : fieldSpec.x.optional
            ? '__none__'
            : xOptions[0]?.value || ''
        : ''
    const yVal = fieldSpec.y
        ? rawY && yOptions.some((o) => o.value === rawY)
            ? rawY
            : fieldSpec.y.optional
            ? '__none__'
            : yOptions[0]?.value || ''
        : ''
    const colorVal = fieldSpec.color
        ? config[fieldSpec.color.key] &&
          colorOptions.some((o) => o.value === config[fieldSpec.color.key])
            ? config[fieldSpec.color.key]
            : '__none__'
        : '__none__'

    const activeMultiAxes = useMemo(() => {
        if (!fieldSpec.isMultiAxis) return []
        const raw =
            chartType === 'parallel' && Array.isArray(config.dimensions)
                ? config.dimensions
                : Array.isArray(config.fields)
                ? config.fields
                : Array.isArray(config.indicators)
                ? config.indicators
                : Array.isArray(config.dimensions)
                ? config.dimensions
                : (fields.numeric || []).slice(0, 6)
        return raw
            .map((item) =>
                typeof item === 'string'
                    ? item
                    : item && typeof item === 'object'
                    ? item.field || item.key || item.name
                    : null
            )
            .filter(Boolean)
    }, [
        fieldSpec.isMultiAxis,
        chartType,
        config.fields,
        config.indicators,
        config.dimensions,
        fields.numeric,
    ])

    return (
        <div className="viewerBuilderOptA">
            {/* Top Live Preview (Option A) */}
            {!isEditMode && (
                <div className="viewerBuilderPreviewPane">
                    <div className="viewerBuilderPreviewBar">
                        <span className="viewerBuilderPreviewTitle">
                            {config.title || `${chartType} Preview`}
                        </span>
                        {loadingLayer ? (
                            <Chip size="sm" variant="accent">
                                Loading…
                            </Chip>
                        ) : featCount > 0 ? (
                            <Chip size="sm" variant="success">
                                {featCount === 1
                                    ? '1 feature'
                                    : `${featCount} features`}
                            </Chip>
                        ) : (currentLayer?.features?.length || 0) > 0 &&
                          scope === 'viewport' ? (
                            <Chip size="sm" variant="warning">
                                0 in viewport
                            </Chip>
                        ) : (
                            <Chip size="sm" variant="warning">
                                No features loaded
                            </Chip>
                        )}
                    </div>
                    <div
                        ref={previewElRef}
                        className="viewerBuilderPreviewCanvas"
                    />
                </div>
            )}

            {/* Compact Controls Body (LayersTool .layerSettingsSection cards) */}
            <div className="viewerBuilderBody">
                {/* Card 1: Chart Type */}
                <div className="viewerLtSectionCard">
                    <div className="viewerLtSectionHead">
                        <h4 className="viewerLtSectionTitle">
                            <i className="mdi mdi-chart-scatter-plot mdi-14px viewerLtSectionIcon" />
                            <span>Chart Type</span>
                        </h4>
                    </div>
                    <div className="viewerLtSectionBody">
                        <div className="viewerBuilderPrimaryStrip">
                            {primaryCharts.map((ct) => {
                                const isSelected = ct.id === chartType
                                const isDisabled = ct.status === 'disabled'
                                return (
                                    <Button
                                        key={ct.id}
                                        variant={
                                            isSelected ? 'primary' : 'ghost'
                                        }
                                        size="sm"
                                        disabled={isDisabled}
                                        className={`viewerBuilderChartTile${
                                            isSelected ? ' active' : ''
                                        }`}
                                        onClick={() =>
                                            handleSelectChart(ct.id)
                                        }
                                    >
                                        <span
                                            className="viewerBuilderChartIcon"
                                            dangerouslySetInnerHTML={{
                                                __html:
                                                    CHART_ICONS[ct.id] ||
                                                    CHART_ICONS.scatter,
                                            }}
                                        />
                                        <span className="viewerBuilderChartLabel">
                                            {ct.label}
                                        </span>
                                    </Button>
                                )
                            })}
                        </div>
                    </div>
                </div>

                {/* Card 2: Axes & Encoding */}
                <div className="viewerLtSectionCard">
                    <div className="viewerLtSectionHead">
                        <h4 className="viewerLtSectionTitle">
                            <i className="mdi mdi-tune-variant mdi-14px viewerLtSectionIcon" />
                            <span>Axes &amp; Encoding</span>
                        </h4>
                    </div>
                    <div className="viewerLtSectionBody">
                        {/* Expandable Row Source (arrays, coord_properties, linked Postgres datasets) */}
                        {fields.rowSources && fields.rowSources.length > 0 && (
                            <div
                                className="viewerLtFieldRow"
                                title="Choose whether each plotted row is a whole feature or an expanded nested array, coordinate list, or linked dataset row"
                            >
                                <span className="viewerLtFieldLabel">
                                    Data Rows
                                </span>
                                <Select
                                    value={config.arrayProperty || '__none__'}
                                    onValueChange={handleArrayPropertyChange}
                                    options={[
                                        {
                                            value: '__none__',
                                            label: 'One row per feature',
                                        },
                                        ...fields.rowSources.map((rs) => ({
                                            value: rs.id,
                                            label: rs.label,
                                        })),
                                    ]}
                                    aria-label="Data Rows"
                                />
                            </div>
                        )}

                        {/* X Axis | Swap X/Y | Y Axis */}
                        {(fieldSpec.x || fieldSpec.y) && (
                            <div
                                className={
                                    fieldSpec.x && fieldSpec.y && canSwapXY
                                        ? 'viewerBuilderAxisSwapRow'
                                        : fieldSpec.x && fieldSpec.y
                                        ? 'viewerBuilderTwoCol'
                                        : 'viewerBuilderSingleAxis'
                                }
                            >
                                {fieldSpec.x && (
                                    <div
                                        className="viewerBuilderFieldCol"
                                        title={`Choose the feature property mapped to ${fieldSpec.x.label}`}
                                    >
                                        <span className="viewerBuilderLabel">
                                            {fieldSpec.x.label}
                                        </span>
                                        <Select
                                            value={xVal}
                                            onValueChange={(v) =>
                                                handleFieldChange(
                                                    fieldSpec.x.key,
                                                    v
                                                )
                                            }
                                            options={xOptions}
                                            aria-label={fieldSpec.x.label}
                                        />
                                    </div>
                                )}

                                {fieldSpec.x && fieldSpec.y && canSwapXY && (
                                    <Tooltip content="Swap X and Y axes">
                                        <IconButton
                                            size="sm"
                                            aria-label="Swap X and Y axes"
                                            className="viewerBuilderSwapBtn"
                                            onClick={handleSwapXY}
                                        >
                                            <i className="mdi mdi-swap-horizontal mdi-16px viewerSwapIconH" />
                                            <i className="mdi mdi-swap-vertical mdi-16px viewerSwapIconV" />
                                        </IconButton>
                                    </Tooltip>
                                )}

                                {fieldSpec.y && (
                                    <div
                                        className="viewerBuilderFieldCol"
                                        title={`Choose the feature property mapped to ${fieldSpec.y.label}`}
                                    >
                                        <span className="viewerBuilderLabel">
                                            {fieldSpec.y.label}
                                        </span>
                                        <Select
                                            value={yVal}
                                            onValueChange={(v) =>
                                                handleFieldChange(
                                                    fieldSpec.y.key,
                                                    v
                                                )
                                            }
                                            options={yOptions}
                                            aria-label={fieldSpec.y.label}
                                        />
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Multi-axis selector for Radar & Parallel */}
                        {fieldSpec.isMultiAxis &&
                            (fields.numeric || []).length > 0 && (
                                <div
                                    className="viewerBuilderFieldCol"
                                    title={`Select at least ${
                                        chartType === 'radar' ? 3 : 2
                                    } numeric fields to plot as axes on this multi-dimensional chart`}
                                >
                                    <span className="viewerBuilderLabel">
                                        Axes ({activeMultiAxes.length} selected,
                                        min {chartType === 'radar' ? 3 : 2})
                                    </span>
                                    <div className="viewerBuilderAxisChecks">
                                        {(fields.numeric || []).map((fname) => {
                                            const isChecked =
                                                activeMultiAxes.includes(fname)
                                            const minAxes =
                                                chartType === 'radar' ? 3 : 2
                                            return (
                                                <Checkbox
                                                    key={fname}
                                                    showCheck
                                                    checked={isChecked}
                                                    disabled={
                                                        isChecked &&
                                                        activeMultiAxes.length <=
                                                            minAxes
                                                    }
                                                    onCheckedChange={(
                                                        checked
                                                    ) =>
                                                        handleToggleMultiAxisField(
                                                            fname,
                                                            Boolean(checked)
                                                        )
                                                    }
                                                >
                                                    {formatFieldLabel(fname)}
                                                </Checkbox>
                                            )
                                        })}
                                    </div>
                                </div>
                            )}

                        {/* Color By row */}
                        {fieldSpec.color && (
                            <div
                                className="viewerLtFieldRow"
                                title={`Choose the feature property used for ${
                                    fieldSpec.color.label === 'Color'
                                        ? 'coloring points or series'
                                        : fieldSpec.color.label
                                }`}
                            >
                                <span className="viewerLtFieldLabel">
                                    {fieldSpec.color.label === 'Color'
                                        ? 'Color By'
                                        : fieldSpec.color.label}
                                </span>
                                <Select
                                    value={colorVal}
                                    onValueChange={(v) =>
                                        handleFieldChange(
                                            fieldSpec.color.key,
                                            v
                                        )
                                    }
                                    options={colorOptions}
                                    aria-label={fieldSpec.color.label}
                                />
                            </div>
                        )}

                        {/* Scope selector only when standalone (not docked under GraphActionBar) */}
                        {!isEditMode && (
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    Data Source
                                </span>
                                <Toggle.Group>
                                    <Tooltip content="Plot all features in this layer">
                                        <Toggle
                                            pressed={scope === 'layer'}
                                            onPressedChange={() =>
                                                handleScopeChange('layer')
                                            }
                                        >
                                            Entire layer
                                        </Toggle>
                                    </Tooltip>
                                    <Tooltip content="Plot only features inside current map bounds">
                                        <Toggle
                                            pressed={scope === 'viewport'}
                                            onPressedChange={() =>
                                                handleScopeChange('viewport')
                                            }
                                        >
                                            Map Viewport
                                        </Toggle>
                                    </Tooltip>
                                    <Tooltip
                                        content={
                                            hasLayerFeature
                                                ? 'Plot only the selected feature on this layer'
                                                : 'Select a feature on this layer first'
                                        }
                                    >
                                        <Toggle
                                            pressed={scope === 'feature'}
                                            disabled={!hasLayerFeature}
                                            onPressedChange={() => {
                                                if (hasLayerFeature) {
                                                    handleScopeChange('feature')
                                                }
                                            }}
                                        >
                                            Selected Feature
                                        </Toggle>
                                    </Tooltip>
                                </Toggle.Group>
                            </div>
                        )}

                        {/* Bar Aggregation Selector */}
                        {chartType === 'bar' && config.yField && (
                            <div
                                className="viewerLtFieldRow"
                                title="How multiple feature values in the same category are combined (average, sum, min, max, or count)"
                            >
                                <span className="viewerLtFieldLabel">
                                    Aggregate
                                </span>
                                <Select
                                    value={config.aggregate || 'mean'}
                                    onValueChange={(v) =>
                                        handleFieldChange('aggregate', v)
                                    }
                                    options={[
                                        {
                                            value: 'mean',
                                            label: 'Mean (Average)',
                                        },
                                        { value: 'sum', label: 'Sum' },
                                        { value: 'min', label: 'Min' },
                                        { value: 'max', label: 'Max' },
                                    ]}
                                    aria-label="Aggregate"
                                />
                            </div>
                        )}

                        {/* Axis Direction & Scale checkboxes */}
                        {['scatter', 'line', 'bar', 'boxplot', 'heatmap'].includes(
                            chartType
                        ) && (
                            <div className="viewerLtInvertRow">
                                {(chartType !== 'boxplot' || Boolean(config.groupBy || config.xField)) && (
                                    <span title="Reverse the horizontal axis direction (right-to-left)">
                                        <Checkbox
                                            showCheck
                                            checked={Boolean(config.invertX)}
                                            onCheckedChange={(checked) => {
                                                const nextCfg = {
                                                    ...config,
                                                    invertX: Boolean(checked),
                                                }
                                                setConfig(nextCfg)
                                                pushLive(nextCfg, scope)
                                            }}
                                        >
                                            Invert X
                                        </Checkbox>
                                    </span>
                                )}
                                <span title="Reverse the vertical axis direction (top-to-bottom, useful for depth profiles)">
                                    <Checkbox
                                        showCheck
                                        checked={Boolean(config.invertY)}
                                        onCheckedChange={(checked) => {
                                            const nextCfg = {
                                                ...config,
                                                invertY: Boolean(checked),
                                            }
                                            setConfig(nextCfg)
                                            pushLive(nextCfg, scope)
                                        }}
                                    >
                                        Invert Y
                                    </Checkbox>
                                </span>
                            </div>
                        )}

                        {/* Direct Include 0 on Y axis checkbox */}
                        {['scatter', 'line', 'boxplot'].includes(chartType) && (() => {
                            const incZeroDisabled =
                                config.yType === 'log' ||
                                (config.yMin != null && config.yMin !== '')
                            return (
                                <div
                                    className="viewerLtCheckRow"
                                    title={
                                        incZeroDisabled
                                            ? 'Disabled while Log scale or a fixed Min bound is set on the value axis'
                                            : 'Force the value axis baseline to include 0 instead of auto-fitting to the data range'
                                    }
                                >
                                    <Checkbox
                                        showCheck
                                        disabled={incZeroDisabled}
                                        checked={
                                            !incZeroDisabled &&
                                            Boolean(config.includeZero)
                                        }
                                        onCheckedChange={(checked) => {
                                            const nextCfg = {
                                                ...config,
                                                includeZero: Boolean(checked),
                                            }
                                            setConfig(nextCfg)
                                            pushLive(nextCfg, scope)
                                        }}
                                    >
                                        {chartType === 'boxplot' && config.horizontal
                                            ? 'Include 0 on value axis'
                                            : 'Include 0 on Y axis'}
                                    </Checkbox>
                                </div>
                            )
                        })()}

                        {hasLayerFeature && featureLabel && (
                            <div className="viewerBuilderStatusRow">
                                <Chip size="sm" variant="accent">
                                    Selected: {featureLabel}
                                    {featureLayerName
                                        ? ` (${
                                              L_.layers?.data?.[
                                                  featureLayerName
                                              ]?.display_name ||
                                              featureLayerName
                                          })`
                                        : ''}
                                </Chip>
                            </div>
                        )}
                    </div>
                </div>

                {/* Standalone default-collapsed More Options section */}
                {(() => {
                    const activeMoreCount = countActiveMoreOptions(
                        chartType,
                        config
                    )
                    return (
                        <div className="viewerLtSectionCard">
                            <Collapsible
                                open={moreOpen}
                                onOpenChange={setMoreOpen}
                            >
                                <Collapsible.Trigger
                                    className="viewerLtSectionHead viewerLtSectionHeadBtn"
                                    title="Expand additional scale, range, color, layout, and chart-specific options"
                                >
                                    <h4 className="viewerLtSectionTitle">
                                        <i className="mdi mdi-sliders-horizontal mdi-14px viewerLtSectionIcon" />
                                        <span>More Options</span>
                                        {activeMoreCount > 0 && (
                                            <span
                                                className="viewerAdvCountBadge"
                                                title={`${activeMoreCount} active option${
                                                    activeMoreCount === 1 ? '' : 's'
                                                }`}
                                            >
                                                {activeMoreCount}
                                            </span>
                                        )}
                                    </h4>
                                    <i
                                        className={`mdi mdi-chevron-${
                                            moreOpen ? 'up' : 'down'
                                        } mdi-16px`}
                                    />
                                </Collapsible.Trigger>
                                <Collapsible.Content className="viewerLtSectionBody">
                                    {fieldSpec.more?.length > 0 && (
                                        <div className="viewerBuilderTwoCol">
                                            {fieldSpec.more.map((f) => (
                                                <div
                                                    key={f.key}
                                                    className="viewerBuilderFieldCol"
                                                    title={
                                                        f.key === 'seriesField'
                                                            ? 'Group features into separate colored series and legend entries by this field'
                                                            : f.key === 'sizeField'
                                                            ? 'Scale point marker size proportionally to this numeric field'
                                                            : f.key === 'labelField'
                                                            ? 'Display this field as the feature label on the chart or tooltip'
                                                            : `Choose field for ${f.label}`
                                                    }
                                                >
                                                    <span className="viewerBuilderLabel">
                                                        {f.label}
                                                    </span>
                                                    <Select
                                                        value={
                                                            config[f.key] ||
                                                            '__none__'
                                                        }
                                                        onValueChange={(v) =>
                                                            handleFieldChange(
                                                                f.key,
                                                                v
                                                            )
                                                        }
                                                        options={buildFieldOptions(
                                                            f.pool,
                                                            true,
                                                            '(None)'
                                                        )}
                                                        aria-label={f.label}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                    {chartType === 'histogram' && (
                                        <div
                                            className="viewerLtFieldRow"
                                            title={
                                                config.binWidth != null &&
                                                config.binWidth !== ''
                                                    ? 'Disabled while a fixed Bin Width is set'
                                                    : 'Number of equal-width buckets to divide values into (Auto picks a count based on sample size)'
                                            }
                                        >
                                            <span className="viewerLtFieldLabel">
                                                Bins
                                            </span>
                                            <Select
                                                disabled={
                                                    config.binWidth != null &&
                                                    config.binWidth !== ''
                                                }
                                                value={
                                                    config.bins
                                                        ? String(config.bins)
                                                        : '__auto__'
                                                }
                                                onValueChange={(v) => {
                                                    const nextCfg = {
                                                        ...config,
                                                    }
                                                    if (v === '__auto__') {
                                                        delete nextCfg.bins
                                                    } else {
                                                        nextCfg.bins = Number(v)
                                                    }
                                                    setConfig(nextCfg)
                                                    pushLive(nextCfg, scope)
                                                }}
                                                options={[
                                                    {
                                                        value: '__auto__',
                                                        label: 'Auto',
                                                    },
                                                    {
                                                        value: '5',
                                                        label: '5 bins',
                                                    },
                                                    {
                                                        value: '8',
                                                        label: '8 bins',
                                                    },
                                                    {
                                                        value: '10',
                                                        label: '10 bins',
                                                    },
                                                    {
                                                        value: '15',
                                                        label: '15 bins',
                                                    },
                                                    {
                                                        value: '20',
                                                        label: '20 bins',
                                                    },
                                                    {
                                                        value: '30',
                                                        label: '30 bins',
                                                    },
                                                ]}
                                                aria-label="Histogram Bins"
                                            />
                                        </div>
                                    )}
                                    <GraphAdvancedOptions
                                        chartType={chartType}
                                        config={config}
                                        scope={scope}
                                        fields={fields}
                                        formatFieldLabel={formatFieldLabel}
                                        onUpdateConfig={(nextCfg) => {
                                            setConfig(nextCfg)
                                            pushLive(nextCfg, scope)
                                        }}
                                    />
                                </Collapsible.Content>
                            </Collapsible>
                        </div>
                    )
                })()}
            </div>
        </div>
    )
}
