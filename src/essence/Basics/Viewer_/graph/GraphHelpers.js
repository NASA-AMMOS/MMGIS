/**
 * Shared dark-theme, axis, palette, and selection helpers for Viewer graph types.
 * Pure ES module (no DOM/jQuery globals).
 */

import { getProp, getFeatureId, parseTimestamp } from './GraphDataAdapters.js'
import {
    data as colormapData,
    evaluate_cmap,
} from '../../../../external/js-colormaps/js-colormaps.js'

export const DEFAULT_PALETTE = [
    '#08aeea',
    '#2af598',
    '#f6c85f',
    '#ff6b6b',
    '#a78bfa',
    '#fb923c',
    '#38bdf8',
    '#f472b6',
    '#14b8a6',
    '#a3e635',
    '#f59e0b',
    '#ef4444',
    '#818cf8',
    '#fb7185',
    '#22d3ee',
    '#e879f9',
    '#10b981',
    '#eab308',
    '#6366f1',
    '#f97316',
    '#06b6d4',
    '#ec4899',
    '#84cc16',
    '#c084fc',
]

/**
 * Returns a distinct color for any non-negative series/category index.
 * Uses DEFAULT_PALETTE for the first 24 items, then golden-angle HSL hues
 * so legends with 25+ categories never wrap onto duplicate colors.
 */
export function getPaletteColor(index) {
    const i = Math.max(0, Math.floor(Number(index) || 0))
    if (i < DEFAULT_PALETTE.length) return DEFAULT_PALETTE[i]
    const hue = Math.round(((i - DEFAULT_PALETTE.length + 1) * 137.508) % 360)
    const sat = 70 + (i % 2) * 8
    const light = 58 + (i % 3) * 6
    return `hsl(${hue}, ${sat}%, ${light}%)`
}

export const HIGHLIGHT_COLOR = '#ff4d4f'
export const PATH_HIGHLIGHT_COLOR = '#08aeea'

/**
 * Returns theme-aware colors for ECharts options by reading MMGIS CSS tokens
 * and `data-theme-tone` when running in the browser, with Dark defaults in Node tests.
 */
export function getGraphThemeColors() {
    let isLight = false
    let cssVar = () => ''
    if (
        typeof document !== 'undefined' &&
        document.documentElement &&
        typeof window !== 'undefined' &&
        typeof window.getComputedStyle === 'function'
    ) {
        const root = document.documentElement
        isLight = root.dataset?.themeTone === 'light'
        const styles = window.getComputedStyle(root)
        cssVar = (name) => (styles.getPropertyValue(name) || '').trim()
    }
    if (isLight) {
        return {
            isLight: true,
            title: cssVar('--color-f') || '#0f172a',
            text: cssVar('--color-a6') || '#334155',
            mutedText: cssVar('--color-a5') || '#475569',
            axisLabel: cssVar('--color-a5') || '#475569',
            axisLine: cssVar('--color-a3') || '#cbd5e1',
            splitLine: cssVar('--color-a2') || '#e2e8f0',
            tooltipBg: 'rgba(255, 255, 255, 0.96)',
            tooltipBorder: cssVar('--color-a3') || '#cbd5e1',
            tooltipText: cssVar('--color-f') || '#0f172a',
            highlightBorder: '#0f172a',
            canvasBg: cssVar('--color-a') || '#ffffff',
        }
    }
    return {
        isLight: false,
        title: cssVar('--color-f') || '#e5e5e5',
        text: cssVar('--color-a6') || '#ccc',
        mutedText: cssVar('--color-a5') || '#aaa',
        axisLabel: cssVar('--color-a5') || '#bbb',
        axisLine: cssVar('--color-a3') || '#555',
        splitLine: cssVar('--color-a1-5') || '#2c2c2c',
        tooltipBg: 'rgba(20, 20, 20, 0.94)',
        tooltipBorder: '#444',
        tooltipText: '#eee',
        highlightBorder: '#fff',
        canvasBg: cssVar('--color-a') || '#141617',
    }
}

