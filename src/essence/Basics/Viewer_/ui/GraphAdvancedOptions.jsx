import React from 'react'
import {
    Checkbox,
    IconButton,
    Select,
    TextInput,
} from '../../../../design-system/components'

const COLOR_RAMP_OPTIONS = [
    { value: 'default', label: 'Default (Blue → Yellow)' },
    { value: 'viridis', label: 'Viridis' },
    { value: 'plasma', label: 'Plasma' },
    { value: 'magma', label: 'Magma' },
    { value: 'diverging', label: 'Diverging (Blue–White–Red)' },
    { value: 'coolWarm', label: 'Cool–Warm' },
]

function parseOptionalNumber(raw) {
    if (raw === '' || raw == null) return undefined
    const n = Number(raw)
    return Number.isFinite(n) ? n : undefined
}

function normalizeDimEntry(entry) {
    if (typeof entry === 'string') return { field: entry }
    if (entry && typeof entry === 'object') {
        const field = String(entry.field || entry.key || entry.name || '').trim()
        return field ? { ...entry, field } : null
    }
    return null
}

function NumInput({ value, onChange, placeholder, ariaLabel }) {
    return (
        <TextInput
            type="number"
            step="any"
            className="viewerAdvNumInput"
            value={value != null && value !== '' ? String(value) : ''}
            placeholder={placeholder || 'Auto'}
            aria-label={ariaLabel}
            onChange={(e) => onChange(parseOptionalNumber(e.target.value))}
        />
    )
}

function OrderedFieldList({
    label,
    fields,
    allOptions,
    onChange,
    minItems = 2,
    maxItems = 5,
}) {
    const move = (idx, delta) => {
        const target = idx + delta
        if (target < 0 || target >= fields.length) return
        const next = [...fields]
        const [item] = next.splice(idx, 1)
        next.splice(target, 0, item)
        onChange(next)
    }
    const updateAt = (idx, val) => {
        const next = [...fields]
        next[idx] = val
        onChange(next)
    }
    const removeAt = (idx) => {
        if (fields.length <= minItems) return
        onChange(fields.filter((_, i) => i !== idx))
    }
    const addStage = () => {
        if (fields.length >= maxItems) return
        const unused = allOptions.find((o) => !fields.includes(o.value))
        const pick = unused?.value || allOptions[0]?.value
        if (pick) onChange([...fields, pick])
    }

    return (
        <div className="viewerAdvGroup">
            <div className="viewerAdvGroupHead">
                <span className="viewerAdvGroupTitle">{label}</span>
                {fields.length < maxItems && allOptions.length > 0 && (
                    <button
                        type="button"
                        className="viewerAdvMiniBtn"
                        onClick={addStage}
                    >
                        + Add
                    </button>
                )}
            </div>
            <div className="viewerAdvList">
                {fields.map((fname, idx) => (
                    <div key={`${idx}-${fname}`} className="viewerAdvListRow">
                        <span className="viewerAdvStepNum">{idx + 1}</span>
                        <Select
                            value={fname}
                            onValueChange={(v) => updateAt(idx, v)}
                            options={allOptions}
                            aria-label={`${label} ${idx + 1}`}
                        />
                        <IconButton
                            size="xs"
                            aria-label="Move up"
                            disabled={idx === 0}
                            onClick={() => move(idx, -1)}
                        >
                            <i className="mdi mdi-arrow-up mdi-14px" />
                        </IconButton>
                        <IconButton
                            size="xs"
                            aria-label="Move down"
                            disabled={idx === fields.length - 1}
                            onClick={() => move(idx, 1)}
                        >
                            <i className="mdi mdi-arrow-down mdi-14px" />
                        </IconButton>
                        <IconButton
                            size="xs"
                            aria-label="Remove"
                            disabled={fields.length <= minItems}
                            onClick={() => removeAt(idx)}
                        >
                            <i className="mdi mdi-close mdi-14px" />
                        </IconButton>
                    </div>
                ))}
            </div>
        </div>
    )
}

