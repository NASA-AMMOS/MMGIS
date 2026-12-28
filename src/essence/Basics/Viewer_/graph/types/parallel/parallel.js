import meta from './parallel.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    DEFAULT_PALETTE,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    formatFieldLabel,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
    resolveComparisonGroups,
    buildContinuousVisualMap,
    ensureVisibleColor,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

function normalizeDimensions(raw) {
    if (Array.isArray(raw)) {
        return raw
            .map((entry) => {
                if (typeof entry === 'string') {
                    const field = entry.trim()
                    return field ? { field } : null
                }
                if (entry && typeof entry === 'object') {
                    const field = String(entry.field || entry.key || entry.name || '').trim()
                    if (!field) return null
                    return {
                        field,
                        label: entry.label || null,
                        type: entry.type === 'log' ? 'log' : undefined,
                        inverse: Boolean(entry.inverse),
                        min: entry.min != null && entry.min !== '' ? Number(entry.min) : undefined,
                        max: entry.max != null && entry.max !== '' ? Number(entry.max) : undefined,
                    }
                }
                return null
            })
            .filter(Boolean)
    }
    return resolveFieldList(raw).map((field) => ({ field }))
}

export function buildParallelOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const dimSpecs = normalizeDimensions(
        config.dimensions || config.yFields || config.fields
    )
    const dims = dimSpecs.map((d) => d.field)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const hoveredIds = getHoveredFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)
    const colorField = config.colorField || null
    const seriesField = config.seriesField || null
    const labelField = config.labelField || null
    const colorDimIndex = colorField ? dims.indexOf(colorField) : -1

    const lineOpacity = toFiniteNumber(config.lineOpacity)
    const inactiveOpacity = toFiniteNumber(config.inactiveOpacity)
    const baseOpacity =
        lineOpacity != null && lineOpacity > 0 && lineOpacity <= 1 ? lineOpacity : 0.65
    const dimOpacity =
        inactiveOpacity != null && inactiveOpacity >= 0 && inactiveOpacity <= 1
            ? inactiveOpacity
            : 0.22

    const theme = getGraphThemeColors()
    const parallelAxis = dimSpecs.map((spec, idx) => ({
        dim: idx,
        type: spec.type === 'log' ? 'log' : 'value',
        name: formatFieldLabel(spec.field, spec.label || spec.field, config),
        scale: spec.type === 'log' ? undefined : config.scale !== false,
        inverse: spec.inverse || undefined,
        min: Number.isFinite(spec.min) ? spec.min : undefined,
        max: Number.isFinite(spec.max) ? spec.max : undefined,
        nameTextStyle: { color: theme.text, fontSize: 13 },
        axisLine: { lineStyle: { color: theme.axisLine } },
        axisLabel: { color: theme.axisLabel, fontSize: 12 },
    }))

    // Determine whether colorField / seriesField is numeric (continuous visualMap) or categorical (grouped series)
    let isNumericColor = false
    let colorVals = []
    if (colorField && !compGroups) {
        colorVals = rows.map((r) => toFiniteNumber(getProp(r.values, colorField)))
        isNumericColor = colorVals.some((v) => v != null)
    }
    const groupField = !compGroups
        ? seriesField || (colorField && !isNumericColor ? colorField : null)
        : null

    const mapRow = (row, colorOverride) => {
        const isActive = activeIds.has(row.featureId)
        const isHovered = hoveredIds.has(row.featureId)
        const vals = dimSpecs.map((spec) => {
            const raw = getProp(row.values, spec.field)
            if (raw == null || raw === '') return null
            const num = toFiniteNumber(raw)
            if (num != null) {
                if (spec.type === 'log' && num <= 0) return null
                return num
            }
            return spec.type === 'category' ? raw : null
        })
        if (isNumericColor && colorDimIndex === -1) {
            vals.push(toFiniteNumber(getProp(row.values, colorField)))
        }
        const rowLabel = labelField
            ? getProp(row.values, labelField)
            : null
        return {
            name: rowLabel != null && String(rowLabel).trim() !== '' ? String(rowLabel) : undefined,
            value: vals,
            featureId: row.featureId,
            lineStyle:
                isActive || isHovered
                    ? {
                          color: isHovered && !isActive ? '#f6c85f' : HIGHLIGHT_COLOR,
                          width: isActive ? 3 : 2.5,
                          opacity: 1,
                      }
                    : colorOverride
                    ? {
                          color: colorOverride,
                          width: 1.3,
                          opacity: activeIds.size > 0 && !compGroups ? dimOpacity : baseOpacity,
                      }
                    : isNumericColor
                    ? {
                          width: 1.3,
                          opacity: activeIds.size > 0 && !compGroups ? dimOpacity : baseOpacity,
                      }
                    : {
                          color: row.mapColor
                              ? ensureVisibleColor(row.mapColor)
                              : '#08aeea',
                          width: 1.3,
                          opacity: activeIds.size > 0 && !compGroups ? dimOpacity : baseOpacity,
                      },
        }
    }

    let seriesList
    if (compGroups) {
        seriesList = compGroups.map((g) => ({
            name: g.label,
            type: 'parallel',
            smooth: Boolean(config.smooth),
            lineStyle: { color: g.color, width: 1.5, opacity: 0.7 },
            data: g.rows.map((row) => mapRow(row, g.color)),
        }))
    } else if (groupField) {
        const grouped = new Map()
        for (const row of rows) {
            const raw = getProp(row.values, groupField)
            const key =
                raw != null && String(raw).trim() !== ''
                    ? String(raw)
                    : 'Other'
            if (!grouped.has(key)) grouped.set(key, [])
            grouped.get(key).push(row)
        }
        const preferredOrder = Array.isArray(config.seriesOrder)
            ? config.seriesOrder
            : []
        const keys = [
            ...preferredOrder.filter((k) => grouped.has(k)),
            ...Array.from(grouped.keys()).filter(
                (k) => !preferredOrder.includes(k)
            ),
        ]
        const colorMap =
            config.colorMap && typeof config.colorMap === 'object'
                ? config.colorMap
                : {}
        seriesList = keys.map((key, idx) => {
            const col = ensureVisibleColor(
                colorMap[key] || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length]
            )
            return {
                name: key,
                type: 'parallel',
                smooth: Boolean(config.smooth),
                inactiveOpacity: dimOpacity,
                lineStyle: { color: col, width: 1.3, opacity: baseOpacity },
                data: grouped.get(key).map((row) => mapRow(row, col)),
            }
        })
    } else {
        seriesList = [
            {
                name: config.title || 'Parallel',
                type: 'parallel',
                smooth: Boolean(config.smooth),
                inactiveOpacity: dimOpacity,
                lineStyle: { width: 1.3, opacity: baseOpacity },
                data: rows.map((row) => mapRow(row, null)),
            },
        ]
    }

    let visualMap
    if (isNumericColor && !compGroups && !groupField) {
        const dimIdx = colorDimIndex >= 0 ? colorDimIndex : dims.length
        visualMap = buildContinuousVisualMap(colorVals, config, dimIdx)
    }

    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'item',
            formatter: (params) => {
                const vals = Array.isArray(params?.value) ? params.value : []
                const header = params?.name || params?.seriesName || 'Feature'
                const lines = dimSpecs.map((spec, idx) => {
                    const v = vals[idx]
                    return `${spec.label || spec.field}: <b>${v != null ? v : '—'}</b>`
                })
                return `<strong>${header}</strong><br/>${lines.join('<br/>')}`
            },
        },
        visualMap,
        legend:
            seriesList.length > 1
                ? {
                      type: 'scroll',
                      top: config.title ? (config.subtitle ? 44 : 28) : 6,
                      left: 12,
                      right: 12,
                      textStyle: { color: theme.text, fontSize: 11 },
                      pageTextStyle: { color: theme.mutedText },
                  }
                : undefined,
        parallel: {
            left: 44,
            right: visualMap ? 68 : 44,
            top: config.title
                ? seriesList.length > 1
                    ? config.subtitle
                        ? 102
                        : 84
                    : config.subtitle
                    ? 72
                    : 56
                : seriesList.length > 1
                ? 56
                : 36,
            bottom: 24,
        },
        parallelAxis,
        series: seriesList,
    }
}

const graphType = {
    ...meta,
    buildOption: buildParallelOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
