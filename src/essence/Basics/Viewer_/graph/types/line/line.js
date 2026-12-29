import meta from './line.json'
import { getProp, parseTimestamp } from '../../GraphDataAdapters.js'
import {
    DEFAULT_PALETTE,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    resolveYFields,
    inferXType,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    buildReferenceMarkLine,
    getGraphThemeColors,
    formatFieldLabel,
    ensureVisibleColor,
} from '../../GraphHelpers.js'

function formatPointValue(rawX, xType) {
    if (xType === 'time') {
        const ms = parseTimestamp(rawX)
        return ms != null ? ms : rawX
    }
    return rawX
}

function sortRowsForAxis(rows, xField, xType) {
    if (!xField) return rows
    if (xType === 'time') {
        return [...rows].sort((a, b) => {
            const ta = parseTimestamp(getProp(a.values, xField)) ?? 0
            const tb = parseTimestamp(getProp(b.values, xField)) ?? 0
            return ta - tb
        })
    }
    if (xType === 'value') {
        return [...rows].sort((a, b) => {
            const na = toFiniteNumber(getProp(a.values, xField)) ?? 0
            const nb = toFiniteNumber(getProp(b.values, xField)) ?? 0
            return na - nb
        })
    }
    return rows
}

function buildTimeMarkers(selection = {}, xType) {
    if (xType !== 'time') return { markLine: undefined, markArea: undefined }
    const timeState = selection.timeState || null
    if (!timeState) return { markLine: undefined, markArea: undefined }

    const startMs = parseTimestamp(timeState.startTime)
    const endMs = parseTimestamp(timeState.endTime)
    const currentMs = parseTimestamp(timeState.currentTime) ?? endMs

    const markLine =
        currentMs != null
            ? {
                  silent: true,
                  symbol: ['none', 'none'],
                  lineStyle: {
                      color: '#f6c85f',
                      width: 1.5,
                      type: 'dashed',
                  },
                  label: {
                      show: true,
                      formatter: 'Time',
                      color: '#f6c85f',
                      fontSize: 10,
                  },
                  data: [{ xAxis: currentMs }],
              }
            : undefined

    const markArea =
        startMs != null && endMs != null && startMs < endMs
            ? {
                  silent: true,
                  itemStyle: {
                      color: 'rgba(8, 174, 234, 0.12)',
                  },
                  data: [[{ xAxis: startMs }, { xAxis: endMs }]],
              }
            : undefined

    return { markLine, markArea }
}

const DATE_STRING_RE =
    /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$|^\d{4}\/\d{2}\/\d{2}/

function inferFallbackTimeField(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return undefined
    const sample = rows.slice(0, 20)
    const keys = Object.keys(sample[0]?.values || {}).filter(
        (k) => !k.startsWith('$')
    )
    const preferred = keys.find((k) =>
        /^(start_?time|timestamp|time|date|datetime|utc|obs_?time)$/i.test(k)
    )
    if (
        preferred &&
        sample.some((r) => parseTimestamp(getProp(r.values, preferred)) != null)
    ) {
        return preferred
    }
    for (const k of keys) {
        let parsed = 0
        let nonNull = 0
        for (const r of sample) {
            const v = getProp(r.values, k)
            if (v == null || v === '') continue
            nonNull++
            if (
                typeof v === 'string' &&
                DATE_STRING_RE.test(v.trim()) &&
                parseTimestamp(v) != null
            ) {
                parsed++
            }
        }
        if (nonNull > 0 && parsed / nonNull >= 0.7) return k
    }
    return undefined
}

/**
 * Built-in Line / Time-Series builder.
 */
