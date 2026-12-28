import meta from './boxplot.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    DEFAULT_PALETTE,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    buildReferenceMarkLine,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

function quantile(sorted, q) {
    if (!sorted.length) return 0
    const pos = (sorted.length - 1) * q
    const base = Math.floor(pos)
    const rest = pos - base
    if (sorted[base + 1] !== undefined) {
        return sorted[base] + rest * (sorted[base + 1] - sorted[base])
    }
    return sorted[base]
}

export function computeBoxStats(values) {
    const sorted = [...values].sort((a, b) => a - b)
    if (!sorted.length) return [0, 0, 0, 0, 0]
    return [
        sorted[0],
        quantile(sorted, 0.25),
        quantile(sorted, 0.5),
        quantile(sorted, 0.75),
        sorted[sorted.length - 1],
    ]
}

function computeTukeyStats(entries) {
    const vals = entries.map((e) => e.val).sort((a, b) => a - b)
    if (!vals.length) return { stats: [0, 0, 0, 0, 0], outliers: [] }
    const q1 = quantile(vals, 0.25)
    const med = quantile(vals, 0.5)
    const q3 = quantile(vals, 0.75)
    const iqr = q3 - q1
    const loFence = q1 - 1.5 * iqr
    const hiFence = q3 + 1.5 * iqr
    const inliers = vals.filter((v) => v >= loFence && v <= hiFence)
    const loWhisker = inliers.length ? inliers[0] : vals[0]
    const hiWhisker = inliers.length ? inliers[inliers.length - 1] : vals[vals.length - 1]
    const outliers = entries.filter((e) => e.val < loFence || e.val > hiFence)
    return {
        stats: [loWhisker, q1, med, q3, hiWhisker],
        outliers,
    }
}

