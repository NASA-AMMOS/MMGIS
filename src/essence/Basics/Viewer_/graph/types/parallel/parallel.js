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
                        inverse: Boolean(entry.inverse),
                        min: entry.min != null ? Number(entry.min) : undefined,
                        max: entry.max != null ? Number(entry.max) : undefined,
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
    const colorDimIndex = colorField ? dims.indexOf(colorField) : -1

    const theme = getGraphThemeColors()
    const parallelAxis = dimSpecs.map((spec, idx) => ({
        dim: idx,
        name: formatFieldLabel(spec.field, spec.label || spec.field, config),
        scale: config.scale !== false,
        inverse: spec.inverse || undefined,
        min: Number.isFinite(spec.min) ? spec.min : undefined,
        max: Number.isFinite(spec.max) ? spec.max : undefined,
        nameTextStyle: { color: theme.text, fontSize: 11 },
        axisLine: { lineStyle: { color: theme.axisLine } },
        axisLabel: { color: theme.axisLabel, fontSize: 10 },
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
        const vals = dims.map((dim) => {
            const raw = getProp(row.values, dim)
            if (raw == null || raw === '') return null
            const num = toFiniteNumber(raw)
            return num != null ? num : raw
        })
        if (isNumericColor && colorDimIndex === -1) {
            vals.push(toFiniteNumber(getProp(row.values, colorField)))
        }
        return {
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
                          opacity: activeIds.size > 0 && !compGroups ? 0.22 : 0.65,
                      }
                    : isNumericColor
                    ? {
                          width: 1.3,
                          opacity: activeIds.size > 0 && !compGroups ? 0.22 : 0.65,
                      }
                    : {
                          color: row.mapColor
                              ? ensureVisibleColor(row.mapColor)
                              : '#08aeea',
                          width: 1.3,
                          opacity: activeIds.size > 0 && !compGroups ? 0.22 : 0.65,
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
                lineStyle: { color: col, width: 1.3, opacity: 0.65 },
                data: grouped.get(key).map((row) => mapRow(row, col)),
            }
        })
    } else {
        seriesList = [
            {
                name: config.title || 'Parallel',
                type: 'parallel',
                smooth: Boolean(config.smooth),
                data: rows.map((row) => mapRow(row, null)),
            },
        ]
    }

    let visualMap
    if (isNumericColor && !compGroups && !groupField) {
        const dimIdx = colorDimIndex >= 0 ? colorDimIndex : dims.length
        visualMap = buildContinuousVisualMap(colorVals, config, dimIdx)
    }

    return {
        ...baseThemeOption(config),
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
