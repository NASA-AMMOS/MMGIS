import meta from './scatter.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    resolveYFields,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    buildContinuousVisualMap,
    ensureVisibleColor,
    getGraphThemeColors,
    formatFieldLabel,
} from '../../GraphHelpers.js'

/**
 * Built-in Scatter builder with null-safe parsing, normalized bubble sizing,
 * continuous visualMap color encoding, reference lines, brushing, and comparison groups.
 */
export function buildScatterOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField || resolveYFields(config)[0]
    const sizeField = config.sizeField || null
    const colorField = config.colorField || null
    const seriesField = config.seriesField || null
    const labelField = config.labelField || config.idField || null
    const xType = config.xType || 'value'
    const yType = config.yType || 'value'
    const activeIds = getActiveFeatureIdSet(selection, config)
    const hoveredIds = getHoveredFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    // Detect whether colorField is continuous numeric (and no explicit categorical mode)
    const useContinuousColor =
        Boolean(colorField) &&
        !compGroups &&
        !seriesField &&
        config.colorMode !== 'categorical' &&
        rows.some((r) => toFiniteNumber(getProp(r.values, colorField)) != null)

    const effectiveSeriesField =
        seriesField || (!useContinuousColor ? colorField : null)

    const allRows = compGroups ? compGroups.flatMap((g) => g.rows) : rows
    let sizeMin = Infinity
    let sizeMax = -Infinity
    if (sizeField) {
        for (const row of allRows) {
            const s = toFiniteNumber(getProp(row.values, sizeField))
            if (s == null) continue
            if (s < sizeMin) sizeMin = s
            if (s > sizeMax) sizeMax = s
        }
    }

    const computeSymbolSize = (row) => {
        if (!sizeField) return 8
        const s = toFiniteNumber(getProp(row.values, sizeField))
        if (s == null) return 7
        if (!Number.isFinite(sizeMin) || !Number.isFinite(sizeMax) || sizeMax <= sizeMin) {
            return Math.max(6, Math.min(26, s))
        }
        const t = (s - sizeMin) / (sizeMax - sizeMin)
        return Number((6 + t * 20).toFixed(2))
    }

    const theme = getGraphThemeColors()
    const groups = new Map()
    if (compGroups) {
        for (const g of compGroups) {
            groups.set(g.label, {
                rows: g.rows,
                color: g.color,
            })
        }
    } else {
        for (const row of rows) {
            const g = effectiveSeriesField
                ? String(getProp(row.values, effectiveSeriesField) ?? 'Other')
                : config.title || 'Features'
            if (!groups.has(g)) groups.set(g, { rows: [], color: null })
            groups.get(g).rows.push(row)
        }
    }

    let markLine
    if (config.referenceLine === 'diagonal' || config.referenceLine === 'y=x') {
        const finiteXs = allRows.map((r) => toFiniteNumber(getProp(r.values, xField))).filter((v) => v != null)
        const finiteYs = allRows.map((r) => toFiniteNumber(getProp(r.values, yField))).filter((v) => v != null)
        if (finiteXs.length > 0 && finiteYs.length > 0) {
            const lo = Math.max(Math.min(...finiteXs), Math.min(...finiteYs))
            const hi = Math.min(Math.max(...finiteXs), Math.max(...finiteYs))
            if (hi > lo) {
                markLine = {
                    silent: true,
                    symbol: ['none', 'none'],
                    lineStyle: { color: '#f6c85f', width: 1.5, type: 'dashed' },
                    label: { formatter: `${yField} = ${xField}`, color: '#f6c85f', fontSize: 10 },
                    data: [[{ coord: [lo, lo] }, { coord: [hi, hi] }]],
                }
            }
        }
    } else if (config.referenceLine && typeof config.referenceLine === 'object') {
        const refData = []
        if (config.referenceLine.yAxis != null) {
            refData.push({ yAxis: config.referenceLine.yAxis, name: config.referenceLine.label || '' })
        }
        if (config.referenceLine.xAxis != null) {
            refData.push({ xAxis: config.referenceLine.xAxis, name: config.referenceLine.label || '' })
        }
        if (refData.length > 0) {
            markLine = {
                silent: true,
                symbol: ['none', 'none'],
                lineStyle: { color: '#f6c85f', width: 1.5, type: 'dashed' },
                label: { color: '#f6c85f', fontSize: 10 },
                data: refData,
            }
        }
    }

    const seriesList = []
    let firstSeries = true
    let totalPlotted = 0
    for (const [groupName, groupEntry] of groups.entries()) {
        const points = []
        for (const row of groupEntry.rows) {
            const rawX = getProp(row.values, xField)
            const rawY = getProp(row.values, yField)
            const x = xType === 'value' ? toFiniteNumber(rawX) : rawX
            const y = yType === 'value' ? toFiniteNumber(rawY) : rawY
            if (x == null || y == null) continue
            totalPlotted++

            const baseSize = computeSymbolSize(row)
            const isActive = activeIds.has(row.featureId)
            const isHovered = hoveredIds.has(row.featureId)
            const colorVal = useContinuousColor
                ? toFiniteNumber(getProp(row.values, colorField))
                : null

            const useFeatureMapColor =
                !compGroups &&
                !groupEntry.color &&
                !useContinuousColor &&
                !effectiveSeriesField &&
                row.mapColor
            const baseItemStyle = useFeatureMapColor
                ? {
                      color: ensureVisibleColor(row.mapColor),
                      opacity: activeIds.size > 0 && !compGroups ? 0.55 : 0.9,
                  }
                : { opacity: activeIds.size > 0 && !compGroups ? 0.55 : 0.85 }

            points.push({
                name: labelField
                    ? String(getProp(row.values, labelField) ?? row.featureId)
                    : row.featureId,
                value: useContinuousColor ? [x, y, colorVal] : [x, y],
                featureId: row.featureId,
                symbolSize: isActive || isHovered ? Math.max(14, baseSize + 6) : baseSize,
                itemStyle:
                    isActive || isHovered
                        ? {
                              color: isHovered && !isActive ? '#f6c85f' : HIGHLIGHT_COLOR,
                              borderColor: theme.highlightBorder,
                              borderWidth: 2,
                              opacity: 1,
                          }
                        : baseItemStyle,
            })
        }

        seriesList.push({
            name: groupName,
            type: 'scatter',
            itemStyle: groupEntry.color ? { color: groupEntry.color } : undefined,
            markLine: firstSeries ? markLine : undefined,
            data: points,
        })
        firstSeries = false
    }

    const visualMap = useContinuousColor
        ? buildContinuousVisualMap(
              rows.map((r) => toFiniteNumber(getProp(r.values, colorField))),
              config,
              2
          )
        : undefined

    const axes = cartesianAxes(config, xType, { scaleValueAxes: true })
    const xLabelText = formatFieldLabel(xField, config.xLabel || xField, config)
    const yLabelText = formatFieldLabel(yField, config.yLabel || yField, config)
    const colorLabelText = colorField
        ? formatFieldLabel(colorField, config.colorLabel || colorField, config)
        : ''
    const droppedNote =
        !compGroups && rows.length > 0 && totalPlotted < rows.length
            ? `${totalPlotted} of ${rows.length} plotted`
            : ''
    const effectiveSubtitle = [config.subtitle, droppedNote].filter(Boolean).join(' · ')
    const effectiveConfig = effectiveSubtitle
        ? { ...config, subtitle: effectiveSubtitle }
        : config
    const hasSubtitle = Boolean(effectiveSubtitle)
    const baseOpt = baseThemeOption(effectiveConfig)

    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'item',
            formatter: (params) => {
                const d = params?.data
                const val = Array.isArray(d?.value) ? d.value : []
                const lines = []
                if (d?.name != null && String(d.name).trim() !== '') {
                    lines.push(`<strong>${String(d.name)}</strong>`)
                }
                if (params?.seriesName && seriesList.length > 1) {
                    lines.push(`${params.marker || ''}${params.seriesName}`)
                }
                if (val[0] != null) lines.push(`${xLabelText}: ${val[0]}`)
                if (val[1] != null) lines.push(`${yLabelText}: ${val[1]}`)
                if (useContinuousColor && val[2] != null) {
                    lines.push(`${colorLabelText}: ${val[2]}`)
                }
                return lines.join('<br/>')
            },
        },
        visualMap,
        brush:
            config.enableBrush === true
                ? {
                      toolbox: [],
                      xAxisIndex: 0,
                      yAxisIndex: 0,
                      inBrush: { colorAlpha: 1 },
                      outOfBrush: { colorAlpha: 0.16 },
                  }
                : undefined,
        legend:
            seriesList.length > 1
                ? {
                      type: 'scroll',
                      top: config.title ? (hasSubtitle ? 44 : 32) : 8,
                      textStyle: { color: theme.text, fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 68,
            right: visualMap ? 64 : 20,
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
    buildOption: buildScatterOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
