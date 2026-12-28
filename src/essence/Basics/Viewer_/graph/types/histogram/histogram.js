import meta from './histogram.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    cartesianAxes,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    buildReferenceMarkLine,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

export function buildHistogramOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const field = config.valueField || config.xField || config.yField
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)
    const theme = getGraphThemeColors()
    const usePercent = Boolean(config.percent)

    const seriesField = config.seriesField || null
    let splitGroups = null
    if (!compGroups && !config.showCatalogOverlay && seriesField) {
        const counts = new Map()
        const tagged = []
        for (const row of rows) {
            const rawS = getProp(row.values, seriesField)
            const key =
                rawS != null && String(rawS).trim() !== ''
                    ? String(rawS)
                    : 'Other'
            counts.set(key, (counts.get(key) || 0) + 1)
            tagged.push({ row, key })
        }
        const MAX_SERIES = 10
        let allowed = null
        if (counts.size > MAX_SERIES) {
            allowed = new Set(
                Array.from(counts.entries())
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, MAX_SERIES - 1)
                    .map(([k]) => k)
            )
        }
        const byKey = new Map()
        for (const { row, key } of tagged) {
            const k = allowed && !allowed.has(key) ? 'Other' : key
            if (!byKey.has(k)) byKey.set(k, [])
            byKey.get(k).push(row)
        }
        if (byKey.size > 0) {
            splitGroups = Array.from(byKey.entries()).map(([label, grpRows]) => ({
                id: label,
                label,
                rows: grpRows,
                stacked: true,
            }))
        }
    }

    const allGroups = compGroups
        ? compGroups
        : config.showCatalogOverlay && Array.isArray(data?.allRows) && data.allRows.length > rows.length
        ? [
              { id: '__catalog__', label: `Full Catalog (${data.allRows.length})`, color: 'rgba(148, 163, 184, 0.45)', rows: data.allRows },
              { id: '__current__', label: `Selection (${rows.length})`, color: '#08aeea', rows },
          ]
        : splitGroups
        ? splitGroups
        : [{ id: '__single__', label: field || 'Count', rows }]

    let min = Infinity
    let max = -Infinity
    let totalValid = 0

    const parsedGroups = allGroups.map((g) => {
        const items = []
        for (const row of g.rows) {
            const val = toFiniteNumber(getProp(row.values, field))
            if (val == null) continue
            items.push({ val, featureId: row.featureId })
            if (val < min) min = val
            if (val > max) max = val
            totalValid++
        }
        return { ...g, items }
    })

    const fixedWidth = toFiniteNumber(config.binWidth)
    const parsedBins = toFiniteNumber(config.bins)
    const span = Number.isFinite(min) && Number.isFinite(max) ? max - min : 0

    let binCount
    let width
    let binStart = min
    if (fixedWidth != null && fixedWidth > 0 && Number.isFinite(min) && Number.isFinite(max)) {
        binStart = Math.floor(min / fixedWidth) * fixedWidth
        const binEnd = Math.ceil((max + 1e-9) / fixedWidth) * fixedWidth
        binCount = Math.max(1, Math.min(80, Math.round((binEnd - binStart) / fixedWidth)))
        width = fixedWidth
    } else {
        binCount = Math.max(
            1,
            Math.min(
                50,
                parsedBins != null && parsedBins > 0
                    ? Math.round(parsedBins)
                    : Math.max(5, Math.min(15, Math.ceil(Math.sqrt(totalValid || 1))))
            )
        )
        width = span > 0 ? span / binCount : 1
    }

    const labels = []
    if (totalValid > 0) {
        for (let i = 0; i < binCount; i++) {
            const lo = binStart + i * width
            const hi = fixedWidth != null ? lo + width : i === binCount - 1 ? max : binStart + (i + 1) * width
            labels.push(
                span === 0 && fixedWidth == null
                    ? String(Number(min.toFixed(2)))
                    : `${Number(lo.toFixed(2))}–${Number(hi.toFixed(2))}`
            )
        }
    }

    const isLogY = config.yType === 'log'
    const statMarkData = []
    if (config.statLine && parsedGroups.length > 0 && width > 0 && labels.length > 0) {
        const vals = parsedGroups[parsedGroups.length - 1].items.map((it) => it.val)
        if (vals.length > 0) {
            const toBinIdx = (v) =>
                Math.max(0, Math.min(binCount - 1, Math.floor((v - binStart) / width)))
            if (config.statLine === 'mean' || config.statLine === 'both') {
                const meanVal = vals.reduce((a, b) => a + b, 0) / vals.length
                statMarkData.push({
                    xAxis: toBinIdx(meanVal),
                    name: `Mean ${Number(meanVal.toFixed(2))}`,
                })
            }
            if (config.statLine === 'median' || config.statLine === 'both') {
                const sorted = [...vals].sort((a, b) => a - b)
                const mid = Math.floor(sorted.length / 2)
                const medVal =
                    sorted.length % 2 === 0
                        ? (sorted[mid - 1] + sorted[mid]) / 2
                        : sorted[mid]
                statMarkData.push({
                    xAxis: toBinIdx(medVal),
                    name: `Median ${Number(medVal.toFixed(2))}`,
                })
            }
        }
    }
    const refMark = buildReferenceMarkLine(config)
    const combinedMarkData = [...statMarkData, ...(refMark?.data || [])]
    const markLine =
        combinedMarkData.length > 0
            ? {
                  silent: true,
                  symbol: ['none', 'none'],
                  lineStyle: { color: '#f6c85f', width: 1.5, type: 'dashed' },
                  label: { formatter: '{b}', color: '#f6c85f', fontSize: 10 },
                  data: combinedMarkData,
              }
            : undefined

    const isMulti = parsedGroups.length > 1
    const seriesList = parsedGroups.map((g, gIdx) => {
        const bins = labels.map(() => ({ featureIds: [], hasActive: false }))
        for (const item of g.items) {
            let idx = width > 0 ? Math.floor((item.val - binStart) / width) : 0
            if (idx >= binCount) idx = binCount - 1
            if (idx < 0) idx = 0
            bins[idx].featureIds.push(item.featureId)
            if (activeIds.has(item.featureId)) bins[idx].hasActive = true
        }
        const denom = g.stacked ? totalValid || 1 : g.items.length || 1
        return {
            name: g.label,
            type: 'bar',
            stack: g.stacked ? 'histTotal' : undefined,
            barCategoryGap: isMulti && !g.stacked ? '14%' : '6%',
            markLine: gIdx === 0 ? markLine : undefined,
            itemStyle: g.color ? { color: g.color, opacity: 0.78 } : undefined,
            data: bins.map((b) => {
                const count = b.featureIds.length
                const rawVal = usePercent ? Number(((count / denom) * 100).toFixed(2)) : count
                const val = isLogY && rawVal <= 0 ? null : rawVal
                return {
                    value: val,
                    rawCount: count,
                    featureIds: b.featureIds,
                    itemStyle:
                        !isMulti && b.hasActive
                            ? { color: HIGHLIGHT_COLOR, borderColor: theme.highlightBorder, borderWidth: 1.5 }
                            : undefined,
                }
            }),
        }
    })

    const axes = cartesianAxes(
        {
            ...config,
            xLabel: config.xLabel || field || 'Value',
            yLabel: config.yLabel || (usePercent ? '% of Events' : 'Count'),
        },
        'category'
    )
    axes.xAxis.data = labels
    axes.xAxis.axisLabel = { ...axes.xAxis.axisLabel, rotate: labels.length > 8 ? 30 : 0 }
    if (!usePercent && !isLogY) {
        axes.yAxis.minInterval = 1
    }

    const droppedNote =
        !compGroups && rows.length > 0 && totalValid < rows.length
            ? `${totalValid} of ${rows.length} plotted`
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
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? (hasSubtitle ? 44 : 30) : 8,
                      textStyle: { color: theme.text, fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 56,
            right: 20,
            top: config.title
                ? seriesList.length > 1
                    ? hasSubtitle
                        ? 70
                        : 58
                    : hasSubtitle
                    ? 52
                    : 40
                : seriesList.length > 1
                ? 38
                : 20,
            bottom: labels.length > 8 ? 64 : 44,
        },
        ...axes,
        series: seriesList,
    }
}

const graphType = {
    ...meta,
    buildOption: buildHistogramOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
