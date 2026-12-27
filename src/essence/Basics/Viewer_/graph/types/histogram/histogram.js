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
    getGraphThemeColors,
} from '../../GraphHelpers.js'

export function buildHistogramOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const field = config.valueField || config.xField || config.yField
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)
    const theme = getGraphThemeColors()
    const usePercent = Boolean(config.percent)

    const allGroups = compGroups
        ? compGroups
        : config.showCatalogOverlay && Array.isArray(data?.allRows) && data.allRows.length > rows.length
        ? [
              { id: '__catalog__', label: `Full Catalog (${data.allRows.length})`, color: 'rgba(148, 163, 184, 0.45)', rows: data.allRows },
              { id: '__current__', label: `Selection (${rows.length})`, color: '#08aeea', rows },
          ]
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

    const isMulti = parsedGroups.length > 1
    const seriesList = parsedGroups.map((g) => {
        const bins = labels.map(() => ({ featureIds: [], hasActive: false }))
        for (const item of g.items) {
            let idx = width > 0 ? Math.floor((item.val - binStart) / width) : 0
            if (idx >= binCount) idx = binCount - 1
            if (idx < 0) idx = 0
            bins[idx].featureIds.push(item.featureId)
            if (activeIds.has(item.featureId)) bins[idx].hasActive = true
        }
        const denom = g.items.length || 1
        return {
            name: g.label,
            type: 'bar',
            barCategoryGap: isMulti ? '14%' : '6%',
            itemStyle: g.color ? { color: g.color, opacity: 0.78 } : undefined,
            data: bins.map((b) => {
                const count = b.featureIds.length
                const val = usePercent ? Number(((count / denom) * 100).toFixed(2)) : count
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
    if (!usePercent) {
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
