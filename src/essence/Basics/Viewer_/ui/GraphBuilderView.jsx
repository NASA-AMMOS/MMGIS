import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import L_ from '../../Layers_/Layers_'
import {
    Button,
    Checkbox,
    Chip,
    Collapsible,
    IconButton,
    Select,
    Tooltip,
} from '../../../../design-system/components'
import {
    inspectLayerFields,
    evaluateChartCompatibility,
    buildDefaultConfigForType,
    CHART_ICONS,
    formatFieldLabel,
} from '../graph/GraphBuilder'
import GraphAdvancedOptions, {
    countActiveMoreOptions,
    OrderedFieldList,
} from './GraphAdvancedOptions'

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
                    label: 'Color By',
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
                    label: 'Color By',
                    pool: 'cat',
                    noneLabel: 'Single Series',
                },
                more: [],
            }
        case 'histogram':
            return {
                x: { key: 'valueField', label: 'Value Field', pool: 'numCoord' },
                y: null,
                color: {
                    key: 'seriesField',
                    label: 'Color By',
                    pool: 'cat',
                    noneLabel: 'Single Series',
                },
                more: [],
            }
        case 'bar':
            return {
                x: { key: 'groupBy', label: 'Category', pool: 'all' },
                y: { key: 'yField', label: 'Value (opt.)', pool: 'numCoord', optional: true },
                color: {
                    key: 'seriesField',
                    label: 'Color By',
                    pool: 'cat',
                    noneLabel: 'Match Map Style',
                },
                more: [],
            }
        case 'boxplot':
            return {
                x: { key: 'groupBy', label: 'Group By', pool: 'cat', optional: true },
                y: { key: 'valueField', label: 'Value Field', pool: 'numCoord' },
                color: {
                    key: 'seriesField',
                    label: 'Color By',
                    pool: 'cat',
                    noneLabel: 'None',
                },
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
        case 'sunburst':
            return {
                x: null,
                y: null,
                color: {
                    key: 'colorField',
                    label: 'Color By',
                    pool: 'all',
                    noneLabel: 'Category Palette',
                },
                more: [],
            }
        case 'sankey':
            return {
                x: null,
                y: null,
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
                    label: 'Color By (Intensity)',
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
    featureLabel = null,
    featureLayerName = null,
    isEditMode = true,
    isCustomGraph = false,
    datasetRows = null,
    onEnsureLayerLoaded,
    onLiveChange,
}) {
    const [layers, setLayers] = useState(initialLayers)
    const [moreOpen, setMoreOpen] = useState(false)
    const [fetchedDatasetRows, setFetchedDatasetRows] = useState(null)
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
        const next = initialConfig?.scope
        if (!next) return
        wantedFeatureScopeRef.current = next === 'feature'
        const resolved =
            next === 'feature' && !hasLayerFeature ? 'layer' : next
        setScope((prev) => (prev === resolved ? prev : resolved))
    }, [initialConfig?.scope, hasLayerFeature])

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
            {
                arrayProperty: initialConfig?.arrayProperty || null,
                source: initialConfig?.source || null,
                datasetRows: Array.isArray(datasetRows) ? datasetRows : null,
            }
        )
        const normalizedInit = {
            ...(initialConfig || {}),
            scope: initialConfig?.scope || 'layer',
        }
        if (type === 'boxplot' && !normalizedInit.valueField && normalizedInit.yField) {
            normalizedInit.valueField = normalizedInit.yField
        }
        return buildDefaultConfigForType(type, initFields, normalizedInit)
    })

    const primaryDataLink = useMemo(() => {
        const links = currentLayer?.layerData?.variables?.datasetLinks
        if (!Array.isArray(links)) return null
        return links.find((dl) => dl?.dataset && dl?.type !== 'images') || null
    }, [currentLayer])

    const targetDatasetName =
        config.dataset ||
        initialConfig?.dataset ||
        primaryDataLink?.dataset ||
        null

    useEffect(() => {
        if (
            !targetDatasetName ||
            (Array.isArray(datasetRows) && datasetRows.length > 0)
        ) {
            setFetchedDatasetRows(null)
            return
        }
        setFetchedDatasetRows(null)
        let cancelled = false
        const rootPath = window.mmgisglobal?.ROOT_PATH || ''
        fetch(
            `${rootPath}/api/datasets/download?layer=${encodeURIComponent(
                targetDatasetName
            )}`,
            { credentials: 'include' }
        )
            .then((r) => (r.ok ? r.json() : null))
            .then((payload) => {
                if (
                    !cancelled &&
                    payload?.status === 'success' &&
                    Array.isArray(payload.body)
                ) {
                    setFetchedDatasetRows(payload.body)
                }
            })
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [targetDatasetName, datasetRows])

    const effectiveDatasetRows = useMemo(() => {
        if (Array.isArray(datasetRows) && datasetRows.length > 0) {
            return datasetRows
        }
        if (Array.isArray(fetchedDatasetRows) && fetchedDatasetRows.length > 0) {
            return fetchedDatasetRows
        }
        return null
    }, [datasetRows, fetchedDatasetRows])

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
                source: config.source || null,
                datasetRows: effectiveDatasetRows,
            }),
        [
            inspectionFeatures,
            currentLayer,
            config.arrayProperty,
            config.source,
            effectiveDatasetRows,
        ]
    )

    const chartType = config.chartType || config.type || 'scatter'

    const handleArrayPropertyChange = useCallback(
        (nextVal) => {
            const arrayProperty =
                nextVal && nextVal !== '__none__' ? nextVal : null
            userChoseFlatRowsRef.current = !arrayProperty
            const usePostgresDataset =
                arrayProperty === '_dataset.results' && Boolean(primaryDataLink)
            const nextSource = usePostgresDataset ? 'dataset' : 'geojson'
            const nextFields = inspectLayerFields(
                inspectionFeatures,
                currentLayer?.layerData,
                {
                    arrayProperty: usePostgresDataset ? null : arrayProperty,
                    source: nextSource,
                    datasetRows: effectiveDatasetRows,
                }
            )
            const nextCfg = buildDefaultConfigForType(chartType, nextFields, {
                scope,
                source: nextSource,
                ...(usePostgresDataset
                    ? {
                          dataset: primaryDataLink.dataset,
                          joinKey: primaryDataLink.column,
                          featureJoinKey: primaryDataLink.prop,
                          idField: primaryDataLink.column,
                      }
                    : { arrayProperty }),
                includeZero: config.includeZero,
                enableBrush: config.enableBrush,
            })
            if (!arrayProperty || usePostgresDataset) {
                delete nextCfg.arrayProperty
            }
            if (!usePostgresDataset) {
                delete nextCfg.dataset
                delete nextCfg.joinKey
                delete nextCfg.featureJoinKey
            }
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
            config.enableBrush,
            primaryDataLink,
            effectiveDatasetRows,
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
                                return
                            }
                        }
                        attempts += 1
                        if (attempts < 20) {
                            timer = setTimeout(checkLayer, 350)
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
            'sunburst',
            'parallel',
            'sankey',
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
        const isSwitchingToTimeLine =
            ctId === 'line' &&
            (Boolean(config.layerTimeEnabled) ||
                (Array.isArray(fields.temporal) &&
                    fields.temporal.length > 0 &&
                    (!config.xField || config.xField.startsWith('$'))))
        const preserveX =
            !isSwitchingToTimeLine &&
            config.xField &&
            targetXValid.has(config.xField) &&
            !(
                ctId === 'line' &&
                !numCoordNames.has(config.xField) &&
                !(fields.temporal || []).includes(config.xField)
            )
                ? config.xField
                : undefined
        const preserveY =
            config.yField &&
            targetYValid.has(config.yField) &&
            !(ctId === 'bar' && config.yField.startsWith('$'))
                ? config.yField
                : undefined
        const nextCfg = buildDefaultConfigForType(ctId, fields, {
            chartType: config.chartType || config.type,
            scope,
            source: config.source || undefined,
            dataset: config.dataset || undefined,
            geodataset: config.geodataset || undefined,
            joinKey: config.joinKey || undefined,
            featureJoinKey: config.featureJoinKey || undefined,
            idField: config.idField || undefined,
            nodeIdField: config.nodeIdField || undefined,
            xField: preserveX,
            yField: preserveY,
            arrayProperty: config.arrayProperty || undefined,
            includeZero: config.includeZero || undefined,
            enableBrush: ['scatter', 'bar', 'histogram'].includes(ctId)
                ? config.enableBrush
                : undefined,
            layerTimeEnabled: config.layerTimeEnabled || undefined,
            timeField: config.timeField || undefined,
            endTimeField: config.endTimeField || undefined,
            temporalMode: config.temporalMode || undefined,
        })
        if (ctId === 'bar' && !preserveY) {
            delete nextCfg.yField
            nextCfg.aggregate = 'count'
            const groupField = nextCfg.groupBy || nextCfg.xField
            if (groupField) {
                nextCfg.title = `Count by ${formatFieldLabel(groupField)}`
            }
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
        // Clear stale admin axis labels when the underlying axis field changes
        if (
            key === 'xField' ||
            key === 'groupBy' ||
            key === 'categoryField' ||
            (chartType === 'histogram' && key === 'valueField')
        ) {
            delete nextCfg.xLabel
        }
        if (
            key === 'yField' ||
            (chartType === 'boxplot' && key === 'valueField')
        ) {
            delete nextCfg.yLabel
        }
        // Keep Scatter / Parallel Color By and Split By mutually exclusive
        if (chartType === 'scatter' || chartType === 'parallel') {
            if (key === 'colorField' && cleanVal) {
                delete nextCfg.seriesField
            } else if (key === 'seriesField' && cleanVal) {
                delete nextCfg.colorField
            }
        }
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
            nextCfg.sourceField ||
            nextCfg.valueField ||
            nextCfg.groupBy ||
            nextCfg.categoryField
        const yVal = nextCfg.yField || nextCfg.targetField
        const isAutoTitle =
            isCustomGraph ||
            !initialConfig?.title ||
            !config.title ||
            /^.+ (vs|by|over|×) .+$|^Count by .+$|^.+ Distribution$/.test(
                config.title
            )
        if (isAutoTitle) {
            if (chartType === 'histogram' && xVal) {
                nextCfg.title = `${formatFieldLabel(xVal)} Distribution`
            } else if (chartType === 'bar' && xVal) {
                nextCfg.title = yVal
                    ? `${formatFieldLabel(yVal)} by ${formatFieldLabel(xVal)}`
                    : `Count by ${formatFieldLabel(xVal)}`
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
        const minAxes = 2
        if (next.length < minAxes) return
        const nextCfg = {
            ...config,
            fields: next,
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

    const xOptions = fieldSpec.x
        ? buildFieldOptions(fieldSpec.x.pool, fieldSpec.x.optional)
        : []
    const yOptions = fieldSpec.y
        ? buildFieldOptions(
              fieldSpec.y.pool,
              fieldSpec.y.optional,
              fieldSpec.y.noneLabel || '(None)'
          )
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
                                    value={
                                        config.source === 'dataset'
                                            ? '_dataset.results'
                                            : config.arrayProperty || '__none__'
                                    }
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

                        {/* Multi-axis selector for Parallel */}
                        {fieldSpec.isMultiAxis &&
                            (fields.numeric || []).length > 0 && (
                                <div
                                    className="viewerBuilderFieldCol"
                                    title="Select at least 2 numeric fields to plot as axes on this multi-dimensional chart"
                                >
                                    <span className="viewerBuilderLabel">
                                        Axes ({activeMultiAxes.length} selected,
                                        min 2)
                                    </span>
                                    <div className="viewerBuilderAxisChecks">
                                        {[...(fields.numeric || [])]
                                            .sort((a, b) => a.localeCompare(b))
                                            .map((fname) => {
                                            const isChecked =
                                                activeMultiAxes.includes(fname)
                                            const minAxes = 2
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

                        {/* Sunburst unified Hierarchy Rings + promoted Size By */}
                        {chartType === 'sunburst' && (
                            <>
                                <OrderedFieldList
                                    label="Hierarchy Rings (1–5)"
                                    title="Order of nested rings from innermost (1) to outermost"
                                    fields={
                                        Array.isArray(config.hierarchyFields) &&
                                        config.hierarchyFields.length > 0
                                            ? config.hierarchyFields
                                            : [
                                                  config.categoryField,
                                                  config.subCategoryField,
                                              ].filter(Boolean)
                                    }
                                    allOptions={buildFieldOptions('cat')}
                                    minItems={1}
                                    maxItems={5}
                                    onChange={(next) => {
                                        const nextCfg = {
                                            ...config,
                                            hierarchyFields: next,
                                            categoryField: next[0],
                                            subCategoryField: next[1],
                                        }
                                        setConfig(nextCfg)
                                        pushLive(nextCfg, scope)
                                    }}
                                />
                                <div
                                    className="viewerLtFieldRow"
                                    title="Numeric field driving wedge size (Count if unset)"
                                >
                                    <span className="viewerLtFieldLabel">
                                        Size By
                                    </span>
                                    <Select
                                        value={config.valueField || '__none__'}
                                        onValueChange={(v) =>
                                            handleFieldChange('valueField', v)
                                        }
                                        options={buildFieldOptions(
                                            'numCoord',
                                            true,
                                            'Count'
                                        )}
                                        aria-label="Sunburst Size By"
                                    />
                                </div>
                            </>
                        )}

                        {/* Sankey unified Flow Stages */}
                        {chartType === 'sankey' && (
                            <OrderedFieldList
                                label="Flow Stages (2–5)"
                                title="Ordered columns from source (1) to final target stage"
                                fields={
                                    Array.isArray(config.stageFields) &&
                                    config.stageFields.length >= 2
                                        ? config.stageFields
                                        : [
                                              config.sourceField,
                                              config.targetField,
                                          ].filter(Boolean)
                                }
                                allOptions={buildFieldOptions('cat')}
                                minItems={2}
                                maxItems={5}
                                warnAdjacentDuplicates
                                onChange={(next) => {
                                    const nextCfg = {
                                        ...config,
                                        stageFields: next,
                                        hierarchyFields: next,
                                        sourceField: next[0],
                                        targetField: next[1],
                                    }
                                    setConfig(nextCfg)
                                    pushLive(nextCfg, scope)
                                }}
                            />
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

                        {/* Promoted Bar Sort & Horizontal */}
                        {chartType === 'bar' && (
                            <>
                                <div
                                    className="viewerLtFieldRow"
                                    title="Order categories by bar height or alphabetically"
                                >
                                    <span className="viewerLtFieldLabel">
                                        Sort
                                    </span>
                                    <Select
                                        value={config.sortBy || 'none'}
                                        onValueChange={(val) => {
                                            const nextCfg = {
                                                ...config,
                                                sortBy:
                                                    val === 'none'
                                                        ? undefined
                                                        : val,
                                            }
                                            setConfig(nextCfg)
                                            pushLive(nextCfg, scope)
                                        }}
                                        options={[
                                            { value: 'none', label: 'Default' },
                                            {
                                                value: 'valueDesc',
                                                label: 'Value ↓',
                                            },
                                            {
                                                value: 'valueAsc',
                                                label: 'Value ↑',
                                            },
                                            {
                                                value: 'nameAsc',
                                                label: 'Name A–Z',
                                            },
                                        ]}
                                        aria-label="Bar Sort"
                                    />
                                </div>
                                <div
                                    className="viewerLtCheckRow"
                                    title="Rotate bars horizontally — useful for long category names"
                                >
                                    <Checkbox
                                        showCheck
                                        checked={Boolean(config.horizontal)}
                                        onCheckedChange={(checked) => {
                                            const nextCfg = {
                                                ...config,
                                                horizontal: Boolean(checked),
                                            }
                                            setConfig(nextCfg)
                                            pushLive(nextCfg, scope)
                                        }}
                                    >
                                        Horizontal
                                    </Checkbox>
                                </div>
                            </>
                        )}

                        {/* Promoted Histogram Bins */}
                        {chartType === 'histogram' && (
                            <div
                                className="viewerLtFieldRow"
                                title={
                                    config.binWidth != null &&
                                    config.binWidth !== ''
                                        ? 'Disabled while a fixed Bin Width is set'
                                        : 'Number of equal-width buckets (Auto picks a count based on sample size)'
                                }
                            >
                                <span className="viewerLtFieldLabel">Bins</span>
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
                                            bins:
                                                v === '__auto__'
                                                    ? undefined
                                                    : Number(v),
                                        }
                                        setConfig(nextCfg)
                                        pushLive(nextCfg, scope)
                                    }}
                                    options={[
                                        { value: '__auto__', label: 'Auto' },
                                        { value: '5', label: '5 bins' },
                                        { value: '8', label: '8 bins' },
                                        { value: '10', label: '10 bins' },
                                        { value: '15', label: '15 bins' },
                                        { value: '20', label: '20 bins' },
                                        { value: '30', label: '30 bins' },
                                    ]}
                                    aria-label="Histogram Bins"
                                />
                            </div>
                        )}

                        {/* Promoted Heatmap Aggregation Selector */}
                        {chartType === 'heatmap' && config.valueField && (
                            <div
                                className="viewerLtFieldRow"
                                title="How multiple features landing in the same heatmap cell are aggregated"
                            >
                                <span className="viewerLtFieldLabel">
                                    Aggregate
                                </span>
                                <Select
                                    value={config.aggregate || 'mean'}
                                    onValueChange={(val) => {
                                        const nextCfg = {
                                            ...config,
                                            aggregate:
                                                val === 'mean'
                                                    ? undefined
                                                    : val,
                                        }
                                        setConfig(nextCfg)
                                        pushLive(nextCfg, scope)
                                    }}
                                    options={[
                                        {
                                            value: 'mean',
                                            label: 'Mean (Average)',
                                        },
                                        { value: 'sum', label: 'Sum' },
                                        { value: 'max', label: 'Max' },
                                        { value: 'count', label: 'Count' },
                                    ]}
                                    aria-label="Heatmap Aggregate"
                                />
                            </div>
                        )}

                        {/* Axis Direction checkbox — keep Invert Y on profile charts (Scatter/Line); others demoted to More Options */}
                        {['scatter', 'line'].includes(chartType) && (
                            <div className="viewerLtCheckRow">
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
                                        <i className="mdi mdi-tune mdi-14px viewerLtSectionIcon" />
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
                                    <GraphAdvancedOptions
                                        chartType={chartType}
                                        config={config}
                                        scope={scope}
                                        fields={fields}
                                        buildFieldOptions={buildFieldOptions}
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
