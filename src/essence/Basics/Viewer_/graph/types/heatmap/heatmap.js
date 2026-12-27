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

    const rawCells = []
    const xCounts = new Map()
    const yCounts = new Map()
    for (const row of rows) {
        const rawX = getProp(row.values, xField)
        const rawY = getProp(row.values, yField)
        const xv =
            rawX != null && String(rawX).trim() !== ''
                ? String(rawX).trim()
                : '(Empty)'
        const yv =
            rawY != null && String(rawY).trim() !== ''
                ? String(rawY).trim()
                : '(Empty)'
        const val = valueField != null ? toFiniteNumber(getProp(row.values, valueField)) : 1
        if (val == null) continue
        xCounts.set(xv, (xCounts.get(xv) || 0) + 1)
        yCounts.set(yv, (yCounts.get(yv) || 0) + 1)
        rawCells.push({ xv, yv, val, featureId: row.featureId })
    }

    const MAX_CATS = 24
    const capMap = (counts) => {
        if (counts.size <= MAX_CATS) return null
        const top = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_CATS - 1)
            .map(([k]) => k)
        return new Set(top)
    }
    const allowedX = capMap(xCounts)
    const allowedY = capMap(yCounts)

    const cells = []
    for (const item of rawCells) {
        const xv = allowedX && !allowedX.has(item.xv) ? 'Other' : item.xv
        const yv = allowedY && !allowedY.has(item.yv) ? 'Other' : item.yv
        if (!xIndex.has(xv)) {
            xIndex.set(xv, xCats.length)
            xCats.push(xv)
        }
        if (!yIndex.has(yv)) {
            yIndex.set(yv, yCats.length)
            yCats.push(yv)
        }
        finiteVals.push(item.val)

        const isActive = activeIds.has(item.featureId)
        cells.push({
            value: [xIndex.get(xv), yIndex.get(yv), item.val],
            featureId: item.featureId,
            itemStyle: isActive
                ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                : undefined,
        })
    }

    const sortCats = (arr) => {
        const allNum = arr.length > 1 && arr.every((v) => toFiniteNumber(v) != null)
        return allNum
            ? [...arr].sort((a, b) => Number(a) - Number(b))
            : arr
    }
    const sortedX = sortCats(xCats)
    const sortedY = sortCats(yCats)
    const xRemap = new Map(sortedX.map((v, i) => [v, i]))
    const yRemap = new Map(sortedY.map((v, i) => [v, i]))
    const remappedCells = cells.map((c) => ({
        ...c,
        value: [xRemap.get(xCats[c.value[0]]), yRemap.get(yCats[c.value[1]]), c.value[2]],
    }))

    const axes = cartesianAxes(config, 'category')
    axes.xAxis.data = sortedX
    axes.yAxis.type = 'category'
    axes.yAxis.data = sortedY

    return {
        ...baseThemeOption(config),
        grid: {
            left: 68,
            right: 78,
            top: config.title ? 40 : 20,
            bottom: 44,
        },
        ...axes,
        visualMap: buildContinuousVisualMap(finiteVals, config, 2),
        series: [
            {
                name: valueField || 'Value',
                type: 'heatmap',
                data: remappedCells,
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