export function buildBoxplotOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const catField = config.categoryField || config.groupBy || config.xField || null
    const valField = config.valueField || config.yField
    const seriesField = config.seriesField || null
    const isLogY = config.yType === 'log'
    const isHorizontal = Boolean(config.horizontal)
    const showOutliers = Boolean(config.showOutliers)
    const showCounts = Boolean(config.showCounts)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)
    const theme = getGraphThemeColors()
    const refMarkLine = buildReferenceMarkLine(config)

    const validVal = (raw) => {
        const v = toFiniteNumber(raw)
        if (v == null) return null
        if (isLogY && v <= 0) return null
        return v
    }

    const categories = []
    const categoryCounts = new Map()
    const series = []
    const activeOverlay = []
    const outlierOverlay = []

    if (compGroups) {
        const groups = new Map()
        for (const g of compGroups) {
            const items = []
            for (const row of g.rows) {
                const val = validVal(getProp(row.values, valField))
                if (val == null) continue
                items.push({ val, featureId: row.featureId })
            }
            if (items.length > 0) groups.set(g.label, items)
        }
        categories.push(...groups.keys())
        const boxData = []
        categories.forEach((cat, idx) => {
            const entries = groups.get(cat)
            categoryCounts.set(cat, entries.length)
            const res = showOutliers
                ? computeTukeyStats(entries)
                : { stats: computeBoxStats(entries.map((e) => e.val)), outliers: [] }
            boxData.push({
                value: res.stats,
                featureIds: entries.map((e) => e.featureId),
            })
            for (const o of res.outliers) {
                outlierOverlay.push({
                    value: isHorizontal ? [o.val, idx] : [idx, o.val],
                    featureId: o.featureId,
                })
            }
            for (const e of entries) {
                if (activeIds.has(e.featureId)) {
                    activeOverlay.push({
                        value: isHorizontal ? [e.val, idx] : [idx, e.val],
                        featureId: e.featureId,
                        symbolSize: 12,
                        itemStyle: {
                            color: HIGHLIGHT_COLOR,
                            borderColor: theme.highlightBorder,
                            borderWidth: 2,
                        },
                    })
                }
            }
        })
        series.push({
            name: valField || 'Distribution',
            type: 'boxplot',
            markLine: refMarkLine,
            itemStyle: {
                color: 'rgba(8, 174, 234, 0.25)',
                borderColor: '#08aeea',
                borderWidth: 1.5,
            },
            data: boxData,
        })
    } else if (seriesField) {
        const catSet = new Set()
        const splitMap = new Map()
        for (const row of rows) {
            const val = validVal(getProp(row.values, valField))
            if (val == null) continue
            const cat = catField ? String(getProp(row.values, catField) ?? 'Other') : valField || 'All'
            const split = String(getProp(row.values, seriesField) ?? 'Other')
            catSet.add(cat)
            categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1)
            if (!splitMap.has(split)) splitMap.set(split, new Map())
            const byCat = splitMap.get(split)
            if (!byCat.has(cat)) byCat.set(cat, [])
            byCat.get(cat).push({ val, featureId: row.featureId })
        }
        categories.push(...catSet)
        let sIdx = 0
        for (const [splitName, byCat] of splitMap.entries()) {
            const col = DEFAULT_PALETTE[sIdx % DEFAULT_PALETTE.length]
            const boxData = categories.map((cat, cIdx) => {
                const entries = byCat.get(cat) || []
                if (entries.length === 0) return { value: [], featureIds: [] }
                const res = showOutliers
                    ? computeTukeyStats(entries)
                    : { stats: computeBoxStats(entries.map((e) => e.val)), outliers: [] }
                for (const o of res.outliers) {
                    outlierOverlay.push({
                        value: isHorizontal ? [o.val, cIdx] : [cIdx, o.val],
                        featureId: o.featureId,
                        itemStyle: { color: col },
                    })
                }
                for (const e of entries) {
                    if (activeIds.has(e.featureId)) {
                        activeOverlay.push({
                            value: isHorizontal ? [e.val, cIdx] : [cIdx, e.val],
                            featureId: e.featureId,
                            symbolSize: 12,
                            itemStyle: {
                                color: HIGHLIGHT_COLOR,
                                borderColor: theme.highlightBorder,
                                borderWidth: 2,
                            },
                        })
                    }
                }
                return {
                    value: res.stats,
                    featureIds: entries.map((e) => e.featureId),
                }
            })
            series.push({
                name: splitName,
                type: 'boxplot',
                markLine: sIdx === 0 ? refMarkLine : undefined,
                itemStyle: {
                    color: `${col}33`,
                    borderColor: col,
                    borderWidth: 1.5,
                },
                data: boxData,
            })
            sIdx++
        }
    } else {
        const groups = new Map()
        for (const row of rows) {
            const val = validVal(getProp(row.values, valField))
            if (val == null) continue
            const cat = catField ? String(getProp(row.values, catField) ?? 'Other') : valField || 'All'
            if (!groups.has(cat)) groups.set(cat, [])
            groups.get(cat).push({ val, featureId: row.featureId })
        }
        categories.push(...groups.keys())
        const boxData = []
        categories.forEach((cat, idx) => {
            const entries = groups.get(cat)
            categoryCounts.set(cat, entries.length)
            const res = showOutliers
                ? computeTukeyStats(entries)
                : { stats: computeBoxStats(entries.map((e) => e.val)), outliers: [] }
            boxData.push({
                value: res.stats,
                featureIds: entries.map((e) => e.featureId),
            })
            for (const o of res.outliers) {
                outlierOverlay.push({
                    value: isHorizontal ? [o.val, idx] : [idx, o.val],
                    featureId: o.featureId,
                })
            }
            for (const e of entries) {
                if (activeIds.has(e.featureId)) {
                    activeOverlay.push({
                        value: isHorizontal ? [e.val, idx] : [idx, e.val],
                        featureId: e.featureId,
                        symbolSize: 12,
                        itemStyle: {
                            color: HIGHLIGHT_COLOR,
                            borderColor: theme.highlightBorder,
                            borderWidth: 2,
                        },
                    })
                }
            }
        })
        series.push({
            name: valField || 'Distribution',
            type: 'boxplot',
            markLine: refMarkLine,
            itemStyle: {
                color: 'rgba(8, 174, 234, 0.25)',
                borderColor: '#08aeea',
                borderWidth: 1.5,
            },
            data: boxData,
        })
    }

    if (outlierOverlay.length > 0) {
        series.push({
            name: 'Outliers',
            type: 'scatter',
            symbolSize: 6,
            itemStyle: { color: '#f6c85f', opacity: 0.85 },
            z: 4,
            data: outlierOverlay,
        })
    }

    if (activeOverlay.length > 0) {
        series.push({
            name: 'Selected',
            type: 'scatter',
            z: 5,
            data: activeOverlay,
        })
    }

    const axes = cartesianAxes(
        {
            ...config,
            xLabel: config.xLabel || catField || '',
            yLabel: config.yLabel || valField || '',
        },
        'category',
        { scaleValueAxes: true }
    )
    const catAxis = isHorizontal ? axes.yAxis : axes.xAxis
    catAxis.data = categories
    if (showCounts) {
        catAxis.axisLabel = {
            ...catAxis.axisLabel,
            formatter: (val) => {
                const n = categoryCounts.get(val)
                if (n == null) return val
                return isHorizontal ? `${val} (n=${n})` : `${val}\n(n=${n})`
            },
        }
    }

    const hasLegend = series.length > 1
    return {
        ...baseThemeOption(config),
        legend: hasLegend
            ? {
                  type: 'scroll',
                  top: config.title ? (config.subtitle ? 44 : 30) : 8,
                  textStyle: { color: theme.text, fontSize: 11 },
              }
            : undefined,
        grid: {
            left: isHorizontal ? (showCounts ? 128 : 96) : 68,
            right: 20,
            top: config.title ? (hasLegend ? 66 : 44) : hasLegend ? 42 : 24,
            bottom: showCounts && !isHorizontal ? 62 : 52,
        },
        ...axes,
        series,
    }
}

const graphType = {
    ...meta,
    buildOption: buildBoxplotOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
