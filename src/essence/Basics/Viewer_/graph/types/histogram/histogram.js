import meta from './histogram.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    resolveComparisonGroups,
} from '../../GraphHelpers.js'

export function buildHistogramOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const field = config.valueField || config.xField || config.yField
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const allGroups = compGroups || [{ id: '__single__', label: field || 'Count', rows }]
    let min = Infinity
    let max = -Infinity
    let totalValid = 0

    const parsedGroups = allGroups.map((g) => {
        const items = []
        for (const row of g.rows) {
            const val = Number(getProp(row.values, field))
            if (!Number.isFinite(val)) continue
            items.push({ val, featureId: row.featureId })
            if (val < min) min = val
            if (val > max) max = val
            totalValid++
        }
        return { ...g, items }
    })

    const binCount = Math.max(
        1,
        Math.min(
            50,
            Number.isFinite(Number(config.bins)) && Number(config.bins) > 0
                ? Math.round(Number(config.bins))
                : Math.max(5, Math.min(15, Math.ceil(Math.sqrt(totalValid || 1))))
        )
    )

    const span = Number.isFinite(min) && Number.isFinite(max) ? max - min : 0
    const width = span > 0 ? span / binCount : 1
    const labels = []
    if (totalValid > 0) {
        for (let i = 0; i < binCount; i++) {
            const lo = min + i * width
            const hi = i === binCount - 1 ? max : min + (i + 1) * width
            labels.push(
                span === 0
                    ? String(Number(min.toFixed(2)))
                    : `${Number(lo.toFixed(2))}–${Number(hi.toFixed(2))}`
            )
        }
    }

    const seriesList = parsedGroups.map((g) => {
        const bins = labels.map(() => ({ featureIds: [], hasActive: false }))
        for (const item of g.items) {
            let idx = span > 0 ? Math.floor((item.val - min) / width) : 0
            if (idx >= binCount) idx = binCount - 1
            if (idx < 0) idx = 0
            bins[idx].featureIds.push(item.featureId)
            if (activeIds.has(item.featureId)) bins[idx].hasActive = true
        }
        return {
            name: g.label,
            type: 'bar',
            barCategoryGap: compGroups ? '14%' : '6%',
            itemStyle: g.color ? { color: g.color, opacity: 0.78 } : undefined,
            data: bins.map((b) => ({
                value: b.featureIds.length,
                featureIds: b.featureIds,
                itemStyle:
                    !compGroups && b.hasActive
                        ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                        : undefined,
            })),
        }
    })

    const axes = cartesianAxes(
        {
            ...config,
            xLabel: config.xLabel || field || 'Value',
            yLabel: config.yLabel || 'Count',
        },
        'category'
    )
    axes.xAxis.data = labels
    axes.xAxis.axisLabel = { ...axes.xAxis.axisLabel, rotate: labels.length > 8 ? 30 : 0 }

    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'axis',
            axisPointer: { type: 'shadow' },
        },
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 30 : 8,
                      textStyle: { color: '#ccc', fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 56,
            right: 20,
            top: config.title
                ? seriesList.length > 1
                    ? 58
                    : 40
                : seriesList.length > 1
                ? 38
                : 20,
            bottom: labels.length > 8 ? 64 : 44,
        },
        ...axes,
        series: seriesList,
    }
}

const graphType = {
    ...meta,
    buildOption: buildHistogramOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