export function buildLineOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField =
        config.xField ||
        config.timeField ||
        (config.layerTimeEnabled || config.temporalMode === 'over-time'
            ? inferFallbackTimeField(rows)
            : undefined)
    const effectiveConfig =
        xField && xField !== config.xField
            ? { ...config, xField, timeField: config.timeField || xField }
            : config
    const yFields = resolveYFields(effectiveConfig)
    const seriesField = effectiveConfig.seriesField || null
    const xType = inferXType(rows, effectiveConfig)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const hoveredIds = getHoveredFeatureIdSet(selection, config)
    const { markLine: timeMarkLine, markArea } = buildTimeMarkers(selection, xType)
    const refMarkLine = buildReferenceMarkLine(config)
    const markLine =
        timeMarkLine && refMarkLine
            ? {
                  ...timeMarkLine,
                  data: [...(timeMarkLine.data || []), ...(refMarkLine.data || [])],
              }
            : timeMarkLine || refMarkLine
    const theme = getGraphThemeColors()
    const compGroups = resolveComparisonGroups(data, selection)
    const seriesList = []
    const isLogY = config.yType === 'log'
    const connectNulls = Boolean(config.connectNulls)
    const stepMode =
        config.step === 'start' || config.step === 'middle' || config.step === 'end'
            ? config.step
            : undefined
    const samplingMode =
        config.sampling === 'lttb' || rows.length > 2000 ? 'lttb' : undefined
    const useDualY = Boolean(config.dualYAxis) && yFields.length >= 2 && !compGroups && !seriesField

    const distinctFeatureIds = new Set(
        rows.map((r) => r.featureId).filter((id) => id != null)
    )
    const isSingleFeatureDataset =
        config.scope === 'feature' || distinctFeatureIds.size === 1

    const toPoint = (row, yKey, useRowMapColor = false) => {
        const rawX = getProp(row.values, xField)
        const x = formatPointValue(rawX, xType)
        const rawY = getProp(row.values, yKey)
        const numY = toFiniteNumber(rawY)
        const y =
            numY != null
                ? isLogY && numY <= 0
                    ? null
                    : numY
                : rawY == null || rawY === ''
                ? null
                : rawY
        const isActive = !isSingleFeatureDataset && activeIds.has(row.featureId)
        const isHovered = hoveredIds.has(row.featureId)
        return {
            value: [x, y],
            featureId: row.featureId,
            symbolSize: isActive || isHovered ? 11 : 5,
            itemStyle:
                isActive || isHovered
                    ? {
                          color: isHovered && !isActive ? '#f6c85f' : HIGHLIGHT_COLOR,
                          borderColor: theme.highlightBorder,
                          borderWidth: 2,
                      }
                    : useRowMapColor && row.mapColor
                    ? { color: ensureVisibleColor(row.mapColor) }
                    : undefined,
        }
    }

    if (compGroups && yFields.length > 0) {
        const yKey = yFields[0]
        compGroups.forEach((g, idx) => {
            const ordered = sortRowsForAxis(g.rows, xField, xType)
            seriesList.push({
                name: g.label,
                type: 'line',
                smooth: Boolean(config.smooth),
                step: stepMode,
                connectNulls,
                sampling: samplingMode,
                areaStyle: config.area ? { opacity: 0.14 } : undefined,
                lineStyle: g.color ? { color: g.color } : undefined,
                itemStyle: g.color ? { color: g.color } : undefined,
                showSymbol: ordered.length <= 80,
                markLine: idx === 0 ? markLine : undefined,
                markArea: idx === 0 ? markArea : undefined,
                data: ordered.map((row) => toPoint(row, yKey)),
            })
        })
    } else if (seriesField && yFields.length > 0) {
        const yKey = yFields[0]
        const groups = new Map()
        for (const row of rows) {
            const g = String(getProp(row.values, seriesField) ?? 'Series')
            if (!groups.has(g)) groups.set(g, [])
            groups.get(g).push(row)
        }
        let first = true
        for (const [groupName, groupRows] of groups.entries()) {
            const ordered = sortRowsForAxis(groupRows, xField, xType)
            seriesList.push({
                name: groupName,
                type: 'line',
                smooth: Boolean(config.smooth),
                step: stepMode,
                connectNulls,
                sampling: samplingMode,
                areaStyle: config.area ? { opacity: 0.18 } : undefined,
                showSymbol: ordered.length <= 80,
                markLine: first ? markLine : undefined,
                markArea: first ? markArea : undefined,
                data: ordered.map((row) => toPoint(row, yKey)),
            })
            first = false
        }
    } else if (
        config.arrayProperty &&
        yFields.length === 1 &&
        distinctFeatureIds.size > 1
    ) {
        const yKey = yFields[0]
        const groups = new Map()
        for (const row of rows) {
            const fid = String(row.featureId ?? 'Feature')
            if (!groups.has(fid)) {
                groups.set(fid, {
                    label: row.label || fid,
                    color: row.mapColor || null,
                    rows: [],
                })
            }
            groups.get(fid).rows.push(row)
        }
        const distinctColors = new Set(
            Array.from(groups.values())
                .map((g) => g.color)
                .filter(Boolean)
        )
        const usePalette = distinctColors.size < groups.size
        let idx = 0
        for (const g of groups.values()) {
            const ordered = sortRowsForAxis(g.rows, xField, xType)
            const seriesColor = usePalette
                ? DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]
                : ensureVisibleColor(g.color)
            seriesList.push({
                name: g.label,
                type: 'line',
                smooth: Boolean(config.smooth),
                step: stepMode,
                connectNulls,
                sampling: samplingMode,
                areaStyle: config.area ? { opacity: 0.12 } : undefined,
                lineStyle: seriesColor ? { color: seriesColor } : undefined,
                itemStyle: seriesColor ? { color: seriesColor } : undefined,
                showSymbol: ordered.length <= 80,
                markLine: idx === 0 ? markLine : undefined,
                markArea: idx === 0 ? markArea : undefined,
                data: ordered.map((row) => toPoint(row, yKey, !usePalette)),
            })
            idx++
        }
    } else {
        const ordered = sortRowsForAxis(rows, xField, xType)
        const singleColor =
            isSingleFeatureDataset && rows[0]?.mapColor ? rows[0].mapColor : null
        yFields.forEach((yKey, idx) => {
            seriesList.push({
                name: yKey,
                type: 'line',
                yAxisIndex: useDualY && idx > 0 ? 1 : 0,
                smooth: Boolean(config.smooth),
                step: stepMode,
                connectNulls,
                sampling: samplingMode,
                areaStyle: config.area ? { opacity: 0.18 } : undefined,
                lineStyle:
                    singleColor && idx === 0 ? { color: singleColor } : undefined,
                itemStyle:
                    singleColor && idx === 0 ? { color: singleColor } : undefined,
                showSymbol: ordered.length <= 80,
                markLine: idx === 0 ? markLine : undefined,
                markArea: idx === 0 ? markArea : undefined,
                data: ordered.map((row) =>
                    toPoint(row, yKey, idx === 0 && Boolean(singleColor))
                ),
            })
        })
    }

    const axes = cartesianAxes(effectiveConfig, xType, { scaleValueAxes: true })
    if (useDualY && !config.horizontal) {
        const secondField = yFields[1]
        axes.yAxis = [
            {
                ...axes.yAxis,
                name: formatFieldLabel(yFields[0], config.yLabel || yFields[0], config),
            },
            {
                ...axes.yAxis,
                position: 'right',
                min: undefined,
                max: undefined,
                name: formatFieldLabel(secondField, secondField, config),
                splitLine: { show: false },
            },
        ]
    }
    const showSliderZoom = rows.length > 20
    const xLabelText = formatFieldLabel(xField, config.xLabel || xField, config)
    const yLabelText = formatFieldLabel(
        yFields[0],
        config.yLabel || yFields[0],
        config
    )
    const hasSubtitle = Boolean(config.subtitle)
    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'axis',
            formatter: (params) => {
                const items = Array.isArray(params) ? params : [params]
                if (!items.length) return ''
                const firstVal = Array.isArray(items[0]?.data?.value)
                    ? items[0].data.value[0]
                    : items[0]?.axisValueLabel ?? items[0]?.axisValue ?? ''
                const lines = [`<strong>${xLabelText}: ${firstVal}</strong>`]
                for (const it of items) {
                    const yVal = Array.isArray(it?.data?.value)
                        ? it.data.value[1]
                        : it?.value
                    const label =
                        items.length === 1 && yFields.length === 1
                            ? yLabelText
                            : it?.seriesName || yLabelText
                    lines.push(`${it?.marker || ''}${label}: ${yVal ?? '—'}`)
                }
                return lines.join('<br/>')
            },
        },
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
            right: useDualY ? 64 : 20,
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
            bottom: showSliderZoom ? 74 : 52,
        },
        dataZoom: showSliderZoom
            ? [
                  { type: 'inside', xAxisIndex: 0 },
                  {
                      type: 'slider',
                      xAxisIndex: 0,
                      height: 16,
                      bottom: 6,
                      borderColor: theme.axisLine,
                      textStyle: { color: theme.mutedText },
                  },
              ]
            : [{ type: 'inside', xAxisIndex: 0 }],
        ...axes,
        series: seriesList,
    }
}

const graphType = {
    ...meta,
    buildOption: buildLineOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
