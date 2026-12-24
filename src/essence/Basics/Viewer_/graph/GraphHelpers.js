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

export function cartesianAxes(config = {}, xType = 'category') {
    const isHorizontal = Boolean(config.horizontal)
    const primaryAxis = {
        type: xType,
        name: config.xLabel || config.xField || config.timeField || '',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: '#aaa', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 11 },
        splitLine: { lineStyle: { color: '#2c2c2c' } },
    }
    const secondaryAxis = {
        type: config.yType || 'value',
        name:
            config.yLabel ||
            (Array.isArray(config.yFields)
                ? config.yFields.join(', ')
                : config.yField || ''),
        nameLocation: 'middle',
        nameGap: 40,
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
    const sample = getProp(rows[0].values, xField)
    if (typeof sample === 'number') return 'value'
    if (isIsoDateLike(sample)) return 'time'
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
