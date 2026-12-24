import meta from './parallel.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
    resolveComparisonGroups,
} from '../../GraphHelpers.js'

export function buildParallelOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const dims = resolveFieldList(config.dimensions || config.yFields)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const parallelAxis = dims.map((dim, idx) => ({
        dim: idx,
        name: dim,
        nameTextStyle: { color: '#ccc', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 10 },
    }))

    const mapRow = (row, colorOverride) => {
        const isActive = activeIds.has(row.featureId)
        return {
            value: dims.map((dim) => {
                const raw = getProp(row.values, dim)
                const num = Number(raw)
                return Number.isFinite(num) ? num : raw ?? null
            }),
            featureId: row.featureId,
            lineStyle: isActive
                ? { color: HIGHLIGHT_COLOR, width: 3, opacity: 1 }
                : {
                      color: colorOverride || '#08aeea',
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

    return {
        ...baseThemeOption(config),
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 28 : 6,
                      textStyle: { color: '#ccc', fontSize: 11 },
                  }
                : undefined,
        parallel: {
            left: 44,
            right: 44,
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
