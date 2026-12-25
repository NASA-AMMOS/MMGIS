import React, { useState, useEffect, useMemo, useRef } from 'react'
import * as echarts from 'echarts'
import {
    Button,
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
import { featuresToRows } from '../graph/GraphDataAdapters'
import defaultGraphRegistry from '../graph/GraphRegistry'

const PRIMARY_CHART_IDS = ['scatter', 'line', 'bar', 'histogram', 'boxplot']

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
                color: null,
                more: [],
            }
        case 'pie':
            return {
                x: { key: 'categoryField', label: 'Category', pool: 'cat' },
                y: { key: 'valueField', label: 'Value (opt.)', pool: 'numCoord', optional: true },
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
    featureLabel = null,
    featureLayerName = null,
    isEditMode = false,
    onEnsureLayerLoaded,
    onLiveChange,
    onApply,
    onCancel,
}) {
    const [layers, setLayers] = useState(initialLayers)
    const [loadingLayer, setLoadingLayer] = useState(false)
    const [showAllCharts, setShowAllCharts] = useState(false)
    const [moreOpen, setMoreOpen] = useState(false)
    const previewElRef = useRef(null)
    const previewChartRef = useRef(null)

    useEffect(() => {
        setLayers(initialLayers)
    }, [initialLayers])

    const [selectedLayerName, setSelectedLayerName] = useState(
        () => initialLayerName || initialLayers[0]?.name || ''
    )

    const currentLayer = useMemo(
        () => layers.find((l) => l.name === selectedLayerName) || layers[0] || null,
        [layers, selectedLayerName]
    )

    const fields = useMemo(
        () => inspectLayerFields(currentLayer?.features || [], currentLayer?.layerData),
        [currentLayer]
    )

    const [scope, setScope] = useState(() => {
        const s = initialConfig?.scope || 'layer'
        return s === 'feature' && !hasFeature ? 'layer' : s
    })

    useEffect(() => {
        if (scope === 'feature' && !hasFeature) {
            setScope('layer')
        }
    }, [hasFeature, scope])

    const [config, setConfig] = useState(() => {
        const type = initialConfig?.chartType || initialConfig?.type || 'scatter'
        return buildDefaultConfigForType(type, fields, {
            ...(initialConfig || {}),
            scope: initialConfig?.scope || 'layer',
        })
    })

    const chartType = config.chartType || config.type || 'scatter'

    // If initial chartType is outside the primary 5, auto-expand the chart drawer
    useEffect(() => {
        if (!PRIMARY_CHART_IDS.includes(chartType)) {
            setShowAllCharts(true)
        }
    }, [chartType])

    // Auto-load OFF layer when selected
    useEffect(() => {
        let cancelled = false
        if (
            currentLayer &&
            !currentLayer.on &&
            currentLayer.features.length === 0 &&
            typeof onEnsureLayerLoaded === 'function'
        ) {
            setLoadingLayer(true)
            Promise.resolve(onEnsureLayerLoaded(currentLayer.name))
                .then((updated) => {
                    if (cancelled) return
                    if (Array.isArray(updated)) {
                        setLayers(updated)
                        const fresh = updated.find((l) => l.name === currentLayer.name)
                        if (fresh) {
                            const f = inspectLayerFields(fresh.features, fresh.layerData)
                            setConfig((prev) =>
                                buildDefaultConfigForType(
                                    prev.chartType || prev.type || 'scatter',
                                    f,
                                    { scope }
                                )
                            )
                        }
                    }
                })
                .finally(() => {
                    if (!cancelled) setLoadingLayer(false)
                })
        }
        return () => {
            cancelled = true
        }
    }, [currentLayer?.name]) // eslint-disable-line react-hooks/exhaustive-deps

    const compatList = useMemo(
        () => evaluateChartCompatibility({ fields, scope }),
        [fields, scope]
    )

    const primaryCharts = useMemo(
        () =>
            PRIMARY_CHART_IDS.map((id) => compatList.find((c) => c.id === id)).filter(
                Boolean
            ),
        [compatList]
    )
    const extraCharts = useMemo(
        () => compatList.filter((c) => !PRIMARY_CHART_IDS.includes(c.id)),
        [compatList]
    )

    const pushLive = (nextCfg, nextScope, nextLayer = selectedLayerName) => {
        if (isEditMode && typeof onLiveChange === 'function') {
            onLiveChange({
                layerName: nextLayer,
                config: { ...nextCfg, scope: nextScope },
            })
        }
    }

    const handleLayerChange = (newName) => {
        if (!newName) return
        setSelectedLayerName(newName)
        const target = layers.find((l) => l.name === newName)
        const nextFields = inspectLayerFields(target?.features || [], target?.layerData)
        const nextCfg = buildDefaultConfigForType(chartType, nextFields, { scope })
        setConfig(nextCfg)
        pushLive(nextCfg, scope, newName)
    }

    const handleScopeChange = (newScope) => {
        if (!newScope || (newScope === 'feature' && !hasFeature)) return
        setScope(newScope)
        const nextCfg = { ...config, scope: newScope }
        setConfig(nextCfg)
        pushLive(nextCfg, newScope)
    }

    const handleSelectChart = (ctId) => {
        const nextCfg = buildDefaultConfigForType(ctId, fields, { scope })
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const handleFieldChange = (key, val) => {
        const cleanVal = val === '__none__' || !val ? undefined : val
        const nextCfg = { ...config, [key]: cleanVal }
        // Keep title synced for default ad-hoc titles
        const xVal = nextCfg.xField || nextCfg.valueField || nextCfg.groupBy || nextCfg.categoryField
        const yVal = nextCfg.yField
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

    const fieldSpec = getChartFieldSpec(chartType)

    const canSwapXY =
        Boolean(fieldSpec.x && fieldSpec.y) &&
        Boolean(config[fieldSpec.x.key]) &&
        Boolean(config[fieldSpec.y.key])

    const handleSwapXY = () => {
        if (!canSwapXY) return
        const xKey = fieldSpec.x.key
        const yKey = fieldSpec.y.key
        const nextCfg = {
            ...config,
            [xKey]: config[yKey],
            [yKey]: config[xKey],
        }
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

    const featCount = currentLayer?.features?.length || 0

    // Live ECharts mini-preview (Option A) — rendered in full-page Ad-Hoc Build mode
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
            const rows = featuresToRows(currentLayer?.features || [], config)
            const data = { kind: 'table', rows }
            const option = defaultGraphRegistry.buildOption(
                chartType,
                data,
                {},
                { ...config, title: '' }
            )
            if (option) {
                const compactOption = {
                    ...option,
                    title: undefined,
                    toolbox: undefined,
                    brush: undefined,
                    dataZoom: undefined,
                    grid: {
                        left: 44,
                        right: 16,
                        top: 14,
                        bottom: 34,
                        containLabel: false,
                    },
                }
                chart.setOption(compactOption, true)
                chart.resize()
            }
        } catch {
            chart.clear()
        }
    }, [isEditMode, currentLayer, config, chartType, featCount])

    useEffect(() => {
        return () => {
            if (previewChartRef.current) {
                previewChartRef.current.dispose()
                previewChartRef.current = null
            }
        }
    }, [])

    const layerOptions = layers.map((l) => ({
        value: l.name,
        label: l.on
            ? `${l.displayName} (${l.features.length})`
            : `${l.displayName} (off — loads on select)`,
    }))

    const xVal = fieldSpec.x ? config[fieldSpec.x.key] || '__none__' : '__none__'
    const yVal = fieldSpec.y ? config[fieldSpec.y.key] || '__none__' : '__none__'
    const colorVal = fieldSpec.color
        ? config[fieldSpec.color.key] || '__none__'
        : '__none__'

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
                                {featCount} features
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

            {/* Compact Controls Body */}
            <div className="viewerBuilderBody">
                {isEditMode && (
                    <div className="viewerBuilderHeader">
                        <span className="viewerBuilderTitle">Edit Graph (Live)</span>
                        <IconButton
                            icon="mdi-close"
                            size="sm"
                            variant="ghost"
                            aria-label="Close graph editor"
                            onClick={onCancel}
                        />
                    </div>
                )}

                {/* Chart Type Strip (5 core + More drawer) */}
                <div className="viewerBuilderSection">
                    <div className="viewerBuilderSectionRow">
                        <span className="viewerBuilderLabel">Chart Type</span>
                        {extraCharts.length > 0 && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="viewerBuilderMoreBtn"
                                onClick={() => setShowAllCharts((v) => !v)}
                            >
                                {showAllCharts
                                    ? 'Less ▴'
                                    : `More (${extraCharts.length}) ▾`}
                            </Button>
                        )}
                    </div>
                    <div className="viewerBuilderPrimaryStrip">
                        {primaryCharts.map((ct) => {
                            const isSelected = ct.id === chartType
                            const isDisabled = ct.status === 'disabled'
                            return (
                                <Tooltip
                                    key={ct.id}
                                    content={ct.reason || ct.label}
                                >
                                    <Button
                                        variant={isSelected ? 'primary' : 'ghost'}
                                        size="sm"
                                        disabled={isDisabled}
                                        className={`viewerBuilderChartTile${
                                            isSelected ? ' active' : ''
                                        }`}
                                        onClick={() => handleSelectChart(ct.id)}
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
                                </Tooltip>
                            )
                        })}
                    </div>
                    {showAllCharts && extraCharts.length > 0 && (
                        <div className="viewerBuilderPrimaryStrip viewerBuilderExtraStrip">
                            {extraCharts.map((ct) => {
                                const isSelected = ct.id === chartType
                                const isDisabled = ct.status === 'disabled'
                                return (
                                    <Tooltip
                                        key={ct.id}
                                        content={ct.reason || ct.label}
                                    >
                                        <Button
                                            variant={isSelected ? 'primary' : 'ghost'}
                                            size="sm"
                                            disabled={isDisabled}
                                            className={`viewerBuilderChartTile${
                                                isSelected ? ' active' : ''
                                            }`}
                                            onClick={() => handleSelectChart(ct.id)}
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
                                    </Tooltip>
                                )
                            })}
                        </div>
                    )}
                </div>

                {/* X Axis | Swap X/Y | Y Axis */}
                {(fieldSpec.x || fieldSpec.y) && (
                    <div
                        className={
                            fieldSpec.x && fieldSpec.y
                                ? 'viewerBuilderAxisSwapRow'
                                : 'viewerBuilderSingleAxis'
                        }
                    >
                        {fieldSpec.x && (
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    {fieldSpec.x.label}
                                </span>
                                <Select
                                    value={xVal}
                                    onValueChange={(v) =>
                                        handleFieldChange(fieldSpec.x.key, v)
                                    }
                                    options={buildFieldOptions(
                                        fieldSpec.x.pool,
                                        fieldSpec.x.optional
                                    )}
                                    aria-label={fieldSpec.x.label}
                                />
                            </div>
                        )}

                        {fieldSpec.x && fieldSpec.y && (
                            <Tooltip content="Swap X and Y axes">
                                <IconButton
                                    icon="mdi-swap-horizontal"
                                    size="sm"
                                    variant="secondary"
                                    disabled={!canSwapXY}
                                    aria-label="Swap X and Y axes"
                                    className="viewerBuilderSwapBtn"
                                    onClick={handleSwapXY}
                                />
                            </Tooltip>
                        )}

                        {fieldSpec.y && (
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    {fieldSpec.y.label}
                                </span>
                                <Select
                                    value={yVal}
                                    onValueChange={(v) =>
                                        handleFieldChange(fieldSpec.y.key, v)
                                    }
                                    options={buildFieldOptions(
                                        fieldSpec.y.pool,
                                        fieldSpec.y.optional
                                    )}
                                    aria-label={fieldSpec.y.label}
                                />
                            </div>
                        )}
                    </div>
                )}

                {/* Scope & Color Row */}
                <div className="viewerBuilderScopeColorRow">
                    <div className="viewerBuilderFieldCol">
                        <span className="viewerBuilderLabel">Scope</span>
                        <Toggle.Group
                            value={scope}
                            onValueChange={(val) => {
                                if (val) handleScopeChange(val)
                            }}
                        >
                            <Tooltip content="Plot all features in this layer">
                                <Toggle value="layer" size="sm">
                                    Layer
                                </Toggle>
                            </Tooltip>
                            <Tooltip content="Plot only features inside current map bounds">
                                <Toggle value="viewport" size="sm">
                                    Viewport
                                </Toggle>
                            </Tooltip>
                            <Tooltip
                                content={
                                    hasFeature
                                        ? 'Plot only the selected feature'
                                        : 'Select a feature on the map first'
                                }
                            >
                                <Toggle
                                    value="feature"
                                    size="sm"
                                    disabled={!hasFeature}
                                >
                                    Feature
                                </Toggle>
                            </Tooltip>
                        </Toggle.Group>
                    </div>

                    {fieldSpec.color && (
                        <div className="viewerBuilderFieldCol viewerBuilderColorCol">
                            <span className="viewerBuilderLabel">
                                {fieldSpec.color.label}
                            </span>
                            <Select
                                value={colorVal}
                                onValueChange={(v) =>
                                    handleFieldChange(fieldSpec.color.key, v)
                                }
                                options={buildFieldOptions(
                                    fieldSpec.color.pool,
                                    true,
                                    fieldSpec.color.noneLabel || 'Match Map Style'
                                )}
                                aria-label={fieldSpec.color.label}
                            />
                        </div>
                    )}
                </div>

                {hasFeature && featureLabel && (
                    <div className="viewerBuilderStatusRow">
                        <Chip size="sm" variant="accent">
                            Selected: {featureLabel}
                            {featureLayerName ? ` (${featureLayerName})` : ''}
                        </Chip>
                    </div>
                )}

                {/* Collapsible More Options (Size, Label, Layer) */}
                <Collapsible
                    open={moreOpen}
                    onOpenChange={setMoreOpen}
                    className="viewerBuilderCollapsible"
                >
                    <Collapsible.Trigger className="viewerBuilderCollapsibleTrigger">
                        <span>More Options (Layer, Size, Label)</span>
                        <i
                            className={`mdi mdi-chevron-${
                                moreOpen ? 'up' : 'down'
                            } mdi-14px`}
                        />
                    </Collapsible.Trigger>
                    <Collapsible.Content className="viewerBuilderCollapsibleContent">
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Source Layer</span>
                            <Select
                                value={selectedLayerName}
                                onValueChange={handleLayerChange}
                                options={layerOptions}
                                aria-label="Source layer"
                            />
                        </div>
                        {fieldSpec.more?.length > 0 && (
                            <div className="viewerBuilderTwoCol">
                                {fieldSpec.more.map((f) => (
                                    <div
                                        key={f.key}
                                        className="viewerBuilderFieldCol"
                                    >
                                        <span className="viewerBuilderLabel">
                                            {f.label}
                                        </span>
                                        <Select
                                            value={config[f.key] || '__none__'}
                                            onValueChange={(v) =>
                                                handleFieldChange(f.key, v)
                                            }
                                            options={buildFieldOptions(
                                                f.pool,
                                                true,
                                                '(Auto)'
                                            )}
                                            aria-label={f.label}
                                        />
                                    </div>
                                ))}
                            </div>
                        )}
                    </Collapsible.Content>
                </Collapsible>
            </div>

            {/* Sticky Bottom Footer */}
            <div className="viewerBuilderStickyFooter">
                <Button variant="ghost" size="sm" onClick={onCancel}>
                    Cancel
                </Button>
                <Button
                    variant="primary"
                    size="sm"
                    className="viewerBuilderPrimaryCta"
                    onClick={() =>
                        onApply({
                            layerName: selectedLayerName,
                            config: { ...config, scope },
                        })
                    }
                >
                    {isEditMode ? 'Done' : 'Open Full Graph →'}
                </Button>
            </div>
        </div>
    )
}
