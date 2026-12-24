import meta from './bar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    getActiveFeatureIdSet,
    resolveYFields,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

/**
 * Built-in Bar builder.
 */
export function buildBarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yFields = resolveYFields(config)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const categories = rows.map((row) =>
        String(getProp(row.values, xField) ?? row.featureId)
    )

    const seriesList = yFields.map((yKey) => ({
        name: yKey,
        type: 'bar',
        stack: config.stack ? 'total' : undefined,
        data: rows.map((row) => {
            const isActive = activeIds.has(row.featureId)
            return {
                value: getProp(row.values, yKey),
                featureId: row.featureId,
                itemStyle: isActive
                    ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                    : undefined,
            }
        }),
    }))

    const axes = cartesianAxes(config, 'category')
    if (config.horizontal) {
        axes.yAxis.data = categories
    } else {
        axes.xAxis.data = categories
    }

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
            bottom: 44,
        },
        ...axes,
        series: seriesList,
    }
}

const graphType = {
    ...meta,
    buildOption: buildBarOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
