import meta from './image-overlay.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    PATH_HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

/**
 * Renders a pre-rendered backbone/reference image (e.g. matplotlib phylogenetic
 * backbone, ternary/TAS diagram, or phase diagram) inside the ECharts grid
 * with coordinate-mapped interactive points and optional highlighted paths.
 */
export function buildImageOverlayOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField || 'x'
    const yField = config.yField || 'y'
    const nodeIdField = config.nodeIdField || config.idField || null
    const nodeCoords = config.nodeCoords || null
    const nodePaths = config.nodePaths || null
    const activeIds = getActiveFeatureIdSet(selection, config)

    const bounds = config.imageBounds || {}
    const xMin = toFiniteNumber(bounds.xMin) ?? 0
    const xMax = toFiniteNumber(bounds.xMax) ?? 1
    const yMin = toFiniteNumber(bounds.yMin) ?? 0
    const yMax = toFiniteNumber(bounds.yMax) ?? 1

    const points = []
    const activePathCoords = []

    for (const row of rows) {
        const key = nodeIdField
            ? String(getProp(row.values, nodeIdField) ?? row.featureId)
            : row.featureId
        let x = toFiniteNumber(getProp(row.values, xField))
        let y = toFiniteNumber(getProp(row.values, yField))
        if ((x == null || y == null) && nodeCoords && nodeCoords[key]) {
            const coord = nodeCoords[key]
            x = toFiniteNumber(Array.isArray(coord) ? coord[0] : coord.x)
            y = toFiniteNumber(Array.isArray(coord) ? coord[1] : coord.y)
        }
        if (x == null || y == null) continue

        const isActive = activeIds.has(row.featureId) || activeIds.has(key)
        points.push({
            name: key,
            value: [x, y],
            featureId: row.featureId,
            symbolSize: isActive ? 14 : 8,
            itemStyle: isActive
                ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 2, opacity: 1 }
                : { color: PATH_HIGHLIGHT_COLOR, opacity: activeIds.size > 0 ? 0.5 : 0.85 },
        })

        if (isActive && nodePaths && Array.isArray(nodePaths[key])) {
            activePathCoords.push(nodePaths[key])
        }
    }

    const graphic = config.imageUrl
        ? [
              {
                  type: 'image',
                  id: 'backbone-image',
                  left: 'center',
                  top: 'middle',
                  z: -10,
                  silent: true,
                  bounding: 'raw',
                  style: {
                      image: config.imageUrl,
                      width: config.imageWidth || 420,
                      height: config.imageHeight || 420,
                      opacity: config.imageOpacity ?? 0.92,
                  },
              },
          ]
        : []

    const series = [
        {
            name: config.title || 'Overlay',
            type: 'scatter',
            z: 5,
            data: points,
        },
    ]

    activePathCoords.forEach((coords, idx) => {
        series.push({
            name: `Path ${idx + 1}`,
            type: 'line',
            showSymbol: false,
            silent: true,
            z: 4,
            lineStyle: {
                color: PATH_HIGHLIGHT_COLOR,
                width: 3,
            },
            data: coords,
        })
    })

    const theme = getGraphThemeColors()
    return {
        ...baseThemeOption(config),
        graphic,
        grid: {
            left: 36,
            right: 24,
            top: config.title ? 40 : 20,
            bottom: 36,
        },
        xAxis: {
            type: 'value',
            min: xMin,
            max: xMax,
            show: config.showAxes === true,
            axisLine: { lineStyle: { color: theme.axisLine } },
            axisLabel: { color: theme.axisLabel, fontSize: 12 },
            splitLine: { show: false },
        },
        yAxis: {
            type: 'value',
            min: yMin,
            max: yMax,
            show: config.showAxes === true,
            axisLine: { lineStyle: { color: theme.axisLine } },
            axisLabel: { color: theme.axisLabel, fontSize: 12 },
            splitLine: { show: false },
        },
        series,
    }
}

const graphType = {
    ...meta,
    buildOption: buildImageOverlayOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