export default function GraphAdvancedOptions({
    chartType,
    config,
    fields,
    buildFieldOptions,
    formatFieldLabel,
    onUpdateConfig,
}) {
    const patch = (updates) => {
        const nextCfg = { ...config }
        for (const [k, v] of Object.entries(updates)) {
            if (v === undefined || v === null || v === '') {
                delete nextCfg[k]
            } else {
                nextCfg[k] = v
            }
        }
        onUpdateConfig(nextCfg)
    }

    const isCartesian = ['scatter', 'line', 'bar', 'histogram', 'boxplot'].includes(
        chartType
    )
    const supportsXRange = ['scatter', 'line'].includes(chartType)
    const supportsBrush = ['scatter', 'bar', 'histogram'].includes(chartType)
    const supportsColorRamp =
        chartType === 'heatmap' ||
        (['scatter', 'parallel', 'sunburst', 'treemap'].includes(chartType) &&
            Boolean(config.colorField))

    const catOptions = buildFieldOptions('cat', false)
    const allOptOptional = buildFieldOptions('all', true, '(None)')
    const catOptOptional = buildFieldOptions('cat', true, '(None)')
    const numOptOptional = buildFieldOptions('numCoord', true, '(None)')

    const activeHierarchy = (() => {
        if (Array.isArray(config.hierarchyFields) && config.hierarchyFields.length >= 2) {
            return config.hierarchyFields.filter(Boolean)
        }
        return [config.categoryField, config.subCategoryField].filter(Boolean)
    })()

    const activeStages = (() => {
        if (Array.isArray(config.stageFields) && config.stageFields.length >= 2) {
            return config.stageFields.filter(Boolean)
        }
        return [config.sourceField, config.targetField].filter(Boolean)
    })()

    const activeParallelDims = (() => {
        const raw = Array.isArray(config.dimensions)
            ? config.dimensions
            : Array.isArray(config.fields)
            ? config.fields
            : []
        return raw.map(normalizeDimEntry).filter(Boolean)
    })()

    const updateParallelDim = (idx, updater) => {
        const next = activeParallelDims.map((d, i) =>
            i === idx ? updater({ ...d }) : d
        )
        patch({
            dimensions: next,
            fields: next.map((d) => d.field),
        })
    }

    const moveParallelDim = (idx, delta) => {
        const target = idx + delta
        if (target < 0 || target >= activeParallelDims.length) return
        const next = [...activeParallelDims]
        const [item] = next.splice(idx, 1)
        next.splice(target, 0, item)
        patch({
            dimensions: next,
            fields: next.map((d) => d.field),
        })
    }

    const activeLineYFields = (() => {
        if (Array.isArray(config.yFields) && config.yFields.length > 0) {
            return config.yFields
        }
        return config.yField ? [config.yField] : []
    })()

    const toggleLineYField = (fname, checked) => {
        let next = checked
            ? Array.from(new Set([...activeLineYFields, fname]))
            : activeLineYFields.filter((f) => f !== fname)
        if (next.length === 0) return
        patch({
            yField: next[0],
            yFields: next.length > 1 ? next : undefined,
            dualYAxis: next.length >= 2 ? config.dualYAxis : undefined,
        })
    }

    return (
        <div className="viewerAdvRoot">
            {/* Cross-cutting Scale, Fixed Range, Reference Line, Brush */}
            {isCartesian && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">
                        Scale, Range &amp; Reference
                    </span>
                    <div className="viewerAdvCheckGrid">
                        {chartType === 'scatter' && (
                            <Checkbox
                                showCheck
                                checked={config.xType === 'log'}
                                onCheckedChange={(c) =>
                                    patch({ xType: c ? 'log' : undefined })
                                }
                            >
                                Log X
                            </Checkbox>
                        )}
                        <Checkbox
                            showCheck
                            checked={config.yType === 'log'}
                            onCheckedChange={(c) =>
                                patch({ yType: c ? 'log' : undefined })
                            }
                        >
                            Log Y
                        </Checkbox>
                        {supportsBrush && (
                            <Checkbox
                                showCheck
                                checked={Boolean(config.enableBrush)}
                                onCheckedChange={(c) =>
                                    patch({
                                        enableBrush: c ? true : undefined,
                                        ...(c ? { enableDataZoom: undefined } : {}),
                                    })
                                }
                            >
                                Drag-Select to Map
                            </Checkbox>
                        )}
                        {(chartType === 'scatter' || chartType === 'bar') && (
                            <Checkbox
                                showCheck
                                checked={Boolean(config.enableDataZoom)}
                                onCheckedChange={(c) =>
                                    patch({
                                        enableDataZoom: c ? true : undefined,
                                        ...(c && chartType === 'scatter'
                                            ? { enableBrush: undefined }
                                            : {}),
                                    })
                                }
                            >
                                Zoom / Pan
                            </Checkbox>
                        )}
                        {chartType === 'scatter' && (
                            <Checkbox
                                showCheck
                                checked={
                                    config.referenceLine === 'y=x' ||
                                    config.referenceLine === 'diagonal'
                                }
                                onCheckedChange={(c) =>
                                    patch({
                                        referenceLine: c ? 'y=x' : undefined,
                                    })
                                }
                            >
                                y = x Line
                            </Checkbox>
                        )}
                    </div>

                    <div className="viewerAdvNumGrid">
                        {supportsXRange && (
                            <>
                                <label className="viewerAdvMiniField">
                                    <span>X Min</span>
                                    <NumInput
                                        value={config.xMin}
                                        ariaLabel="X Axis Min"
                                        onChange={(v) => patch({ xMin: v })}
                                    />
                                </label>
                                <label className="viewerAdvMiniField">
                                    <span>X Max</span>
                                    <NumInput
                                        value={config.xMax}
                                        ariaLabel="X Axis Max"
                                        onChange={(v) => patch({ xMax: v })}
                                    />
                                </label>
                            </>
                        )}
                        <label className="viewerAdvMiniField">
                            <span>Y Min</span>
                            <NumInput
                                value={config.yMin}
                                ariaLabel="Y Axis Min"
                                onChange={(v) => patch({ yMin: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Y Max</span>
                            <NumInput
                                value={config.yMax}
                                ariaLabel="Y Axis Max"
                                onChange={(v) => patch({ yMax: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Ref Y</span>
                            <NumInput
                                value={config.referenceY}
                                placeholder="None"
                                ariaLabel="Reference Y Threshold"
                                onChange={(v) => patch({ referenceY: v })}
                            />
                        </label>
                        {supportsXRange && (
                            <label className="viewerAdvMiniField">
                                <span>Ref X</span>
                                <NumInput
                                    value={config.referenceX}
                                    placeholder="None"
                                    ariaLabel="Reference X Threshold"
                                    onChange={(v) => patch({ referenceX: v })}
                                />
                            </label>
                        )}
                    </div>
                </div>
            )}

            {/* Cross-cutting Color Ramp, Center & Limits */}
            {supportsColorRamp && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">
                        Color Ramp &amp; Limits
                    </span>
                    <div className="viewerLtFieldRow">
                        <span className="viewerLtFieldLabel">Ramp</span>
                        <Select
                            value={config.colorRamp || 'default'}
                            onValueChange={(v) =>
                                patch({
                                    colorRamp: v === 'default' ? undefined : v,
                                    colorRange: undefined,
                                })
                            }
                            options={COLOR_RAMP_OPTIONS}
                            aria-label="Color Ramp"
                        />
                    </div>
                    <div className="viewerAdvNumGrid viewerAdvThreeCol">
                        <label className="viewerAdvMiniField">
                            <span>Min</span>
                            <NumInput
                                value={config.colorMin}
                                ariaLabel="Color Scale Min"
                                onChange={(v) => patch({ colorMin: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Center</span>
                            <NumInput
                                value={config.centerAt}
                                placeholder="None"
                                ariaLabel="Color Scale Center"
                                onChange={(v) => patch({ centerAt: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Max</span>
                            <NumInput
                                value={config.colorMax}
                                ariaLabel="Color Scale Max"
                                onChange={(v) => patch({ colorMax: v })}
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* LINE-specific */}
            {chartType === 'line' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Line Options</span>
                    <div className="viewerLtFieldRow">
                        <span className="viewerLtFieldLabel">Step</span>
                        <Select
                            value={config.step || '__off__'}
                            onValueChange={(v) =>
                                patch({ step: v === '__off__' ? undefined : v })
                            }
                            options={[
                                { value: '__off__', label: 'Off (Linear)' },
                                { value: 'start', label: 'Step Start' },
                                { value: 'middle', label: 'Step Middle' },
                                { value: 'end', label: 'Step End' },
                            ]}
                            aria-label="Step Line Mode"
                        />
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.connectNulls)}
                            onCheckedChange={(c) =>
                                patch({ connectNulls: c ? true : undefined })
                            }
                        >
                            Connect Nulls
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={config.sampling === 'lttb'}
                            onCheckedChange={(c) =>
                                patch({ sampling: c ? 'lttb' : undefined })
                            }
                        >
                            LTTB Downsample
                        </Checkbox>
                        {activeLineYFields.length >= 2 && (
                            <Checkbox
                                showCheck
                                checked={Boolean(config.dualYAxis)}
                                onCheckedChange={(c) =>
                                    patch({ dualYAxis: c ? true : undefined })
                                }
                            >
                                Dual Y Axis
                            </Checkbox>
                        )}
                    </div>
                    {(fields?.numeric || []).length >= 2 && (
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">
                                Multi-Y Series ({activeLineYFields.length})
                            </span>
                            <div className="viewerBuilderAxisChecks">
                                {(fields.numeric || []).map((fname) => {
                                    const isChecked =
                                        activeLineYFields.includes(fname)
                                    return (
                                        <Checkbox
                                            key={fname}
                                            showCheck
                                            checked={isChecked}
                                            disabled={
                                                isChecked &&
                                                activeLineYFields.length <= 1
                                            }
                                            onCheckedChange={(c) =>
                                                toggleLineYField(
                                                    fname,
                                                    Boolean(c)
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
                </div>
            )}

            {/* BAR-specific */}
            {chartType === 'bar' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Bar Options</span>
                    <div className="viewerLtFieldRow">
                        <span className="viewerLtFieldLabel">Split By</span>
                        <Select
                            value={config.seriesField || '__none__'}
                            onValueChange={(v) =>
                                patch({
                                    seriesField:
                                        v === '__none__' ? undefined : v,
                                    ...(v === '__none__'
                                        ? { stack: undefined }
                                        : {}),
                                })
                            }
                            options={catOptOptional}
                            aria-label="Bar Split By"
                        />
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Sort</span>
                            <Select
                                value={config.sortBy || '__none__'}
                                onValueChange={(v) =>
                                    patch({
                                        sortBy:
                                            v === '__none__' ? undefined : v,
                                    })
                                }
                                options={[
                                    { value: '__none__', label: 'Default' },
                                    {
                                        value: 'valueDesc',
                                        label: 'Value (High → Low)',
                                    },
                                    {
                                        value: 'valueAsc',
                                        label: 'Value (Low → High)',
                                    },
                                    {
                                        value: 'nameAsc',
                                        label: 'Name (A → Z)',
                                    },
                                ]}
                                aria-label="Sort Bars"
                            />
                        </div>
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Top N</span>
                            <Select
                                value={
                                    config.topN ? String(config.topN) : '__all__'
                                }
                                onValueChange={(v) =>
                                    patch({
                                        topN:
                                            v === '__all__'
                                                ? undefined
                                                : Number(v),
                                    })
                                }
                                options={[
                                    { value: '__all__', label: 'All' },
                                    { value: '5', label: 'Top 5' },
                                    { value: '10', label: 'Top 10' },
                                    { value: '15', label: 'Top 15' },
                                    { value: '20', label: 'Top 20' },
                                    { value: '30', label: 'Top 30' },
                                ]}
                                aria-label="Top N Categories"
                            />
                        </div>
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.horizontal)}
                            onCheckedChange={(c) =>
                                patch({ horizontal: c ? true : undefined })
                            }
                        >
                            Horizontal
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showLabels)}
                            onCheckedChange={(c) =>
                                patch({ showLabels: c ? true : undefined })
                            }
                        >
                            Value Labels
                        </Checkbox>
                        {config.seriesField && (
                            <Checkbox
                                showCheck
                                checked={Boolean(config.stack)}
                                onCheckedChange={(c) =>
                                    patch({ stack: c ? true : undefined })
                                }
                            >
                                Stacked
                            </Checkbox>
                        )}
                    </div>
                </div>
            )}

            {/* HISTOGRAM-specific */}
            {chartType === 'histogram' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">
                        Histogram Options
                    </span>
                    <div className="viewerBuilderTwoCol">
                        <label className="viewerAdvMiniField">
                            <span>Bin Width</span>
                            <NumInput
                                value={config.binWidth}
                                placeholder="Auto"
                                ariaLabel="Histogram Bin Width"
                                onChange={(v) =>
                                    patch({
                                        binWidth: v != null && v > 0 ? v : undefined,
                                    })
                                }
                            />
                        </label>
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">
                                Stat Line
                            </span>
                            <Select
                                value={config.statLine || '__none__'}
                                onValueChange={(v) =>
                                    patch({
                                        statLine:
                                            v === '__none__' ? undefined : v,
                                    })
                                }
                                options={[
                                    { value: '__none__', label: 'None' },
                                    { value: 'mean', label: 'Mean' },
                                    { value: 'median', label: 'Median' },
                                    { value: 'both', label: 'Mean + Median' },
                                ]}
                                aria-label="Histogram Stat Marker"
                            />
                        </div>
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.percent)}
                            onCheckedChange={(c) =>
                                patch({ percent: c ? true : undefined })
                            }
                        >
                            Percent (%)
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showCatalogOverlay)}
                            onCheckedChange={(c) =>
                                patch({
                                    showCatalogOverlay: c ? true : undefined,
                                })
                            }
                        >
                            Full-Layer Overlay
                        </Checkbox>
                    </div>
                </div>
            )}

            {/* BOXPLOT-specific */}
            {chartType === 'boxplot' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Box Plot Options</span>
                    <div className="viewerAdvCheckGrid">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showOutliers)}
                            onCheckedChange={(c) =>
                                patch({ showOutliers: c ? true : undefined })
                            }
                        >
                            1.5×IQR Outliers
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showCounts)}
                            onCheckedChange={(c) =>
                                patch({ showCounts: c ? true : undefined })
                            }
                        >
                            Show Counts (n)
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={Boolean(config.horizontal)}
                            onCheckedChange={(c) =>
                                patch({ horizontal: c ? true : undefined })
                            }
                        >
                            Horizontal
                        </Checkbox>
                    </div>
                </div>
            )}

            {/* PIE-specific */}
            {chartType === 'pie' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Pie Options</span>
                    <div className="viewerAdvCheckGrid">
                        <Checkbox
                            showCheck
                            checked={config.donut !== false}
                            onCheckedChange={(c) =>
                                patch({ donut: c ? true : false })
                            }
                        >
                            Donut Ring
                        </Checkbox>
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showPercentLabels)}
                            onCheckedChange={(c) =>
                                patch({
                                    showPercentLabels: c ? true : undefined,
                                })
                            }
                        >
                            Value &amp; % Labels
                        </Checkbox>
                    </div>
                    <div className="viewerAdvNumGrid">
                        <label className="viewerAdvMiniField">
                            <span>Max Slices</span>
                            <NumInput
                                value={config.maxSlices}
                                placeholder="All"
                                ariaLabel="Max Pie Slices"
                                onChange={(v) => patch({ maxSlices: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Other &lt; %</span>
                            <NumInput
                                value={config.otherThreshold}
                                placeholder="Off"
                                ariaLabel="Other Slice Threshold Percent"
                                onChange={(v) => patch({ otherThreshold: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Min Angle°</span>
                            <NumInput
                                value={config.minAngle}
                                placeholder="0"
                                ariaLabel="Min Slice Angle"
                                onChange={(v) => patch({ minAngle: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Label Min°</span>
                            <NumInput
                                value={config.minShowLabelAngle}
                                placeholder="0"
                                ariaLabel="Min Label Angle"
                                onChange={(v) =>
                                    patch({ minShowLabelAngle: v })
                                }
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* RADAR-specific */}
            {chartType === 'radar' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Radar Options</span>
                    <div className="viewerBuilderTwoCol">
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Baseline</span>
                            <Select
                                value={config.baseline || '__none__'}
                                onValueChange={(v) =>
                                    patch({
                                        baseline:
                                            v === '__none__' ? undefined : v,
                                    })
                                }
                                options={[
                                    { value: '__none__', label: 'None' },
                                    { value: 'mean', label: 'Network Mean' },
                                    {
                                        value: 'median',
                                        label: 'Network Median',
                                    },
                                ]}
                                aria-label="Radar Baseline"
                            />
                        </div>
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Shape</span>
                            <Select
                                value={config.radarShape || 'polygon'}
                                onValueChange={(v) =>
                                    patch({
                                        radarShape:
                                            v === 'polygon' ? undefined : v,
                                    })
                                }
                                options={[
                                    { value: 'polygon', label: 'Polygon' },
                                    { value: 'circle', label: 'Circle' },
                                ]}
                                aria-label="Radar Shape"
                            />
                        </div>
                    </div>
                    <div className="viewerAdvNumGrid viewerAdvThreeCol">
                        <label className="viewerAdvMiniField">
                            <span>Max Items</span>
                            <NumInput
                                value={config.maxItems}
                                placeholder="12"
                                ariaLabel="Radar Max Features"
                                onChange={(v) => patch({ maxItems: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Axis Min</span>
                            <NumInput
                                value={config.indicatorMin}
                                ariaLabel="Radar Axis Min"
                                onChange={(v) => patch({ indicatorMin: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Axis Max</span>
                            <NumInput
                                value={config.indicatorMax}
                                ariaLabel="Radar Axis Max"
                                onChange={(v) => patch({ indicatorMax: v })}
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* PARALLEL-specific */}
            {chartType === 'parallel' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">
                        Parallel Axes &amp; Density
                    </span>
                    <div className="viewerAdvNumGrid">
                        <label className="viewerAdvMiniField">
                            <span>Line Opacity</span>
                            <NumInput
                                value={config.lineOpacity}
                                placeholder="0.65"
                                ariaLabel="Line Opacity"
                                onChange={(v) => patch({ lineOpacity: v })}
                            />
                        </label>
                        <label className="viewerAdvMiniField">
                            <span>Dim Opacity</span>
                            <NumInput
                                value={config.inactiveOpacity}
                                placeholder="0.22"
                                ariaLabel="Inactive Line Opacity"
                                onChange={(v) => patch({ inactiveOpacity: v })}
                            />
                        </label>
                    </div>
                    {activeParallelDims.length > 0 && (
                        <div className="viewerAdvDimList">
                            {activeParallelDims.map((dim, idx) => (
                                <div
                                    key={dim.field}
                                    className="viewerAdvDimCard"
                                >
                                    <div className="viewerAdvDimHead">
                                        <span className="viewerAdvDimName">
                                            {formatFieldLabel(dim.field)}
                                        </span>
                                        <div className="viewerAdvDimBtns">
                                            <IconButton
                                                size="xs"
                                                aria-label={`Move ${dim.field} up`}
                                                disabled={idx === 0}
                                                onClick={() =>
                                                    moveParallelDim(idx, -1)
                                                }
                                            >
                                                <i className="mdi mdi-arrow-up mdi-14px" />
                                            </IconButton>
                                            <IconButton
                                                size="xs"
                                                aria-label={`Move ${dim.field} down`}
                                                disabled={
                                                    idx ===
                                                    activeParallelDims.length -
                                                        1
                                                }
                                                onClick={() =>
                                                    moveParallelDim(idx, 1)
                                                }
                                            >
                                                <i className="mdi mdi-arrow-down mdi-14px" />
                                            </IconButton>
                                        </div>
                                    </div>
                                    <div className="viewerAdvDimRow">
                                        <Checkbox
                                            showCheck
                                            checked={Boolean(dim.inverse)}
                                            onCheckedChange={(c) =>
                                                updateParallelDim(idx, (d) => ({
                                                    ...d,
                                                    inverse: c ? true : undefined,
                                                }))
                                            }
                                        >
                                            Inv
                                        </Checkbox>
                                        <Checkbox
                                            showCheck
                                            checked={dim.type === 'log'}
                                            onCheckedChange={(c) =>
                                                updateParallelDim(idx, (d) => ({
                                                    ...d,
                                                    type: c ? 'log' : undefined,
                                                }))
                                            }
                                        >
                                            Log
                                        </Checkbox>
                                        <NumInput
                                            value={dim.min}
                                            placeholder="Min"
                                            ariaLabel={`${dim.field} Min`}
                                            onChange={(v) =>
                                                updateParallelDim(idx, (d) => ({
                                                    ...d,
                                                    min: v,
                                                }))
                                            }
                                        />
                                        <NumInput
                                            value={dim.max}
                                            placeholder="Max"
                                            ariaLabel={`${dim.field} Max`}
                                            onChange={(v) =>
                                                updateParallelDim(idx, (d) => ({
                                                    ...d,
                                                    max: v,
                                                }))
                                            }
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* POLAR-specific */}
            {chartType === 'polar' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">
                        Polar / Rose Options
                    </span>
                    <div className="viewerBuilderTwoCol">
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Sectors</span>
                            <Select
                                value={String(config.sectors || 16)}
                                onValueChange={(v) =>
                                    patch({ sectors: Number(v) })
                                }
                                options={[
                                    { value: '4', label: '4 sectors' },
                                    { value: '8', label: '8 sectors' },
                                    { value: '12', label: '12 sectors' },
                                    { value: '16', label: '16 (Compass)' },
                                    { value: '24', label: '24 sectors' },
                                    { value: '36', label: '36 sectors' },
                                ]}
                                aria-label="Polar Sector Count"
                            />
                        </div>
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">
                                Aggregate
                            </span>
                            <Select
                                value={config.aggregate || 'sum'}
                                onValueChange={(v) =>
                                    patch({
                                        aggregate:
                                            v === 'sum' ? undefined : v,
                                    })
                                }
                                options={[
                                    { value: 'sum', label: 'Sum' },
                                    { value: 'mean', label: 'Mean' },
                                    { value: 'max', label: 'Max' },
                                    { value: 'percent', label: 'Percent (%)' },
                                ]}
                                aria-label="Polar Sector Aggregate"
                            />
                        </div>
                    </div>
                    <div className="viewerLtFieldRow">
                        <span className="viewerLtFieldLabel">Stack By</span>
                        <Select
                            value={config.stackField || '__none__'}
                            onValueChange={(v) =>
                                patch({
                                    stackField:
                                        v === '__none__' ? undefined : v,
                                    ...(v === '__none__'
                                        ? { stackBins: undefined }
                                        : {}),
                                })
                            }
                            options={allOptOptional}
                            aria-label="Polar Stack Field"
                        />
                    </div>
                    {config.stackField && (
                        <label className="viewerAdvMiniField">
                            <span>Stack Bins (comma-separated, opt.)</span>
                            <TextInput
                                className="viewerAdvNumInput"
                                value={
                                    Array.isArray(config.stackBins)
                                        ? config.stackBins.join(', ')
                                        : ''
                                }
                                placeholder="e.g. 0, 5, 10, 20"
                                aria-label="Polar Stack Bins"
                                onChange={(e) => {
                                    const nums = e.target.value
                                        .split(',')
                                        .map((s) => Number(s.trim()))
                                        .filter((n) => Number.isFinite(n))
                                    patch({
                                        stackBins:
                                            nums.length >= 2 ? nums : undefined,
                                    })
                                }}
                            />
                        </label>
                    )}
                    <div className="viewerAdvNumGrid">
                        <label className="viewerAdvMiniField">
                            <span>Radius Max</span>
                            <NumInput
                                value={config.radiusMax}
                                ariaLabel="Polar Radius Max"
                                onChange={(v) => patch({ radiusMax: v })}
                            />
                        </label>
                        <div className="viewerAdvCheckCenter">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.touchingPetals)}
                                onCheckedChange={(c) =>
                                    patch({
                                        touchingPetals: c ? true : undefined,
                                    })
                                }
                            >
                                Touching Petals
                            </Checkbox>
                        </div>
                    </div>
                </div>
            )}

            {/* HEATMAP-specific */}
            {chartType === 'heatmap' && (
                <div className="viewerAdvGroup">
                    <span className="viewerAdvGroupTitle">Heatmap Options</span>
                    <div className="viewerLtFieldRow">
                        <span className="viewerLtFieldLabel">Aggregate</span>
                        <Select
                            value={config.aggregate || (config.valueField ? 'mean' : 'count')}
                            onValueChange={(v) => patch({ aggregate: v })}
                            options={[
                                { value: 'mean', label: 'Mean' },
                                { value: 'sum', label: 'Sum' },
                                { value: 'max', label: 'Max' },
                                { value: 'count', label: 'Count' },
                            ]}
                            aria-label="Heatmap Cell Aggregate"
                        />
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">X Bins</span>
                            <Select
                                value={
                                    config.xBins
                                        ? String(config.xBins)
                                        : '__auto__'
                                }
                                onValueChange={(v) =>
                                    patch({
                                        xBins:
                                            v === '__auto__'
                                                ? undefined
                                                : Number(v),
                                    })
                                }
                                options={[
                                    { value: '__auto__', label: 'Exact' },
                                    { value: '6', label: '6 bins' },
                                    { value: '8', label: '8 bins' },
                                    { value: '12', label: '12 bins' },
                                    { value: '16', label: '16 bins' },
                                    { value: '24', label: '24 bins' },
                                ]}
                                aria-label="Heatmap X Bins"
                            />
                        </div>
                        <div className="viewerBuilderFieldCol">
                            <span className="viewerBuilderLabel">Y Bins</span>
                            <Select
                                value={
                                    config.yBins
                                        ? String(config.yBins)
                                        : '__auto__'
                                }
                                onValueChange={(v) =>
                                    patch({
                                        yBins:
                                            v === '__auto__'
                                                ? undefined
                                                : Number(v),
                                    })
                                }
                                options={[
                                    { value: '__auto__', label: 'Exact' },
                                    { value: '6', label: '6 bins' },
                                    { value: '8', label: '8 bins' },
                                    { value: '12', label: '12 bins' },
                                    { value: '16', label: '16 bins' },
                                    { value: '24', label: '24 bins' },
                                ]}
                                aria-label="Heatmap Y Bins"
                            />
                        </div>
                    </div>
                    <Checkbox
                        showCheck
                        checked={Boolean(config.showLabels)}
                        onCheckedChange={(c) =>
                            patch({ showLabels: c ? true : undefined })
                        }
                    >
                        Show Cell Values
                    </Checkbox>
                </div>
            )}

            {/* SUNBURST-specific */}
            {chartType === 'sunburst' && (
                <>
                    <OrderedFieldList
                        label="Hierarchy Rings (2–5)"
                        fields={activeHierarchy}
                        allOptions={catOptions}
                        onChange={(next) =>
                            patch({
                                hierarchyFields: next,
                                categoryField: next[0],
                                subCategoryField: next[1],
                            })
                        }
                    />
                    <div className="viewerAdvGroup">
                        <span className="viewerAdvGroupTitle">
                            Sunburst Options
                        </span>
                        <div className="viewerLtFieldRow">
                            <span className="viewerLtFieldLabel">Color By</span>
                            <Select
                                value={config.colorField || '__none__'}
                                onValueChange={(v) =>
                                    patch({
                                        colorField:
                                            v === '__none__' ? undefined : v,
                                    })
                                }
                                options={allOptOptional}
                                aria-label="Sunburst Color By"
                            />
                        </div>
                        <div className="viewerBuilderTwoCol">
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">Sort</span>
                                <Select
                                    value={config.sort || 'desc'}
                                    onValueChange={(v) =>
                                        patch({ sort: v })
                                    }
                                    options={[
                                        { value: 'desc', label: 'Descending' },
                                        { value: 'asc', label: 'Ascending' },
                                        { value: 'none', label: 'Data Order' },
                                    ]}
                                    aria-label="Sunburst Sort"
                                />
                            </div>
                            <label className="viewerAdvMiniField">
                                <span>Min Label°</span>
                                <NumInput
                                    value={config.minLabelAngle}
                                    placeholder="8"
                                    ariaLabel="Sunburst Min Label Angle"
                                    onChange={(v) =>
                                        patch({ minLabelAngle: v })
                                    }
                                />
                            </label>
                        </div>
                    </div>
                </>
            )}

            {/* TREEMAP-specific */}
            {chartType === 'treemap' && (
                <>
                    <OrderedFieldList
                        label="Hierarchy Levels (2–5)"
                        fields={activeHierarchy}
                        allOptions={catOptions}
                        onChange={(next) =>
                            patch({
                                hierarchyFields: next,
                                categoryField: next[0],
                                subCategoryField: next[1],
                            })
                        }
                    />
                    <div className="viewerAdvGroup">
                        <span className="viewerAdvGroupTitle">
                            Treemap Options
                        </span>
                        <div className="viewerLtFieldRow">
                            <span className="viewerLtFieldLabel">
                                Color Metric
                            </span>
                            <Select
                                value={config.colorField || '__none__'}
                                onValueChange={(v) =>
                                    patch({
                                        colorField:
                                            v === '__none__' ? undefined : v,
                                    })
                                }
                                options={numOptOptional}
                                aria-label="Treemap Color Metric"
                            />
                        </div>
                        <div className="viewerBuilderTwoCol">
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    Leaf Depth
                                </span>
                                <Select
                                    value={
                                        config.leafDepth
                                            ? String(config.leafDepth)
                                            : '__all__'
                                    }
                                    onValueChange={(v) =>
                                        patch({
                                            leafDepth:
                                                v === '__all__'
                                                    ? undefined
                                                    : Number(v),
                                        })
                                    }
                                    options={[
                                        { value: '__all__', label: 'All' },
                                        { value: '1', label: '1 (Drill-down)' },
                                        { value: '2', label: '2 levels' },
                                        { value: '3', label: '3 levels' },
                                    ]}
                                    aria-label="Treemap Leaf Depth"
                                />
                            </div>
                            <div className="viewerAdvCheckCenter">
                                <Checkbox
                                    showCheck
                                    checked={Boolean(config.upperLabel)}
                                    onCheckedChange={(c) =>
                                        patch({
                                            upperLabel: c ? true : undefined,
                                        })
                                    }
                                >
                                    Parent Labels
                                </Checkbox>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* SANKEY-specific */}
            {chartType === 'sankey' && (
                <>
                    <OrderedFieldList
                        label="Flow Stages (2–5)"
                        fields={activeStages}
                        allOptions={catOptions}
                        onChange={(next) =>
                            patch({
                                stageFields: next,
                                hierarchyFields: next,
                                sourceField: next[0],
                                targetField: next[1],
                            })
                        }
                    />
                    <div className="viewerAdvGroup">
                        <span className="viewerAdvGroupTitle">
                            Sankey Options
                        </span>
                        <div className="viewerBuilderTwoCol">
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    Link Color
                                </span>
                                <Select
                                    value={config.linkColor || 'gradient'}
                                    onValueChange={(v) =>
                                        patch({
                                            linkColor:
                                                v === 'gradient'
                                                    ? undefined
                                                    : v,
                                        })
                                    }
                                    options={[
                                        { value: 'gradient', label: 'Gradient' },
                                        { value: 'source', label: 'Source' },
                                        { value: 'target', label: 'Target' },
                                    ]}
                                    aria-label="Sankey Link Color"
                                />
                            </div>
                            <div className="viewerBuilderFieldCol">
                                <span className="viewerBuilderLabel">
                                    Orientation
                                </span>
                                <Select
                                    value={config.orient || 'horizontal'}
                                    onValueChange={(v) =>
                                        patch({
                                            orient:
                                                v === 'horizontal'
                                                    ? undefined
                                                    : v,
                                        })
                                    }
                                    options={[
                                        {
                                            value: 'horizontal',
                                            label: 'Horizontal',
                                        },
                                        {
                                            value: 'vertical',
                                            label: 'Vertical',
                                        },
                                    ]}
                                    aria-label="Sankey Orientation"
                                />
                            </div>
                        </div>
                        <div className="viewerLtFieldRow">
                            <span className="viewerLtFieldLabel">
                                Max / Stage
                            </span>
                            <Select
                                value={String(config.maxNodesPerStage || 18)}
                                onValueChange={(v) =>
                                    patch({
                                        maxNodesPerStage: Number(v),
                                    })
                                }
                                options={[
                                    { value: '8', label: '8 nodes' },
                                    { value: '12', label: '12 nodes' },
                                    { value: '18', label: '18 nodes (Default)' },
                                    { value: '30', label: '30 nodes' },
                                    { value: '50', label: '50 nodes' },
                                ]}
                                aria-label="Sankey Max Nodes Per Stage"
                            />
                        </div>
                    </div>
                </>
            )}
        </div>
    )
}
