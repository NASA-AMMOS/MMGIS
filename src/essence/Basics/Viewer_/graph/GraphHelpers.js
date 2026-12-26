/**
 * Shared dark-theme, axis, palette, and selection helpers for Viewer graph types.
 * Pure ES module (no DOM/jQuery globals).
 */

import { getProp, getFeatureId, parseTimestamp } from './GraphDataAdapters.js'

export const DEFAULT_PALETTE = [
    '#08aeea',
    '#2af598',
    '#f6c85f',
    '#ff6b6b',
    '#a78bfa',
    '#fb923c',
    '#38bdf8',
    '#f472b6',
]

export const HIGHLIGHT_COLOR = '#ff4d4f'
export const PATH_HIGHLIGHT_COLOR = '#08aeea'

/**
 * Ensures hex colors (e.g. Viridis dark purple `#440154`) remain visible
 * on dark graph canvases by lifting very low-luminance colors.
 */
export function ensureVisibleColor(color) {
    if (typeof color !== 'string') return color
    const m = /^#([0-9a-f]{6})$/i.exec(color.trim())
    if (!m) return color
    const hex = m[1]
    const r = parseInt(hex.slice(0, 2), 16)
    const g = parseInt(hex.slice(2, 4), 16)
    const b = parseInt(hex.slice(4, 6), 16)
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    if (lum >= 0.16) return color
    const mix = 0.42
    const lr = Math.min(255, Math.round(r + (220 - r) * mix))
    const lg = Math.min(255, Math.round(g + (220 - g) * mix))
    const lb = Math.min(255, Math.round(b + (240 - b) * mix))
    return `#${lr.toString(16).padStart(2, '0')}${lg
        .toString(16)
        .padStart(2, '0')}${lb.toString(16).padStart(2, '0')}`
}

export function isPlainObject(v) {
    return v != null && typeof v === 'object' && !Array.isArray(v)
}

export function deepMerge(target, source) {
    if (!isPlainObject(source)) return target
    const out = { ...target }
    for (const key of Object.keys(source)) {
        if (isPlainObject(source[key]) && isPlainObject(out[key])) {
            out[key] = deepMerge(out[key], source[key])
        } else {
            out[key] = source[key]
        }
    }
    return out
}

export function toFiniteNumber(raw) {
    if (raw == null || raw === '' || typeof raw === 'boolean') return null
    const num = Number(raw)
    return Number.isFinite(num) ? num : null
}

export function getFieldUnit(field, config = {}) {
    if (!field) return null
    if (config.units && typeof config.units === 'object' && config.units[field]) {
        return String(config.units[field])
    }
    if (field === config.xField && config.xUnit) return String(config.xUnit)
    if (field === config.yField && config.yUnit) return String(config.yUnit)
    if (field === config.valueField && config.valueUnit) return String(config.valueUnit)
    return null
}

const VIRTUAL_FIELD_LABELS = {
    $lon: 'Longitude',
    $lat: 'Latitude',
    $depth: 'Depth',
    $id: 'Feature ID',
    $vertexIndex: 'Vertex Index',
}

export function formatFieldLabel(field, labelOverride, config = {}) {
    const rawBase = labelOverride || field || ''
    if (!rawBase) return ''
    const base = VIRTUAL_FIELD_LABELS[rawBase] || rawBase
    const unit = getFieldUnit(field, config)
    if (unit && !base.includes(`(${unit})`)) {
        return `${base} (${unit})`
    }
    return base
}

export function baseThemeOption(config = {}) {
    return {
        backgroundColor: 'transparent',
        color: DEFAULT_PALETTE,
        animationDuration: 250,
        title: config.title
            ? {
                  text: config.title,
                  left: 12,
                  top: 8,
                  textStyle: {
                      color: '#e5e5e5',
                      fontSize: 13,
                      fontWeight: 500,
                  },
              }
            : undefined,
        tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(20, 20, 20, 0.94)',
            borderColor: '#444',
            textStyle: { color: '#eee', fontSize: 12 },
        },
        textStyle: { color: '#ccc', fontSize: 11 },
    }
}