function parseColorRgb(color) {
    if (typeof color !== 'string') return null
    const trimmed = color.trim()
    const hex6 = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(trimmed)
    if (hex6) {
        const h = hex6[1]
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16),
            a: hex6[2] ? parseInt(hex6[2], 16) / 255 : null,
        }
    }
    const hex3 = /^#([0-9a-f]{3})$/i.exec(trimmed)
    if (hex3) {
        const h = hex3[1]
        return {
            r: parseInt(h[0] + h[0], 16),
            g: parseInt(h[1] + h[1], 16),
            b: parseInt(h[2] + h[2], 16),
            a: null,
        }
    }
    const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(
        trimmed
    )
    if (rgb) {
        return {
            r: Math.max(0, Math.min(255, Math.round(Number(rgb[1])))),
            g: Math.max(0, Math.min(255, Math.round(Number(rgb[2])))),
            b: Math.max(0, Math.min(255, Math.round(Number(rgb[3])))),
            a: rgb[4] != null ? Math.max(0, Math.min(1, Number(rgb[4]))) : null,
        }
    }
    return null
}

/**
 * Ensures colors (hex, rgb/rgba) remain visible against the active theme canvas
 * by lifting very dark colors on Dark themes and darkening very pale colors on Light themes.
 */
export function ensureVisibleColor(color) {
    const parsed = parseColorRgb(color)
    if (!parsed) return color
    const { r, g, b, a } = parsed
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
    const isLight = getGraphThemeColors().isLight
    let nr = r
    let ng = g
    let nb = b
    if (!isLight) {
        if (lum >= 0.18) return color
        const mix = 0.45
        nr = Math.min(255, Math.round(r + (225 - r) * mix))
        ng = Math.min(255, Math.round(g + (225 - g) * mix))
        nb = Math.min(255, Math.round(b + (245 - b) * mix))
    } else {
        if (lum <= 0.82) return color
        const mix = 0.45
        nr = Math.max(0, Math.round(r * (1 - mix)))
        ng = Math.max(0, Math.round(g * (1 - mix)))
        nb = Math.max(0, Math.round(b * (1 - mix)))
    }
    if (a != null && a < 1) {
        return `rgba(${nr}, ${ng}, ${nb}, ${a})`
    }
    return `#${nr.toString(16).padStart(2, '0')}${ng
        .toString(16)
        .padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`
}

const HTML_ESCAPES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
}

/**
 * ECharts inserts a tooltip formatter's return value as HTML, so every
 * data- or config-derived value in one goes through this first.
 */
export function escapeHtml(value) {
    if (value == null) return ''
    return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch])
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
    if (field === config.valueField && (config.valueUnit || config.yUnit)) {
        return String(config.valueUnit || config.yUnit)
    }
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
    const theme = getGraphThemeColors()
    return {
        backgroundColor: 'transparent',
        color: DEFAULT_PALETTE,
        animationDuration: 250,
        title: config.title
            ? {
                  text: config.title,
                  left: 12,
                  top: 6,
                  textStyle: {
                      color: theme.title,
                      fontSize: 14,
                      fontWeight: 500,
                      lineHeight: 19,
                  },
              }
            : undefined,
        tooltip: {
            trigger: 'item',
            backgroundColor: theme.tooltipBg,
            borderColor: theme.tooltipBorder,
            textStyle: { color: theme.tooltipText, fontSize: 12 },
        },
        textStyle: { color: theme.text, fontSize: 12 },
    }
}

