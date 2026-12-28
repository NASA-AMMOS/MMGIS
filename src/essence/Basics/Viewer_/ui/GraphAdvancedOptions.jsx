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

function NumInput({
    value,
    onChange,
    placeholder,
    ariaLabel,
    disabled,
    min,
    max,
    step,
}) {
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
        <div className="viewerAdvGroup">
            <div className="viewerAdvGroupHead" title={title}>
                <span className="viewerAdvGroupTitle">{label}</span>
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
            <div className="viewerAdvList">
                {fields.map((f, idx) => (
                    <div key={`${idx}-${f}`} className="viewerAdvListRow">
                        <span className="viewerAdvStepNum">{idx + 1}</span>
                        <Select
                            value={f || ''}
                            onValueChange={(val) => updateAt(idx, val)}
                            options={allOptions}
                            aria-label={`${label} ${idx + 1}`}
                        />
                        <IconButton
                            size="sm"
                            aria-label="Move up"
                            title="Move level earlier"
                            disabled={idx === 0}
                            onClick={() => move(idx, -1)}
                        >
                            <i className="mdi mdi-arrow-up mdi-14px" />
                        </IconButton>
                        <IconButton
                            size="sm"
                            aria-label="Move down"
                            title="Move level later"
                            disabled={idx === fields.length - 1}
                            onClick={() => move(idx, 1)}
                        >
                            <i className="mdi mdi-arrow-down mdi-14px" />
                        </IconButton>
                        <IconButton
                            size="sm"
                            aria-label="Remove"
                            title="Remove this level"
                            disabled={fields.length <= minItems}
                            onClick={() => removeAt(idx)}
                        >
                            <i className="mdi mdi-close mdi-14px" />
                        </IconButton>
                    </div>
                ))}
            </div>
            {hasAdjacentDup && (
                <div className="viewerAdvNote">
                    Adjacent stages use the same field — choose distinct fields
                    for meaningful flows.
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

    if (
        config.seriesField &&
        ['scatter', 'bar', 'boxplot', 'parallel'].includes(chartType)
    )
        n++
    if (config.sizeField && chartType === 'scatter') n++
    if (config.labelField && ['scatter', 'parallel'].includes(chartType)) n++

    if (config.xType === 'log') n++
    if (config.yType === 'log') n++
    if (isNum(config.xMin)) n++
    if (isNum(config.xMax)) n++
    if (isNum(config.yMin)) n++
    if (isNum(config.yMax)) n++
    if (isNum(config.referenceX)) n++
    if (isNum(config.referenceY)) n++
    if (config.referenceLine === 'y=x') n++

    if (config.colorRamp && config.colorRamp !== 'default') n++
    if (isNum(config.centerAt)) n++
    if (isNum(config.colorMin)) n++
    if (isNum(config.colorMax)) n++

    if (config.enableBrush) n++
    if (config.enableDataZoom) n++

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
        if (config.donut === false) n++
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
                    (d.inverse ||
                        d.type === 'log' ||
                        isNum(d.min) ||
                        isNum(d.max))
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
    buildFieldOptions,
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
        () => [
            ...(fields.numeric || []),
            ...(fields.virtual || ['$lon', '$lat']),
        ],
        [fields.numeric, fields.virtual]
    )
    const numFieldSet = useMemo(() => new Set(numericList), [numericList])
    const tempFieldSet = useMemo(
        () => new Set(fields.temporal || []),
        [fields.temporal]
    )

    const fieldOpts = (pool, optional = false, noneLabel = '(None)') => {
        if (typeof buildFieldOptions === 'function') {
            return buildFieldOptions(pool, optional, noneLabel)
        }
        const list =
            pool === 'numCoord'
                ? numericList
                : pool === 'cat'
                  ? Array.from(
                        new Set([
                            ...(fields.categorical || []),
                            ...(fields.numeric || []),
                        ])
                    )
                  : Array.from(
                        new Set([
                            ...(fields.numeric || []),
                            ...(fields.categorical || []),
                            ...(fields.temporal || []),
                            ...(fields.virtual || ['$lon', '$lat']),
                        ])
                    )
        const opts = list.map((k) => ({ value: k, label: formatFieldLabel(k) }))
        return optional ? [{ value: '__none__', label: noneLabel }, ...opts] : opts
    }

    // P0 #1: Local draft state for Polar Stack Bins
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
    const isXBinnable =
        Boolean(xKey) && (numFieldSet.has(xKey) || tempFieldSet.has(xKey))
    const isYBinnable =
        Boolean(yKey) && (numFieldSet.has(yKey) || tempFieldSet.has(yKey))

    const supportsLogX = chartType === 'scatter'
    const supportsLogY = isCartesian
    const supportsXRange =
        chartType === 'scatter' || (chartType === 'line' && isXNumeric)
    const supportsYRange = isCartesian
    const supportsRefX =
        chartType === 'scatter' || (chartType === 'line' && isXNumeric)
    const supportsRefY = isCartesian

    const isColorFieldNumeric =
        Boolean(config.colorField) && numFieldSet.has(config.colorField)
    const supportsColorRamp =
        chartType === 'heatmap' ||
        ((chartType === 'scatter' || chartType === 'parallel') &&
            isColorFieldNumeric &&
            !config.seriesField)
    const supportsSunburstColorRamp =
        chartType === 'sunburst' && isColorFieldNumeric

    const colorMinSet = config.colorMin != null && config.colorMin !== ''
    const colorMaxSet = config.colorMax != null && config.colorMax !== ''
    const colorLimitsOverrideCenter = colorMinSet || colorMaxSet

    const renderColorRampGroup = () => (
        <div className="viewerAdvGroup">
            <div
                className="viewerAdvGroupTitle"
                title="Customize the continuous color scale, diverging midpoint, and min/max clamping"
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
                    value={config.colorRamp || 'default'}
                    onValueChange={(val) =>
                        onPatch({
                            colorRamp: val === 'default' ? undefined : val,
                            colorRange: undefined,
                        })
                    }
                    options={COLOR_RAMP_OPTIONS}
                    aria-label="Color Ramp"
                />
            </div>
            <div className="viewerAdvNumGrid viewerAdvThreeCol">
                <label
                    className="viewerAdvMiniField"
                    title="Clamp the lower end of the color scale to a fixed value"
                >
                    <span>Min</span>
                    <NumInput
                        value={config.colorMin}
                        onChange={(v) =>
                            onPatch({
                                colorMin: v,
                                centerAt:
                                    v != null ? undefined : config.centerAt,
                            })
                        }
                        ariaLabel="Color Min"
                    />
                </label>
                <label
                    className="viewerAdvMiniField"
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
                    className="viewerAdvMiniField"
                    title="Clamp the upper end of the color scale to a fixed value"
                >
                    <span>Max</span>
                    <NumInput
                        value={config.colorMax}
                        onChange={(v) =>
                            onPatch({
                                colorMax: v,
                                centerAt:
                                    v != null ? undefined : config.centerAt,
                            })
                        }
                        ariaLabel="Color Max"
                    />
                </label>
            </div>
        </div>
    )

    // Unified 3-way interaction mode for Scatter and Bar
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

    // Parallel dimensions helper (syncs both dimensions and fields)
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
        onPatch({
            dimensions: next,
            fields: next.map((d) => d.field),
        })
    }

    const moveParallelDim = (idx, delta) => {
        const target = idx + delta
        if (target < 0 || target >= parallelDims.length) return
        const next = [...parallelDims]
        const [item] = next.splice(idx, 1)
        next.splice(target, 0, item)
        onPatch({
            dimensions: next,
            fields: next.map((d) => d.field),
        })
    }

    // Multi-Y fields for Line
    const lineYFields = useMemo(() => {
        if (chartType !== 'line') return []
        if (Array.isArray(config.yFields) && config.yFields.length > 0) {
            return config.yFields
        }
        return config.yField ? [config.yField] : []
    }, [chartType, config.yFields, config.yField])

    const toggleLineYField = (key, checked) => {
        let next = checked
            ? Array.from(new Set([...lineYFields, key]))
            : lineYFields.filter((k) => k !== key)
        if (next.length === 0) next = [key]
        onPatch({
            yField: next[0],
            yFields: next.length > 1 ? next : undefined,
            dualYAxis: next.length >= 2 ? Boolean(config.dualYAxis) : false,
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
        if (
            Array.isArray(config.stageFields) &&
            config.stageFields.length >= 2
        ) {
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
            {/* Scatter options */}
            {chartType === 'scatter' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Scatter plot interaction mode and diagonal reference line"
                    >
                        Scatter Options
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Choose what dragging on the scatter plot does: select points on the map, or zoom/pan"
                        >
                            <span className="viewerBuilderLabel">
                                Interaction
                            </span>
                            <Select
                                value={interactionMode}
                                onValueChange={handleInteractionModeChange}
                                options={[
                                    { value: 'none', label: 'Off' },
                                    {
                                        value: 'brush',
                                        label: 'Drag-Select to Map',
                                    },
                                    { value: 'zoom', label: 'Zoom & Pan' },
                                ]}
                                aria-label="Scatter Interaction Mode"
                            />
                        </div>
                        <div
                            className="viewerBuilderFieldCol viewerAdvCheckCenter"
                            title="Draw a 1:1 diagonal y = x reference line (shown when X and Y ranges overlap)"
                        >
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
                        </div>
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
                    {(fields.numeric || []).length >= 2 && (
                        <div className="viewerBuilderFieldCol">
                            <span
                                className="viewerBuilderLabel"
                                title="Plot multiple numeric fields together as separate lines"
                            >
                                Multi-Y Series ({lineYFields.length})
                            </span>
                            {config.seriesField ? (
                                <div className="viewerAdvNote">
                                    Disabled while Series / Color is set. Clear
                                    Series / Color to plot multiple Y fields.
                                </div>
                            ) : (
                                <div className="viewerBuilderAxisChecks">
                                    {(fields.numeric || []).map((fname) => {
                                        const isChecked =
                                            lineYFields.includes(fname)
                                        return (
                                            <Checkbox
                                                key={fname}
                                                showCheck
                                                checked={isChecked}
                                                disabled={
                                                    isChecked &&
                                                    lineYFields.length <= 1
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
                            )}
                        </div>
                    )}
                    <div className="viewerAdvCheckGrid">
                        {lineYFields.length >= 2 && !config.seriesField && (
                            <span title="Plot the second Y series on an independent right-hand axis with its own scale">
                                <Checkbox
                                    showCheck
                                    checked={Boolean(config.dualYAxis)}
                                    onCheckedChange={(c) =>
                                        onPatch({ dualYAxis: Boolean(c) })
                                    }
                                >
                                    Dual Y Axis
                                </Checkbox>
                            </span>
                        )}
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
                            value={config.step || 'none'}
                            onValueChange={(val) =>
                                onPatch({
                                    step: val === 'none' ? undefined : val,
                                })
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
                        title="Sorting, ranking, splitting, orientation, stacking, labels, and interaction"
                    >
                        Bar Options
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Order categories by bar height or alphabetically"
                        >
                            <span className="viewerBuilderLabel">Sort</span>
                            <Select
                                value={config.sortBy || 'none'}
                                onValueChange={(val) =>
                                    onPatch({
                                        sortBy:
                                            val === 'none' ? undefined : val,
                                    })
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
                        <label
                            className="viewerAdvMiniField"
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
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Split each category bar into grouped or stacked series by a categorical field"
                        >
                            <span className="viewerBuilderLabel">Split By</span>
                            <Select
                                value={config.seriesField || '__none__'}
                                onValueChange={(val) =>
                                    onPatch({
                                        seriesField:
                                            val === '__none__'
                                                ? undefined
                                                : val,
                                        stack:
                                            val === '__none__'
                                                ? false
                                                : Boolean(config.stack),
                                    })
                                }
                                options={fieldOpts('cat', true, '(None)')}
                                aria-label="Bar Split By"
                            />
                        </div>
                        <div
                            className="viewerBuilderFieldCol"
                            title="Choose what dragging on the bar chart does: select bars on the map, or zoom/pan"
                        >
                            <span className="viewerBuilderLabel">
                                Interaction
                            </span>
                            <Select
                                value={interactionMode}
                                onValueChange={handleInteractionModeChange}
                                options={[
                                    { value: 'none', label: 'Off' },
                                    {
                                        value: 'brush',
                                        label: 'Drag-Select to Map',
                                    },
                                    { value: 'zoom', label: 'Zoom & Pan' },
                                ]}
                                aria-label="Bar Interaction Mode"
                            />
                        </div>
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
                        title="Binning, percentage scaling, summary markers, and map brushing"
                    >
                        Histogram Options
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title={
                                config.binWidth != null &&
                                config.binWidth !== ''
                                    ? 'Disabled while a fixed Bin Width is set'
                                    : 'Number of equal-width buckets (Auto picks a count based on sample size)'
                            }
                        >
                            <span className="viewerBuilderLabel">Bins</span>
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
                                onValueChange={(v) =>
                                    onPatch({
                                        bins:
                                            v === '__auto__'
                                                ? undefined
                                                : Number(v),
                                    })
                                }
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
                        <label
                            className="viewerAdvMiniField"
                            title="Fixed numeric width for each bin (overrides Bins when set)"
                        >
                            <span>Bin Width</span>
                            <NumInput
                                value={config.binWidth}
                                min={0}
                                onChange={(v) =>
                                    onPatch({
                                        binWidth:
                                            v != null && v > 0 ? v : undefined,
                                        bins:
                                            v != null && v > 0
                                                ? undefined
                                                : config.bins,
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
                                checked={config.donut !== false}
                                onCheckedChange={(c) =>
                                    onPatch({ donut: Boolean(c) })
                                }
                            >
                                Donut Ring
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
                            value={config.sort || 'none'}
                            onValueChange={(val) =>
                                onPatch({
                                    sort: val === 'none' ? undefined : val,
                                })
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
                    <div className="viewerAdvNumGrid">
                        <label
                            className="viewerAdvMiniField"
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
                            className="viewerAdvMiniField"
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
                            className="viewerAdvMiniField"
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
                            className="viewerAdvMiniField"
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
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Overlay the layer mean or median profile as a dashed reference polygon"
                        >
                            <span className="viewerBuilderLabel">Baseline</span>
                            <Select
                                value={config.baseline || 'none'}
                                onValueChange={(val) =>
                                    onPatch({
                                        baseline:
                                            val === 'none' ? undefined : val,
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
                        <div
                            className="viewerBuilderFieldCol"
                            title="Draw concentric grid rings as polygons or smooth circles"
                        >
                            <span className="viewerBuilderLabel">Shape</span>
                            <Select
                                value={config.radarShape || 'polygon'}
                                onValueChange={(val) =>
                                    onPatch({
                                        radarShape:
                                            val === 'polygon' ? undefined : val,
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
                        <label
                            className="viewerAdvMiniField"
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
                            className="viewerAdvMiniField"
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
                            className="viewerAdvMiniField"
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
                    <div className="viewerAdvNumGrid">
                        <label
                            className="viewerAdvMiniField"
                            title="Opacity of active/unfiltered polylines (0 to 1)"
                        >
                            <span>Line Opacity</span>
                            <NumInput
                                value={config.lineOpacity}
                                min={0}
                                max={1}
                                step={0.05}
                                onChange={(v) => onPatch({ lineOpacity: v })}
                                placeholder="0.65"
                                ariaLabel="Line Opacity"
                            />
                        </label>
                        <label
                            className="viewerAdvMiniField"
                            title="Opacity of dimmed polylines outside a brushed range (0 to 1)"
                        >
                            <span>Dim Opacity</span>
                            <NumInput
                                value={config.inactiveOpacity}
                                min={0}
                                max={1}
                                step={0.05}
                                onChange={(v) =>
                                    onPatch({ inactiveOpacity: v })
                                }
                                placeholder="0.22"
                                ariaLabel="Dimmed Line Opacity"
                            />
                        </label>
                    </div>
                    {parallelDims.length > 0 && (
                        <>
                            <div
                                className="viewerAdvGroupTitle"
                                title="Reorder axes left-to-right and customize inversion, log scale, or min/max per axis"
                            >
                                Axis Order &amp; Scale
                            </div>
                            <div className="viewerAdvDimList">
                                {parallelDims.map((dim, idx) => (
                                    <div
                                        key={dim.field}
                                        className="viewerAdvDimCard"
                                    >
                                        <div className="viewerAdvDimHead">
                                            <span
                                                className="viewerAdvDimName"
                                                title={dim.field}
                                            >
                                                {idx + 1}.{' '}
                                                {formatFieldLabel(dim.field)}
                                            </span>
                                            <div className="viewerAdvDimBtns">
                                                <IconButton
                                                    size="sm"
                                                    aria-label="Move axis left"
                                                    title="Move axis left"
                                                    disabled={idx === 0}
                                                    onClick={() =>
                                                        moveParallelDim(idx, -1)
                                                    }
                                                >
                                                    <i className="mdi mdi-arrow-left mdi-14px" />
                                                </IconButton>
                                                <IconButton
                                                    size="sm"
                                                    aria-label="Move axis right"
                                                    title="Move axis right"
                                                    disabled={
                                                        idx ===
                                                        parallelDims.length - 1
                                                    }
                                                    onClick={() =>
                                                        moveParallelDim(idx, 1)
                                                    }
                                                >
                                                    <i className="mdi mdi-arrow-right mdi-14px" />
                                                </IconButton>
                                            </div>
                                        </div>
                                        <div className="viewerAdvDimRow">
                                            <span title="Flip this axis upside down">
                                                <Checkbox
                                                    showCheck
                                                    checked={Boolean(
                                                        dim.inverse
                                                    )}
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
                        </>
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
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Number of compass wedges around the 360° circle"
                        >
                            <span className="viewerBuilderLabel">Sectors</span>
                            <Select
                                value={String(config.sectors || 16)}
                                onValueChange={(val) =>
                                    onPatch({ sectors: Number(val) })
                                }
                                options={[
                                    { value: '4', label: '4 (90°)' },
                                    { value: '8', label: '8 (45°)' },
                                    { value: '12', label: '12 (30°)' },
                                    { value: '16', label: '16 (Compass)' },
                                    { value: '24', label: '24 (15°)' },
                                    { value: '36', label: '36 (10°)' },
                                ]}
                                aria-label="Polar Sectors"
                            />
                        </div>
                        <div
                            className="viewerBuilderFieldCol"
                            title={
                                polarHasMagnitude
                                    ? 'How values inside each compass sector are combined'
                                    : 'In Count mode (no Magnitude field), sectors show feature counts or percentages'
                            }
                        >
                            <span className="viewerBuilderLabel">
                                Aggregate
                            </span>
                            <Select
                                value={polarAggregateValue}
                                onValueChange={(val) =>
                                    onPatch({
                                        aggregate:
                                            val === 'sum' ? undefined : val,
                                    })
                                }
                                options={polarAggregateOptions}
                                aria-label="Polar Aggregate"
                            />
                        </div>
                    </div>
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title="Stack each sector into colored bands by a category or numeric field (e.g. wind speed)"
                        >
                            <span className="viewerBuilderLabel">Stack By</span>
                            <Select
                                value={config.stackField || '__none__'}
                                onValueChange={(val) =>
                                    onPatch({
                                        stackField:
                                            val === '__none__'
                                                ? undefined
                                                : val,
                                        stackBins:
                                            val === '__none__' ||
                                            !numFieldSet.has(val)
                                                ? undefined
                                                : config.stackBins,
                                    })
                                }
                                options={fieldOpts('all', true, '(None)')}
                                aria-label="Polar Stack By"
                            />
                        </div>
                        <label
                            className="viewerAdvMiniField"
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
                    <div className="viewerAdvCheckGrid">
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
                    <div className="viewerBuilderTwoCol">
                        <div
                            className="viewerBuilderFieldCol"
                            title={
                                config.valueField
                                    ? 'How multiple features landing in the same heatmap cell are aggregated'
                                    : 'Intensity is set to Count — select an Intensity field to aggregate values'
                            }
                        >
                            <span className="viewerBuilderLabel">
                                Aggregate
                            </span>
                            <Select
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
                                              {
                                                  value: 'count',
                                                  label: 'Count',
                                              },
                                          ]
                                        : [{ value: 'count', label: 'Count' }]
                                }
                                aria-label="Heatmap Aggregate"
                            />
                        </div>
                        <div
                            className="viewerBuilderFieldCol viewerAdvCheckCenter"
                            title="Display the numeric value inside each heatmap cell"
                        >
                            <Checkbox
                                showCheck
                                checked={Boolean(config.showLabels)}
                                onCheckedChange={(c) =>
                                    onPatch({ showLabels: Boolean(c) })
                                }
                            >
                                Cell Labels
                            </Checkbox>
                        </div>
                    </div>
                    <div className="viewerAdvNumGrid">
                        <label
                            className="viewerAdvMiniField"
                            title={
                                isXBinnable
                                    ? 'Number of numeric or time bins along the X axis'
                                    : 'Only applies when X Axis is numeric or temporal'
                            }
                        >
                            <span>X Bins</span>
                            <NumInput
                                value={config.xBins}
                                disabled={!isXBinnable}
                                min={2}
                                max={60}
                                step={1}
                                onChange={(v) => onPatch({ xBins: v })}
                                placeholder={isXBinnable ? 'Auto' : 'Cat'}
                                ariaLabel="Heatmap X Bins"
                            />
                        </label>
                        <label
                            className="viewerAdvMiniField"
                            title={
                                isYBinnable
                                    ? 'Number of numeric or time bins along the Y axis'
                                    : 'Only applies when Y Axis is numeric or temporal'
                            }
                        >
                            <span>Y Bins</span>
                            <NumInput
                                value={config.yBins}
                                disabled={!isYBinnable}
                                min={2}
                                max={60}
                                step={1}
                                onChange={(v) => onPatch({ yBins: v })}
                                placeholder={isYBinnable ? 'Auto' : 'Cat'}
                                ariaLabel="Heatmap Y Bins"
                            />
                        </label>
                    </div>
                </div>
            )}

            {/* Sunburst options */}
            {chartType === 'sunburst' && (
                <>
                    <OrderedFieldList
                        label="Hierarchy Rings (2–5)"
                        title="Order of nested rings from innermost (1) to outermost"
                        fields={hierarchyFields}
                        allOptions={fieldOpts('cat')}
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
                    <div className="viewerAdvGroup">
                        <div
                            className="viewerAdvGroupTitle"
                            title="Secondary color variable, sorting, and label density"
                        >
                            Sunburst Options
                        </div>
                        <div className="viewerLtFieldRow">
                            <span
                                className="viewerLtFieldLabel"
                                title="Color rings by a numeric metric (continuous ramp) or category field"
                            >
                                Color By
                            </span>
                            <Select
                                value={config.colorField || '__none__'}
                                onValueChange={(val) =>
                                    onPatch({
                                        colorField:
                                            val === '__none__'
                                                ? undefined
                                                : val,
                                    })
                                }
                                options={fieldOpts('all', true, 'Hierarchy')}
                                aria-label="Sunburst Color By"
                            />
                        </div>
                    </div>
                    {supportsSunburstColorRamp && renderColorRampGroup()}
                    <div className="viewerAdvGroup">
                        <div className="viewerBuilderTwoCol">
                            <div
                                className="viewerBuilderFieldCol"
                                title="Sort sibling wedges by size within each ring"
                            >
                                <span className="viewerBuilderLabel">Sort</span>
                                <Select
                                    value={config.sort || 'desc'}
                                    onValueChange={(val) =>
                                        onPatch({
                                            sort:
                                                val === 'desc'
                                                    ? undefined
                                                    : val,
                                        })
                                    }
                                    options={[
                                        {
                                            value: 'desc',
                                            label: 'Largest First',
                                        },
                                        {
                                            value: 'asc',
                                            label: 'Smallest First',
                                        },
                                        {
                                            value: 'none',
                                            label: 'Data Order',
                                        },
                                    ]}
                                    aria-label="Sunburst Sort"
                                />
                            </div>
                            <label
                                className="viewerAdvMiniField"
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
                </>
            )}

            {/* Sankey options */}
            {chartType === 'sankey' && (
                <>
                    <OrderedFieldList
                        label="Flow Stages (2–5)"
                        title="Ordered columns from source (1) to final target stage"
                        fields={stageFields}
                        allOptions={fieldOpts('cat')}
                        minItems={2}
                        maxItems={5}
                        warnAdjacentDuplicates
                        onChange={(next) =>
                            onPatch({
                                stageFields: next,
                                hierarchyFields: next,
                                sourceField: next[0],
                                targetField: next[1],
                            })
                        }
                    />
                    <div className="viewerAdvGroup">
                        <div
                            className="viewerAdvGroupTitle"
                            title="Link coloring, orientation, and node cap per stage"
                        >
                            Sankey Options
                        </div>
                        <div className="viewerBuilderTwoCol">
                            <div
                                className="viewerBuilderFieldCol"
                                title="Color flow ribbons by source node, target node, or a gradient between them"
                            >
                                <span className="viewerBuilderLabel">
                                    Link Color
                                </span>
                                <Select
                                    value={config.linkColor || 'gradient'}
                                    onValueChange={(val) =>
                                        onPatch({
                                            linkColor:
                                                val === 'gradient'
                                                    ? undefined
                                                    : val,
                                        })
                                    }
                                    options={[
                                        {
                                            value: 'gradient',
                                            label: 'Gradient',
                                        },
                                        { value: 'source', label: 'Source' },
                                        { value: 'target', label: 'Target' },
                                    ]}
                                    aria-label="Sankey Link Color"
                                />
                            </div>
                            <div
                                className="viewerBuilderFieldCol"
                                title="Flow left-to-right (Horizontal) or top-to-bottom (Vertical, great for narrow panels)"
                            >
                                <span className="viewerBuilderLabel">
                                    Orientation
                                </span>
                                <Select
                                    value={config.orient || 'horizontal'}
                                    onValueChange={(val) =>
                                        onPatch({
                                            orient:
                                                val === 'horizontal'
                                                    ? undefined
                                                    : val,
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
                            <span
                                className="viewerLtFieldLabel"
                                title="Maximum nodes shown per stage before grouping the tail into Other (default 18)"
                            >
                                Max Nodes / Stage
                            </span>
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
                        </div>
                    </div>
                </>
            )}

            {/* Color Ramp & Limits for Scatter, Parallel, Heatmap */}
            {supportsColorRamp && renderColorRampGroup()}

            {/* Generic Scale, Range & Reference — placed BELOW chart-specific controls */}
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
                                        onPatch({
                                            xType: c ? 'log' : undefined,
                                        })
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
                        <div className="viewerAdvNumGrid">
                            {supportsXRange && (
                                <>
                                    <label
                                        className="viewerAdvMiniField"
                                        title="Fixed lower bound for the X axis (leave blank for Auto)"
                                    >
                                        <span>X Min</span>
                                        <NumInput
                                            value={config.xMin}
                                            onChange={(v) =>
                                                onPatch({ xMin: v })
                                            }
                                            ariaLabel="X Min"
                                        />
                                    </label>
                                    <label
                                        className="viewerAdvMiniField"
                                        title="Fixed upper bound for the X axis (leave blank for Auto)"
                                    >
                                        <span>X Max</span>
                                        <NumInput
                                            value={config.xMax}
                                            onChange={(v) =>
                                                onPatch({ xMax: v })
                                            }
                                            ariaLabel="X Max"
                                        />
                                    </label>
                                </>
                            )}
                            {supportsYRange && (
                                <>
                                    <label
                                        className="viewerAdvMiniField"
                                        title="Fixed lower bound for the value axis (leave blank for Auto)"
                                    >
                                        <span>{yAxisShortLabel} Min</span>
                                        <NumInput
                                            value={config.yMin}
                                            onChange={(v) =>
                                                onPatch({ yMin: v })
                                            }
                                            ariaLabel={`${yAxisShortLabel} Min`}
                                        />
                                    </label>
                                    <label
                                        className="viewerAdvMiniField"
                                        title="Fixed upper bound for the value axis (leave blank for Auto)"
                                    >
                                        <span>{yAxisShortLabel} Max</span>
                                        <NumInput
                                            value={config.yMax}
                                            onChange={(v) =>
                                                onPatch({ yMax: v })
                                            }
                                            ariaLabel={`${yAxisShortLabel} Max`}
                                        />
                                    </label>
                                </>
                            )}
                        </div>
                    )}
                    {(supportsRefX || supportsRefY) && (
                        <div
                            className={
                                supportsRefX && supportsRefY
                                    ? 'viewerAdvNumGrid'
                                    : 'viewerLtFieldRow'
                            }
                        >
                            {supportsRefX && (
                                <label
                                    className="viewerAdvMiniField"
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
                            {supportsRefY &&
                                (supportsRefX ? (
                                    <label
                                        className="viewerAdvMiniField"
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
                                ) : (
                                    <>
                                        <span
                                            className="viewerLtFieldLabel"
                                            title={
                                                isHorizontal
                                                    ? 'Draw a dashed threshold line at this value along the horizontal axis'
                                                    : 'Draw a dashed horizontal threshold line at this Y value'
                                            }
                                        >
                                            Ref {yAxisShortLabel}
                                        </span>
                                        <NumInput
                                            value={config.referenceY}
                                            onChange={(v) =>
                                                onPatch({ referenceY: v })
                                            }
                                            placeholder="Off"
                                            ariaLabel={`Reference ${yAxisShortLabel}`}
                                        />
                                    </>
                                ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}
