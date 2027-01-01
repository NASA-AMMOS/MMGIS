import meta from './heatmap.json'
import { getProp, parseTimestamp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    buildContinuousVisualMap,
    getGraphThemeColors,
    isIsoDateLike,
} from '../../GraphHelpers.js'

function buildAxisBinner(rows, field, binCount) {
    const nBins = toFiniteNumber(binCount)
    if (nBins == null || nBins < 2) return null
    const k = Math.max(2, Math.min(36, Math.round(nBins)))

    const nums = []
    const times = []
    for (const row of rows) {
        const raw = getProp(row.values, field)
        if (raw == null || raw === '') continue
        const num = toFiniteNumber(raw)
        if (num != null) {
            nums.push(num)
        } else if (isIsoDateLike(String(raw))) {
            const ms = parseTimestamp(raw)
            if (ms != null) times.push(ms)
        }
    }

    if (nums.length >= Math.max(2, times.length)) {
        let min = Infinity
        let max = -Infinity
        for (const v of nums) {
            if (v < min) min = v
            if (v > max) max = v
        }
        const span = max - min
        if (!Number.isFinite(min) || !Number.isFinite(max) || span <= 0) return null
        const step = span / k
        const labels = Array.from({ length: k }, (_, i) => {
            const lo = min + i * step
            const hi = i === k - 1 ? max : min + (i + 1) * step
            return `${Number(lo.toFixed(2))}–${Number(hi.toFixed(2))}`
        })
        return {
            labels,
            bucket: (raw) => {
                const v = toFiniteNumber(raw)
                if (v == null) return null
                const idx = Math.max(0, Math.min(k - 1, Math.floor((v - min) / step)))
                return labels[idx]
            },
        }
    }

    if (times.length >= 2) {
        let min = Infinity
        let max = -Infinity
        for (const t of times) {
            if (t < min) min = t
            if (t > max) max = t
        }
        const span = max - min
        if (!Number.isFinite(min) || !Number.isFinite(max) || span <= 0) return null
        const step = span / k
        const fmt = (ms) => new Date(ms).toISOString().slice(0, 10)
        const labels = Array.from({ length: k }, (_, i) => {
            const lo = min + i * step
            return fmt(lo)
        })
        return {
            labels,
            bucket: (raw) => {
                const ms = parseTimestamp(raw)
                if (ms == null) return null
                const idx = Math.max(0, Math.min(k - 1, Math.floor((ms - min) / step)))
                return labels[idx]
            },
        }
    }

    return null
}

