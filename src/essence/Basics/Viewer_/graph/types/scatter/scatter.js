import meta from './scatter.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    getActiveFeatureIdSet,
    resolveYFields,
    defaultResolveMatchIds,
    resolveComparisonGroups,
} from '../../GraphHelpers.js'

/**
 * Built-in Scatter builder with active feature highlighting and comparison group support.
 */
export function buildScatterOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField || resolveYFields(config)[0]
    const sizeField = config.sizeField || null
    const seriesField = config.seriesField || config.colorField || null
    const labelField = config.labelField || config.idField || null
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const groups = new Map()
    if (compGroups) {
        for (const g of compGroups) {
            groups.set(g.label, { rows: g.rows, color: g.color })
        }
    } else {
        for (const row of rows) {
            const g = seriesField
                ? String(getProp(row.values, seriesField) ?? 'Other')
                : config.title || 'Features'
            if (!groups.has(g)) groups.set(g, { rows: [], color: null })
            groups.get(g).rows.push(row)
        }
    }

    const seriesList = []
    for (const [groupName, groupEntry] of groups.entries()) {
        seriesList.push({
            name: groupName,
            type: 'scatter',
            itemStyle: groupEntry.color ? { color: groupEntry.color } : undefined,
            data: groupEntry.rows.map((row) => {
                const x = getProp(row.values, xField)
                const y = getProp(row.values, yField)
                const rawSize = sizeField ? Number(getProp(row.values, sizeField)) : null
                const baseSize = Number.isFinite(rawSize)
                    ? Math.max(6, Math.min(28, rawSize))
                    : 8
                const isActive = activeIds.has(row.featureId)
                return {
                    name: labelField
                        ? String(getProp(row.values, labelField) ?? row.featureId)
                        : row.featureId,
                    value: [x, y],
                    featureId: row.featureId,
                    symbolSize: isActive ? Math.max(14, baseSize + 6) : baseSize,
                    itemStyle: isActive
                        ? {
                              color: HIGHLIGHT_COLOR,
                              borderColor: '#fff',
                              borderWidth: 2,
                              opacity: 1,
                          }
                        : { opacity: activeIds.size > 0 && !compGroups ? 0.55 : 0.85 },
                }
            }),
        })
    }

    const axes = cartesianAxes(config, config.xType || 'value')
    return {
        ...baseThemeOption(config),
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
    buildOption: buildScatterOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
