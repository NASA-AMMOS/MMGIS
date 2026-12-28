import meta from './pie.json'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    groupAndAggregateRows,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

export function buildPieOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const catField = config.categoryField || config.xField || config.seriesField || config.groupBy
    const valField = config.valueField || config.yField || null
    const aggMode = valField
        ? config.aggregate && config.aggregate !== 'count'
            ? config.aggregate
            : 'sum'
        : 'count'
    const activeIds = getActiveFeatureIdSet(selection, config)

    let grouped = groupAndAggregateRows(rows, catField, valField, aggMode)
    if (config.sort === 'desc') {
        grouped = [...grouped].sort((a, b) => b.value - a.value)
    } else if (config.sort === 'asc') {
        grouped = [...grouped].sort((a, b) => a.value - b.value)
    } else if (config.sort === 'name') {
        grouped = [...grouped].sort((a, b) => String(a.name).localeCompare(String(b.name)))
    }
    const maxSlices = toFiniteNumber(config.maxSlices)
    const otherPct = toFiniteNumber(config.otherThreshold)
    if ((maxSlices != null && maxSlices > 0) || (otherPct != null && otherPct > 0)) {
        const sorted = [...grouped].sort((a, b) => b.value - a.value)
        const total = sorted.reduce((acc, b) => acc + (b.value > 0 ? b.value : 0), 0) || 1
        const kept = []
        const folded = []
        sorted.forEach((b, idx) => {
            const pct = (b.value / total) * 100
            const exceedsCount = maxSlices != null && maxSlices > 0 && idx >= Math.round(maxSlices)
            const belowPct = otherPct != null && otherPct > 0 && pct < otherPct
            if (exceedsCount || belowPct) {
                folded.push(b)
            } else {
                kept.push(b)
            }
        })
        if (folded.length > 1) {
            kept.push({
                name: 'Other',
                value: Number(folded.reduce((acc, b) => acc + b.value, 0).toFixed(4)),
                count: folded.reduce((acc, b) => acc + b.count, 0),
                featureIds: folded.flatMap((b) => b.featureIds),
                mapColor: null,
            })
            grouped = kept
        }
    }

    const slices = grouped.map((b) => {
        const hasActive = b.featureIds.some((id) => activeIds.has(id))
        return {
            name: b.name,
            value: b.value,
            featureIds: b.featureIds,
            selected: hasActive,
            itemStyle: hasActive
                ? {
                      color: b.mapColor || undefined,
                      borderColor: HIGHLIGHT_COLOR,
                      borderWidth: 2.5,
                  }
                : b.mapColor
                ? { color: b.mapColor }
                : undefined,
        }
    })

    const minAngle = toFiniteNumber(config.minAngle)
    const minShowLabelAngle = toFiniteNumber(config.minShowLabelAngle)
    const theme = getGraphThemeColors()
    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'item',
            formatter: '{b}: {c} ({d}%)',
        },
        legend: {
            type: 'scroll',
            bottom: 6,
            textStyle: { color: theme.text, fontSize: 11 },
        },
        series: [
            {
                name: catField || 'Categories',
                type: 'pie',
                radius: config.donut === false ? '56%' : ['32%', '56%'],
                center: ['50%', '46%'],
                avoidLabelOverlap: true,
                selectedMode: 'single',
                minAngle: minAngle != null && minAngle >= 0 ? minAngle : undefined,
                minShowLabelAngle:
                    minShowLabelAngle != null && minShowLabelAngle >= 0
                        ? minShowLabelAngle
                        : undefined,
                label: {
                    color: theme.text,
                    fontSize: 11,
                    overflow: 'truncate',
                    width: config.showPercentLabels ? 120 : 84,
                    formatter: config.showPercentLabels ? '{b}: {c} ({d}%)' : undefined,
                },
                labelLine: { length: 10, length2: 8 },
                data: slices,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildPieOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