export function cartesianAxes(config = {}, xType = 'category', options = {}) {
    const isHorizontal = Boolean(config.horizontal)
    const scaleX = Boolean(options.scaleValueAxes)
    const scaleY =
        Boolean(options.scaleValueAxes) && config.includeZero !== true
    const xKey = config.xField || config.timeField || ''
    const yKey = Array.isArray(config.yFields)
        ? config.yFields[0] || ''
        : config.yField || ''
    const yBaseLabel =
        config.yLabel ||
        (Array.isArray(config.yFields)
            ? config.yFields.join(', ')
            : config.yField || '')
    const yType = config.yType || 'value'
    const primaryAxis = {
        type: xType,
        scale: scaleX && xType === 'value' ? true : undefined,
        minInterval: xKey === '$vertexIndex' && xType === 'value' ? 1 : undefined,
        name: formatFieldLabel(xKey, config.xLabel || xKey, config),
        nameLocation: 'middle',
        nameGap: 28,
        nameTextStyle: { color: '#aaa', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 11 },
        splitLine: { lineStyle: { color: '#2c2c2c' } },
    }
    const secondaryAxis = {
        type: yType,
        scale: scaleY && yType === 'value' ? true : undefined,
        inverse: Boolean(config.invertY),
        name: formatFieldLabel(yKey, yBaseLabel, config),
        nameLocation: 'middle',
        nameGap: 50,
        nameTextStyle: { color: '#aaa', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 11 },
        splitLine: { lineStyle: { color: '#2c2c2c' } },
    }
    return isHorizontal
        ? { xAxis: secondaryAxis, yAxis: primaryAxis }
        : { xAxis: primaryAxis, yAxis: secondaryAxis }
}

export function getActiveFeatureIdSet(selection = {}, config = {}) {
    const idField = config.idField || config.nodeIdField || null
    const ids = new Set()
    const list = []
    if (Array.isArray(selection.activeFeatures)) {
        list.push(...selection.activeFeatures)
    }
    if (selection.activeFeature) {
        list.push(selection.activeFeature)
    }
    for (const f of list) {
        const id = getFeatureId(f, idField)
        if (id != null) ids.add(id)
    }
    return ids
}

export function getHoveredFeatureIdSet(selection = {}, config = {}) {
    const idField = config.idField || config.nodeIdField || null
    const ids = new Set()
    if (selection.hoveredFeature) {
        const id = getFeatureId(selection.hoveredFeature, idField)
        if (id != null) ids.add(id)
    }
    return ids
}

export const SEQUENTIAL_COLORS = [
    '#1e3a5f',
    '#08aeea',
    '#2af598',
    '#f6c85f',
    '#ff6b6b',
]

export const DIVERGING_COLORS = [
    '#2563eb',
    '#38bdf8',
    '#e5e7eb',
    '#fb923c',
    '#dc2626',
]

/**
 * Builds an ECharts continuous `visualMap` from numeric values, with optional
 * symmetric diverging centering (`config.centerAt`, e.g. `0`).
 */
export function buildContinuousVisualMap(values, config = {}, dimension = 2) {
    let min = Infinity
    let max = -Infinity
    for (const raw of values) {
        const v = toFiniteNumber(raw)
        if (v == null) continue
        if (v < min) min = v
        if (v > max) max = v
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
        min = 0
        max = 1
    }

    const centerAt = toFiniteNumber(config.centerAt)
    let colors = Array.isArray(config.colorRange) ? config.colorRange : SEQUENTIAL_COLORS
    if (centerAt != null) {
        const maxDist = Math.max(Math.abs(max - centerAt), Math.abs(min - centerAt), 0.001)
        min = Number((centerAt - maxDist).toFixed(4))
        max = Number((centerAt + maxDist).toFixed(4))
        if (!Array.isArray(config.colorRange)) {
            colors = DIVERGING_COLORS
        }
    } else if (max <= min) {
        max = min + 1
    }

    const colorField = config.colorField || config.valueField || ''
    const titleText = formatFieldLabel(colorField, config.colorLabel || colorField, config)

    return {
        type: 'continuous',
        dimension,
        min,
        max,
        calculable: true,
        orient: config.visualMapOrient || 'vertical',
        right: 6,
        top: 'middle',
        text: titleText ? [titleText, ''] : undefined,
        textStyle: { color: '#bbb', fontSize: 10 },
        inRange: { color: colors },
    }
}

/**
 * Groups tabular rows by `groupField` and aggregates `valueField` via
 * `count` | `sum` | `mean` | `min` | `max`, preserving `featureIds[]`.
 */
