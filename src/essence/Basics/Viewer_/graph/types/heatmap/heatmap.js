import meta from './heatmap.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    buildContinuousVisualMap,
} from '../../GraphHelpers.js'

export function buildHeatmapOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField
    const rawValueField = config.valueField || config.sizeField || config.zField
    const valueField =
        typeof rawValueField === 'string' && rawValueField.trim().length > 0
            ? rawValueField.trim()
            : null
    const activeIds = getActiveFeatureIdSet(selection, config)

    const xCats = []
    const yCats = []
    const xIndex = new Map()
    const yIndex = new Map()
    const finiteVals = []

    const cells = []
    for (const row of rows) {
        const xv = String(getProp(row.values, xField) ?? '')
        const yv = String(getProp(row.values, yField) ?? '')
        const val = valueField != null ? toFiniteNumber(getProp(row.values, valueField)) : 1
        if (val == null) continue

        if (!xIndex.has(xv)) {
            xIndex.set(xv, xCats.length)
            xCats.push(xv)
        }
        if (!yIndex.has(yv)) {
            yIndex.set(yv, yCats.length)
            yCats.push(yv)
        }
        finiteVals.push(val)

        const isActive = activeIds.has(row.featureId)
        cells.push({
            value: [xIndex.get(xv), yIndex.get(yv), val],
            featureId: row.featureId,
            itemStyle: isActive
                ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                : undefined,
        })
    }

    const axes = cartesianAxes(config, 'category')
    axes.xAxis.data = xCats
    axes.yAxis.type = 'category'
    axes.yAxis.data = yCats

    return {
        ...baseThemeOption(config),
        grid: {
            left: 68,
            right: 54,
            top: config.title ? 40 : 20,
            bottom: 44,
        },
        ...axes,
        visualMap: buildContinuousVisualMap(finiteVals, config, 2),
        series: [
            {
                name: valueField || 'Value',
                type: 'heatmap',
                data: cells,
                emphasis: {
                    itemStyle: {
                        shadowBlur: 8,
                        shadowColor: 'rgba(0, 0, 0, 0.5)',
                    },
                },
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildHeatmapOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
