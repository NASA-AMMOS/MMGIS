import meta from './sunburst.json'
import { buildHierarchyFromRows } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getGraphThemeColors,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'
import { resolveTreeMatchIds } from '../tree/tree.js'

function decorateSunburstNode(node, activeIds, hoveredIds) {
    if (!node || typeof node !== 'object') return node
    const hasActive =
        (node.id != null && activeIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => activeIds.has(String(fid))))
    const hasHover =
        (node.id != null && hoveredIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => hoveredIds.has(String(fid))))
    const baseColor = node.color || node.itemStyle?.color || undefined
    const out = {
        ...node,
        nodeId: node.id ?? node.name,
        itemStyle: hasActive
            ? { color: baseColor, borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
            : hasHover
            ? { color: baseColor, borderColor: '#f6c85f', borderWidth: 2 }
            : baseColor
            ? { color: baseColor }
            : node.itemStyle,
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
        out.children = node.children.map((c) => decorateSunburstNode(c, activeIds, hoveredIds))
    }
    return out
}

export function buildSunburstOption(data, selection = {}, config = {}) {
    const theme = getGraphThemeColors()
    const activeIds = getActiveFeatureIdSet(selection, config)
    const hoveredIds = getHoveredFeatureIdSet(selection, config)
    let root = data?.root || null
    if (!root && Array.isArray(data?.rows) && config.hierarchyFields) {
        root = buildHierarchyFromRows(data.rows, config)
    }

    const rawNodes = root
        ? Array.isArray(root.children)
            ? root.children
            : [root]
        : []
    const nodes = rawNodes.map((n) => decorateSunburstNode(n, activeIds, hoveredIds))

    return {
        ...baseThemeOption(config),
        series: [
            {
                name: config.title || 'Sunburst',
                type: 'sunburst',
                radius: ['14%', '88%'],
                center: ['50%', '52%'],
                sort: config.sort || 'desc',
                emphasis: {
                    focus: 'descendant',
                },
                label: {
                    color: '#ffffff',
                    fontSize: 10,
                    fontWeight: 500,
                    textBorderColor: 'rgba(15, 23, 42, 0.9)',
                    textBorderWidth: 2.5,
                    textShadowColor: 'rgba(0, 0, 0, 0.45)',
                    textShadowBlur: 2,
                    minAngle: 8,
                    overflow: 'truncate',
                },
                itemStyle: {
                    borderColor: theme.canvasBg,
                    borderWidth: 1,
                },
                data: nodes,
            },
        ],
    }
}

export function resolveSunburstMatchIds(params, data, config = {}) {
    if (data?.root) {
        return resolveTreeMatchIds(params, data, config)
    }
    return defaultResolveMatchIds(params, data, config)
}

const graphType = {
    ...meta,
    buildOption: buildSunburstOption,
    resolveMatchIds: resolveSunburstMatchIds,
}

export default graphType
