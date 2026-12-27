import meta from './parallel.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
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

export function buildParallelOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const dims = resolveFieldList(
        config.dimensions || config.yFields || config.fields
    )
    const activeIds = getActiveFeatureIdSet(selection, config)
    const hoveredIds = getHoveredFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)
    const colorField = config.colorField || null
    const colorDimIndex = colorField ? dims.indexOf(colorField) : -1

    const theme = getGraphThemeColors()
    const parallelAxis = dims.map((dim, idx) => ({
        dim: idx,
        name: formatFieldLabel(dim, dim, config),
        scale: config.scale !== false,
        nameTextStyle: { color: theme.text, fontSize: 11 },
        axisLine: { lineStyle: { color: theme.axisLine } },
        axisLabel: { color: theme.axisLabel, fontSize: 10 },
    }))

    const mapRow = (row, colorOverride) => {
        const isActive = activeIds.has(row.featureId)
        const isHovered = hoveredIds.has(row.featureId)
        const vals = dims.map((dim) => {
            const raw = getProp(row.values, dim)
            if (raw == null || raw === '') return null
            const num = toFiniteNumber(raw)
            return num != null ? num : raw
        })
        if (colorField && colorDimIndex === -1) {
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
                          opacity: 0.65,
                      }
                    : colorField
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

    const seriesList = compGroups
        ? compGroups.map((g) => ({
              name: g.label,
              type: 'parallel',
              smooth: Boolean(config.smooth),
              lineStyle: { color: g.color, width: 1.5, opacity: 0.7 },
              data: g.rows.map((row) => mapRow(row, g.color)),
          }))
        : [
              {
                  name: config.title || 'Parallel',
                  type: 'parallel',
                  smooth: Boolean(config.smooth),
                  data: rows.map((row) => mapRow(row, null)),
              },
          ]

    let visualMap
    if (colorField && !compGroups) {
        const colorVals = rows.map((r) => toFiniteNumber(getProp(r.values, colorField)))
        if (colorVals.some((v) => v != null)) {
            const dimIdx = colorDimIndex >= 0 ? colorDimIndex : dims.length
            visualMap = buildContinuousVisualMap(colorVals, config, dimIdx)
        }
    }

    return {
        ...baseThemeOption(config),
        visualMap,
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 28 : 6,
                      textStyle: { color: theme.text, fontSize: 11 },
                  }
                : undefined,
        parallel: {
            left: 44,
            right: visualMap ? 64 : 44,
            top: config.title ? (seriesList.length > 1 ? 66 : 52) : seriesList.length > 1 ? 48 : 34,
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
