import meta from './radar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
    resolveComparisonGroups,
} from '../../GraphHelpers.js'

export function buildRadarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const dims = resolveFieldList(config.indicators || config.yFields || config.dimensions)
    const labelField = config.labelField || config.idField || null
    const activeIds = getActiveFeatureIdSet(selection, config)
    const compGroups = resolveComparisonGroups(data, selection)

    const allRows = compGroups ? compGroups.flatMap((g) => g.rows) : rows
    const maxByDim = new Map()
    for (const dim of dims) maxByDim.set(dim, 0)

    for (const row of allRows) {
        for (const dim of dims) {
            const v = Number(getProp(row.values, dim))
            if (Number.isFinite(v) && v > maxByDim.get(dim)) {
                maxByDim.set(dim, v)
            }
        }
    }

    const indicator = dims.map((dim) => {
        const mx = maxByDim.get(dim)
        return {
            name: dim,
            max: mx > 0 ? Number((mx * 1.1).toFixed(4)) : 1,
        }
    })

    let radarData
    if (compGroups) {
        radarData = compGroups.map((g) => {
            const means = dims.map((dim) => {
                let sum = 0
                let count = 0
                for (const row of g.rows) {
                    const v = Number(getProp(row.values, dim))
                    if (Number.isFinite(v)) {
                        sum += v
                        count++
                    }
                }
                return count > 0 ? Number((sum / count).toFixed(4)) : 0
            })
            return {
                name: g.label,
                featureIds: g.rows.map((r) => r.featureId),
                value: means,
                lineStyle: { color: g.color, width: 2 },
                areaStyle: { color: g.color, opacity: 0.16 },
                itemStyle: { color: g.color },
            }
        })
    } else {
        const maxSeriesItems = Number.isFinite(Number(config.maxItems))
            ? Math.max(1, Number(config.maxItems))
            : 12
        const activeRows = rows.filter((r) => activeIds.has(r.featureId))
        const otherRows = rows.filter((r) => !activeIds.has(r.featureId))
        const plotted = [...activeRows, ...otherRows].slice(0, maxSeriesItems)

        radarData = plotted.map((row) => {
            const isActive = activeIds.has(row.featureId)
            const name = labelField
                ? String(getProp(row.values, labelField) ?? row.featureId)
                : row.featureId
            return {
                name,
                featureId: row.featureId,
                value: dims.map((dim) => {
                    const v = Number(getProp(row.values, dim))
                    return Number.isFinite(v) ? v : 0
                }),
                lineStyle: isActive
                    ? { color: HIGHLIGHT_COLOR, width: 2.5 }
                    : { width: 1.2, opacity: activeIds.size > 0 ? 0.35 : 0.8 },
                areaStyle: isActive
                    ? { color: HIGHLIGHT_COLOR, opacity: 0.22 }
                    : { opacity: 0.06 },
                itemStyle: isActive ? { color: HIGHLIGHT_COLOR } : undefined,
            }
        })
    }

    return {
        ...baseThemeOption(config),
        legend:
            radarData.length > 1
                ? {
                      type: 'scroll',
                      bottom: 6,
                      textStyle: { color: '#ccc', fontSize: 10 },
                  }
                : undefined,
        radar: {
            indicator,
            radius: '62%',
            axisName: { color: '#ccc', fontSize: 11 },
            splitLine: { lineStyle: { color: '#333' } },
            splitArea: { areaStyle: { color: ['rgba(255,255,255,0.02)', 'rgba(255,255,255,0.04)'] } },
            axisLine: { lineStyle: { color: '#444' } },
        },
        series: [
            {
                name: config.title || 'Radar',
                type: 'radar',
                data: radarData,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildRadarOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