export function groupAndAggregateRows(rows, groupField, valueField = null, aggregate = 'count') {
    const mode = aggregate || (valueField ? 'sum' : 'count')
    const buckets = new Map()
    for (const row of Array.isArray(rows) ? rows : []) {
        const rawKey = groupField ? getProp(row.values, groupField) : null
        const key = rawKey != null && String(rawKey).trim() !== '' ? String(rawKey) : 'Other'
        if (!buckets.has(key)) {
            buckets.set(key, {
                name: key,
                count: 0,
                sum: 0,
                validCount: 0,
                min: Infinity,
                max: -Infinity,
                featureIds: [],
                colorCounts: new Map(),
            })
        }
        const b = buckets.get(key)
        b.count += 1
        b.featureIds.push(row.featureId)
        if (row.mapColor) {
            b.colorCounts.set(
                row.mapColor,
                (b.colorCounts.get(row.mapColor) || 0) + 1
            )
        }
        if (valueField) {
            const num = toFiniteNumber(getProp(row.values, valueField))
            if (num != null) {
                b.sum += num
                b.validCount += 1
                if (num < b.min) b.min = num
                if (num > b.max) b.max = num
            }
        }
    }

    return Array.from(buckets.values()).map((b) => {
        let value = b.count
        if (mode === 'sum' && valueField) {
            value = b.validCount > 0 ? b.sum : 0
        } else if (mode === 'mean' && valueField) {
            value = b.validCount > 0 ? b.sum / b.validCount : 0
        } else if (mode === 'min' && valueField) {
            value = Number.isFinite(b.min) ? b.min : 0
        } else if (mode === 'max' && valueField) {
            value = Number.isFinite(b.max) ? b.max : 0
        }
        let dominantColor = null
        let topCount = 0
        for (const [col, cnt] of b.colorCounts.entries()) {
            if (cnt > topCount) {
                topCount = cnt
                dominantColor = col
            }
        }
        return {
            name: b.name,
            value: Number(value.toFixed(4)),
            count: b.count,
            featureIds: b.featureIds,
            mapColor: dominantColor ? ensureVisibleColor(dominantColor) : null,
        }
    })
}

export function resolveFieldList(value) {
    if (Array.isArray(value)) {
        return value.map((v) => String(v).trim()).filter(Boolean)
    }
    if (typeof value === 'string' && value.trim().length > 0) {
        return value
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
    }
    return []
}

export function resolveYFields(config = {}) {
    const fromList = resolveFieldList(config.yFields)
    if (fromList.length > 0) return fromList
    return resolveFieldList(config.yField)
}

export function isIsoDateLike(value) {
    if (typeof value !== 'string') return false
    return /^\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2})?/.test(value.trim()) && parseTimestamp(value) != null
}

export function inferXType(rows, config = {}) {
    if (config.xType) return config.xType
    if (config.temporalMode === 'over-time') return 'time'
    const xField = config.xField || config.timeField
    if (config.timeField && xField === config.timeField) return 'time'
    if (!xField || !rows.length) return 'category'
    const samples = []
    for (let i = 0; i < rows.length && samples.length < 25; i++) {
        const val = getProp(rows[i]?.values, xField)
        if (val != null && val !== '') samples.push(val)
    }
    if (samples.length === 0) return 'category'
    if (samples.every((s) => isIsoDateLike(s))) return 'time'
    if (samples.every((s) => toFiniteNumber(s) != null)) return 'value'
    return 'category'
}

export function defaultResolveMatchIds(params) {
    const ids = new Set()
    if (Array.isArray(params?.data?.featureIds)) {
        for (const id of params.data.featureIds) {
            if (id != null) ids.add(String(id))
        }
    }
    if (params?.data?.featureId != null) {
        ids.add(String(params.data.featureId))
    }
    return ids
}

/**
 * Normalizes pinned/multi-selection comparison groups if present on `selection.comparisonGroups`.
 * Returns null when no comparison groups are active so single-selection builders take their fast path.
 */
export function resolveComparisonGroups(data, selection = {}) {
    const pinned = selection?.comparisonGroups
    if (!Array.isArray(pinned) || pinned.length === 0) return null
    const groups = pinned
        .filter((g) => g && Array.isArray(g.rows))
        .map((g, i) => ({
            id: g.id || `group-${i + 1}`,
            label: g.label || `Selection ${i + 1}`,
            color: g.color || DEFAULT_PALETTE[(i + 1) % DEFAULT_PALETTE.length],
            rows: g.rows,
        }))
    if (groups.length === 0) return null
    if (selection.includeCurrent !== false && Array.isArray(data?.rows) && data.rows.length > 0) {
        groups.push({
            id: '__current__',
            label: selection.currentLabel || 'Current',
            color: DEFAULT_PALETTE[0],
            rows: data.rows,
        })
    }
    return groups
}