export function cartesianAxes(config = {}, xType = 'category', options = {}) {
    const theme = getGraphThemeColors()
    const isHorizontal = Boolean(config.horizontal)
    const scaleX = Boolean(options.scaleValueAxes)
    const scaleY =
        Boolean(options.scaleValueAxes) && config.includeZero !== true
    const xKey = config.xField || config.timeField || ''
    const yKey = Array.isArray(config.yFields)
        ? config.yFields[0] || ''
        : config.yField || config.valueField || ''
    const yBaseLabel =
        config.yLabel ||
        (Array.isArray(config.yFields)
            ? config.yFields.join(', ')
            : config.yField || config.valueField || '')
    const yType = config.yType || 'value'
    const xMin = toFiniteNumber(config.xMin)
    const xMax = toFiniteNumber(config.xMax)
    const yMin = toFiniteNumber(config.yMin)
    const yMax = toFiniteNumber(config.yMax)
    const primaryAxis = {
        type: xType,
        scale: scaleX && xType === 'value' ? true : undefined,
        min: xMin != null ? xMin : undefined,
        max: xMax != null ? xMax : undefined,
        inverse: Boolean(config.invertX),
        minInterval: xKey === '$vertexIndex' && xType === 'value' ? 1 : undefined,
        name: formatFieldLabel(xKey, config.xLabel || xKey, config),
        nameLocation: 'middle',
        nameGap: 32,
        nameTextStyle: { color: theme.mutedText, fontSize: 13 },
        axisLine: { lineStyle: { color: theme.axisLine } },
        axisLabel: { color: theme.axisLabel, fontSize: 12.5 },
        splitLine: { lineStyle: { color: theme.splitLine } },
    }
    const secondaryAxis = {
        type: yType,
        scale: scaleY && yType === 'value' ? true : undefined,
        min: yMin != null ? yMin : undefined,
        max: yMax != null ? yMax : undefined,
        inverse: Boolean(config.invertY),
        name: formatFieldLabel(yKey, yBaseLabel, config),
        nameLocation: 'middle',
        nameGap: 54,
        nameTextStyle: { color: theme.mutedText, fontSize: 13 },
        axisLine: { lineStyle: { color: theme.axisLine } },
        axisLabel: { color: theme.axisLabel, fontSize: 12.5 },
        splitLine: { lineStyle: { color: theme.splitLine } },
    }
    if (isHorizontal) {
        primaryAxis.inverse = Boolean(config.invertY)
        secondaryAxis.inverse = Boolean(config.invertX)
    }
    return isHorizontal
        ? { xAxis: secondaryAxis, yAxis: primaryAxis }
        : { xAxis: primaryAxis, yAxis: secondaryAxis }
}

export function getActiveFeatureIdSet(selection = {}, config = {}) {
    const idField =
        config.featureJoinKey || config.idField || config.nodeIdField || null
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
        if (id != null) {
            ids.add(id)
            const vIdx = f?.properties?._vertexIndex
            if (vIdx != null) ids.add(`${id}::${vIdx}`)
        }
    }
    if (Array.isArray(selection.selectedFeatureIds)) {
        for (const sid of selection.selectedFeatureIds) {
            if (sid != null) ids.add(String(sid))
        }
    }
    return ids
}

export function getHoveredFeatureIdSet(selection = {}, config = {}) {
    const idField =
        config.featureJoinKey || config.idField || config.nodeIdField || null
    const ids = new Set()
    if (selection.hoveredFeature) {
        const id = getFeatureId(selection.hoveredFeature, idField)
        if (id != null) {
            ids.add(id)
            const vIdx = selection.hoveredFeature?.properties?._vertexIndex
            if (vIdx != null) ids.add(`${id}::${vIdx}`)
        }
    }
    return ids
}

/**
 * Locates the data items of an ECharts series list that belong to any of
 * the given feature ids, as `{ seriesIndex, dataIndex: [] }` batches.
 */
export function findDatumIndicesByIds(seriesList, ids) {
    const out = []
    if (!Array.isArray(seriesList) || !ids || ids.size === 0) return out
    const has = (id) => id != null && (ids.has(id) || ids.has(String(id)))
    seriesList.forEach((series, seriesIndex) => {
        if (!Array.isArray(series?.data)) return
        const dataIndex = []
        series.data.forEach((datum, i) => {
            if (!datum || typeof datum !== 'object') return
            if (
                has(datum.featureId) ||
                (Array.isArray(datum.featureIds) && datum.featureIds.some(has))
            ) {
                dataIndex.push(i)
            }
        })
        if (dataIndex.length > 0) out.push({ seriesIndex, dataIndex })
    })
    return out
}

export const DEFAULT_COLOR_RAMP = 'viridis'

export const GRAPH_COLOR_RAMPS = [
    'viridis',
    'plasma',
    'inferno',
    'magma',
    'cividis',
    'turbo',
    'Blues',
    'Greens',
    'Oranges',
    'Reds',
    'Purples',
    'YlGnBu',
    'YlOrRd',
    'RdYlGn',
    'RdYlBu',
    'RdBu',
    'BrBG',
    'PiYG',
    'coolwarm',
    'Spectral',
    'Greys',
]

