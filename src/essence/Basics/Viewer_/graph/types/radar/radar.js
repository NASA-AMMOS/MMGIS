import meta from './radar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    formatFieldLabel,
    getActiveFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

function computeMedian(values) {
    if (!values.length) return null
    const sorted = [...values].sort((a, b) => a - b)
    const mid = Math.floor(sorted.length / 2)
    return sorted.length % 2 === 0
        ? (sorted[mid - 1] + sorted[mid]) / 2
        : sorted[mid]
}

export function buildRadarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const dims = resolveFieldList(
        config.indicators || config.yFields || config.dimensions || config.fields
    )
    const labelField = config.labelField || config.idField || null
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const allRows = compGroups ? compGroups.flatMap((g) => g.rows) : rows
    const minByDim = new Map()
    const maxByDim = new Map()
    const valsByDim = new Map()
    for (const dim of dims) {
        minByDim.set(dim, Infinity)
        maxByDim.set(dim, -Infinity)
        valsByDim.set(dim, [])
    }

    for (const row of allRows) {
        for (const dim of dims) {
            const v = toFiniteNumber(getProp(row.values, dim))
            if (v == null) continue
            valsByDim.get(dim).push(v)
            if (v < minByDim.get(dim)) minByDim.set(dim, v)
            if (v > maxByDim.get(dim)) maxByDim.set(dim, v)
        }
    }

    const fixedIndMin = toFiniteNumber(config.indicatorMin)
    const fixedIndMax = toFiniteNumber(config.indicatorMax)
    const indicator = dims.map((dim) => {
        const mn = minByDim.get(dim)
        const mx = maxByDim.get(dim)
        if (!Number.isFinite(mn) || !Number.isFinite(mx)) {
            return {
                name: formatFieldLabel(dim, dim, config),
                min: fixedIndMin != null ? fixedIndMin : 0,
                max: fixedIndMax != null ? fixedIndMax : 1,
            }
        }
        const span = mx - mn
        const pad = span > 0 ? span * 0.1 : Math.abs(mx) * 0.1 || 1
        const autoMin = mn < 0 || mn > span ? Number((mn - pad).toFixed(4)) : 0
        const autoMax = Number((mx + pad).toFixed(4))
        const indMin = fixedIndMin != null ? fixedIndMin : autoMin
        const indMax = fixedIndMax != null ? fixedIndMax : autoMax
        return {
            name: formatFieldLabel(dim, dim, config),
            min: indMin,
            max: indMax > indMin ? indMax : indMin + 1,
        }
    })

    const baselineMode = config.baseline || null
    const buildBaselineEntry = () => {
        if (!baselineMode || allRows.length === 0) return null
        const values = dims.map((dim) => {
            const arr = valsByDim.get(dim)
            if (!arr.length) return null
            if (baselineMode === 'median') {
                const m = computeMedian(arr)
                return m != null ? Number(m.toFixed(4)) : null
            }
            const sum = arr.reduce((a, b) => a + b, 0)
            return Number((sum / arr.length).toFixed(4))
        })
        return {
            name: baselineMode === 'median' ? 'Network Median' : 'Network Mean',
            value: values,
            lineStyle: { color: '#38bdf8', width: 1.8, type: 'dashed' },
            areaStyle: { color: '#38bdf8', opacity: 0.08 },
            itemStyle: { color: '#38bdf8' },
        }
    }

    let radarData
    if (compGroups) {
        radarData = compGroups.map((g) => {
            const means = dims.map((dim) => {
                let sum = 0
                let count = 0
                for (const row of g.rows) {
                    const v = toFiniteNumber(getProp(row.values, dim))
                    if (v != null) {
                        sum += v
                        count++
                    }
                }
                return count > 0 ? Number((sum / count).toFixed(4)) : null
            })
            return {
                name: g.label,
                featureIds: g.rows.map((r) => r.featureId),
                value: means,
                lineStyle: { color: g.color, width: 2 },
                areaStyle: { color: g.color, opacity: 0.16 },
                itemStyle: { color: g.color },
            }
        })
    } else {
        const parsedMax = toFiniteNumber(config.maxItems)
        const maxSeriesItems = parsedMax != null ? Math.max(1, parsedMax) : 12
        const activeRows = rows.filter((r) => activeIds.has(r.featureId))
        const otherRows = rows.filter((r) => !activeIds.has(r.featureId))
        const plotted = baselineMode && activeRows.length > 0
            ? activeRows
            : [...activeRows, ...otherRows].slice(0, maxSeriesItems)

        radarData = plotted
            .map((row) => {
                const isActive = activeIds.has(row.featureId)
                const name = labelField
                    ? String(getProp(row.values, labelField) ?? row.featureId)
                    : row.featureId
                const vals = dims.map((dim) =>
                    toFiniteNumber(getProp(row.values, dim))
                )
                if (!vals.some((v) => v != null)) return null
                return {
                    name,
                    featureId: row.featureId,
                    value: vals,
                    lineStyle: isActive
                        ? { color: HIGHLIGHT_COLOR, width: 2.5 }
                        : { width: 1.2, opacity: activeIds.size > 0 ? 0.35 : 0.8 },
                    areaStyle: isActive
                        ? { color: HIGHLIGHT_COLOR, opacity: 0.22 }
                        : { opacity: 0.06 },
                    itemStyle: isActive ? { color: HIGHLIGHT_COLOR } : undefined,
                }
            })
            .filter(Boolean)
    }

    const baselineEntry = buildBaselineEntry()
    if (baselineEntry) {
        radarData.push(baselineEntry)
    }

    const theme = getGraphThemeColors()
    return {
        ...baseThemeOption(config),
        legend:
            radarData.length > 1
                ? {
                      type: 'scroll',
                      bottom: 6,
                      textStyle: { color: theme.text, fontSize: 10 },
                  }
                : undefined,
        radar: {
            indicator,
            shape: config.radarShape === 'circle' ? 'circle' : 'polygon',
            radius: '62%',
            axisName: { color: theme.text, fontSize: 11 },
            splitLine: { lineStyle: { color: theme.splitLine } },
            splitArea: {
                areaStyle: {
                    color: theme.isLight
                        ? ['rgba(15,23,42,0.02)', 'rgba(15,23,42,0.05)']
                        : ['rgba(255,255,255,0.02)', 'rgba(255,255,255,0.04)'],
                },
            },
            axisLine: { lineStyle: { color: theme.axisLine } },
        },
        series: [
            {
                name: config.title || 'Radar',
                type: 'radar',
                data: radarData,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildRadarOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
