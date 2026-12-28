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
    buildReferenceMarkLine,
    ensureVisibleColor,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

/**
 * Built-in Bar builder with optional groupBy / aggregate ('count' | 'sum' | 'mean' | 'min' | 'max'),
 * Split By (`seriesField`), stacking, sorting/topN, horizontal layout, dataZoom, labels, brush, and markLine.
 */
export function buildBarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField || config.groupBy || config.categoryField
    const yFields = resolveYFields(config)
    const seriesField = config.seriesField || null
    const activeIds = getActiveFeatureIdSet(selection, config)
    const theme = getGraphThemeColors()
    const useAggregate = Boolean(config.groupBy || config.aggregate || (xField && yFields.length === 0))
    const isHorizontal = Boolean(config.horizontal)
    const showLabels = Boolean(config.showLabels)
    const labelOpt = showLabels
        ? {
              show: true,
              position: isHorizontal ? 'right' : 'top',
              color: theme.axisLabel,
              fontSize: 10,
          }
        : undefined
    const refMarkLine = buildReferenceMarkLine(config)

    let categories
    let seriesList

    if (useAggregate) {
        const groupField = config.groupBy || xField
        const valField = config.valueField || yFields[0] || null
        const aggMode = config.aggregate || (valField ? 'sum' : 'count')
        let aggregated = groupAndAggregateRows(rows, groupField, valField, aggMode)
        if (config.sortBy === 'valueDesc') {
            aggregated = [...aggregated].sort((a, b) => b.value - a.value)
        } else if (config.sortBy === 'valueAsc') {
            aggregated = [...aggregated].sort((a, b) => a.value - b.value)
        } else if (config.sortBy === 'nameAsc') {
            aggregated = [...aggregated].sort((a, b) => a.name.localeCompare(b.name))
        }
        const topN = toFiniteNumber(config.topN)
        if (topN != null && topN > 0 && aggregated.length > topN) {
            aggregated = aggregated.slice(0, Math.round(topN))
        }
        categories = aggregated.map((b) => b.name)

        if (seriesField) {
            const catSet = new Set(categories)
            const splitCounts = new Map()
            const matchedRows = []
            for (const row of rows) {
                const rawCat = groupField ? getProp(row.values, groupField) : null
                const catKey =
                    rawCat != null && String(rawCat).trim() !== ''
                        ? String(rawCat)
                        : 'Other'
                if (!catSet.has(catKey)) continue
                const rawSplit = getProp(row.values, seriesField)
                const splitKey =
                    rawSplit != null && String(rawSplit).trim() !== ''
                        ? String(rawSplit)
                        : 'Other'
                splitCounts.set(splitKey, (splitCounts.get(splitKey) || 0) + 1)
                matchedRows.push({ row, splitKey })
            }
            const MAX_SPLITS = 12
            let allowedSplits = null
            if (splitCounts.size > MAX_SPLITS) {
                allowedSplits = new Set(
                    Array.from(splitCounts.entries())
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, MAX_SPLITS - 1)
                        .map(([k]) => k)
                )
            }
            const splitMap = new Map()
            for (const { row, splitKey } of matchedRows) {
                const key =
                    allowedSplits && !allowedSplits.has(splitKey)
                        ? 'Other'
                        : splitKey
                if (!splitMap.has(key)) splitMap.set(key, [])
                splitMap.get(key).push(row)
            }
            const isStacked = config.stack !== false
            let first = true
            seriesList = Array.from(splitMap.entries()).map(([splitName, splitRows]) => {
                const subAgg = groupAndAggregateRows(splitRows, groupField, valField, aggMode)
                const byCat = new Map(subAgg.map((b) => [b.name, b]))
                const s = {
                    name: splitName,
                    type: 'bar',
                    stack: isStacked ? 'total' : undefined,
                    barMaxWidth: 42,
                    label: labelOpt,
                    markLine: first ? refMarkLine : undefined,
                    data: categories.map((cat) => {
                        const b = byCat.get(cat)
                        if (!b) return { value: isStacked ? 0 : null, featureIds: [] }
                        const hasActive = b.featureIds.some((id) => activeIds.has(id))
                        return {
                            value: b.value,
                            featureIds: b.featureIds,
                            itemStyle: hasActive
                                ? { color: HIGHLIGHT_COLOR, borderColor: theme.highlightBorder, borderWidth: 1.5 }
                                : undefined,
                        }
                    }),
                }
                first = false
                return s
            })
        } else {
            seriesList = [
                {
                    name: valField ? `${valField} (${aggMode})` : 'Count',
                    type: 'bar',
                    label: labelOpt,
                    markLine: refMarkLine,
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
        }
    } else {
        categories = rows.map((row) =>
            String(getProp(row.values, xField) ?? row.featureId)
        )
        seriesList = yFields.map((yKey, idx) => ({
            name: yKey,
            type: 'bar',
            stack: config.stack ? 'total' : undefined,
            label: labelOpt,
            markLine: idx === 0 ? refMarkLine : undefined,
            data: rows.map((row) => {
                const isActive = activeIds.has(row.featureId)
                const rawY = getProp(row.values, yKey)
                const numY = toFiniteNumber(rawY)
                return {
                    value: numY != null ? numY : null,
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
    const isCountAgg =
        useAggregate &&
        (config.aggregate === 'count' || (!config.valueField && yFields.length === 0))
    if (isHorizontal) {
        axes.yAxis.data = categories
        if (isCountAgg && axes.xAxis.type !== 'log') {
            axes.xAxis.minInterval = 1
        }
    } else {
        axes.xAxis.data = categories
        if (isCountAgg && axes.yAxis.type !== 'log') {
            axes.yAxis.minInterval = 1
        }
    }

    const enableZoom = Boolean(config.enableDataZoom)
    const dataZoom = enableZoom
        ? isHorizontal
            ? [
                  { type: 'inside', yAxisIndex: 0 },
                  { type: 'slider', yAxisIndex: 0, width: 14, right: 4, borderColor: theme.axisLine, textStyle: { color: theme.mutedText } },
              ]
            : [
                  { type: 'inside', xAxisIndex: 0 },
                  { type: 'slider', xAxisIndex: 0, height: 16, bottom: 6, borderColor: theme.axisLine, textStyle: { color: theme.mutedText } },
              ]
        : undefined

    const hasSubtitle = Boolean(config.subtitle)
    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'axis',
            axisPointer: { type: 'shadow' },
        },
        brush:
            config.enableBrush === true
                ? {
                      toolbox: [],
                      xAxisIndex: 0,
                      yAxisIndex: 0,
                      inBrush: { colorAlpha: 1 },
                      outOfBrush: { colorAlpha: 0.2 },
                  }
                : undefined,
        dataZoom,
        legend:
            seriesList.length > 1
                ? {
                      type: 'scroll',
                      top: config.title ? (hasSubtitle ? 44 : 30) : 8,
                      textStyle: { color: theme.text, fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: isHorizontal ? 96 : 68,
            right: enableZoom && isHorizontal ? 34 : 20,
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
            bottom: enableZoom && !isHorizontal ? 74 : 52,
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