const LEGACY_RAMP_ALIASES = {
    default: DEFAULT_COLOR_RAMP,
    diverging: 'coolwarm',
    coolWarm: 'coolwarm',
}

const COLORMAP_LOOKUP = Object.keys(colormapData).reduce((acc, key) => {
    acc[key.toLowerCase()] = key
    return acc
}, {})

function rgbToHex(r, g, b) {
    const hex = (n) =>
        Math.max(0, Math.min(255, Math.round(n)))
            .toString(16)
            .padStart(2, '0')
    return `#${hex(r)}${hex(g)}${hex(b)}`
}

export function normalizeColorRampName(name) {
    if (typeof name !== 'string' || !name.trim()) return DEFAULT_COLOR_RAMP
    const trimmed = name.trim()
    const mapped = LEGACY_RAMP_ALIASES[trimmed] || trimmed
    const isRev = mapped.endsWith('_r')
    const base = isRev ? mapped.slice(0, -2) : mapped
    const canonical =
        base in colormapData ? base : COLORMAP_LOOKUP[base.toLowerCase()]
    if (!canonical) return DEFAULT_COLOR_RAMP
    return isRev ? `${canonical}_r` : canonical
}

export function resolveColorRamp(name, reverse = false, samples = 9) {
    const normalized = normalizeColorRampName(name)
    const suffixReverse = normalized.endsWith('_r')
    const baseName = suffixReverse ? normalized.slice(0, -2) : normalized
    const effectiveReverse = suffixReverse ? !reverse : Boolean(reverse)
    const count = Math.max(2, samples)
    const stops = []
    for (let i = 0; i < count; i++) {
        const [r, g, b] = evaluate_cmap(
            i / (count - 1),
            baseName,
            effectiveReverse
        )
        stops.push(rgbToHex(r, g, b))
    }
    return stops
}

export function getColorRampSwatch(name, samples = 16) {
    const normalized = normalizeColorRampName(name)
    const suffixReverse = normalized.endsWith('_r')
    const baseName = suffixReverse ? normalized.slice(0, -2) : normalized
    if (!(baseName in colormapData)) return null
    const colors = []
    for (let i = 0; i < samples; i++) {
        const [r, g, b] = evaluate_cmap(
            i / (samples - 1),
            baseName,
            suffixReverse
        )
        colors.push([r / 255, g / 255, b / 255])
    }
    return { name: normalized, label: normalized, colors }
}

/**
 * Builds a dashed threshold `markLine` from `config.referenceLine` or `config.referenceY`/`referenceX`.
 */
export function buildReferenceMarkLine(config = {}) {
    const isHorizontal = Boolean(config.horizontal)
    const refData = []
    const ref = config.referenceLine
    if (ref && typeof ref === 'object') {
        const yv = toFiniteNumber(ref.yAxis)
        const xv = toFiniteNumber(ref.xAxis)
        if (yv != null) {
            refData.push(
                isHorizontal
                    ? { xAxis: yv, name: ref.label || `Val = ${yv}` }
                    : { yAxis: yv, name: ref.label || `Y = ${yv}` }
            )
        }
        if (xv != null) {
            refData.push(
                isHorizontal
                    ? { yAxis: xv, name: ref.label || `Cat = ${xv}` }
                    : { xAxis: xv, name: ref.label || `X = ${xv}` }
            )
        }
    }
    const refY = toFiniteNumber(config.referenceY)
    const refX = toFiniteNumber(config.referenceX)
    if (refY != null) {
        const axisKey = isHorizontal ? 'xAxis' : 'yAxis'
        if (!refData.some((d) => d[axisKey] === refY)) {
            refData.push({
                [axisKey]: refY,
                name:
                    config.referenceLabel ||
                    (isHorizontal ? `Val = ${refY}` : `Y = ${refY}`),
            })
        }
    }
    if (refX != null) {
        const axisKey = isHorizontal ? 'yAxis' : 'xAxis'
        if (!refData.some((d) => d[axisKey] === refX)) {
            refData.push({
                [axisKey]: refX,
                name: config.referenceLabel || `X = ${refX}`,
            })
        }
    }
    if (refData.length === 0) return undefined
    return {
        silent: true,
        symbol: ['none', 'none'],
        lineStyle: { color: '#f6c85f', width: 1.5, type: 'dashed' },
        label: { formatter: '{b}', color: '#f6c85f', fontSize: 10 },
        data: refData,
    }
}

