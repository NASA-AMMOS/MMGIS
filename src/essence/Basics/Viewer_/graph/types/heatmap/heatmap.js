import meta from './heatmap.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

export function buildHeatmapOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField
    const valueField = config.valueField || config.sizeField || config.zField
    const activeIds = getActiveFeatureIdSet(selection, config)

    const xCats = []
    const yCats = []
    const xIndex = new Map()
    const yIndex = new Map()
    let min = Infinity
    let max = -Infinity

    const cells = []
    for (const row of rows) {
        const xv = String(getProp(row.values, xField) ?? '')
        const yv = String(getProp(row.values, yField) ?? '')
        const val = valueField != null ? Number(getProp(row.values, valueField)) : 1
        if (!Number.isFinite(val)) continue

        if (!xIndex.has(xv)) {
            xIndex.set(xv, xCats.length)
            xCats.push(xv)
        }
        if (!yIndex.has(yv)) {
            yIndex.set(yv, yCats.length)
            yCats.push(yv)
        }
        if (val < min) min = val
        if (val > max) max = val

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
        visualMap: {
            min: Number.isFinite(min) ? min : 0,
            max: Number.isFinite(max) && max > min ? max : (Number.isFinite(min) ? min + 1 : 1),
            calculable: true,
            orient: 'vertical',
            right: 6,
            top: 'middle',
            textStyle: { color: '#bbb', fontSize: 10 },
            inRange: {
                color: ['#1e3a5f', '#08aeea', '#2af598', '#f6c85f', '#ff6b6b'],
            },
        },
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
