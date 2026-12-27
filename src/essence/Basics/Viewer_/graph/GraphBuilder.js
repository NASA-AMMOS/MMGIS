import $ from 'jquery'
import { toFiniteNumber } from './GraphHelpers'
import { featuresToRows } from './GraphDataAdapters'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?/

const FRIENDLY_FIELD_NAMES = {
    $lon: 'Longitude',
    $lat: 'Latitude',
    $depth: 'Depth',
    $id: 'Feature ID',
    $vertexIndex: 'Vertex Index',
}

const KIND_LABELS = {
    number: { label: 'num', color: '#08aeea' },
    string: { label: 'text', color: '#dbb658' },
    time: { label: 'date', color: '#a78bfa' },
    coord: { label: 'coord', color: '#38d39f' },
    array: { label: 'list', color: '#f97316' },
}

export function formatFieldLabel(name) {
    return FRIENDLY_FIELD_NAMES[name] || name
}

export const CHART_ICONS = {
    scatter:
        '<svg viewBox="0 0 36 22"><line x1="4" y1="19" x2="33" y2="19" stroke="currentColor" stroke-opacity=".35"/><line x1="4" y1="3" x2="4" y2="19" stroke="currentColor" stroke-opacity=".35"/><circle cx="10" cy="14" r="2.2" fill="currentColor" fill-opacity=".85"/><circle cx="16" cy="9" r="2.2" fill="currentColor"/><circle cx="22" cy="12" r="2.2" fill="currentColor" fill-opacity=".65"/><circle cx="28" cy="6" r="2.2" fill="currentColor"/></svg>',
    histogram:
        '<svg viewBox="0 0 36 22"><line x1="3" y1="19" x2="33" y2="19" stroke="currentColor" stroke-opacity=".35"/><rect x="5" y="13" width="5" height="6" fill="currentColor" fill-opacity=".55"/><rect x="11" y="7" width="5" height="12" fill="currentColor" fill-opacity=".85"/><rect x="17" y="4" width="5" height="15" fill="currentColor"/><rect x="23" y="9" width="5" height="10" fill="currentColor" fill-opacity=".75"/><rect x="29" y="15" width="4" height="4" fill="currentColor" fill-opacity=".45"/></svg>',
    line:
        '<svg viewBox="0 0 36 22"><line x1="4" y1="19" x2="33" y2="19" stroke="currentColor" stroke-opacity=".35"/><polyline points="5,15 12,10 19,13 26,6 32,8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="10" r="1.7" fill="currentColor"/><circle cx="26" cy="6" r="1.7" fill="currentColor"/></svg>',
    bar:
        '<svg viewBox="0 0 36 22"><line x1="4" y1="19" x2="33" y2="19" stroke="currentColor" stroke-opacity=".35"/><rect x="7" y="9" width="5" height="10" fill="currentColor" fill-opacity=".75"/><rect x="15" y="5" width="5" height="14" fill="currentColor"/><rect x="23" y="12" width="5" height="7" fill="currentColor" fill-opacity=".55"/></svg>',
    boxplot:
        '<svg viewBox="0 0 36 22"><line x1="11" y1="4" x2="11" y2="18" stroke="currentColor" stroke-width="1.2"/><rect x="8" y="8" width="6" height="6" fill="currentColor" fill-opacity=".3" stroke="currentColor"/><line x1="8" y1="11" x2="14" y2="11" stroke="currentColor" stroke-width="1.4"/><line x1="25" y1="5" x2="25" y2="17" stroke="currentColor" stroke-width="1.2"/><rect x="22" y="7" width="6" height="7" fill="currentColor" fill-opacity=".3" stroke="currentColor"/><line x1="22" y1="10" x2="28" y2="10" stroke="currentColor" stroke-width="1.4"/></svg>',
    pie:
        '<svg viewBox="0 0 36 22"><circle cx="18" cy="11" r="8" fill="currentColor" fill-opacity=".22" stroke="currentColor"/><path d="M18 11 L18 3 A8 8 0 0 1 25.5 14 Z" fill="currentColor" fill-opacity=".9"/><path d="M18 11 L25.5 14 A8 8 0 0 1 13 17.5 Z" fill="currentColor" fill-opacity=".55"/></svg>',
    radar:
        '<svg viewBox="0 0 36 22"><polygon points="18,3 27,8 24,18 12,18 9,8" fill="none" stroke="currentColor" stroke-opacity=".35"/><polygon points="18,5 24,9 22,16 14,15 12,9" fill="currentColor" fill-opacity=".3" stroke="currentColor" stroke-width="1.3"/></svg>',
    parallel:
        '<svg viewBox="0 0 36 22"><line x1="7" y1="3" x2="7" y2="19" stroke="currentColor" stroke-opacity=".35"/><line x1="18" y1="3" x2="18" y2="19" stroke="currentColor" stroke-opacity=".35"/><line x1="29" y1="3" x2="29" y2="19" stroke="currentColor" stroke-opacity=".35"/><polyline points="7,14 18,7 29,12" fill="none" stroke="currentColor" stroke-width="1.5"/><polyline points="7,6 18,15 29,8" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="1.5"/></svg>',
    polar:
        '<svg viewBox="0 0 36 22"><circle cx="18" cy="11" r="8" fill="none" stroke="currentColor" stroke-opacity=".3"/><circle cx="18" cy="11" r="4" fill="none" stroke="currentColor" stroke-opacity=".25"/><path d="M18 11 L18 4 A7 7 0 0 1 24 8 Z" fill="currentColor" fill-opacity=".8"/><path d="M18 11 L23 15 A6 6 0 0 1 15 16 Z" fill="currentColor" fill-opacity=".5"/></svg>',
    heatmap:
        '<svg viewBox="0 0 36 22"><rect x="6" y="4" width="7" height="6" fill="currentColor" fill-opacity=".25"/><rect x="14" y="4" width="7" height="6" fill="currentColor" fill-opacity=".95"/><rect x="22" y="4" width="7" height="6" fill="currentColor" fill-opacity=".6"/><rect x="6" y="11" width="7" height="6" fill="currentColor" fill-opacity=".75"/><rect x="14" y="11" width="7" height="6" fill="currentColor" fill-opacity=".45"/><rect x="22" y="11" width="7" height="6" fill="currentColor" fill-opacity=".2"/></svg>',
    sunburst:
        '<svg viewBox="0 0 36 22"><circle cx="18" cy="11" r="8" fill="none" stroke="currentColor" stroke-opacity=".85" stroke-width="2.5" stroke-dasharray="14 6"/><circle cx="18" cy="11" r="4.5" fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="2.5" stroke-dasharray="10 5"/></svg>',
    treemap:
        '<svg viewBox="0 0 36 22"><rect x="5" y="4" width="14" height="14" fill="currentColor" fill-opacity=".85"/><rect x="20" y="4" width="11" height="8" fill="currentColor" fill-opacity=".55"/><rect x="20" y="13" width="11" height="5" fill="currentColor" fill-opacity=".35"/></svg>',
    sankey:
        '<svg viewBox="0 0 36 22"><rect x="5" y="4" width="3" height="14" fill="currentColor"/><rect x="28" y="4" width="3" height="7" fill="currentColor" fill-opacity=".85"/><rect x="28" y="13" width="3" height="5" fill="currentColor" fill-opacity=".65"/><path d="M8 7 C18 7, 18 7, 28 7" fill="none" stroke="currentColor" stroke-width="3" stroke-opacity=".45"/><path d="M8 14 C18 14, 18 15, 28 15" fill="none" stroke="currentColor" stroke-width="2.5" stroke-opacity=".35"/></svg>',
}