/**
 * Builds an ECharts continuous `visualMap` from numeric values, with optional
 * symmetric diverging centering (`config.centerAt`, e.g. `0`) and explicit min/max limits.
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

    const explicitMin = toFiniteNumber(config.colorMin)
    const explicitMax = toFiniteNumber(config.colorMax)
    const centerAt = toFiniteNumber(config.centerAt)
    const reverseRamp = Boolean(config.colorRampReverse)
    const hasExplicitRamp =
        typeof config.colorRamp === 'string' && config.colorRamp.trim() !== ''
    let colors = Array.isArray(config.colorRange)
        ? reverseRamp
            ? [...config.colorRange].reverse()
            : config.colorRange
        : resolveColorRamp(
              hasExplicitRamp
                  ? config.colorRamp
                  : centerAt != null
                  ? 'coolwarm'
                  : DEFAULT_COLOR_RAMP,
              reverseRamp,
              9
          )
    if (centerAt != null) {
        const maxDist = Math.max(Math.abs(max - centerAt), Math.abs(min - centerAt), 0.001)
        min = Number((centerAt - maxDist).toFixed(4))
        max = Number((centerAt + maxDist).toFixed(4))
    }
    if (explicitMin != null) min = explicitMin
    if (explicitMax != null) max = explicitMax
    if (max <= min) {
        max = min + 1
    }

    const colorField = config.colorField || config.valueField || ''
    const titleText = formatFieldLabel(colorField, config.colorLabel || colorField, config)

    const span = Math.abs(max - min)
    const precision =
        typeof config.visualMapPrecision === 'number'
            ? config.visualMapPrecision
            : span < 0.1
            ? 3
            : span < 2
            ? 2
            : span < 20
            ? 1
            : 0

    const theme = getGraphThemeColors()
    return {
        type: 'continuous',
        dimension,
        min,
        max,
        precision,
        calculable: true,
        orient: config.visualMapOrient || 'vertical',
        right: 6,
        top: 'middle',
        text: titleText ? [titleText, ''] : undefined,
        textStyle: { color: theme.axisLabel, fontSize: 10 },
        inRange: { color: colors },
    }
}

/**
 * Groups tabular rows by `groupField` and aggregates `valueField` via
 * `count` | `sum` | `mean` | `min` | `max`, preserving `featureIds[]`.
 */
export function groupAndAggregateRows(rows, groupField, valueField = null, aggregate = 'count') {
    const mode = aggregate || (valueField ? 'mean' : 'count')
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

    return Array.from(buckets.values())
        .map((b) => {
            let value = b.count
            if (mode !== 'count' && valueField) {
                if (b.validCount === 0) return null
                if (mode === 'sum') {
                    value = b.sum
                } else if (mode === 'mean') {
                    value = b.sum / b.validCount
                } else if (mode === 'min') {
                    value = Number.isFinite(b.min) ? b.min : null
                } else if (mode === 'max') {
                    value = Number.isFinite(b.max) ? b.max : null
                }
                if (value == null || !Number.isFinite(value)) return null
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
        .filter(Boolean)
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

const CSV_NUMERIC_LITERAL_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/
const CSV_FORMULA_PREFIX_RE = /^(?:[\s\t\r]*[=+\-@]|[\t\r])/

export function escapeCsvCell(value) {
    if (value == null) return ''
    const raw = typeof value === 'object' ? JSON.stringify(value) : String(value)
    const safe =
        typeof value !== 'number' &&
        CSV_FORMULA_PREFIX_RE.test(raw) &&
        !CSV_NUMERIC_LITERAL_RE.test(raw)
            ? `'${raw}`
            : raw
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
