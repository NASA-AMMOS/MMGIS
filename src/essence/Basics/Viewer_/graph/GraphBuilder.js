import $ from 'jquery'
import { toFiniteNumber } from './GraphHelpers'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/

/**
 * Inspect an array of GeoJSON features and classify their property keys into
 * numeric, categorical, temporal, array, and virtual coordinate fields.
 *
 * @param {Array<object>} features
 * @param {object} [layerData]
 * @returns {{
 *   numeric: string[],
 *   categorical: string[],
 *   temporal: string[],
 *   array: string[],
 *   virtual: string[],
 *   all: Array<{ name: string, kind: string }>,
 *   hasZ: boolean,
 *   featureCount: number
 * }}
 */
export function inspectLayerFields(features = [], layerData = null) {
    const sample = Array.isArray(features) ? features.slice(0, 200) : []
    const stats = new Map()
    let hasZ = false

    for (const f of sample) {
        const coords = f?.geometry?.coordinates
        if (
            Array.isArray(coords) &&
            typeof coords[2] === 'number' &&
            Number.isFinite(coords[2])
        ) {
            hasZ = true
        }
        const props = f?.properties
        if (!props || typeof props !== 'object') continue
        for (const [key, val] of Object.entries(props)) {
            if (key.startsWith('_') || key === 'images' || key === 'style') {
                continue
            }
            if (val === null || val === undefined || val === '') continue
            let s = stats.get(key)
            if (!s) {
                s = { num: 0, str: 0, time: 0, arr: 0, total: 0 }
                stats.set(key, s)
            }
            s.total += 1
            if (Array.isArray(val)) {
                s.arr += 1
            } else if (typeof val === 'object') {
                // Skip nested objects in simple flat dropdowns
            } else if (toFiniteNumber(val) !== null && typeof val !== 'boolean') {
                s.num += 1
            } else if (
                typeof val === 'string' &&
                ISO_DATE_RE.test(val.trim()) &&
                !Number.isNaN(Date.parse(val.trim()))
            ) {
                s.time += 1
            } else {
                s.str += 1
            }
        }
    }

    const numeric = []
    const categorical = []
    const temporal = []
    const array = []

    const timeStartProp = layerData?.time?.startProp
    if (typeof timeStartProp === 'string' && timeStartProp.trim()) {
        temporal.push(timeStartProp.trim())
    }

    for (const [key, s] of stats.entries()) {
        if (s.arr > 0 && s.arr >= s.total * 0.5) {
            array.push(key)
        } else if (s.time > 0 && s.time >= s.total * 0.5) {
            if (!temporal.includes(key)) temporal.push(key)
        } else if (s.num > 0 && s.num >= s.total * 0.6) {
            numeric.push(key)
        } else if (s.str > 0) {
            categorical.push(key)
        }
    }

    const virtual = ['$lon', '$lat']
    if (hasZ) virtual.push('$depth')

    const all = [
        ...numeric.map((name) => ({ name, kind: 'number' })),
        ...temporal.map((name) => ({ name, kind: 'time' })),
        ...categorical.map((name) => ({ name, kind: 'string' })),
        ...array.map((name) => ({ name, kind: 'array' })),
        ...virtual.map((name) => ({ name, kind: 'coord' })),
    ]

    return {
        numeric,
        categorical,
        temporal,
        array,
        virtual,
        all,
        hasZ,
        featureCount: Array.isArray(features) ? features.length : 0,
    }
}

export const BUILDER_CHART_TYPES = [
    { id: 'scatter', label: 'Scatter', fields: ['xField', 'yField', 'colorField'] },
    { id: 'histogram', label: 'Histogram', fields: ['valueField'] },
    { id: 'line', label: 'Line / Time', fields: ['xField', 'yField', 'seriesField'] },
    { id: 'bar', label: 'Bar (Group)', fields: ['xField', 'yField', 'groupBy'] },
    { id: 'boxplot', label: 'Box Plot', fields: ['categoryField', 'valueField'] },
    { id: 'pie', label: 'Pie / Donut', fields: ['categoryField', 'valueField'] },
    { id: 'radar', label: 'Radar', fields: ['fields'] },
    { id: 'parallel', label: 'Parallel', fields: ['fields'] },
    { id: 'polar', label: 'Polar / Rose', fields: ['xField', 'yField'] },
    { id: 'heatmap', label: 'Heatmap', fields: ['xField', 'yField', 'valueField'] },
    { id: 'sunburst', label: 'Sunburst', fields: ['hierarchyFields'] },
    { id: 'treemap', label: 'Treemap', fields: ['hierarchyFields'] },
    { id: 'sankey', label: 'Sankey', fields: ['hierarchyFields'] },
]

