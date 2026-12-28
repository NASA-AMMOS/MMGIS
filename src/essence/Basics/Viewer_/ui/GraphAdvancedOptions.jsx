import React, { useEffect, useMemo, useState } from 'react'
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

function NumInput({ value, onChange, placeholder, ariaLabel, disabled, min, max, step }) {
    return (
        <TextInput
            type="number"
            step={step != null ? step : 'any'}
            min={min}
            max={max}
            disabled={disabled}
            className="viewerAdvNumInput"
            value={value != null && value !== '' ? String(value) : ''}
            placeholder={placeholder || 'Auto'}
            aria-label={ariaLabel}
            onChange={(e) => {
                const n = parseOptionalNumber(e.target.value)
                if (n != null && min != null && n < min) return onChange(min)
                if (n != null && max != null && n > max) return onChange(max)
                onChange(n)
            }}
        />
    )
}

function OrderedFieldList({
    label,
    title,
    fields,
    allOptions,
    onChange,
    minItems = 2,
    maxItems = 5,
    warnAdjacentDuplicates = false,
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

    const hasAdjacentDup =
        warnAdjacentDuplicates &&
        fields.some((f, i) => i > 0 && f && f === fields[i - 1])

    return (
        <div className="viewerAdvBlock">
            <div className="viewerAdvSubheadRow" title={title}>
                <span className="viewerAdvSubhead">{label}</span>
                {fields.length < maxItems && allOptions.length > 0 && (
                    <button
                        type="button"
                        className="viewerAdvMiniBtn"
                        onClick={addStage}
                        title={`Add another ${label.toLowerCase()} level`}
                    >
                        + Add
                    </button>
                )}
            </div>
            <div className="viewerAdvOrderList">
                {fields.map((f, idx) => (
                    <div key={`${idx}-${f}`} className="viewerAdvOrderRow">
                        <span className="viewerAdvOrderIdx">{idx + 1}</span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={f || ''}
                            onValueChange={(val) => updateAt(idx, val)}
                            options={allOptions}
                            aria-label={`${label} ${idx + 1}`}
                        />
                        <IconButton
                            size="xs"
                            variant="ghost"
                            icon="mdi-arrow-up"
                            aria-label="Move up"
                            title="Move level earlier"
                            disabled={idx === 0}
                            onClick={() => move(idx, -1)}
                        />
                        <IconButton
                            size="xs"
                            variant="ghost"
                            icon="mdi-arrow-down"
                            aria-label="Move down"
                            title="Move level later"
                            disabled={idx === fields.length - 1}
                            onClick={() => move(idx, 1)}
                        />
                        <IconButton
                            size="xs"
                            variant="ghost"
                            icon="mdi-close"
                            aria-label="Remove"
                            title="Remove this level"
                            disabled={fields.length <= minItems}
                            onClick={() => removeAt(idx)}
                        />
                    </div>
                ))}
            </div>
            {hasAdjacentDup && (
                <div className="viewerAdvNote">
                    Adjacent stages use the same field — choose distinct fields for meaningful flows.
                </div>
            )}
        </div>
    )
}

export function countActiveMoreOptions(chartType, config = {}) {
    if (!config || typeof config !== 'object') return 0
    let n = 0
    const isNum = (v) => v != null && v !== '' && Number.isFinite(Number(v))
    const hasArr = (a, minLen = 1) => Array.isArray(a) && a.length >= minLen

    // Cross-cutting More Options fields
    if (config.seriesField && ['scatter', 'bar', 'boxplot', 'parallel'].includes(chartType)) n++
    if (config.sizeField && chartType === 'scatter') n++
    if (config.labelField && ['scatter', 'parallel'].includes(chartType)) n++

    // Scale, range, reference
    if (config.xType === 'log') n++
    if (config.yType === 'log') n++
    if (isNum(config.xMin)) n++
    if (isNum(config.xMax)) n++
    if (isNum(config.yMin)) n++
    if (isNum(config.yMax)) n++
    if (isNum(config.referenceX)) n++
    if (isNum(config.referenceY)) n++
    if (config.referenceLine === 'y=x') n++

    // Color ramp & limits
    if (config.colorRamp && config.colorRamp !== 'default') n++
    if (isNum(config.centerAt)) n++
    if (isNum(config.colorMin)) n++
    if (isNum(config.colorMax)) n++

    // Interaction modes
    if (config.enableBrush) n++
    if (config.enableDataZoom) n++

    // Per-chart options
    if (chartType === 'line') {
        if (hasArr(config.yFields, 2)) n++
        if (config.dualYAxis) n++
        if (config.smooth) n++
        if (config.area) n++
        if (config.connectNulls) n++
        if (config.step && config.step !== 'none') n++
        if (config.sampling === 'lttb') n++
    }
    if (chartType === 'bar') {
        if (config.sortBy && config.sortBy !== 'none') n++
        if (isNum(config.topN)) n++
        if (config.horizontal) n++
        if (config.stack) n++
        if (config.showLabels) n++
    }
    if (chartType === 'histogram') {
        if (isNum(config.bins)) n++
        if (isNum(config.binWidth)) n++
        if (config.percent) n++
        if (config.showCatalogOverlay) n++
        if (config.statLine && config.statLine !== 'none') n++
    }
    if (chartType === 'boxplot') {
        if (config.horizontal) n++
        if (config.showOutliers) n++
        if (config.showCounts) n++
    }
    if (chartType === 'pie') {
        if (config.donut) n++
        if (config.sort && config.sort !== 'none') n++
        if (config.showPercentLabels) n++
        if (isNum(config.maxSlices)) n++
        if (isNum(config.otherThreshold)) n++
        if (isNum(config.minAngle)) n++
        if (isNum(config.minShowLabelAngle)) n++
    }
    if (chartType === 'radar') {
        if (config.baseline && config.baseline !== 'none') n++
        if (config.radarShape === 'circle') n++
        if (isNum(config.maxItems)) n++
        if (isNum(config.indicatorMin)) n++
        if (isNum(config.indicatorMax)) n++
    }
    if (chartType === 'parallel') {
        if (isNum(config.lineOpacity)) n++
        if (isNum(config.inactiveOpacity)) n++
        if (
            Array.isArray(config.dimensions) &&
            config.dimensions.some(
                (d) =>
                    d &&
                    typeof d === 'object' &&
                    (d.inverse || d.type === 'log' || isNum(d.min) || isNum(d.max))
            )
        ) {
            n++
        }
    }
    if (chartType === 'polar') {
        if (config.sectors && Number(config.sectors) !== 16) n++
        if (config.aggregate && config.aggregate !== 'sum') n++
        if (config.stackField) n++
        if (hasArr(config.stackBins, 2)) n++
        if (isNum(config.radiusMax)) n++
        if (config.touchingPetals) n++
    }
    if (chartType === 'heatmap') {
        if (config.aggregate && config.aggregate !== 'mean') n++
        if (isNum(config.xBins)) n++
        if (isNum(config.yBins)) n++
        if (config.showLabels) n++
    }
    if (chartType === 'sunburst') {
        if (hasArr(config.hierarchyFields, 3)) n++
        if (config.colorField) n++
        if (config.sort && config.sort !== 'desc') n++
        if (isNum(config.minLabelAngle)) n++
    }
    if (chartType === 'sankey') {
        if (hasArr(config.stageFields, 3)) n++
        if (config.linkColor && config.linkColor !== 'gradient') n++
        if (config.orient === 'vertical') n++
        if (isNum(config.maxNodesPerStage)) n++
    }
    return n
}

export default function GraphAdvancedOptions({
    chartType,
    config,
    scope,
    fields = {},
    formatFieldLabel = (k) => k,
    onUpdateConfig,
}) {
    const onPatch = (patch) => {
        if (!onUpdateConfig) return
        const next = { ...config, ...patch }
        Object.keys(patch).forEach((k) => {
            if (patch[k] === undefined) delete next[k]
        })
        onUpdateConfig(next)
    }

    const numericList = useMemo(
        () => [...(fields.numeric || []), ...(fields.virtual || ['$lon', '$lat'])],
        [fields.numeric, fields.virtual]
    )
    const numFieldSet = useMemo(() => new Set(numericList), [numericList])

    const numOptions = useMemo(
        () =>
            (fields.numeric || []).map((k) => ({
                value: k,
                label: formatFieldLabel(k),
            })),
        [fields.numeric, formatFieldLabel]
    )
    const catOptions = useMemo(
        () =>
            Array.from(
                new Set([...(fields.categorical || []), ...(fields.numeric || [])])
            ).map((k) => ({ value: k, label: formatFieldLabel(k) })),
        [fields.categorical, fields.numeric, formatFieldLabel]
    )
    const allOptions = useMemo(
        () =>
            Array.from(
                new Set([
                    ...(fields.numeric || []),
                    ...(fields.categorical || []),
                    ...(fields.temporal || []),
                    ...(fields.virtual || ['$lon', '$lat']),
                ])
            ).map((k) => ({ value: k, label: formatFieldLabel(k) })),
        [fields.numeric, fields.categorical, fields.temporal, fields.virtual, formatFieldLabel]
    )

    // P0 #1: Local draft text state for Polar Stack Bins so typing is never wiped
    const serializedStackBins = Array.isArray(config.stackBins)
        ? config.stackBins.join(', ')
        : ''
    const [stackBinsDraft, setStackBinsDraft] = useState(serializedStackBins)
    useEffect(() => {
        setStackBinsDraft(serializedStackBins)
    }, [serializedStackBins])

    const commitStackBins = () => {
        const trimmed = stackBinsDraft.trim()
        if (!trimmed) {
            onPatch({ stackBins: undefined })
            return
        }
        const nums = trimmed
            .split(/[,\s]+/)
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
            .map(Number)
            .filter((n) => Number.isFinite(n))
        if (nums.length >= 2) {
            onPatch({ stackBins: nums })
            setStackBinsDraft(nums.join(', '))
        } else {
            onPatch({ stackBins: undefined })
        }
    }

    const isHorizontal =
        Boolean(config.horizontal) &&
        (chartType === 'bar' || chartType === 'boxplot')
    const isCartesian = [
        'scatter',
        'line',
        'bar',
        'histogram',
        'boxplot',
    ].includes(chartType)

    const xKey = config.xField || config.timeField || ''
    const yKey = config.yField || ''
    const isXNumeric = Boolean(xKey) && numFieldSet.has(xKey)
    const isYNumeric = Boolean(yKey) && numFieldSet.has(yKey)

    const supportsLogX = chartType === 'scatter'
    const supportsLogY = isCartesian
    const supportsXRange =
        chartType === 'scatter' || (chartType === 'line' && isXNumeric)
    const supportsYRange = isCartesian
    const supportsRefX =
        chartType === 'scatter' || (chartType === 'line' && isXNumeric)
    const supportsRefY = isCartesian

    // P0 #4: Only show Color Ramp & Limits when continuous color mapping is actually active
    const isColorFieldNumeric =
        Boolean(config.colorField) && numFieldSet.has(config.colorField)
    const supportsColorRamp =
        chartType === 'heatmap' ||
        ((chartType === 'scatter' || chartType === 'parallel') &&
            isColorFieldNumeric &&
            !config.seriesField)
    const supportsSunburstColorRamp =
        chartType === 'sunburst' && isColorFieldNumeric

    const colorMinSet =
        config.colorMin != null && config.colorMin !== ''
    const colorMaxSet =
        config.colorMax != null && config.colorMax !== ''
    const colorLimitsOverrideCenter = colorMinSet || colorMaxSet

    const renderColorRampGroup = (extraTitle) => (
        <div className="viewerAdvGroup">
            <div
                className="viewerAdvGroupTitle"
                title={
                    extraTitle ||
                    'Customize the continuous color scale, diverging midpoint, and min/max clamping'
                }
            >
                Color Ramp &amp; Limits
            </div>
            <div className="viewerLtFieldRow">
                <span
                    className="viewerLtFieldLabel"
                    title="Color palette applied to the continuous color variable"
                >
                    Ramp
                </span>
                <Select
                    className="viewerLtSelect"
                    size="sm"
                    value={config.colorRamp || 'default'}
                    onValueChange={(val) =>
                        onPatch({
                            colorRamp: val === 'default' ? undefined : val,
                        })
                    }
                    options={COLOR_RAMP_OPTIONS}
                    aria-label="Color Ramp"
                />
            </div>
            <div className="viewerAdvGrid3">
                <label
                    className="viewerAdvNumLabel"
                    title={
                        colorLimitsOverrideCenter
                            ? 'Disabled while Min or Max color limits are set (limits override Center)'
                            : 'Value mapped to the midpoint of a diverging ramp (e.g. 0 for anomalies)'
                    }
                >
                    <span>Center</span>
                    <NumInput
                        value={config.centerAt}
                        disabled={colorLimitsOverrideCenter}
                        onChange={(v) => onPatch({ centerAt: v })}
                        ariaLabel="Color Center"
                    />
                </label>
                <label
                    className="viewerAdvNumLabel"
                    title="Clamp the lower end of the color scale to a fixed value"
                >
                    <span>Min</span>
                    <NumInput
                        value={config.colorMin}
                        onChange={(v) =>
                            onPatch({
                                colorMin: v,
                                centerAt: v != null ? undefined : config.centerAt,
                            })
                        }
                        ariaLabel="Color Min"
                    />
                </label>
                <label
                    className="viewerAdvNumLabel"
                    title="Clamp the upper end of the color scale to a fixed value"
                >
                    <span>Max</span>
                    <NumInput
                        value={config.colorMax}
                        onChange={(v) =>
                            onPatch({
                                colorMax: v,
                                centerAt: v != null ? undefined : config.centerAt,
                            })
                        }
                        ariaLabel="Color Max"
                    />
                </label>
            </div>
        </div>
    )

    // P1 #8: Unified 3-way interaction mode for Scatter and Bar
    const interactionMode = config.enableBrush
        ? 'brush'
        : config.enableDataZoom
          ? 'zoom'
          : 'none'
    const handleInteractionModeChange = (mode) => {
        if (mode === 'brush') {
            onPatch({ enableBrush: true, enableDataZoom: false })
        } else if (mode === 'zoom') {
            onPatch({ enableBrush: false, enableDataZoom: true })
        } else {
            onPatch({ enableBrush: false, enableDataZoom: false })
        }
    }

    // Parallel dimensions helper
    const parallelDims = useMemo(() => {
        if (chartType !== 'parallel') return []
        const raw = Array.isArray(config.dimensions)
            ? config.dimensions
            : Array.isArray(config.fields)
              ? config.fields
              : []
        return raw.map(normalizeDimEntry).filter(Boolean)
    }, [chartType, config.dimensions, config.fields])

    const updateParallelDim = (idx, patch) => {
        const next = parallelDims.map((d, i) =>
            i === idx ? { ...d, ...patch } : d
        )
        onPatch({ dimensions: next })
    }

    const moveParallelDim = (idx, delta) => {
        const target = idx + delta
        if (target < 0 || target >= parallelDims.length) return
        const next = [...parallelDims]
        const [item] = next.splice(idx, 1)
        next.splice(target, 0, item)
        onPatch({ dimensions: next })
    }

    // Multi-Y fields for Line
    const lineYFields = useMemo(() => {
        if (chartType !== 'line') return []
        if (Array.isArray(config.yFields) && config.yFields.length > 0) {
            return config.yFields
        }
        return config.yField ? [config.yField] : []
    }, [chartType, config.yFields, config.yField])

    const toggleLineYField = (key) => {
        const exists = lineYFields.includes(key)
        let next = exists
            ? lineYFields.filter((k) => k !== key)
            : [...lineYFields, key]
        if (next.length === 0) next = [key]
        onPatch({
            yField: next[0],
            yFields: next.length > 1 ? next : undefined,
            dualYAxis: next.length === 2 ? Boolean(config.dualYAxis) : false,
        })
    }

    // Sunburst hierarchy fields
    const hierarchyFields = useMemo(() => {
        if (chartType !== 'sunburst') return []
        if (
            Array.isArray(config.hierarchyFields) &&
            config.hierarchyFields.length > 0
        ) {
            return config.hierarchyFields
        }
        return [config.categoryField, config.subCategoryField].filter(Boolean)
    }, [
        chartType,
        config.hierarchyFields,
        config.categoryField,
        config.subCategoryField,
    ])

    // Sankey stage fields
    const stageFields = useMemo(() => {
        if (chartType !== 'sankey') return []
        if (Array.isArray(config.stageFields) && config.stageFields.length >= 2) {
            return config.stageFields
        }
        return [config.sourceField, config.targetField].filter(Boolean)
    }, [chartType, config.stageFields, config.sourceField, config.targetField])

    // Polar helpers
    const polarHasMagnitude = Boolean(config.valueField || config.yField)
    const polarStackIsNumeric =
        Boolean(config.stackField) && numFieldSet.has(config.stackField)
    const polarAggregateOptions = polarHasMagnitude
        ? [
              { value: 'sum', label: 'Sum' },
              { value: 'mean', label: 'Mean' },
              { value: 'max', label: 'Max' },
              { value: 'percent', label: 'Percent (%)' },
          ]
        : [
              { value: 'sum', label: 'Count' },
              { value: 'percent', label: 'Percent (%)' },
          ]
    const polarAggregateValue =
        !polarHasMagnitude &&
        config.aggregate !== 'percent' &&
        config.aggregate !== 'sum'
            ? 'sum'
            : config.aggregate || 'sum'

    const yAxisShortLabel = isHorizontal ? 'Val' : 'Y'
    const logYLabel = isHorizontal ? 'Log Values' : 'Log Y'

    return (
        <div className="viewerAdvRoot">
            {/* P2 #12: Chart-specific option groups appear FIRST, above generic Scale/Range/Reference */}

            {/* Scatter options */}
            {chartType === 'scatter' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Scatter plot interaction mode and diagonal reference line"
                    >
                        Scatter Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Choose what dragging on the scatter plot does: select points on the map, or zoom/pan"
                        >
                            Interaction
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={interactionMode}
                            onValueChange={handleInteractionModeChange}
                            options={[
                                { value: 'none', label: 'Off' },
                                { value: 'brush', label: 'Drag-Select to Map' },
                                { value: 'zoom', label: 'Zoom & Pan' },
                            ]}
                            aria-label="Scatter Interaction Mode"
                        />
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <span title="Draw a 1:1 diagonal y = x reference line (shown when X and Y ranges overlap)">
                            <Checkbox
                                showCheck
                                checked={config.referenceLine === 'y=x'}
                                onCheckedChange={(c) =>
                                    onPatch({
                                        referenceLine: c ? 'y=x' : undefined,
                                    })
                                }
                            >
                                y = x Line
                            </Checkbox>
                        </span>
                    </div>
                </div>
            )}

            {/* Line options */}
            {chartType === 'line' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Multi-series comparison, line styling, gap handling, and downsampling"
                    >
                        Line Options
                    </div>
                    {numOptions.length >= 2 && (
                        <div className="viewerAdvBlock">
                            <span
                                className="viewerAdvSubhead"
                                title="Plot multiple numeric fields together as separate lines"
                            >
                                Multi-Y Series
                            </span>
                            {config.seriesField ? (
                                <div className="viewerAdvNote">
                                    Disabled while Series / Color is set. Clear Series / Color to plot multiple Y fields.
                                </div>
                            ) : (
                                <div className="viewerLtAxesList">
                                    {numOptions.map((opt) => {
                                        const active = lineYFields.includes(opt.value)
                                        return (
                                            <button
                                                key={opt.value}
                                                type="button"
                                                className={`viewerLtAxisChip${active ? ' active' : ''}`}
                                                onClick={() => toggleLineYField(opt.value)}
                                                title={`Toggle ${opt.label} as a Y series`}
                                            >
                                                <i
                                                    className={`mdi ${active ? 'mdi-check' : 'mdi-plus'}`}
                                                />
                                                <span>{opt.label}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                    {lineYFields.length === 2 && !config.seriesField && (
                        <span title="Plot the second Y series on an independent right-hand axis with its own scale">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.dualYAxis)}
                                onCheckedChange={(c) =>
                                    onPatch({ dualYAxis: Boolean(c) })
                                }
                            >
                                Dual Y Axis (Left &amp; Right)
                            </Checkbox>
                        </span>
                    )}
                    <div className="viewerAdvCheckGrid">
                        <span title="Smooth the line with curved spline interpolation">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.smooth)}
                                onCheckedChange={(c) =>
                                    onPatch({ smooth: Boolean(c) })
                                }
                            >
                                Smooth Curve
                            </Checkbox>
                        </span>
                        <span title="Shade the area underneath each line">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.area)}
                                onCheckedChange={(c) =>
                                    onPatch({ area: Boolean(c) })
                                }
                            >
                                Area Fill
                            </Checkbox>
                        </span>
                        <span title="Draw straight segments across missing/null data points instead of leaving gaps">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.connectNulls)}
                                onCheckedChange={(c) =>
                                    onPatch({ connectNulls: Boolean(c) })
                                }
                            >
                                Connect Nulls
                            </Checkbox>
                        </span>
                        <span title="Downsample large time series (LTTB) for faster rendering while preserving peaks">
                            <Checkbox
                                showCheck
                                checked={config.sampling === 'lttb'}
                                onCheckedChange={(c) =>
                                    onPatch({
                                        sampling: c ? 'lttb' : undefined,
                                    })
                                }
                            >
                                Downsample Large Series
                            </Checkbox>
                        </span>
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Render stepped transitions instead of diagonal segments between points"
                        >
                            Step Mode
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.step || 'none'}
                            onValueChange={(val) =>
                                onPatch({ step: val === 'none' ? undefined : val })
                            }
                            options={[
                                { value: 'none', label: 'Off (Linear)' },
                                { value: 'start', label: 'Step Start' },
                                { value: 'middle', label: 'Step Middle' },
                                { value: 'end', label: 'Step End' },
                            ]}
                            aria-label="Step Mode"
                        />
                    </div>
                </div>
            )}

            {/* Bar options */}
            {chartType === 'bar' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Sorting, ranking, orientation, stacking, labels, and interaction"
                    >
                        Bar Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Order categories by bar height or alphabetically"
                        >
                            Sort
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.sortBy || 'none'}
                            onValueChange={(val) =>
                                onPatch({ sortBy: val === 'none' ? undefined : val })
                            }
                            options={[
                                { value: 'none', label: 'Default' },
                                { value: 'valueDesc', label: 'Value ↓' },
                                { value: 'valueAsc', label: 'Value ↑' },
                                { value: 'nameAsc', label: 'Name A–Z' },
                            ]}
                            aria-label="Bar Sort"
                        />
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Choose what dragging on the bar chart does: select bars on the map, or zoom/pan"
                        >
                            Interaction
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={interactionMode}
                            onValueChange={handleInteractionModeChange}
                            options={[
                                { value: 'none', label: 'Off' },
                                { value: 'brush', label: 'Drag-Select to Map' },
                                { value: 'zoom', label: 'Zoom & Pan' },
                            ]}
                            aria-label="Bar Interaction Mode"
                        />
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Keep only the top N categories (leave blank to show all)"
                        >
                            <span>Top N</span>
                            <NumInput
                                value={config.topN}
                                min={1}
                                step={1}
                                onChange={(v) => onPatch({ topN: v })}
                                placeholder="All"
                                ariaLabel="Top N Categories"
                            />
                        </label>
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <span title="Rotate bars horizontally — useful for long category names">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.horizontal)}
                                onCheckedChange={(c) =>
                                    onPatch({ horizontal: Boolean(c) })
                                }
                            >
                                Horizontal
                            </Checkbox>
                        </span>
                        {config.seriesField && (
                            <span title="Stack Split By series vertically within each category bar">
                                <Checkbox
                                    showCheck
                                    checked={Boolean(config.stack)}
                                    onCheckedChange={(c) =>
                                        onPatch({ stack: Boolean(c) })
                                    }
                                >
                                    Stack Split Series
                                </Checkbox>
                            </span>
                        )}
                        <span title="Display numeric values directly on each bar">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.showLabels)}
                                onCheckedChange={(c) =>
                                    onPatch({ showLabels: Boolean(c) })
                                }
                            >
                                Value Labels
                            </Checkbox>
                        </span>
                    </div>
                </div>
            )}

            {/* Histogram options */}
            {chartType === 'histogram' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Bin width, percentage scaling, summary markers, and map brushing"
                    >
                        Histogram Options
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Fixed numeric width for each bin (overrides Bin Count when set)"
                        >
                            <span>Bin Width</span>
                            <NumInput
                                value={config.binWidth}
                                min={0}
                                onChange={(v) =>
                                    onPatch({
                                        binWidth: v != null && v > 0 ? v : undefined,
                                        bins: v != null && v > 0 ? undefined : config.bins,
                                    })
                                }
                                placeholder="Auto"
                                ariaLabel="Bin Width"
                            />
                        </label>
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Draw vertical reference markers at the distribution mean and/or median"
                        >
                            Stat Line
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.statLine || 'none'}
                            onValueChange={(val) =>
                                onPatch({
                                    statLine: val === 'none' ? undefined : val,
                                })
                            }
                            options={[
                                { value: 'none', label: 'Off' },
                                { value: 'mean', label: 'Mean' },
                                { value: 'median', label: 'Median' },
                                { value: 'both', label: 'Mean & Median' },
                            ]}
                            aria-label="Histogram Stat Line"
                        />
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <span title="Show percentage of total features per bin instead of raw feature counts">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.percent)}
                                onCheckedChange={(c) =>
                                    onPatch({ percent: Boolean(c) })
                                }
                            >
                                Percent (%)
                            </Checkbox>
                        </span>
                        <span
                            title={
                                scope === 'viewport'
                                    ? 'Overlay the full layer distribution behind the viewport histogram for comparison'
                                    : 'Switch Data Source to Map Viewport to compare viewport vs. full-layer distribution'
                            }
                        >
                            <Checkbox
                                showCheck
                                disabled={scope !== 'viewport'}
                                checked={
                                    scope === 'viewport' &&
                                    Boolean(config.showCatalogOverlay)
                                }
                                onCheckedChange={(c) =>
                                    onPatch({ showCatalogOverlay: Boolean(c) })
                                }
                            >
                                Full-Layer Overlay
                            </Checkbox>
                        </span>
                        <span title="Drag across histogram bins to select and highlight matching features on the map">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.enableBrush)}
                                onCheckedChange={(c) =>
                                    onPatch({ enableBrush: Boolean(c) })
                                }
                            >
                                Drag-Select to Map
                            </Checkbox>
                        </span>
                    </div>
                </div>
            )}

            {/* Box Plot options */}
            {chartType === 'boxplot' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Whisker/outlier calculation, sample counts, and box orientation"
                    >
                        Box Plot Options
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <span title="Cap whiskers at 1.5×IQR and plot points beyond them as individual outlier markers">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.showOutliers)}
                                onCheckedChange={(c) =>
                                    onPatch({ showOutliers: Boolean(c) })
                                }
                            >
                                1.5×IQR Outliers
                            </Checkbox>
                        </span>
                        <span title="Append sample count (n=…) to each group axis label">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.showCounts)}
                                onCheckedChange={(c) =>
                                    onPatch({ showCounts: Boolean(c) })
                                }
                            >
                                Show Counts (n)
                            </Checkbox>
                        </span>
                        <span title="Draw boxes horizontally — useful for long group names">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.horizontal)}
                                onCheckedChange={(c) =>
                                    onPatch({ horizontal: Boolean(c) })
                                }
                            >
                                Horizontal
                            </Checkbox>
                        </span>
                    </div>
                </div>
            )}

            {/* Pie options */}
            {chartType === 'pie' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Donut style, slice sorting, label formatting, and Other grouping"
                    >
                        Pie Options
                    </div>
                    <div className="viewerAdvCheckGrid">
                        <span title="Hollow out the center of the pie into a donut ring">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.donut)}
                                onCheckedChange={(c) =>
                                    onPatch({ donut: Boolean(c) })
                                }
                            >
                                Donut Style
                            </Checkbox>
                        </span>
                        <span title="Show category name, numeric value, and percentage on slice labels">
                            <Checkbox
                                showCheck
                                checked={Boolean(config.showPercentLabels)}
                                onCheckedChange={(c) =>
                                    onPatch({ showPercentLabels: Boolean(c) })
                                }
                            >
                                Value + % Labels
                            </Checkbox>
                        </span>
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Order slices by value or category name"
                        >
                            Sort Slices
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.sort || 'none'}
                            onValueChange={(val) =>
                                onPatch({ sort: val === 'none' ? undefined : val })
                            }
                            options={[
                                { value: 'none', label: 'Default' },
                                { value: 'desc', label: 'Value ↓' },
                                { value: 'asc', label: 'Value ↑' },
                                { value: 'name', label: 'Name A–Z' },
                            ]}
                            aria-label="Pie Sort"
                        />
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Keep the largest N slices and fold the rest into an Other slice"
                        >
                            <span>Max Slices</span>
                            <NumInput
                                value={config.maxSlices}
                                min={2}
                                step={1}
                                onChange={(v) => onPatch({ maxSlices: v })}
                                placeholder="All"
                                ariaLabel="Max Slices"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Fold slices smaller than this percentage into an Other slice"
                        >
                            <span>Other &lt; %</span>
                            <NumInput
                                value={config.otherThreshold}
                                min={0}
                                max={50}
                                onChange={(v) => onPatch({ otherThreshold: v })}
                                placeholder="0"
                                ariaLabel="Other Threshold Percent"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Minimum angular width in degrees so tiny slices stay clickable (visually widens small slices)"
                        >
                            <span>Min Slice°</span>
                            <NumInput
                                value={config.minAngle}
                                min={0}
                                max={30}
                                onChange={(v) => onPatch({ minAngle: v })}
                                placeholder="0"
                                ariaLabel="Minimum Slice Angle"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Hide labels on slices narrower than this angle in degrees to reduce clutter"
                        >
                            <span>Min Label°</span>
                            <NumInput
                                value={config.minShowLabelAngle}
                                min={0}
                                max={90}
                                onChange={(v) =>
                                    onPatch({ minShowLabelAngle: v })
                                }
                                placeholder="0"
                                ariaLabel="Minimum Label Angle"
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* Radar options */}
            {chartType === 'radar' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Reference baseline, radar shape, feature cap, and shared spoke bounds"
                    >
                        Radar Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Overlay the layer mean or median profile as a dashed reference polygon"
                        >
                            Baseline
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.baseline || 'none'}
                            onValueChange={(val) =>
                                onPatch({
                                    baseline: val === 'none' ? undefined : val,
                                })
                            }
                            options={[
                                { value: 'none', label: 'Off' },
                                { value: 'mean', label: 'Layer Mean' },
                                { value: 'median', label: 'Layer Median' },
                            ]}
                            aria-label="Radar Baseline"
                        />
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Draw concentric grid rings as polygons or smooth circles"
                        >
                            Shape
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.radarShape || 'polygon'}
                            onValueChange={(val) =>
                                onPatch({
                                    radarShape: val === 'polygon' ? undefined : val,
                                })
                            }
                            options={[
                                { value: 'polygon', label: 'Polygon' },
                                { value: 'circle', label: 'Circle' },
                            ]}
                            aria-label="Radar Shape"
                        />
                    </div>
                    <div className="viewerAdvGrid3">
                        <label
                            className="viewerAdvNumLabel"
                            title="Maximum number of features plotted at once (default 12)"
                        >
                            <span>Max Items</span>
                            <NumInput
                                value={config.maxItems}
                                min={1}
                                step={1}
                                onChange={(v) => onPatch({ maxItems: v })}
                                placeholder="12"
                                ariaLabel="Max Features"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Shared minimum bound applied to every radar spoke"
                        >
                            <span>Shared Min</span>
                            <NumInput
                                value={config.indicatorMin}
                                onChange={(v) => onPatch({ indicatorMin: v })}
                                ariaLabel="Radar Shared Min"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Shared maximum bound applied to every radar spoke"
                        >
                            <span>Shared Max</span>
                            <NumInput
                                value={config.indicatorMax}
                                onChange={(v) => onPatch({ indicatorMax: v })}
                                ariaLabel="Radar Shared Max"
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* Parallel options */}
            {chartType === 'parallel' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Line opacity and per-axis order, inversion, log scale, and bounds"
                    >
                        Parallel Options
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Opacity of active/unfiltered polylines (0 to 1)"
                        >
                            <span>Line Opacity</span>
                            <NumInput
                                value={config.lineOpacity}
                                min={0}
                                max={1}
                                step={0.05}
                                onChange={(v) => onPatch({ lineOpacity: v })}
                                placeholder="0.55"
                                ariaLabel="Line Opacity"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title="Opacity of dimmed polylines outside a brushed range (0 to 1)"
                        >
                            <span>Dim Opacity</span>
                            <NumInput
                                value={config.inactiveOpacity}
                                min={0}
                                max={1}
                                step={0.05}
                                onChange={(v) => onPatch({ inactiveOpacity: v })}
                                placeholder="0.1"
                                ariaLabel="Dimmed Line Opacity"
                            />
                        </label>
                    </div>
                    {parallelDims.length > 0 && (
                        <div className="viewerAdvBlock">
                            <span
                                className="viewerAdvSubhead"
                                title="Reorder axes left-to-right and customize inversion, log scale, or min/max per axis"
                            >
                                Axis Order &amp; Scale
                            </span>
                            <div className="viewerAdvDimList">
                                {parallelDims.map((dim, idx) => (
                                    <div key={dim.field} className="viewerAdvDimCard">
                                        <div className="viewerAdvDimHeader">
                                            <span
                                                className="viewerAdvDimName"
                                                title={dim.field}
                                            >
                                                {idx + 1}. {dim.field}
                                            </span>
                                            <div className="viewerAdvDimBtns">
                                                <IconButton
                                                    size="xs"
                                                    variant="ghost"
                                                    icon="mdi-arrow-left"
                                                    aria-label="Move axis left"
                                                    title="Move axis left"
                                                    disabled={idx === 0}
                                                    onClick={() =>
                                                        moveParallelDim(idx, -1)
                                                    }
                                                />
                                                <IconButton
                                                    size="xs"
                                                    variant="ghost"
                                                    icon="mdi-arrow-right"
                                                    aria-label="Move axis right"
                                                    title="Move axis right"
                                                    disabled={
                                                        idx ===
                                                        parallelDims.length - 1
                                                    }
                                                    onClick={() =>
                                                        moveParallelDim(idx, 1)
                                                    }
                                                />
                                            </div>
                                        </div>
                                        <div className="viewerAdvDimControls">
                                            <span title="Flip this axis upside down">
                                                <Checkbox
                                                    showCheck
                                                    checked={Boolean(dim.inverse)}
                                                    onCheckedChange={(c) =>
                                                        updateParallelDim(idx, {
                                                            inverse: Boolean(c),
                                                        })
                                                    }
                                                >
                                                    Inv
                                                </Checkbox>
                                            </span>
                                            <span title="Use a logarithmic scale on this axis (positive values only)">
                                                <Checkbox
                                                    showCheck
                                                    checked={dim.type === 'log'}
                                                    onCheckedChange={(c) =>
                                                        updateParallelDim(idx, {
                                                            type: c
                                                                ? 'log'
                                                                : undefined,
                                                        })
                                                    }
                                                >
                                                    Log
                                                </Checkbox>
                                            </span>
                                            <NumInput
                                                value={dim.min}
                                                onChange={(v) =>
                                                    updateParallelDim(idx, {
                                                        min: v,
                                                    })
                                                }
                                                placeholder="Min"
                                                ariaLabel={`${dim.field} Min`}
                                            />
                                            <NumInput
                                                value={dim.max}
                                                onChange={(v) =>
                                                    updateParallelDim(idx, {
                                                        max: v,
                                                    })
                                                }
                                                placeholder="Max"
                                                ariaLabel={`${dim.field} Max`}
                                            />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Polar options */}
            {chartType === 'polar' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Wind-rose sector resolution, aggregation, stacked bands, and petal styling"
                    >
                        Polar / Rose Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Number of compass wedges around the 360° circle"
                        >
                            Sectors
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={String(config.sectors || 16)}
                            onValueChange={(val) =>
                                onPatch({ sectors: Number(val) })
                            }
                            options={[
                                { value: '8', label: '8 (45°)' },
                                { value: '12', label: '12 (30°)' },
                                { value: '16', label: '16 (22.5° Compass)' },
                                { value: '24', label: '24 (15°)' },
                                { value: '36', label: '36 (10°)' },
                            ]}
                            aria-label="Polar Sectors"
                        />
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title={
                                polarHasMagnitude
                                    ? 'How values inside each compass sector are combined'
                                    : 'In Count mode (no Magnitude field), sectors show feature counts or percentages'
                            }
                        >
                            Aggregate
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={polarAggregateValue}
                            onValueChange={(val) =>
                                onPatch({
                                    aggregate: val === 'sum' ? undefined : val,
                                })
                            }
                            options={polarAggregateOptions}
                            aria-label="Polar Aggregate"
                        />
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Stack each sector into colored bands by a category or numeric field (e.g. wind speed)"
                        >
                            Stack By
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.stackField || '__none__'}
                            onValueChange={(val) =>
                                onPatch({
                                    stackField:
                                        val === '__none__' ? undefined : val,
                                    stackBins:
                                        val === '__none__' ||
                                        !numFieldSet.has(val)
                                            ? undefined
                                            : config.stackBins,
                                })
                            }
                            options={[
                                { value: '__none__', label: '(None)' },
                                ...allOptions,
                            ]}
                            aria-label="Polar Stack By"
                        />
                    </div>
                    {polarStackIsNumeric && (
                        <div className="viewerLtFieldRow">
                            <span
                                className="viewerLtFieldLabel"
                                title="Comma-separated numeric bin edges for stacking (press Enter or blur to apply, e.g. 0, 5, 10, 20)"
                            >
                                Stack Bins
                            </span>
                            <TextInput
                                className="viewerAdvNumInput"
                                value={stackBinsDraft}
                                placeholder="0, 5, 10, 20"
                                aria-label="Polar Stack Bins"
                                onChange={(e) =>
                                    setStackBinsDraft(e.target.value)
                                }
                                onBlur={commitStackBins}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault()
                                        commitStackBins()
                                    }
                                }}
                            />
                        </div>
                    )}
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Fix the outer radial scale maximum for comparing across locations"
                        >
                            <span>Radius Max</span>
                            <NumInput
                                value={config.radiusMax}
                                min={0}
                                onChange={(v) => onPatch({ radiusMax: v })}
                                ariaLabel="Radius Max"
                            />
                        </label>
                    </div>
                    <span title="Remove gaps between adjacent compass wedges so petals touch edge-to-edge">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.touchingPetals)}
                            onCheckedChange={(c) =>
                                onPatch({ touchingPetals: Boolean(c) })
                            }
                        >
                            Touching Petals
                        </Checkbox>
                    </span>
                </div>
            )}

            {/* Heatmap options */}
            {chartType === 'heatmap' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Cell aggregation, numeric/time axis binning, and cell value labels"
                    >
                        Heatmap Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title={
                                config.valueField
                                    ? 'How multiple features landing in the same heatmap cell are aggregated'
                                    : 'Intensity is set to Count — select an Intensity field to aggregate values'
                            }
                        >
                            Aggregate
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            disabled={!config.valueField}
                            value={
                                config.valueField
                                    ? config.aggregate || 'mean'
                                    : 'count'
                            }
                            onValueChange={(val) =>
                                onPatch({
                                    aggregate:
                                        val === 'mean' ? undefined : val,
                                })
                            }
                            options={
                                config.valueField
                                    ? [
                                          { value: 'mean', label: 'Mean' },
                                          { value: 'sum', label: 'Sum' },
                                          { value: 'max', label: 'Max' },
                                          { value: 'min', label: 'Min' },
                                          { value: 'count', label: 'Count' },
                                      ]
                                    : [{ value: 'count', label: 'Count' }]
                            }
                            aria-label="Heatmap Aggregate"
                        />
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title={
                                isXNumeric
                                    ? 'Number of numeric bins along the X axis'
                                    : 'Only applies when X Axis is a numeric field'
                            }
                        >
                            <span>X Bins</span>
                            <NumInput
                                value={config.xBins}
                                disabled={!isXNumeric}
                                min={2}
                                max={60}
                                step={1}
                                onChange={(v) => onPatch({ xBins: v })}
                                placeholder={isXNumeric ? 'Auto' : 'Cat'}
                                ariaLabel="Heatmap X Bins"
                            />
                        </label>
                        <label
                            className="viewerAdvNumLabel"
                            title={
                                isYNumeric
                                    ? 'Number of numeric bins along the Y axis'
                                    : 'Only applies when Y Axis is a numeric field'
                            }
                        >
                            <span>Y Bins</span>
                            <NumInput
                                value={config.yBins}
                                disabled={!isYNumeric}
                                min={2}
                                max={60}
                                step={1}
                                onChange={(v) => onPatch({ yBins: v })}
                                placeholder={isYNumeric ? 'Auto' : 'Cat'}
                                ariaLabel="Heatmap Y Bins"
                            />
                        </label>
                    </div>
                    <span title="Display the numeric value inside each heatmap cell">
                        <Checkbox
                            showCheck
                            checked={Boolean(config.showLabels)}
                            onCheckedChange={(c) =>
                                onPatch({ showLabels: Boolean(c) })
                            }
                        >
                            Cell Labels
                        </Checkbox>
                    </span>
                </div>
            )}

            {/* Sunburst options */}
            {chartType === 'sunburst' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Multi-level hierarchy rings, secondary color variable, sorting, and label density"
                    >
                        Sunburst Options
                    </div>
                    <OrderedFieldList
                        label="Hierarchy Rings (2–5)"
                        title="Order of nested rings from innermost (1) to outermost"
                        fields={hierarchyFields}
                        allOptions={catOptions}
                        minItems={1}
                        maxItems={5}
                        onChange={(next) =>
                            onPatch({
                                hierarchyFields: next,
                                categoryField: next[0],
                                subCategoryField: next[1],
                            })
                        }
                    />
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Color rings by a numeric metric (continuous ramp) or category field"
                        >
                            Color By
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.colorField || '__none__'}
                            onValueChange={(val) =>
                                onPatch({
                                    colorField:
                                        val === '__none__' ? undefined : val,
                                })
                            }
                            options={[
                                { value: '__none__', label: 'Hierarchy' },
                                ...allOptions,
                            ]}
                            aria-label="Sunburst Color By"
                        />
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Sort sibling wedges by size within each ring"
                        >
                            Sort
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.sort || 'desc'}
                            onValueChange={(val) =>
                                onPatch({
                                    sort: val === 'desc' ? undefined : val,
                                })
                            }
                            options={[
                                { value: 'desc', label: 'Largest First' },
                                { value: 'asc', label: 'Smallest First' },
                                { value: 'none', label: 'Data Order' },
                            ]}
                            aria-label="Sunburst Sort"
                        />
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Hide labels on wedges narrower than this angle in degrees (default 8°)"
                        >
                            <span>Min Label°</span>
                            <NumInput
                                value={config.minLabelAngle}
                                min={0}
                                max={90}
                                onChange={(v) =>
                                    onPatch({ minLabelAngle: v })
                                }
                                placeholder="8"
                                ariaLabel="Min Label Angle"
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* Sunburst Color Ramp directly below Sunburst Color By */}
            {supportsSunburstColorRamp && renderColorRampGroup()}

            {/* Sankey options */}
            {chartType === 'sankey' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Multi-stage flow columns, link coloring, orientation, and node cap per stage"
                    >
                        Sankey Options
                    </div>
                    <OrderedFieldList
                        label="Flow Stages (2–5)"
                        title="Ordered columns from source (1) to final target stage"
                        fields={stageFields}
                        allOptions={catOptions}
                        minItems={2}
                        maxItems={5}
                        warnAdjacentDuplicates
                        onChange={(next) =>
                            onPatch({
                                stageFields: next,
                                sourceField: next[0],
                                targetField: next[1],
                            })
                        }
                    />
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Color flow ribbons by source node, target node, or a gradient between them"
                        >
                            Link Color
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.linkColor || 'gradient'}
                            onValueChange={(val) =>
                                onPatch({
                                    linkColor:
                                        val === 'gradient' ? undefined : val,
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
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Flow left-to-right (Horizontal) or top-to-bottom (Vertical, great for narrow panels)"
                        >
                            Orientation
                        </span>
                        <Select
                            className="viewerLtSelect"
                            size="sm"
                            value={config.orient || 'horizontal'}
                            onValueChange={(val) =>
                                onPatch({
                                    orient:
                                        val === 'horizontal' ? undefined : val,
                                })
                            }
                            options={[
                                { value: 'horizontal', label: 'Horizontal' },
                                { value: 'vertical', label: 'Vertical' },
                            ]}
                            aria-label="Sankey Orientation"
                        />
                    </div>
                    <div className="viewerAdvGrid2">
                        <label
                            className="viewerAdvNumLabel"
                            title="Maximum nodes shown per stage before grouping the tail into Other (default 18)"
                        >
                            <span>Max Nodes / Stage</span>
                            <NumInput
                                value={config.maxNodesPerStage}
                                min={2}
                                step={1}
                                onChange={(v) =>
                                    onPatch({ maxNodesPerStage: v })
                                }
                                placeholder="18"
                                ariaLabel="Max Nodes Per Stage"
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* Color Ramp & Limits for Scatter, Parallel, Heatmap */}
            {supportsColorRamp && renderColorRampGroup()}

            {/* Generic Scale, Range & Reference — placed BELOW chart-specific controls (P2 #12) */}
            {isCartesian && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Configure logarithmic scales, fixed axis bounds, and threshold reference lines"
                    >
                        Scale, Range &amp; Reference
                    </div>
                    <div className="viewerAdvCheckGrid">
                        {supportsLogX && (
                            <span title="Use a base-10 logarithmic X axis (requires positive values > 0)">
                                <Checkbox
                                    showCheck
                                    checked={config.xType === 'log'}
                                    onCheckedChange={(c) =>
                                        onPatch({ xType: c ? 'log' : undefined })
                                    }
                                >
                                    Log X
                                </Checkbox>
                            </span>
                        )}
                        {supportsLogY && (
                            <span title="Use a base-10 logarithmic value axis (requires positive values > 0; overrides Include 0)">
                                <Checkbox
                                    showCheck
                                    checked={config.yType === 'log'}
                                    onCheckedChange={(c) =>
                                        onPatch({
                                            yType: c ? 'log' : undefined,
                                            includeZero: c
                                                ? false
                                                : config.includeZero,
                                        })
                                    }
                                >
                                    {logYLabel}
                                </Checkbox>
                            </span>
                        )}
                    </div>
                    {(supportsXRange || supportsYRange) && (
                        <div className="viewerAdvGrid2">
                            {supportsXRange && (
                                <>
                                    <label
                                        className="viewerAdvNumLabel"
                                        title="Fixed lower bound for the X axis (leave blank for Auto)"
                                    >
                                        <span>X Min</span>
                                        <NumInput
                                            value={config.xMin}
                                            onChange={(v) => onPatch({ xMin: v })}
                                            ariaLabel="X Min"
                                        />
                                    </label>
                                    <label
                                        className="viewerAdvNumLabel"
                                        title="Fixed upper bound for the X axis (leave blank for Auto)"
                                    >
                                        <span>X Max</span>
                                        <NumInput
                                            value={config.xMax}
                                            onChange={(v) => onPatch({ xMax: v })}
                                            ariaLabel="X Max"
                                        />
                                    </label>
                                </>
                            )}
                            {supportsYRange && (
                                <>
                                    <label
                                        className="viewerAdvNumLabel"
                                        title="Fixed lower bound for the value axis (leave blank for Auto)"
                                    >
                                        <span>{yAxisShortLabel} Min</span>
                                        <NumInput
                                            value={config.yMin}
                                            onChange={(v) => onPatch({ yMin: v })}
                                            ariaLabel={`${yAxisShortLabel} Min`}
                                        />
                                    </label>
                                    <label
                                        className="viewerAdvNumLabel"
                                        title="Fixed upper bound for the value axis (leave blank for Auto)"
                                    >
                                        <span>{yAxisShortLabel} Max</span>
                                        <NumInput
                                            value={config.yMax}
                                            onChange={(v) => onPatch({ yMax: v })}
                                            ariaLabel={`${yAxisShortLabel} Max`}
                                        />
                                    </label>
                                </>
                            )}
                        </div>
                    )}
                    {(supportsRefX || supportsRefY) && (
                        <div className="viewerAdvGrid2">
                            {supportsRefX && (
                                <label
                                    className="viewerAdvNumLabel"
                                    title="Draw a dashed vertical threshold line at this X value"
                                >
                                    <span>Ref X</span>
                                    <NumInput
                                        value={config.referenceX}
                                        onChange={(v) =>
                                            onPatch({ referenceX: v })
                                        }
                                        placeholder="Off"
                                        ariaLabel="Reference X"
                                    />
                                </label>
                            )}
                            {supportsRefY && (
                                <label
                                    className="viewerAdvNumLabel"
                                    title={
                                        isHorizontal
                                            ? 'Draw a dashed threshold line at this value along the horizontal axis'
                                            : 'Draw a dashed horizontal threshold line at this Y value'
                                    }
                                >
                                    <span>Ref {yAxisShortLabel}</span>
                                    <NumInput
                                        value={config.referenceY}
                                        onChange={(v) =>
                                            onPatch({ referenceY: v })
                                        }
                                        placeholder="Off"
                                        ariaLabel={`Reference ${yAxisShortLabel}`}
                                    />
                                </label>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