export function buildHeatmapOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField
    const rawValueField = config.valueField || config.sizeField || config.zField
    const valueField =
        typeof rawValueField === 'string' && rawValueField.trim().length > 0
            ? rawValueField.trim()
            : null
    const aggMode = !valueField ? 'count' : config.aggregate || 'mean'
    const activeIds = getActiveFeatureIdSet(selection, config)
    const theme = getGraphThemeColors()

    const xBinner = buildAxisBinner(rows, xField, config.xBins)
    const yBinner = buildAxisBinner(rows, yField, config.yBins)

    const rawEntries = []
    const xCounts = new Map()
    const yCounts = new Map()
    for (const row of rows) {
        const rawX = getProp(row.values, xField)
        const rawY = getProp(row.values, yField)
        const xv = xBinner
            ? xBinner.bucket(rawX)
            : rawX != null && String(rawX).trim() !== ''
            ? String(rawX).trim()
            : '(Empty)'
        const yv = yBinner
            ? yBinner.bucket(rawY)
            : rawY != null && String(rawY).trim() !== ''
            ? String(rawY).trim()
            : '(Empty)'
        if (xv == null || yv == null) continue
        const val = valueField != null ? toFiniteNumber(getProp(row.values, valueField)) : 1
        if (val == null) continue
        xCounts.set(xv, (xCounts.get(xv) || 0) + 1)
        yCounts.set(yv, (yCounts.get(yv) || 0) + 1)
        rawEntries.push({ xv, yv, val, featureId: row.featureId })
    }

    const MAX_CATS = 24
    const capMap = (counts, hasBinner) => {
        if (hasBinner || counts.size <= MAX_CATS) return null
        const top = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_CATS - 1)
            .map(([k]) => k)
        return new Set(top)
    }
    const allowedX = capMap(xCounts, Boolean(xBinner))
    const allowedY = capMap(yCounts, Boolean(yBinner))

    // Aggregate all rows falling into the same (xv, yv) cell
    const cellMap = new Map()
    const xSet = new Set(xBinner ? xBinner.labels : [])
    const ySet = new Set(yBinner ? yBinner.labels : [])

    for (const item of rawEntries) {
        const xv = allowedX && !allowedX.has(item.xv) ? 'Other' : item.xv
        const yv = allowedY && !allowedY.has(item.yv) ? 'Other' : item.yv
        xSet.add(xv)
        ySet.add(yv)
        const key = `${xv}\u0000${yv}`
        if (!cellMap.has(key)) {
            cellMap.set(key, {
                xv,
                yv,
                count: 0,
                sum: 0,
                max: -Infinity,
                featureIds: [],
                hasActive: false,
            })
        }
        const c = cellMap.get(key)
        c.count += 1
        c.sum += item.val
        if (item.val > c.max) c.max = item.val
        c.featureIds.push(item.featureId)
        if (activeIds.has(item.featureId)) c.hasActive = true
    }

    const sortCats = (arr, hasBinner) => {
        if (hasBinner) return arr
        const allNum = arr.length > 1 && arr.every((v) => toFiniteNumber(v) != null)
        return allNum ? [...arr].sort((a, b) => Number(a) - Number(b)) : arr
    }
    const sortedX = sortCats(Array.from(xSet), Boolean(xBinner))
    const sortedY = sortCats(Array.from(ySet), Boolean(yBinner))
    const xRemap = new Map(sortedX.map((v, i) => [v, i]))
    const yRemap = new Map(sortedY.map((v, i) => [v, i]))

    const finiteVals = []
    const remappedCells = Array.from(cellMap.values()).map((c) => {
        let aggVal = c.count
        if (aggMode === 'sum') aggVal = c.sum
        else if (aggMode === 'mean') aggVal = c.count > 0 ? c.sum / c.count : 0
        else if (aggMode === 'max') aggVal = Number.isFinite(c.max) ? c.max : 0
        const rounded = Number(aggVal.toFixed(4))
        finiteVals.push(rounded)
        return {
            value: [xRemap.get(c.xv), yRemap.get(c.yv), rounded],
            featureId: c.featureIds.length === 1 ? c.featureIds[0] : undefined,
            featureIds: c.featureIds,
            itemStyle: c.hasActive
                ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                : undefined,
        }
    })

    const axes = cartesianAxes(config, 'category')
    const gridSplitColor = theme.isLight
        ? 'rgba(15, 23, 42, 0.10)'
        : 'rgba(255, 255, 255, 0.08)'
    axes.xAxis.data = sortedX
    axes.xAxis.splitLine = { show: true, lineStyle: { color: gridSplitColor } }
    axes.yAxis.type = 'category'
    axes.yAxis.data = sortedY
    axes.yAxis.splitLine = { show: true, lineStyle: { color: gridSplitColor } }

    return {
        ...baseThemeOption(config),
        grid: {
            show: true,
            backgroundColor: theme.isLight
                ? 'rgba(148, 163, 184, 0.16)'
                : 'rgba(148, 163, 184, 0.11)',
            borderColor: theme.axisLine,
            borderWidth: 1,
            left: 72,
            right: 78,
            top: config.title ? 40 : 20,
            bottom: 48,
        },
        ...axes,
        visualMap: buildContinuousVisualMap(finiteVals, config, 2),
        series: [
            {
                name: valueField ? `${valueField} (${aggMode})` : 'Count',
                type: 'heatmap',
                data: remappedCells,
                itemStyle: {
                    borderColor: theme.isLight
                        ? 'rgba(255, 255, 255, 0.65)'
                        : 'rgba(15, 23, 42, 0.45)',
                    borderWidth: 1,
                },
                label: config.showLabels
                    ? { show: true, fontSize: 10, color: theme.title }
                    : undefined,
                emphasis: {
                    itemStyle: {
                        shadowBlur: 8,
                        shadowColor: 'rgba(0, 0, 0, 0.5)',
                    },
                },
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildHeatmapOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