/**
 * Evaluate each chart type's compatibility against the resolved Data Context.
 *
 * @param {object} ctx
 * @param {ReturnType<typeof inspectLayerFields>} ctx.fields
 * @param {'layer'|'viewport'|'feature'} ctx.scope
 * @param {boolean} ctx.hasFeature
 * @param {boolean} [ctx.isTemporal]
 * @returns {Array<{ id: string, label: string, status: 'ideal'|'possible'|'disabled', reason: string, fields: string[] }>}
 */
export function evaluateChartCompatibility(ctx) {
    const fields = ctx?.fields || inspectLayerFields([])
    const scope = ctx?.scope || 'layer'
    const isSingle = scope === 'feature'
    const numCount = fields.numeric.length
    const catCount = fields.categorical.length
    const timeCount = fields.temporal.length
    const hasArray = fields.array.length > 0
    const isTemporal = Boolean(ctx?.isTemporal) || timeCount > 0

    const results = BUILDER_CHART_TYPES.map((ct) => {
        let status = 'possible'
        let reason = ''

        switch (ct.id) {
            case 'scatter':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs 2+ features — switch scope to Layer or Viewport'
                } else if (numCount >= 2) {
                    status = 'ideal'
                    reason = `Compare ${fields.numeric[0]} vs ${fields.numeric[1]}`
                } else {
                    status = 'possible'
                    reason = 'Can plot using $lon / $lat coordinates'
                }
                break
            case 'histogram':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple features to bin a distribution'
                } else if (numCount >= 1) {
                    status = 'ideal'
                    reason = `Distribution of ${fields.numeric[0]}`
                } else {
                    status = 'possible'
                    reason = 'Can bin $lon / $lat coordinates'
                }
                break
            case 'line':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Single feature has 1 row — switch to Layer or use an array field'
                } else if (isTemporal && numCount >= 1) {
                    status = 'ideal'
                    reason = 'Chronological time-series synced with TimeUI'
                } else if (numCount >= 2) {
                    status = 'possible'
                    reason = `Ordered profile of ${fields.numeric[0]} vs ${fields.numeric[1]}`
                } else {
                    status = 'possible'
                    reason = 'Requires numeric X and Y fields'
                }
                break
            case 'bar':
                if (catCount >= 1) {
                    status = 'ideal'
                    reason = `Group by ${fields.categorical[0]} (count or numeric aggregate)`
                } else if (numCount >= 1) {
                    status = 'possible'
                    reason = 'Bar per feature'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one categorical or numeric property'
                }
                break
            case 'boxplot':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Requires multiple features per group to compute quartiles'
                } else if (catCount >= 1 && numCount >= 1) {
                    status = 'ideal'
                    reason = `${fields.numeric[0]} quartiles by ${fields.categorical[0]}`
                } else if (numCount >= 1) {
                    status = 'possible'
                    reason = 'Single-group quartile summary'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one numeric field'
                }
                break
            case 'pie':
                if (isSingle) {
                    status = 'disabled'
                    reason = 'Switch scope to Layer or Viewport to break down categories'
                } else if (catCount >= 1) {
                    status = 'ideal'
                    reason = `Category breakdown by ${fields.categorical[0]}`
                } else {
                    status = 'disabled'
                    reason = 'Needs a categorical field to group slices'
                }
                break
            case 'radar':
                if (numCount >= 3) {
                    status = 'ideal'
                    reason = `Multi-attribute fingerprint across ${numCount} numeric fields`
                } else {
                    status = 'disabled'
                    reason = 'Needs at least 3 numeric fields'
                }
                break
            case 'parallel':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple features to compare multivariate patterns'
                } else if (numCount >= 3) {
                    status = 'ideal'
                    reason = `Brush across ${numCount} numeric axes simultaneously`
                } else {
                    status = 'disabled'
                    reason = 'Needs at least 3 numeric fields'
                }
                break
            case 'polar':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple directional observations'
                } else if (numCount >= 1) {
                    status = 'possible'
                    reason = 'Best for angle/bearing (0–360°) + magnitude fields'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one numeric angle field'
                }
                break
            case 'heatmap':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple features across X × Y'
                } else if (numCount + catCount >= 2) {
                    status = 'possible'
                    reason = '2D X × Y density / value matrix'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least 2 fields'
                }
                break
            case 'sunburst':
            case 'treemap':
            case 'sankey':
                if (isSingle) {
                    status = 'disabled'
                    reason = 'Requires multiple features across categorical ranks'
                } else if (catCount >= 2) {
                    status = 'possible'
                    reason = `Hierarchy from ${fields.categorical.slice(0, 3).join(' → ')}`
                } else {
                    status = 'disabled'
                    reason = 'Needs 2+ categorical fields for hierarchy/flow'
                }
                break
            default:
                status = 'possible'
                reason = ''
        }

        return { ...ct, status, reason }
    })

    const rank = { ideal: 0, possible: 1, disabled: 2 }
    return results.sort((a, b) => rank[a.status] - rank[b.status])
}