/**
 * Inspect an array of GeoJSON features and classify their property keys into
 * numeric, categorical, temporal, array, virtual coordinate fields, and
 * expandable single-feature row sources (array properties, Enhanced GeoJSON
 * `coord_properties`, and MetadataCapturer `_dataset.results` / `_geodataset.results`).
 */
export function inspectLayerFields(features = [], layerData = null, options = {}) {
    const sample = Array.isArray(features) ? features.slice(0, 200) : []
    const arrayProperty = options?.arrayProperty || null

    // 1. Detect expandable single-feature row sources on the raw features
    const rowSources = []
    let hasCoordProps = false
    let hasDatasetRows = false
    let hasGeodatasetRows = false
    const rawArrayKeys = new Set()

    for (const f of sample) {
        const props = f?.properties || {}
        if (
            (Array.isArray(props.coord_properties) && props.coord_properties.length > 0) ||
            (Array.isArray(f?._coord_properties) && f._coord_properties.length > 0)
        ) {
            hasCoordProps = true
        }
        if (
            Array.isArray(props._dataset?.results) &&
            props._dataset.results.length > 0
        ) {
            hasDatasetRows = true
        }
        if (
            Array.isArray(props._geodataset?.results) &&
            props._geodataset.results.length > 0
        ) {
            hasGeodatasetRows = true
        }
        for (const [key, val] of Object.entries(props)) {
            if (
                key.startsWith('_') ||
                key === 'images' ||
                key === 'style' ||
                key === 'coord_properties'
            ) {
                continue
            }
            if (Array.isArray(val) && val.length > 0) {
                rawArrayKeys.add(key)
            }
        }
    }

    const hasDatasetLinksConfig =
        Array.isArray(layerData?.variables?.datasetLinks) &&
        layerData.variables.datasetLinks.length > 0

    if (hasDatasetRows || hasDatasetLinksConfig) {
        const dsLabel = hasDatasetRows
            ? 'Linked Dataset (loaded)'
            : 'Linked Dataset (click a feature)'
        rowSources.push({
            id: '_dataset.results',
            label: dsLabel,
            kind: 'dataset',
            populated: hasDatasetRows,
        })
    }
    if (hasGeodatasetRows) {
        rowSources.push({
            id: '_geodataset.results',
            label: 'Geodataset Details (loaded)',
            kind: 'geodataset',
            populated: true,
        })
    }
    if (hasCoordProps) {
        rowSources.push({
            id: '$coord_properties',
            label: 'Coordinate Vertices (coord_properties)',
            kind: 'coords',
            populated: true,
        })
    }
    for (const key of rawArrayKeys) {
        rowSources.push({
            id: key,
            label: `${key} (array)`,
            kind: 'array',
            populated: true,
        })
    }

    // 2. Collect field stats either from expanded rows (when arrayProperty is active)
    //    or directly from raw feature properties.
    const stats = new Map()
    let hasZ = false
    const parentKeys = new Set()

    const propObjects = []
    if (arrayProperty) {
        for (const f of sample.slice(0, 20)) {
            if (f?.properties && typeof f.properties === 'object') {
                Object.keys(f.properties).forEach((k) => parentKeys.add(k))
            }
        }
        const expanded = featuresToRows(sample.slice(0, 50), { arrayProperty })
        for (const row of expanded.slice(0, 400)) {
            if (row?.values && typeof row.values === 'object') {
                if (
                    typeof row.values.$depth === 'number' &&
                    Number.isFinite(row.values.$depth)
                ) {
                    hasZ = true
                }
                propObjects.push(row.values)
            }
        }
    } else {
        for (const f of sample) {
            const coords = f?.geometry?.coordinates
            if (
                Array.isArray(coords) &&
                typeof coords[2] === 'number' &&
                Number.isFinite(coords[2])
            ) {
                hasZ = true
            }
            if (f?.properties && typeof f.properties === 'object') {
                propObjects.push(f.properties)
            }
        }
    }

    for (const props of propObjects) {
        for (const [key, val] of Object.entries(props)) {
            if (
                key.startsWith('_') ||
                key.startsWith('$') ||
                key === 'images' ||
                key === 'style' ||
                key === 'coord_properties'
            ) {
                continue
            }
            if (val === null || val === undefined || val === '') continue
            let s = stats.get(key)
            if (!s) {
                s = {
                    num: 0,
                    str: 0,
                    time: 0,
                    arr: 0,
                    total: 0,
                    distinct: new Set(),
                }
                stats.set(key, s)
            }
            s.total += 1
            if (Array.isArray(val)) {
                s.arr += 1
            } else if (typeof val === 'object') {
                // Skip nested objects in flat dropdowns
            } else if (toFiniteNumber(val) !== null && typeof val !== 'boolean') {
                s.num += 1
                if (s.distinct.size < 60) s.distinct.add(String(val))
            } else if (
                typeof val === 'string' &&
                ISO_DATE_RE.test(val.trim()) &&
                !Number.isNaN(Date.parse(val.trim()))
            ) {
                s.time += 1
            } else {
                s.str += 1
                if (s.distinct.size < 60) s.distinct.add(String(val))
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

    // Prefer child-row varying fields over constant inherited parent fields when expanding arrays/datasets
    if (arrayProperty && propObjects.length > 1) {
        const scoreNumeric = (k) => {
            const s = stats.get(k)
            const isChild = !parentKeys.has(k)
            const varies = (s?.distinct?.size || 0) > 1
            return (isChild ? 2 : 0) + (varies ? 1 : 0)
        }
        numeric.sort((a, b) => scoreNumeric(b) - scoreNumeric(a))
    }

    // Prefer low-cardinality grouping fields (2..20 unique values) before unique name/ID columns
    const isNameLike = (k) => /^(name|title|label|id|fid|uid|description)$/i.test(k)
    const catRank = (k) => {
        const s = stats.get(k)
        const d = s?.distinct?.size || 0
        const total = s?.total || 1
        const isGroupable = d >= 2 && d <= Math.min(20, Math.max(2, total - 1))
        if (isGroupable && !isNameLike(k)) return 0
        if (isGroupable) return 1
        if (!isNameLike(k) && d > 1) return 2
        return 3
    }
    categorical.sort((a, b) => catRank(a) - catRank(b))

    const virtual = ['$lon', '$lat']
    if (hasZ) virtual.push('$depth')
    if (arrayProperty === '$coord_properties') virtual.push('$vertexIndex')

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
        rowSources,
        all,
        hasZ,
        featureCount: Array.isArray(features) ? features.length : 0,
    }
}

export const BUILDER_CHART_TYPES = [
    { id: 'scatter', label: 'Scatter', fields: ['xField', 'yField', 'colorField'] },
    { id: 'histogram', label: 'Histogram', fields: ['valueField'] },
    { id: 'line', label: 'Line', fields: ['xField', 'yField', 'seriesField'] },
    { id: 'bar', label: 'Bar', fields: ['xField', 'yField', 'groupBy'] },
    { id: 'boxplot', label: 'Box Plot', fields: ['categoryField', 'valueField'] },
    { id: 'pie', label: 'Pie', fields: ['categoryField', 'valueField'] },
    { id: 'radar', label: 'Radar', fields: ['fields'] },
    { id: 'parallel', label: 'Parallel', fields: ['fields'] },
    { id: 'polar', label: 'Polar', fields: ['xField', 'yField'] },
    { id: 'heatmap', label: 'Heatmap', fields: ['xField', 'yField', 'valueField'] },
    { id: 'sunburst', label: 'Sunburst', fields: ['hierarchyFields'] },
    { id: 'treemap', label: 'Treemap', fields: ['hierarchyFields'] },
    { id: 'sankey', label: 'Sankey', fields: ['hierarchyFields'] },
]

/**
 * Evaluate each chart type's compatibility against the resolved Data Context.
 */
export function evaluateChartCompatibility(ctx) {
    const fields = ctx?.fields || inspectLayerFields([])
    const scope = ctx?.scope || 'layer'
    const isSingle = scope === 'feature'
    const numCount = fields.numeric.length
    const catCount = fields.categorical.length
    const timeCount = fields.temporal.length
    const hasArray =
        fields.array.length > 0 ||
        (Array.isArray(fields.rowSources) && fields.rowSources.length > 0)
    const isTemporal = Boolean(ctx?.isTemporal) || timeCount > 0

    const results = BUILDER_CHART_TYPES.map((ct) => {
        let status = 'possible'
        let reason = ''

        switch (ct.id) {
            case 'scatter':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs 2+ features — switch scope to All in Layer or Viewport'
                } else if (numCount >= 2) {
                    status = 'ideal'
                    reason = `Compare ${fields.numeric[0]} vs ${fields.numeric[1]}`
                } else {
                    status = 'possible'
                    reason = 'Plot using Longitude / Latitude coordinates'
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
                    reason = 'Bin Longitude / Latitude coordinates'
                }
                break
            case 'line':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Single feature has 1 row — switch to All in Layer or use an array field'
                } else if (isTemporal && numCount >= 1) {
                    status = 'ideal'
                    reason = 'Time-series synced with TimeUI'
                } else if (numCount >= 2) {
                    status = 'possible'
                    reason = `Ordered line of ${fields.numeric[0]} vs ${fields.numeric[1]}`
                } else {
                    status = 'possible'
                    reason = 'Ordered line across numeric fields'
                }
                break
            case 'bar':
                if (catCount >= 1) {
                    status = 'ideal'
                    reason = `Group by ${fields.categorical[0]}`
                } else if (numCount >= 1) {
                    status = 'possible'
                    reason = 'Bar per feature'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one text or numeric property'
                }
                break
            case 'boxplot':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Requires multiple features per group'
                } else if (catCount >= 1 && numCount >= 1) {
                    status = 'ideal'
                    reason = `${fields.numeric[0]} quartiles by ${fields.categorical[0]}`
                } else if (numCount >= 1) {
                    status = 'possible'
                    reason = 'Quartile summary'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one numeric field'
                }
                break
            case 'pie':
                if (isSingle) {
                    status = 'disabled'
                    reason = 'Switch scope to All in Layer or Viewport to break down categories'
                } else if (catCount >= 1) {
                    status = 'ideal'
                    reason = `Breakdown by ${fields.categorical[0]}`
                } else {
                    status = 'disabled'
                    reason = 'Needs a text category field'
                }
                break
            case 'radar':
                if (numCount >= 3) {
                    status = 'ideal'
                    reason = `Compare ${numCount} numeric fields`
                } else {
                    status = 'disabled'
                    reason = 'Needs at least 3 numeric fields'
                }
                break
            case 'parallel':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple features'
                } else if (numCount >= 3) {
                    status = 'ideal'
                    reason = `Brush across ${numCount} numeric axes`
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
                    reason = 'Angle (0–360°) + magnitude'
                } else {
                    status = 'disabled'
                    reason = 'Needs at least one numeric field'
                }
                break
            case 'heatmap':
                if (isSingle && !hasArray) {
                    status = 'disabled'
                    reason = 'Needs multiple features across X × Y'
                } else if (numCount + catCount >= 2) {
                    status = 'possible'
                    reason = '2D X × Y matrix'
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
                    reason = 'Requires multiple features'
                } else if (catCount >= 2) {
                    status = 'possible'
                    reason = `Hierarchy from ${fields.categorical.slice(0, 3).join(' → ')}`
                } else {
                    status = 'disabled'
                    reason = 'Needs 2+ text category fields'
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
 * Generate a normalized, ready-to-plot graph config with smart defaults.
 * Sets both `chartType` and `type` and `source: 'geojson'` so GraphRenderer
 * and acquireGraphData load immediately without needing an extra normalization pass.
 */
export function buildDefaultConfigForType(type, fields, base = {}) {
    const f = fields || inspectLayerFields([])
    const rawNum = f.numeric || []
    const isIdLike = (name) =>
        /^(id|fid|gid|objectid|ogc_fid|_id|index)$/i.test(String(name || ''))
    const nonIdNum = rawNum.filter((n) => !isIdLike(n))
    const idNum = rawNum.filter((n) => isIdLike(n))
    const num = [...nonIdNum, ...idNum]
    const cat = f.categorical || []
    const time = f.temporal || []
    const numOrCoord = [...nonIdNum, ...(f.virtual || ['$lon', '$lat']), ...idNum]

    const isSameType =
        !base.chartType && !base.type
            ? true
            : (base.chartType || base.type) === type

    const preservedBase = {}
    if (isSameType && base && typeof base === 'object') {
        for (const [k, v] of Object.entries(base)) {
            if (v !== undefined) preservedBase[k] = v
        }
    } else if (base && typeof base === 'object') {
        for (const k of [
            'source',
            'dataset',
            'geodataset',
            'layer',
            'layers',
            'arrayProperty',
            'includeZero',
            'scope',
            'xField',
            'yField',
            'colorRange',
            'centerAt',
            'xType',
            'yType',
            'invertX',
            'invertY',
        ]) {
            if (base[k] !== undefined) preservedBase[k] = base[k]
        }
    }

    const cfg = {
        ...preservedBase,
        title: base.title || `${type.charAt(0).toUpperCase() + type.slice(1)} Graph`,
        type,
        chartType: type,
        source: base.source && base.source !== 'features' ? base.source : 'geojson',
        scope: base.scope || 'layer',
        dimOthers: base.dimOthers !== undefined ? base.dimOthers : true,
        panOnClick: base.panOnClick !== undefined ? base.panOnClick : false,
    }
    if (base.arrayProperty) {
        cfg.arrayProperty = base.arrayProperty
    }
    if (base.includeZero) {
        cfg.includeZero = true
    }

    if (type === 'scatter') {
        cfg.xField = base.xField || numOrCoord[0] || '$lon'
        cfg.yField = base.yField || numOrCoord[1] || '$lat'
        if (base.colorField) {
            cfg.colorField = base.colorField
        }
        cfg.title =
            base.title ||
            `${formatFieldLabel(cfg.xField)} vs ${formatFieldLabel(cfg.yField)}`
    } else if (type === 'histogram') {
        cfg.valueField = base.valueField || numOrCoord[0] || '$lon'
        cfg.title = base.title || `${formatFieldLabel(cfg.valueField)} Distribution`
    } else if (type === 'line') {
        if (time[0] && !base.xField) {
            cfg.xField = time[0]
            cfg.temporalMode = 'over-time'
            cfg.timeField = time[0]
        } else {
            cfg.xField = base.xField || numOrCoord[0] || '$lon'
        }
        cfg.yField = base.yField || numOrCoord[1] || numOrCoord[0] || '$lat'
        if (base.seriesField) cfg.seriesField = base.seriesField
        cfg.title =
            base.title ||
            `${formatFieldLabel(cfg.yField)} over ${formatFieldLabel(cfg.xField)}`
    } else if (type === 'bar') {
        if (cat[0]) {
            cfg.groupBy = base.groupBy || cat[0]
            cfg.xField = cfg.groupBy
            const chosenY = base.yField || num[0] || ''
            if (chosenY) {
                cfg.yField = chosenY
                cfg.aggregate = base.aggregate || 'sum'
                cfg.title =
                    base.title ||
                    `${formatFieldLabel(chosenY)} by ${formatFieldLabel(cfg.groupBy)}`
            } else {
                cfg.aggregate = base.aggregate || 'count'
                cfg.title =
                    base.title || `Count by ${formatFieldLabel(cfg.groupBy)}`
            }
        } else {
            cfg.xField = base.xField || numOrCoord[0] || '$id'
            cfg.groupBy = base.groupBy || cfg.xField
            cfg.yField = base.yField || numOrCoord[1] || numOrCoord[0] || '$lon'
        }
    } else if (type === 'boxplot') {
        cfg.categoryField = base.categoryField || base.groupBy || cat[0] || ''
        cfg.groupBy = cfg.categoryField
        cfg.valueField = base.valueField || numOrCoord[0] || '$lon'
        cfg.title = base.title || `${formatFieldLabel(cfg.valueField)} Box Plot`
    } else if (type === 'pie') {
        cfg.categoryField = base.categoryField || cat[0] || '$id'
        cfg.groupBy = cfg.categoryField
        cfg.aggregate = 'count'
        cfg.title = base.title || `${formatFieldLabel(cfg.categoryField)} Breakdown`
    } else if (type === 'radar' || type === 'parallel') {
        const existingDims =
            type === 'parallel' && Array.isArray(base.dimensions) && base.dimensions.length >= 2
                ? base.dimensions
                : null
        const existingFields =
            Array.isArray(base.fields) && base.fields.length >= 2
                ? base.fields
                : Array.isArray(base.indicators) && base.indicators.length >= 2
                ? base.indicators
                : existingDims
                ? existingDims.map((d) => (typeof d === 'string' ? d : d?.field)).filter(Boolean)
                : num.slice(0, 6)
        cfg.fields = existingFields
        if (type === 'radar') cfg.indicators = base.indicators || cfg.fields
        if (type === 'parallel') cfg.dimensions = existingDims || cfg.fields
        cfg.title =
            base.title ||
            `${type === 'radar' ? 'Radar' : 'Parallel'} (${cfg.fields.length} fields)`
    } else if (type === 'polar') {
        cfg.angleField =
            base.angleField || base.xField || numOrCoord[0] || '$lon'
        cfg.xField = cfg.angleField
        const mag = base.valueField || base.yField || numOrCoord[1] || ''
        if (mag) {
            cfg.valueField = mag
            cfg.yField = mag
        }
        cfg.title =
            base.title || `${formatFieldLabel(cfg.angleField)} Polar`
    } else if (type === 'heatmap') {
        cfg.xField = base.xField || cat[0] || numOrCoord[0] || '$lon'
        cfg.yField = base.yField || cat[1] || numOrCoord[1] || '$lat'
        cfg.valueField = base.valueField !== undefined ? base.valueField : (isSameType ? undefined : (num[0] || ''))
        if (!cfg.valueField) delete cfg.valueField
        cfg.title =
            base.title ||
            `${formatFieldLabel(cfg.xField)} × ${formatFieldLabel(cfg.yField)}`
    } else if (type === 'sunburst' || type === 'treemap') {
        const existingHierarchy =
            Array.isArray(base.hierarchyFields) && base.hierarchyFields.filter(Boolean).length >= 2
                ? base.hierarchyFields.filter(Boolean)
                : null
        const first =
            base.categoryField ||
            (existingHierarchy && existingHierarchy[0]) ||
            cat[0] ||
            numOrCoord[0] ||
            ''
        const second =
            base.subCategoryField ||
            (existingHierarchy && existingHierarchy[1]) ||
            cat.find((c) => c !== first) ||
            ''
        cfg.categoryField = first
        if (second) cfg.subCategoryField = second
        if (base.valueField) cfg.valueField = base.valueField
        cfg.hierarchyFields = existingHierarchy || [first, second].filter(Boolean)
        cfg.title =
            base.title ||
            `${type.charAt(0).toUpperCase() + type.slice(1)} (${cfg.hierarchyFields.join(' → ')})`
    } else if (type === 'sankey') {
        const existingStages =
            Array.isArray(base.stageFields) && base.stageFields.filter(Boolean).length >= 2
                ? base.stageFields.filter(Boolean)
                : Array.isArray(base.hierarchyFields) && base.hierarchyFields.filter(Boolean).length >= 2
                ? base.hierarchyFields.filter(Boolean)
                : null
        const src =
            base.sourceField ||
            (existingStages && existingStages[0]) ||
            cat[0] ||
            ''
        const tgt =
            base.targetField ||
            (existingStages && existingStages[1]) ||
            cat.find((c) => c !== src) ||
            ''
        cfg.sourceField = src
        cfg.targetField = tgt
        if (base.valueField) cfg.valueField = base.valueField
        cfg.stageFields = existingStages || [src, tgt].filter(Boolean)
        cfg.hierarchyFields = cfg.stageFields
        cfg.title =
            base.title || `Sankey (${cfg.stageFields.join(' → ')})`
    }

    return cfg
}

/**
 * Render the compact, context-aware Graph Builder UI inside `container`.
 * Returns a controller `{ updateSelection, refreshLayers }` so live map clicks
 * or layer loads update the builder cleanly without corrupting state.
 */
export function renderGraphBuilder(container, opts) {
    let layers = Array.isArray(opts?.layers) ? opts.layers : []
    let hasFeature = Boolean(opts?.hasFeature)
    let featureLabel = opts?.featureLabel || null
    let featureLayerName = opts?.featureLayerName || null
    const isEditMode = Boolean(opts?.isEditMode)
    let loadingLayer = false

    let selectedLayerName =
        opts?.initialLayerName &&
        layers.some((l) => l.name === opts.initialLayerName)
            ? opts.initialLayerName
            : layers.find((l) => l.on && l.features.length > 0)?.name ||
              layers[0]?.name ||
              ''

    const getLayerEntry = () =>
        layers.find((l) => l.name === selectedLayerName) || null

    let scope = opts?.initialConfig?.scope || 'layer'
    if (scope === 'feature' && !hasFeature) scope = 'layer'

    let currentConfig = opts?.initialConfig
        ? {
              ...opts.initialConfig,
              chartType:
                  opts.initialConfig.chartType ||
                  opts.initialConfig.type ||
                  'scatter',
              type:
                  opts.initialConfig.chartType ||
                  opts.initialConfig.type ||
                  'scatter',
              source:
                  opts.initialConfig.source &&
                  opts.initialConfig.source !== 'features'
                      ? opts.initialConfig.source
                      : 'geojson',
              scope,
          }
        : null

    function emitLiveChange() {
        if (isEditMode && typeof opts?.onLiveChange === 'function' && currentConfig) {
            opts.onLiveChange({
                layerName: selectedLayerName,
                config: {
                    ...currentConfig,
                    chartType: currentConfig.chartType || currentConfig.type || 'scatter',
                    type: currentConfig.chartType || currentConfig.type || 'scatter',
                    source: currentConfig.source || 'geojson',
                    scope,
                },
            })
        }
    }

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
            keepType && (currentConfig?.chartType || currentConfig?.type)
                ? currentConfig.chartType || currentConfig.type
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
        const wrap = $('<div>').attr(
            'class',
            'viewerGraphBuilder' + (isEditMode ? ' editDocked' : '')
        )

        const header = $('<div>').attr('class', 'viewerBuilderHeader')
        header.append(
            $('<span>')
                .attr('class', 'viewerBuilderTitle')
                .text(isEditMode ? 'Edit Graph (Live Preview)' : 'Build Graph')
        )
        if (typeof opts?.onCancel === 'function') {
            header.append(
                $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn')
                    .text(isEditMode ? 'Done' : '×')
                    .attr('title', isEditMode ? 'Close editor' : 'Close')
                    .on('click', () => opts.onCancel())
            )
        }
        wrap.append(header)

        if (layers.length === 0) {
            wrap.append(
                $('<div>')
                    .attr('class', 'viewerBuilderEmpty')
                    .text('No vector or query layers are available in this mission.')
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

        // Step 1: Layer selector (in New Graph mode)
        if (!isEditMode) {
            const row1 = $('<div>').attr('class', 'viewerBuilderRow')
            row1.append(
                $('<label>').attr('class', 'viewerBuilderLabel').text('Layer')
            )
            const layerSel = $('<select>').attr('class', 'viewerBuilderSelect')
            layers.forEach((l) => {
                const statusTxt =
                    l.features.length > 0
                        ? `${l.features.length} features`
                        : l.on
                        ? '0 features'
                        : 'off — loads on select'
                layerSel.append(
                    $('<option>')
                        .attr('value', l.name)
                        .prop('selected', l.name === selectedLayerName)
                        .text(`${l.displayName} (${statusTxt})`)
                )
            })
            layerSel.on('change', async function () {
                selectedLayerName = $(this).val()
                const picked = getLayerEntry()
                if (
                    picked &&
                    !picked.on &&
                    typeof opts?.onEnsureLayerLoaded === 'function'
                ) {
                    loadingLayer = true
                    render()
                    const refreshed = await opts.onEnsureLayerLoaded(selectedLayerName)
                    if (Array.isArray(refreshed)) layers = refreshed
                    loadingLayer = false
                }
                currentConfig = null
                ensureConfigForLayer(false)
                render()
            })
            row1.append(layerSel)
            wrap.append(row1)
        }

        // Step 2: Scope buttons + live selected-feature pill
        const row2 = $('<div>').attr('class', 'viewerBuilderRow')
        row2.append($('<label>').attr('class', 'viewerBuilderLabel').text('Scope'))
        const scopeWrap = $('<div>').css({
            display: 'flex',
            'align-items': 'center',
            gap: '6px',
            'flex-wrap': 'wrap',
        })
        const scopeGroup = $('<div>').attr('class', 'viewerSegGroup')
        const featureMatchesLayer =
            hasFeature &&
            (!featureLayerName || featureLayerName === selectedLayerName)
        ;[
            {
                id: 'layer',
                label: 'Layer',
                disabled: false,
                tip: 'Plot all features in this layer',
            },
            {
                id: 'viewport',
                label: 'Viewport',
                disabled: false,
                tip: 'Plot features visible inside the current map view',
            },
            {
                id: 'feature',
                label: 'Feature',
                disabled: !featureMatchesLayer,
                tip: featureMatchesLayer
                    ? `Plot only the selected feature (${featureLabel || 'active'})`
                    : hasFeature
                    ? `Selected feature is from ${featureLayerName} — click a feature in this layer`
                    : 'Click a feature on the map to enable Feature scope',
            },
        ].forEach((sc) => {
            const btn = $('<button>')
                .attr('type', 'button')
                .attr('class', scope === sc.id ? 'active' : '')
                .prop('disabled', sc.disabled)
                .attr('title', sc.tip)
                .text(sc.label)
                .on('click', () => {
                    if (sc.disabled) return
                    scope = sc.id
                    currentConfig = { ...currentConfig, scope }
                    emitLiveChange()
                    render()
                })
            scopeGroup.append(btn)
        })
        scopeWrap.append(scopeGroup)
        if (hasFeature && featureLabel) {
            scopeWrap.append(
                $('<span>')
                    .attr('class', 'viewerSelectedPill')
                    .text(
                        featureMatchesLayer
                            ? `Selected: ${featureLabel}`
                            : `Map selection: ${featureLabel} (${featureLayerName})`
                    )
            )
        }
        row2.append(scopeWrap)
        wrap.append(row2)

        // Step 3: Visual Chart Type Card Grid (mini SVG icons)
        const chartSection = $('<div>').attr('class', 'viewerBuilderSection')
        chartSection.append(
            $('<div>').attr('class', 'viewerBuilderSectionLabel').text('Chart Type')
        )
        const grid = $('<div>').attr('class', 'viewerChartCardGrid')
        compat.forEach((ct) => {
            const activeType = currentConfig?.chartType || currentConfig?.type
            const isSel = activeType === ct.id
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
                    emitLiveChange()
                    render()
                })
            card.append(
                $('<span>')
                    .attr('class', 'viewerChartCardIcon')
                    .html(CHART_ICONS[ct.id] || '')
            )
            card.append(
                $('<span>').attr('class', 'viewerChartCardName').text(ct.label)
            )
            grid.append(card)
        })
        chartSection.append(grid)
        wrap.append(chartSection)

        // Step 4: Field Mapping with friendly names & color-coded type pill
        const fieldsBox = $('<div>').attr('class', 'viewerBuilderSection')
        fieldsBox.append(
            $('<div>').attr('class', 'viewerBuilderSectionLabel').text('Fields')
        )

        const kindMap = new Map(fields.all.map((f) => [f.name, f.kind]))
        const allOptions = fields.all.map((f) => ({
            value: f.name,
            label: formatFieldLabel(f.name),
            kind: f.kind,
        }))

        const addFieldSelect = (label, key, allowEmpty = false) => {
            const r = $('<div>').attr('class', 'viewerBuilderFieldRow')
            r.append($('<label>').attr('class', 'viewerBuilderLabel').text(label))
            const sel = $('<select>').attr('class', 'viewerBuilderSelect')
            if (allowEmpty) {
                sel.append($('<option>').attr('value', '').text('None'))
            }
            const cur = currentConfig?.[key] || ''
            if (cur && !allOptions.some((o) => o.value === cur)) {
                sel.append($('<option>').attr('value', cur).text(formatFieldLabel(cur)))
            }
            allOptions.forEach((o) => {
                sel.append(
                    $('<option>')
                        .attr('value', o.value)
                        .prop('selected', o.value === cur)
                        .text(o.label)
                )
            })
            const badge = $('<span>').attr('class', 'viewerFieldTypeBadge')
            const syncBadge = (fieldVal) => {
                const k = kindMap.get(fieldVal)
                const meta = k ? KIND_LABELS[k] : null
                if (meta) {
                    badge
                        .text(meta.label)
                        .css({
                            color: meta.color,
                            'border-color': meta.color,
                            display: 'inline-block',
                        })
                } else {
                    badge.css('display', 'none').text('')
                }
            }
            syncBadge(cur)
            sel.on('change', function () {
                const v = $(this).val()
                currentConfig = { ...currentConfig, [key]: v || undefined }
                syncBadge(v)
                emitLiveChange()
            })
            r.append(sel, badge)
            fieldsBox.append(r)
        }

        const t = currentConfig?.chartType || currentConfig?.type || 'scatter'
        if (t === 'scatter') {
            addFieldSelect('X Axis', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Color By', 'colorField', true)
        } else if (t === 'histogram') {
            addFieldSelect('Value', 'valueField', false)
        } else if (t === 'line') {
            addFieldSelect('X / Time', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Series', 'seriesField', true)
        } else if (t === 'bar') {
            addFieldSelect('Group By', 'groupBy', true)
            addFieldSelect('Y Value', 'yField', true)
        } else if (t === 'boxplot') {
            addFieldSelect('Category', 'categoryField', true)
            addFieldSelect('Value', 'valueField', false)
        } else if (t === 'pie') {
            addFieldSelect('Category', 'categoryField', false)
        } else if (t === 'polar') {
            addFieldSelect('Angle', 'xField', false)
            addFieldSelect('Radius', 'yField', true)
        } else if (t === 'heatmap') {
            addFieldSelect('X Axis', 'xField', false)
            addFieldSelect('Y Axis', 'yField', false)
            addFieldSelect('Value', 'valueField', true)
        } else if (t === 'radar' || t === 'parallel') {
            fieldsBox.append(
                $('<div>')
                    .attr('class', 'viewerBuilderHint')
                    .text(
                        `Axes: ${(currentConfig.fields || []).map(formatFieldLabel).join(', ') || 'none'}`
                    )
            )
        } else if (t === 'sunburst' || t === 'treemap' || t === 'sankey') {
            fieldsBox.append(
                $('<div>')
                    .attr('class', 'viewerBuilderHint')
                    .text(
                        `Levels: ${(currentConfig.hierarchyFields || []).join(' → ') || 'none'}`
                    )
            )
        }

        wrap.append(fieldsBox)

        // Pre-plot data readiness feedback + primary button
        if (!isEditMode) {
            const count = entry?.features?.length || 0
            const readyMsg = loadingLayer
                ? 'Loading layer features...'
                : count > 0
                ? `Ready · ${count} ${count === 1 ? 'feature' : 'features'} available`
                : entry?.on
                ? 'This layer currently has 0 features loaded.'
                : 'Layer is off — it will turn on when you plot.'
            wrap.append(
                $('<div>')
                    .attr(
                        'class',
                        'viewerBuilderReadiness ' +
                            (count > 0 ? 'ok' : loadingLayer ? 'loading' : 'warn')
                    )
                    .text(readyMsg)
            )

            const footer = $('<div>').attr('class', 'viewerBuilderFooter')
            footer.append(
                $('<button>')
                    .attr('type', 'button')
                    .attr('class', 'viewerActBtn active')
                    .css({ flex: 1, padding: '6px 10px' })
                    .text('Plot Graph →')
                    .on('click', () => {
                        if (typeof opts?.onApply === 'function') {
                            opts.onApply({
                                layerName: selectedLayerName,
                                config: {
                                    ...currentConfig,
                                    chartType:
                                        currentConfig.chartType ||
                                        currentConfig.type ||
                                        'scatter',
                                    type:
                                        currentConfig.chartType ||
                                        currentConfig.type ||
                                        'scatter',
                                    source: currentConfig.source || 'geojson',
                                    scope,
                                },
                            })
                        }
                    })
            )
            wrap.append(footer)
        }

        container.append(wrap)
    }

    render()

    return {
        updateSelection(next) {
            hasFeature = Boolean(next?.hasFeature)
            featureLabel = next?.featureLabel || null
            featureLayerName = next?.featureLayerName || null
            if (!hasFeature && scope === 'feature') {
                scope = 'layer'
                if (currentConfig) currentConfig = { ...currentConfig, scope: 'layer' }
            }
            render()
        },
        refreshLayers(nextLayers) {
            if (Array.isArray(nextLayers)) layers = nextLayers
            render()
        },
    }
}
