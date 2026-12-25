import React, { useState, useEffect, useMemo } from 'react'
import {
    Button,
    Select,
    Toggle,
    Tooltip,
    Chip,
} from '../../../../design-system/components'
import {
    inspectLayerFields,
    evaluateChartCompatibility,
    buildDefaultConfigForType,
    formatFieldLabel,
    CHART_ICONS,
} from '../graph/GraphBuilder'

const KIND_META = {
    number: { label: 'num', color: '#08aeea' },
    string: { label: 'text', color: '#dbb658' },
    time: { label: 'date', color: '#a78bfa' },
    coord: { label: 'coord', color: '#38d39f' },
    array: { label: 'list', color: '#f97316' },
}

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

    useEffect(() => {
        setLayers(initialLayers)
    }, [initialLayers])

    const defaultLayer = useMemo(() => {
        if (initialLayerName && layers.some((l) => l.name === initialLayerName)) {
            return initialLayerName
        }
        return (
            layers.find((l) => l.on && l.features.length > 0)?.name ||
            layers[0]?.name ||
            ''
        )
    }, [initialLayerName, layers])

    const [selectedLayerName, setSelectedLayerName] = useState(defaultLayer)
    const [scope, setScope] = useState(() => {
        const sc = initialConfig?.scope || 'layer'
        return sc === 'feature' && !hasFeature ? 'layer' : sc
    })

    const entry = useMemo(
        () => layers.find((l) => l.name === selectedLayerName) || null,
        [layers, selectedLayerName]
    )

    const fields = useMemo(
        () => inspectLayerFields(entry?.features || [], entry?.layerData),
        [entry]
    )

    const compat = useMemo(
        () =>
            evaluateChartCompatibility({
                fields,
                scope,
                hasFeature,
                isTemporal: Boolean(entry?.layerData?.time?.enabled),
            }),
        [fields, scope, hasFeature, entry]
    )

    const [config, setConfig] = useState(() => {
        if (initialConfig) {
            const chartType =
                initialConfig.chartType || initialConfig.type || 'scatter'
            return {
                ...initialConfig,
                chartType,
                type: chartType,
                source:
                    initialConfig.source && initialConfig.source !== 'features'
                        ? initialConfig.source
                        : 'geojson',
                scope:
                    initialConfig.scope === 'feature' && !hasFeature
                        ? 'layer'
                        : initialConfig.scope || 'layer',
            }
        }
        const firstType =
            compat.find((c) => c.status !== 'disabled')?.id || 'scatter'
        return buildDefaultConfigForType(firstType, fields, { scope })
    })

    useEffect(() => {
        if (!hasFeature && scope === 'feature') {
            setScope('layer')
            setConfig((prev) => ({ ...prev, scope: 'layer' }))
        }
    }, [hasFeature, scope])

    const pushLive = (nextCfg, nextScope = scope, nextLayer = selectedLayerName) => {
        if (isEditMode && typeof onLiveChange === 'function') {
            const chartType = nextCfg.chartType || nextCfg.type || 'scatter'
            onLiveChange({
                layerName: nextLayer,
                config: {
                    ...nextCfg,
                    chartType,
                    type: chartType,
                    source:
                        nextCfg.source && nextCfg.source !== 'features'
                            ? nextCfg.source
                            : 'geojson',
                    scope: nextScope,
                },
            })
        }
    }

    const handleLayerChange = async (nextName) => {
        setSelectedLayerName(nextName)
        let activeLayers = layers
        const picked = layers.find((l) => l.name === nextName)
        if (picked && !picked.on && typeof onEnsureLayerLoaded === 'function') {
            setLoadingLayer(true)
            const refreshed = await onEnsureLayerLoaded(nextName)
            if (Array.isArray(refreshed)) {
                setLayers(refreshed)
                activeLayers = refreshed
            }
            setLoadingLayer(false)
        }
        const updatedEntry = activeLayers.find((l) => l.name === nextName) || null
        const nextFields = inspectLayerFields(
            updatedEntry?.features || [],
            updatedEntry?.layerData
        )
        const nextCompat = evaluateChartCompatibility({
            fields: nextFields,
            scope,
            hasFeature,
            isTemporal: Boolean(updatedEntry?.layerData?.time?.enabled),
        })
        const firstType =
            nextCompat.find((c) => c.status !== 'disabled')?.id || 'scatter'
        const nextCfg = buildDefaultConfigForType(firstType, nextFields, { scope })
        setConfig(nextCfg)
    }

    const handleScopeChange = (nextScope) => {
        setScope(nextScope)
        const nextCfg = { ...config, scope: nextScope }
        setConfig(nextCfg)
        pushLive(nextCfg, nextScope)
    }

    const handleChartTypeSelect = (ctId) => {
        const nextCfg = buildDefaultConfigForType(ctId, fields, { scope })
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    const handleFieldChange = (key, val) => {
        const nextCfg = { ...config, [key]: val || undefined }
        setConfig(nextCfg)
        pushLive(nextCfg, scope)
    }

    if (layers.length === 0) {
        return (
            <div className="viewerGraphBuilder">
                <div className="viewerBuilderHeader">
                    <span className="viewerBuilderTitle">Build Graph</span>
                    {onCancel && (
                        <Button size="sm" variant="ghost" onClick={onCancel}>
                            ×
                        </Button>
                    )}
                </div>
                <div className="viewerBuilderEmpty">
                    No vector or query layers are available in this mission.
                </div>
            </div>
        )
    }

    const layerOptions = layers.map((l) => {
        const statusTxt =
            l.features.length > 0
                ? `${l.features.length} features`
                : l.on
                ? '0 features'
                : 'off — loads on select'
        return {
            value: l.name,
            label: `${l.displayName} (${statusTxt})`,
        }
    })

    const featureMatchesLayer =
        hasFeature &&
        (!featureLayerName || featureLayerName === selectedLayerName)

    const kindMap = new Map(fields.all.map((f) => [f.name, f.kind]))
    const baseFieldOptions = fields.all.map((f) => ({
        value: f.name,
        label: formatFieldLabel(f.name),
    }))

    const renderFieldRow = (label, key, allowEmpty = false) => {
        const cur = config?.[key] || ''
        const opts = allowEmpty
            ? [{ value: '', label: 'None' }, ...baseFieldOptions]
            : [...baseFieldOptions]
        if (cur && !opts.some((o) => o.value === cur)) {
            opts.push({ value: cur, label: formatFieldLabel(cur) })
        }
        const kind = kindMap.get(cur)
        const meta = kind ? KIND_META[kind] : null
        return (
            <div key={key} className="viewerBuilderFieldRow">
                <label className="viewerBuilderLabel">{label}</label>
                <Select
                    value={cur}
                    onValueChange={(v) => handleFieldChange(key, v)}
                    options={opts}
                    placeholder="Select field..."
                    aria-label={label}
                />
                {meta ? (
                    <Chip size="sm" color={meta.color}>
                        {meta.label}
                    </Chip>
                ) : (
                    <span className="viewerFieldTypeSpacer" />
                )}
            </div>
        )
    }

    const activeType = config?.chartType || config?.type || 'scatter'
    const count = entry?.features?.length || 0

    return (
        <div
            className={`viewerGraphBuilder${isEditMode ? ' editDocked' : ''}`}
        >
            <div className="viewerBuilderHeader">
                <span className="viewerBuilderTitle">
                    {isEditMode ? 'Edit Graph (Live Preview)' : 'Build Graph'}
                </span>
                {onCancel && (
                    <Button size="sm" variant="secondary" onClick={onCancel}>
                        {isEditMode ? 'Done' : '×'}
                    </Button>
                )}
            </div>

            {!isEditMode && (
                <div className="viewerBuilderRow">
                    <label className="viewerBuilderLabel">Layer</label>
                    <Select
                        value={selectedLayerName}
                        onValueChange={handleLayerChange}
                        options={layerOptions}
                        placeholder="Choose layer..."
                        aria-label="Layer"
                    />
                </div>
            )}

            <div className="viewerBuilderRow">
                <label className="viewerBuilderLabel">Scope</label>
                <div className="viewerBuilderScopeWrap">
                    <Toggle.Group>
                        <Tooltip
                            content="Plot all features in this layer"
                            placement="bottom"
                        >
                            <Toggle
                                pressed={scope === 'layer'}
                                onPressedChange={() => handleScopeChange('layer')}
                            >
                                Layer
                            </Toggle>
                        </Tooltip>
                        <Tooltip
                            content="Plot features visible inside the current map view"
                            placement="bottom"
                        >
                            <Toggle
                                pressed={scope === 'viewport'}
                                onPressedChange={() =>
                                    handleScopeChange('viewport')
                                }
                            >
                                Viewport
                            </Toggle>
                        </Tooltip>
                        <Tooltip
                            content={
                                featureMatchesLayer
                                    ? `Plot only the selected feature (${featureLabel || 'active'})`
                                    : hasFeature
                                    ? `Selected feature is from ${featureLayerName}`
                                    : 'Click a feature on the map to enable Feature scope'
                            }
                            placement="bottom"
                        >
                            <Toggle
                                pressed={scope === 'feature'}
                                disabled={!featureMatchesLayer}
                                onPressedChange={() => {
                                    if (featureMatchesLayer) {
                                        handleScopeChange('feature')
                                    }
                                }}
                            >
                                Feature
                            </Toggle>
                        </Tooltip>
                    </Toggle.Group>
                    {hasFeature && featureLabel && (
                        <Chip size="sm" variant="success" color="#38d39f">
                            {featureMatchesLayer
                                ? `Selected: ${featureLabel}`
                                : `${featureLabel} (${featureLayerName})`}
                        </Chip>
                    )}
                </div>
            </div>

            <div className="viewerBuilderSection">
                <div className="viewerBuilderSectionLabel">Chart Type</div>
                <div className="viewerChartCardGrid">
                    {compat.map((ct) => {
                        const isSel = activeType === ct.id
                        return (
                            <Tooltip
                                key={ct.id}
                                content={ct.reason}
                                placement="top"
                            >
                                <Button
                                    size="sm"
                                    variant={isSel ? 'primary' : 'secondary'}
                                    disabled={ct.status === 'disabled'}
                                    className={`viewerChartCardBtn${isSel ? ' selected' : ''}`}
                                    onClick={() => handleChartTypeSelect(ct.id)}
                                >
                                    <span
                                        className="viewerChartCardIcon"
                                        dangerouslySetInnerHTML={{
                                            __html: CHART_ICONS[ct.id] || '',
                                        }}
                                    />
                                    <span className="viewerChartCardName">
                                        {ct.label}
                                    </span>
                                </Button>
                            </Tooltip>
                        )
                    })}
                </div>
            </div>

            <div className="viewerBuilderSection">
                <div className="viewerBuilderSectionLabel">Fields</div>
                {activeType === 'scatter' && (
                    <>
                        {renderFieldRow('X Axis', 'xField', false)}
                        {renderFieldRow('Y Axis', 'yField', false)}
                        {renderFieldRow('Color By', 'colorField', true)}
                    </>
                )}
                {activeType === 'histogram' &&
                    renderFieldRow('Value', 'valueField', false)}
                {activeType === 'line' && (
                    <>
                        {renderFieldRow('X / Time', 'xField', false)}
                        {renderFieldRow('Y Axis', 'yField', false)}
                        {renderFieldRow('Series', 'seriesField', true)}
                    </>
                )}
                {activeType === 'bar' && (
                    <>
                        {renderFieldRow('Group By', 'groupBy', true)}
                        {renderFieldRow('Y Value', 'yField', true)}
                    </>
                )}
                {activeType === 'boxplot' && (
                    <>
                        {renderFieldRow('Category', 'categoryField', true)}
                        {renderFieldRow('Value', 'valueField', false)}
                    </>
                )}
                {activeType === 'pie' &&
                    renderFieldRow('Category', 'categoryField', false)}
                {activeType === 'polar' && (
                    <>
                        {renderFieldRow('Angle', 'xField', false)}
                        {renderFieldRow('Radius', 'yField', true)}
                    </>
                )}
                {activeType === 'heatmap' && (
                    <>
                        {renderFieldRow('X Axis', 'xField', false)}
                        {renderFieldRow('Y Axis', 'yField', false)}
                        {renderFieldRow('Value', 'valueField', true)}
                    </>
                )}
                {(activeType === 'radar' || activeType === 'parallel') && (
                    <div className="viewerBuilderHint">
                        Axes:{' '}
                        {(config.fields || [])
                            .map(formatFieldLabel)
                            .join(', ') || 'none'}
                    </div>
                )}
                {(activeType === 'sunburst' ||
                    activeType === 'treemap' ||
                    activeType === 'sankey') && (
                    <div className="viewerBuilderHint">
                        Levels:{' '}
                        {(config.hierarchyFields || []).join(' → ') || 'none'}
                    </div>
                )}
            </div>

            {!isEditMode && (
                <>
                    <Chip
                        size="md"
                        variant={
                            count > 0
                                ? 'success'
                                : loadingLayer
                                ? 'accent'
                                : 'warning'
                        }
                    >
                        {loadingLayer
                            ? 'Loading layer features...'
                            : count > 0
                            ? `Ready · ${count} ${count === 1 ? 'feature' : 'features'} available`
                            : entry?.on
                            ? 'This layer currently has 0 features loaded.'
                            : 'Layer is off — it will turn on when you plot.'}
                    </Chip>
                    <div className="viewerBuilderFooter">
                        <Button
                            variant="primary"
                            size="md"
                            style={{ width: '100%' }}
                            onClick={() => {
                                if (typeof onApply === 'function') {
                                    onApply({
                                        layerName: selectedLayerName,
                                        config: {
                                            ...config,
                                            chartType: activeType,
                                            type: activeType,
                                            source:
                                                config.source &&
                                                config.source !== 'features'
                                                    ? config.source
                                                    : 'geojson',
                                            scope,
                                        },
                                    })
                                }
                            }}
                        >
                            Plot Graph →
                        </Button>
                    </div>
                </>
            )}
        </div>
    )
}