/**
 * Generate a ready-to-plot graph config with smart default field mappings
 * for a given chart type and inspected layer fields.
 */
export function buildDefaultConfigForType(type, fields, base = {}) {
    const f = fields || inspectLayerFields([])
    const num = f.numeric || []
    const cat = f.categorical || []
    const time = f.temporal || []
    const numOrCoord = [...num, ...(f.virtual || ['$lon', '$lat'])]

    const cfg = {
        title: base.title || `${type.charAt(0).toUpperCase() + type.slice(1)} Graph`,
        type,
        source: base.source || 'features',
        scope: base.scope || 'layer',
        dimOthers: true,
        panOnClick: false,
    }

    if (type === 'scatter') {
        cfg.xField = base.xField || numOrCoord[0] || '$lon'
        cfg.yField = base.yField || numOrCoord[1] || '$lat'
        if (base.colorField || cat[0]) cfg.colorField = base.colorField || cat[0]
        cfg.title = base.title || `${cfg.xField} vs ${cfg.yField}`
    } else if (type === 'histogram') {
        cfg.valueField = base.valueField || numOrCoord[0] || '$lon'
        cfg.title = base.title || `${cfg.valueField} Distribution`
    } else if (type === 'line') {
        if (time[0]) {
            cfg.xField = base.xField || time[0]
            cfg.temporalMode = 'over-time'
            cfg.timeField = time[0]
        } else {
            cfg.xField = base.xField || numOrCoord[0] || '$lon'
        }
        cfg.yField = base.yField || numOrCoord[1] || numOrCoord[0] || '$lat'
        if (base.seriesField) cfg.seriesField = base.seriesField
        cfg.title = base.title || `${cfg.yField} over ${cfg.xField}`
    } else if (type === 'bar') {
        if (cat[0]) {
            cfg.groupBy = base.groupBy || cat[0]
            cfg.aggregate = base.aggregate || 'count'
            cfg.xField = cfg.groupBy
            if (num[0]) cfg.yField = base.yField || num[0]
            cfg.title = base.title || `Count by ${cfg.groupBy}`
        } else {
            cfg.xField = base.xField || numOrCoord[0] || '$id'
            cfg.yField = base.yField || numOrCoord[0] || '$lon'
        }
    } else if (type === 'boxplot') {
        cfg.categoryField = base.categoryField || cat[0] || ''
        cfg.valueField = base.valueField || numOrCoord[0] || '$lon'
        cfg.title = base.title || `${cfg.valueField} Box Plot`
    } else if (type === 'pie') {
        cfg.categoryField = base.categoryField || cat[0] || '$id'
        cfg.groupBy = cfg.categoryField
        cfg.aggregate = 'count'
        cfg.title = base.title || `${cfg.categoryField} Breakdown`
    } else if (type === 'radar' || type === 'parallel') {
        cfg.fields =
            Array.isArray(base.fields) && base.fields.length >= 2
                ? base.fields
                : num.slice(0, 6)
        cfg.title =
            base.title ||
            `${type === 'radar' ? 'Radar' : 'Parallel'} (${cfg.fields.length} fields)`
    } else if (type === 'polar') {
        cfg.xField = base.xField || numOrCoord[0] || '$lon'
        if (numOrCoord[1]) cfg.yField = base.yField || numOrCoord[1]
        cfg.title = base.title || `${cfg.xField} Polar`
    } else if (type === 'heatmap') {
        cfg.xField = base.xField || cat[0] || numOrCoord[0] || '$lon'
        cfg.yField = base.yField || cat[1] || numOrCoord[1] || '$lat'
        cfg.valueField = base.valueField || num[0] || ''
        cfg.title = base.title || `${cfg.xField} × ${cfg.yField} Heatmap`
    } else if (type === 'sunburst' || type === 'treemap' || type === 'sankey') {
        cfg.hierarchyFields =
            Array.isArray(base.hierarchyFields) && base.hierarchyFields.length >= 2
                ? base.hierarchyFields
                : cat.slice(0, 3)
        cfg.title =
            base.title ||
            `${type.charAt(0).toUpperCase() + type.slice(1)} (${cfg.hierarchyFields.join(' → ')})`
    }

    return cfg
}

