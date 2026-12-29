import React, { useMemo } from 'react'
import {
    Checkbox,
    ColorRampPicker,
    IconButton,
    Select,
    TextInput,
} from '../../../../design-system/components'
import {
    DEFAULT_COLOR_RAMP,
    GRAPH_COLOR_RAMPS,
    getColorRampSwatch,
    normalizeColorRampName,
} from '../graph/GraphHelpers'

const GRAPH_COLOR_RAMP_SWATCHES = GRAPH_COLOR_RAMPS.map((name) =>
    getColorRampSwatch(name)
).filter(Boolean)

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

export function OrderedFieldList({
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

    if (config.seriesField && ['scatter', 'parallel'].includes(chartType)) n++
    if (config.sizeField && chartType === 'scatter') n++
    if (config.labelField && ['scatter', 'parallel'].includes(chartType)) n++

    if (
        config.invertX &&
        ['scatter', 'line', 'bar', 'boxplot', 'heatmap'].includes(chartType)
    )
        n++
    if (config.invertY && ['bar', 'boxplot', 'heatmap'].includes(chartType))
        n++

    if (config.xType === 'log' && chartType === 'scatter') n++
    if (
        config.yType === 'log' &&
        ['scatter', 'line', 'boxplot'].includes(chartType)
    )
        n++
    if (isNum(config.xMin)) n++
    if (isNum(config.xMax)) n++
    if (isNum(config.yMin)) n++
    if (isNum(config.yMax)) n++
    if (isNum(config.referenceX)) n++
    if (isNum(config.referenceY)) n++
    if (config.referenceLine === 'y=x' && chartType === 'scatter') n++

    if (
        config.colorRamp &&
        config.colorRamp !== 'default' &&
        config.colorRamp !== DEFAULT_COLOR_RAMP
    )
        n++
    if (config.colorRampReverse) n++
    if (isNum(config.centerAt)) n++
    if (isNum(config.colorMin)) n++
    if (isNum(config.colorMax)) n++

    if (
        config.enableDataZoom &&
        ['scatter', 'bar'].includes(chartType)
    )
        n++

    if (chartType === 'line') {
        if (hasArr(config.yFields, 2)) n++
        if (config.dualYAxis) n++
        if (config.smooth && (!config.step || config.step === 'none')) n++
        if (config.area) n++
        if (config.connectNulls) n++
        if (config.step && config.step !== 'none') n++
    }
    if (chartType === 'bar') {
        if (isNum(config.topN)) n++
        if (config.seriesField && config.stack === false) n++
        if (config.showLabels) n++
    }
    if (chartType === 'histogram') {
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
    if (chartType === 'heatmap') {
        if (isNum(config.xBins)) n++
        if (isNum(config.yBins)) n++
        if (config.showLabels) n++
    }
    if (chartType === 'sunburst') {
        if (config.sort && config.sort !== 'desc') n++
    }
    if (chartType === 'sankey') {
        if (config.orient === 'vertical') n++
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
    const supportsLogY = ['scatter', 'line', 'boxplot'].includes(chartType)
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
                <ColorRampPicker
                    value={normalizeColorRampName(config.colorRamp)}
                    onValueChange={(val) =>
                        onPatch({
                            colorRamp: val,
                            colorRange: undefined,
                        })
                    }
                    ramps={(() => {
                        const active = normalizeColorRampName(config.colorRamp)
                        if (
                            GRAPH_COLOR_RAMP_SWATCHES.some(
                                (r) => r.name === active
                            )
                        ) {
                            return GRAPH_COLOR_RAMP_SWATCHES
                        }
                        const extra = getColorRampSwatch(active)
                        return extra
                            ? [extra, ...GRAPH_COLOR_RAMP_SWATCHES]
                            : GRAPH_COLOR_RAMP_SWATCHES
                    })()}
                    showNames
                    portal
                    aria-label="Color Ramp"
                />
            </div>
            <div className="viewerAdvCheckGrid">
                <span title="Flip the color ramp from high to low">
                    <Checkbox
                        showCheck
                        checked={Boolean(config.colorRampReverse)}
                        onCheckedChange={(checked) =>
                            onPatch({
                                colorRampReverse: Boolean(checked)
                                    ? true
                                    : undefined,
                            })
                        }
                    >
                        Reverse Ramp
                    </Checkbox>
                </span>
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
                                    Disabled while Color By is set. Clear Color
                                    By to plot multiple Y fields.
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
                        <span
                            title={
                                config.step && config.step !== 'none'
                                    ? 'Disabled while Step Mode is active'
                                    : 'Smooth the line with curved spline interpolation'
                            }
                        >
                            <Checkbox
                                showCheck
                                disabled={Boolean(
                                    config.step && config.step !== 'none'
                                )}
                                checked={
                                    Boolean(config.smooth) &&
                                    (!config.step || config.step === 'none')
                                }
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
                                    smooth:
                                        val !== 'none'
                                            ? false
                                            : config.smooth,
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
                        title="Ranking, stacking, labels, and interaction"
                    >
                        Bar Options
                    </div>
                    <div className="viewerBuilderTwoCol">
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
                        {config.seriesField && (
                            <span title="Stack Color By series vertically within each category bar (uncheck for side-by-side bars)">
                                <Checkbox
                                    showCheck
                                    checked={config.stack !== false}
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
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Fixed numeric width for each bin (overrides Bins when set)"
                        >
                            Bin Width
                        </span>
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

            {/* Parallel options */}
            {chartType === 'parallel' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Line opacity and per-axis order, inversion, log scale, and bounds"
                    >
                        Parallel Options
                    </div>
                    {parallelDims.length > 0 && (
                        <>
                            <div
                                className="viewerAdvGroupTitle"
                                title="Reorder parallel axes left-to-right"
                            >
                                Axis Order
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
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Heatmap options */}
            {chartType === 'heatmap' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Numeric/time axis binning and cell value labels"
                    >
                        Heatmap Options
                    </div>
                    <div className="viewerAdvCheckGrid">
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
                    {supportsSunburstColorRamp && renderColorRampGroup()}
                    <div className="viewerAdvGroup">
                        <div
                            className="viewerAdvGroupTitle"
                            title="Wedge sorting within each ring"
                        >
                            Sunburst Options
                        </div>
                        <div className="viewerLtFieldRow">
                            <span
                                className="viewerLtFieldLabel"
                                title="Sort sibling wedges by size within each ring"
                            >
                                Sort
                            </span>
                            <Select
                                value={config.sort || 'desc'}
                                onValueChange={(val) =>
                                    onPatch({
                                        sort:
                                            val === 'desc' ? undefined : val,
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
                    </div>
                </>
            )}

            {/* Sankey options */}
            {chartType === 'sankey' && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Flow layout orientation"
                    >
                        Sankey Options
                    </div>
                    <div className="viewerLtFieldRow">
                        <span
                            className="viewerLtFieldLabel"
                            title="Flow left-to-right (Horizontal) or top-to-bottom (Vertical, great for narrow panels)"
                        >
                            Orientation
                        </span>
                        <Select
                            value={config.orient || 'horizontal'}
                            onValueChange={(val) =>
                                onPatch({
                                    orient:
                                        val === 'horizontal' ? undefined : val,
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
            )}

            {/* Color Ramp & Limits for Scatter, Parallel, Heatmap */}
            {supportsColorRamp && renderColorRampGroup()}

            {/* Generic Scale, Range & Reference — placed BELOW chart-specific controls */}
            {(isCartesian || chartType === 'heatmap') && (
                <div className="viewerAdvGroup">
                    <div
                        className="viewerAdvGroupTitle"
                        title="Configure axis direction, logarithmic scales, fixed axis bounds, and threshold reference lines"
                    >
                        Scale, Range &amp; Reference
                    </div>
                    <div className="viewerAdvCheckGrid">
                        {['scatter', 'line', 'bar', 'boxplot', 'heatmap'].includes(
                            chartType
                        ) &&
                            (chartType !== 'boxplot' ||
                                Boolean(config.groupBy || config.xField)) && (
                                <span title="Reverse the horizontal axis direction (right-to-left)">
                                    <Checkbox
                                        showCheck
                                        checked={Boolean(config.invertX)}
                                        onCheckedChange={(c) =>
                                            onPatch({ invertX: Boolean(c) })
                                        }
                                    >
                                        Invert X
                                    </Checkbox>
                                </span>
                            )}
                        {['bar', 'boxplot', 'heatmap'].includes(chartType) && (
                            <span title="Reverse the vertical axis direction (top-to-bottom)">
                                <Checkbox
                                    showCheck
                                    checked={Boolean(config.invertY)}
                                    onCheckedChange={(c) =>
                                        onPatch({ invertY: Boolean(c) })
                                    }
                                >
                                    Invert Y
                                </Checkbox>
                            </span>
                        )}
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
