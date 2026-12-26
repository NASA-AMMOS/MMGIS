import meta from './boxplot.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    resolveComparisonGroups,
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

export function buildBoxplotOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const catField = config.categoryField || config.groupBy || config.xField || null
    const valField = config.valueField || config.yField
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const groups = new Map()
    if (compGroups) {
        for (const g of compGroups) {
            const items = []
            for (const row of g.rows) {
                const val = toFiniteNumber(getProp(row.values, valField))
                if (val == null) continue
                items.push({ val, featureId: row.featureId })
            }
            if (items.length > 0) groups.set(g.label, items)
        }
    } else {
        for (const row of rows) {
            const val = toFiniteNumber(getProp(row.values, valField))
            if (val == null) continue
            const cat = catField ? String(getProp(row.values, catField) ?? 'Other') : valField || 'All'
            if (!groups.has(cat)) groups.set(cat, [])
            groups.get(cat).push({ val, featureId: row.featureId })
        }
    }

    const categories = Array.from(groups.keys())
    const boxData = []
    const activeOverlay = []

    categories.forEach((cat, idx) => {
        const entries = groups.get(cat)
        const stats = computeBoxStats(entries.map((e) => e.val))
        boxData.push({
            value: stats,
            featureIds: entries.map((e) => e.featureId),
        })
        for (const e of entries) {
            if (activeIds.has(e.featureId)) {
                activeOverlay.push({
                    value: [idx, e.val],
                    featureId: e.featureId,
                    symbolSize: 12,
                    itemStyle: {
                        color: HIGHLIGHT_COLOR,
                        borderColor: '#fff',
                        borderWidth: 2,
                    },
                })
            }
        }
    })

    const axes = cartesianAxes(
        {
            ...config,
            xLabel: config.xLabel || catField || '',
            yLabel: config.yLabel || valField || '',
        },
        'category',
        { scaleValueAxes: true }
    )
    axes.xAxis.data = categories

    const series = [
        {
            name: valField || 'Distribution',
            type: 'boxplot',
            itemStyle: {
                color: 'rgba(8, 174, 234, 0.25)',
                borderColor: '#08aeea',
                borderWidth: 1.5,
            },
            data: boxData,
        },
    ]

    if (activeOverlay.length > 0) {
        series.push({
            name: 'Selected',
            type: 'scatter',
            z: 5,
            data: activeOverlay,
        })
    }

    return {
        ...baseThemeOption(config),
        grid: {
            left: 68,
            right: 20,
            top: config.title ? 44 : 24,
            bottom: 52,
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