/**
 * Render the compact, context-aware Graph Builder UI inside `container`.
 * Used for both State 2 ("+ New Graph" ad-hoc tab) and State 3 ("⚙ Edit" drawer).
 *
 * @param {jQuery} container
 * @param {object} opts
 * @param {Array<{ name: string, displayName: string, on: boolean, features: object[], layerData: object }>} opts.layers
 * @param {string|null} [opts.initialLayerName]
 * @param {object|null} [opts.initialConfig]
 * @param {boolean} [opts.hasFeature]
 * @param {boolean} [opts.isEditMode]
 * @param {(result: { layerName: string, config: object }) => void} opts.onApply
 * @param {() => void} [opts.onCancel]
 */
export function renderGraphBuilder(container, opts) {
    const layers = Array.isArray(opts?.layers) ? opts.layers : []
    const hasFeature = Boolean(opts?.hasFeature)
    const isEditMode = Boolean(opts?.isEditMode)

    let selectedLayerName =
        opts?.initialLayerName &&
        layers.some((l) => l.name === opts.initialLayerName)
            ? opts.initialLayerName
            : layers[0]?.name || ''

    const getLayerEntry = () =>
        layers.find((l) => l.name === selectedLayerName) || null

    let scope = opts?.initialConfig?.scope || (hasFeature ? 'layer' : 'layer')
    if (scope === 'feature' && !hasFeature) scope = 'layer'

    let currentConfig = opts?.initialConfig
        ? { ...opts.initialConfig, scope }
        : null

    function ensureConfigForLayer(keepType = false) {
        const entry = getLayerEntry()
        const fields = inspectLayerFields(entry?.features || [], entry?.layerData)
        const compat = evaluateChartCompatibility({
            fields,
            scope,
            hasFeature,
            isTemporal: Boolean(entry?.layerData?.time?.enabled),
        })
        const chosenType =
            keepType && currentConfig?.type
                ? currentConfig.type
                : compat.find((c) => c.status !== 'disabled')?.id || 'scatter'
        currentConfig = buildDefaultConfigForType(chosenType, fields, {
            ...(keepType && currentConfig ? currentConfig : {}),
            scope,
        })
    }

    if (!currentConfig) {
        ensureConfigForLayer(false)
    }

    function render() {
        container.empty()
        const wrap = $('<div>').attr('class', 'viewerGraphBuilder')

        const header = $('<div>').attr('class', 'viewerBuilderHeader')
        header.append(
            $('<span>')
                .attr('class', 'viewerBuilderTitle')
                .text(isEditMode ? 'Edit Graph Configuration' : 'Build Ad-Hoc Graph')
        )
        if (typeof opts?.onCancel === 'function') {
            header.append(
                $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn')
                    .html('&times;')
                    .attr('title', 'Close')
                    .on('click', () => opts.onCancel())
            )
        }
        wrap.append(header)

        if (layers.length === 0) {
            wrap.append(
                $('<div>')
                    .attr('class', 'viewerBuilderEmpty')
                    .text(
                        'No vector or query layers are available in this mission yet.'
                    )
            )
            container.append(wrap)
            return
        }

        const entry = getLayerEntry()
        const fields = inspectLayerFields(entry?.features || [], entry?.layerData)
        const compat = evaluateChartCompatibility({
            fields,
            scope,
            hasFeature,
            isTemporal: Boolean(entry?.layerData?.time?.enabled),
        })

        // Step 1: Layer selector (hidden/locked in Edit mode if single layer)
        if (!isEditMode) {
            const row1 = $('<div>').attr('class', 'viewerBuilderRow')
            row1.append(
                $('<label>').attr('class', 'viewerBuilderLabel').text('1. Layer')
            )
            const layerSel = $('<select>').attr('class', 'viewerBuilderSelect')
            layers.forEach((l) => {
                layerSel.append(
                    $('<option>')
                        .attr('value', l.name)
                        .prop('selected', l.name === selectedLayerName)
                        .text(
                            `${l.displayName}${l.on ? '' : ' (off)'} · ${l.features.length} features`
                        )
                )
            })
            layerSel.on('change', function () {
                selectedLayerName = $(this).val()
                currentConfig = null
                ensureConfigForLayer(false)
                render()
            })
            row1.append(layerSel)
            wrap.append(row1)
        }

        // Step 2: Scope buttons
        const row2 = $('<div>').attr('class', 'viewerBuilderRow')
        row2.append(
            $('<label>')
                .attr('class', 'viewerBuilderLabel')
                .text(isEditMode ? 'Scope' : '2. Scope')
        )
        const scopeGroup = $('<div>').attr('class', 'viewerActionGroup')
        ;[
            { id: 'layer', label: 'All in Layer', disabled: false, tip: 'Plot all features in this layer' },
            { id: 'viewport', label: 'Viewport', disabled: false, tip: 'Plot features visible inside the current map view' },
            {
                id: 'feature',
                label: 'Feature',
                disabled: !hasFeature,
                tip: hasFeature
                    ? 'Plot only the currently selected feature'
                    : 'Select a feature on the map to enable Feature scope',
            },
        ].forEach((sc) => {
            const btn = $('<button>')
                .attr('type', 'button')
                .attr('class', 'viewerActBtn' + (scope === sc.id ? ' active' : ''))
                .prop('disabled', sc.disabled)
                .attr('title', sc.tip)
                .text(sc.label)
                .on('click', () => {
                    if (sc.disabled) return
                    scope = sc.id
                    currentConfig = { ...currentConfig, scope }
                    render()
                })
            scopeGroup.append(btn)
        })
        row2.append(scopeGroup)
        wrap.append(row2)

        // Step 3: Compatible Chart Type Card Grid
        const chartSection = $('<div>').attr('class', 'viewerBuilderSection')
        chartSection.append(
            $('<div>')
                .attr('class', 'viewerBuilderSectionLabel')
                .html(
                    `${isEditMode ? 'Chart Type' : '3. Chart Type'} <span class="viewerBuilderHint">(${fields.numeric.length} numeric · ${fields.categorical.length} categorical${fields.temporal.length ? ` · ${fields.temporal.length} time` : ''})</span>`
                )
        )
        const grid = $('<div>').attr('class', 'viewerChartCardGrid')
        compat.forEach((ct) => {
            const isSel = currentConfig?.type === ct.id
            const card = $('<button>')
                .attr('type', 'button')
                .attr(
                    'class',
                    `viewerChartCard ${ct.status}${isSel ? ' selected' : ''}`
                )
                .prop('disabled', ct.status === 'disabled')
                .attr('title', ct.reason)
                .on('click', () => {
                    if (ct.status === 'disabled') return
                    currentConfig = buildDefaultConfigForType(ct.id, fields, {
                        scope,
                    })
                    render()
                })
            card.append($('<span>').attr('class', 'viewerChartCardName').text(ct.label))
            card.append(
                $('<span>')
                    .attr('class', 'viewerChartCardBadge')
                    .text(
                        ct.status === 'ideal'
                            ? 'fit'
                            : ct.status === 'possible'
                            ? 'ok'
                            : 'n/a'
                    )
            )
            grid.append(card)
        })
        chartSection.append(grid)
        wrap.append(chartSection)

        // Step 4: Dynamic Field Dropdowns for the chosen chart type
        const fieldsBox = $('<div>').attr('class', 'viewerBuilderSection')
        fieldsBox.append(
            $('<div>')
                .attr('class', 'viewerBuilderSectionLabel')
                .text(isEditMode ? 'Field Mapping' : '4. Field Mapping')
        )

        const allOptions = fields.all.map((f) => ({
            value: f.name,
            label: `${f.name} (${f.kind})`,
        }))

        const addFieldSelect = (label, key, allowEmpty = false) => {
            const r = $('<div>').attr('class', 'viewerBuilderRow')
            r.append($('<label>').attr('class', 'viewerBuilderLabel').text(label))
            const sel = $('<select>').attr('class', 'viewerBuilderSelect')
            if (allowEmpty) {
                sel.append($('<option>').attr('value', '').text('— None —'))
            }
            const cur = currentConfig?.[key] || ''
            if (cur && !allOptions.some((o) => o.value === cur)) {
                sel.append($('<option>').attr('value', cur).text(cur))
            }
            allOptions.forEach((o) => {
                sel.append(
                    $('<option>')
                        .attr('value', o.value)
                        .prop('selected', o.value === cur)
                        .text(o.label)
                )
            })
            sel.on('change', function () {
                const v = $(this).val()
                currentConfig = { ...currentConfig, [key]: v || undefined }
            })
            r.append(sel)
            fieldsBox.append(r)
        }

        const t = currentConfig?.type || 'scatter'
        if (t === 'scatter') {
            addFieldSelect('X Axis', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Color By', 'colorField', true)
        } else if (t === 'histogram') {
            addFieldSelect('Value Field', 'valueField', false)
        } else if (t === 'line') {
            addFieldSelect('X / Time', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Series By', 'seriesField', true)
        } else if (t === 'bar') {
            addFieldSelect('Group By', 'groupBy', true)
            addFieldSelect('Y Value', 'yField', true)
        } else if (t === 'boxplot') {
            addFieldSelect('Category', 'categoryField', true)
            addFieldSelect('Value Field', 'valueField', false)
        } else if (t === 'pie') {
            addFieldSelect('Category', 'categoryField', false)
        } else if (t === 'polar') {
            addFieldSelect('Angle Field', 'xField', false)
            addFieldSelect('Radius', 'yField', true)
        } else if (t === 'heatmap') {
            addFieldSelect('X Axis', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Value', 'valueField', true)
        } else if (t === 'radar' || t === 'parallel') {
            const info = $('<div>')
                .attr('class', 'viewerBuilderHint')
                .text(
                    `Using numeric fields: ${(currentConfig.fields || []).join(', ') || 'none'}`
                )
            fieldsBox.append(info)
        } else if (t === 'sunburst' || t === 'treemap' || t === 'sankey') {
            const info = $('<div>')
                .attr('class', 'viewerBuilderHint')
                .text(
                    `Hierarchy ranks: ${(currentConfig.hierarchyFields || []).join(' → ') || 'none'}`
                )
            fieldsBox.append(info)
        }

        // Title input
        const titleRow = $('<div>').attr('class', 'viewerBuilderRow')
        titleRow.append($('<label>').attr('class', 'viewerBuilderLabel').text('Title'))
        const titleInput = $('<input>')
            .attr('type', 'text')
            .attr('class', 'viewerBuilderInput')
            .val(currentConfig?.title || '')
            .on('input', function () {
                currentConfig = { ...currentConfig, title: $(this).val() }
            })
        titleRow.append(titleInput)
        fieldsBox.append(titleRow)

        wrap.append(fieldsBox)

        // Footer actions: Plot + Copy JSON
        const footer = $('<div>').attr('class', 'viewerBuilderFooter')
        const applyBtn = $('<button>')
            .attr('type', 'button')
            .attr('class', 'viewerActBtn active')
            .css({ flex: 1, padding: '6px 10px' })
            .text(isEditMode ? 'Apply Changes' : 'Plot Graph →')
            .on('click', () => {
                if (typeof opts?.onApply === 'function') {
                    opts.onApply({
                        layerName: selectedLayerName,
                        config: { ...currentConfig, scope },
                    })
                }
            })
        const copyBtn = $('<button>')
            .attr('type', 'button')
            .attr('class', 'viewerActBtn gold')
            .attr(
                'title',
                'Copy variables.graphs[] JSON config to paste into Configure'
            )
            .text('Copy JSON')
            .on('click', function () {
                const json = JSON.stringify(currentConfig, null, 2)
                if (navigator.clipboard?.writeText) {
                    navigator.clipboard.writeText(json).catch(() => {})
                }
                const $b = $(this)
                $b.text('✓ Copied')
                setTimeout(() => $b.text('Copy JSON'), 1400)
            })
        footer.append(applyBtn, copyBtn)
        wrap.append(footer)

        container.append(wrap)
    }

    render()
}
