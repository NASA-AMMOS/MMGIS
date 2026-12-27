import meta from './bar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    resolveYFields,
    defaultResolveMatchIds,
    groupAndAggregateRows,
    ensureVisibleColor,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

/**
 * Built-in Bar builder with optional groupBy / aggregate ('count' | 'sum' | 'mean' | 'min' | 'max').
 */
export function buildBarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField || config.groupBy || config.categoryField
    const yFields = resolveYFields(config)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const theme = getGraphThemeColors()
    const useAggregate = Boolean(config.groupBy || config.aggregate || (xField && yFields.length === 0))

    let categories
    let seriesList

    if (useAggregate) {
        const groupField = config.groupBy || xField
        const valField = config.valueField || yFields[0] || null
        const aggMode = config.aggregate || (valField ? 'sum' : 'count')
        const aggregated = groupAndAggregateRows(rows, groupField, valField, aggMode)
        categories = aggregated.map((b) => b.name)
        seriesList = [
            {
                name: valField ? `${valField} (${aggMode})` : 'Count',
                type: 'bar',
                data: aggregated.map((b) => {
                    const hasActive = b.featureIds.some((id) => activeIds.has(id))
                    return {
                        value: b.value,
                        featureIds: b.featureIds,
                        itemStyle: hasActive
                            ? { color: HIGHLIGHT_COLOR, borderColor: theme.highlightBorder, borderWidth: 1.5 }
                            : b.mapColor
                            ? { color: b.mapColor }
                            : undefined,
                    }
                }),
            },
        ]
    } else {
        categories = rows.map((row) =>
            String(getProp(row.values, xField) ?? row.featureId)
        )
        seriesList = yFields.map((yKey) => ({
            name: yKey,
            type: 'bar',
            stack: config.stack ? 'total' : undefined,
            data: rows.map((row) => {
                const isActive = activeIds.has(row.featureId)
                const rawY = getProp(row.values, yKey)
                const numY = toFiniteNumber(rawY)
                return {
                    value: numY != null ? numY : rawY ?? null,
                    featureId: row.featureId,
                    itemStyle: isActive
                        ? { color: HIGHLIGHT_COLOR, borderColor: theme.highlightBorder, borderWidth: 1.5 }
                        : yFields.length === 1 && row.mapColor
                        ? { color: ensureVisibleColor(row.mapColor) }
                        : undefined,
                }
            }),
        }))
    }

    const axes = cartesianAxes(
        { ...config, xField: xField || config.xField },
        'category'
    )
    if (config.horizontal) {
        axes.yAxis.data = categories
    } else {
        axes.xAxis.data = categories
        if (useAggregate && (config.aggregate === 'count' || (!config.valueField && yFields.length === 0))) {
            axes.yAxis.minInterval = 1
        }
    }

    const hasSubtitle = Boolean(config.subtitle)
    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'axis',
            axisPointer: { type: 'shadow' },
        },
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? (hasSubtitle ? 44 : 30) : 8,
                      textStyle: { color: theme.text, fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 68,
            right: 20,
            top: config.title
                ? seriesList.length > 1
                    ? hasSubtitle
                        ? 76
                        : 66
                    : hasSubtitle
                    ? 56
                    : 44
                : seriesList.length > 1
                ? 44
                : 24,
            bottom: 52,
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
