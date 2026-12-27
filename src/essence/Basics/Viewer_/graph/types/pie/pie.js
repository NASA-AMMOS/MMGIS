import meta from './pie.json'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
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

    const grouped = groupAndAggregateRows(rows, catField, valField, aggMode)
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
                label: {
                    color: theme.text,
                    fontSize: 11,
                    overflow: 'truncate',
                    width: 84,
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
