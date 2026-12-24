import meta from './pie.json'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    groupAndAggregateRows,
} from '../../GraphHelpers.js'

export function buildPieOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const catField = config.categoryField || config.xField || config.seriesField || config.groupBy
    const valField = config.valueField || config.yField || null
    const aggMode = config.aggregate || (valField ? 'sum' : 'count')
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
                ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                : undefined,
        }
    })

    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'item',
            formatter: '{b}: {c} ({d}%)',
        },
        legend: {
            type: 'scroll',
            bottom: 6,
            textStyle: { color: '#ccc', fontSize: 11 },
        },
        series: [
            {
                name: catField || 'Categories',
                type: 'pie',
                radius: config.donut === false ? '65%' : ['38%', '68%'],
                center: ['50%', '48%'],
                selectedMode: 'single',
                label: { color: '#ddd', fontSize: 11 },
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
