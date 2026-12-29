import meta from './sunburst.json'
import { buildHierarchyFromRows, getProp } from '../../GraphDataAdapters.js'
import {
    escapeHtml,
    getPaletteColor,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getGraphThemeColors,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    defaultResolveMatchIds,
    buildContinuousVisualMap,
    formatFieldLabel,
} from '../../GraphHelpers.js'

function getNodeId(node, nodeKey = 'id') {
    if (!node || typeof node !== 'object') return null
    if (nodeKey && node[nodeKey] != null) return String(node[nodeKey])
    if (node.id != null) return String(node.id)
    if (node.name != null) return String(node.name)
    return null
}

function collectDescendantIds(root, targetNodeId, nodeKey = 'id') {
    const result = new Set()
    if (!root || targetNodeId == null) return result
    const targetStr = String(targetNodeId)

    function gather(node) {
        if (!node || typeof node !== 'object') return
        const id = getNodeId(node, nodeKey)
        if (id != null) result.add(id)
        if (Array.isArray(node.children)) {
            for (const child of node.children) gather(child)
        }
    }

    function find(node) {
        if (!node || typeof node !== 'object') return false
        const id = getNodeId(node, nodeKey)
        if (id === targetStr) {
            gather(node)
            return true
        }
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                if (find(child)) return true
            }
        }
        return false
    }

    find(root)
    return result
}

function decorateSunburstNode(
    node,
    activeIds,
    hoveredIds,
    colorResolver,
    numericValueResolver
) {
    if (!node || typeof node !== 'object') return node
    const hasActive =
        (node.id != null && activeIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => activeIds.has(String(fid))))
    const hasHover =
        (node.id != null && hoveredIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => hoveredIds.has(String(fid))))

    const sizeVal = typeof node.value === 'number' ? node.value : 0
    const colorNum = numericValueResolver ? numericValueResolver(node) : null
    const resolvedColor = colorResolver ? colorResolver(node) : null
    const baseColor = resolvedColor || node.color || node.itemStyle?.color || undefined

    // When numeric colorField is active, encode [sizeVal, colorNum] so ECharts
    // sizes wedges by dimension 0 (Size By) and colors them via visualMap
    // dimension 1 (Color By) completely independently.
    const nodeValue =
        numericValueResolver != null
            ? [sizeVal, colorNum != null ? Number(colorNum.toFixed(4)) : null]
            : sizeVal

    const out = {
        ...node,
        value: nodeValue,
        nodeId: node.id ?? node.name,
        itemStyle: hasActive
            ? {
                  ...(baseColor ? { color: baseColor } : {}),
                  borderColor: HIGHLIGHT_COLOR,
                  borderWidth: 2.5,
              }
            : hasHover
            ? {
                  ...(baseColor ? { color: baseColor } : {}),
                  borderColor: '#f6c85f',
                  borderWidth: 2,
              }
            : baseColor
            ? { color: baseColor }
            : node.itemStyle,
    }
    if (Array.isArray(node.children) && node.children.length > 0) {
        out.children = node.children.map((c) =>
            decorateSunburstNode(
                c,
                activeIds,
                hoveredIds,
                colorResolver,
                numericValueResolver
            )
        )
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

    let colorResolver = null
    let numericValueResolver = null
    let visualMap
    const colorField = config.colorField || null
    if (colorField && Array.isArray(data?.rows) && data.rows.length > 0) {
        const numByFeature = new Map()
        const catByFeature = new Map()
        const numericVals = []
        const catPalette = new Map()
        for (const row of data.rows) {
            const raw = getProp(row.values, colorField)
            if (raw == null || raw === '') continue
            const fid = String(row.featureId)
            const num = toFiniteNumber(raw)
            if (num != null) {
                if (!numByFeature.has(fid)) numByFeature.set(fid, [])
                numByFeature.get(fid).push(num)
                numericVals.push(num)
            } else {
                const s = String(raw)
                if (!catByFeature.has(fid)) catByFeature.set(fid, [])
                catByFeature.get(fid).push(s)
                if (!catPalette.has(s)) {
                    const mapped = config.colorMap?.[s]
                    catPalette.set(s, mapped || getPaletteColor(catPalette.size))
                }
            }
        }
        if (numericVals.length > 0) {
            visualMap = buildContinuousVisualMap(numericVals, config, 1)
            numericValueResolver = (node) => {
                if (!Array.isArray(node.featureIds) || !node.featureIds.length) {
                    return null
                }
                const seen = new Set()
                let sum = 0
                let cnt = 0
                for (const rawFid of node.featureIds) {
                    const fid = String(rawFid)
                    if (seen.has(fid)) continue
                    seen.add(fid)
                    const vals = numByFeature.get(fid)
                    if (vals) {
                        for (const v of vals) {
                            sum += v
                            cnt++
                        }
                    }
                }
                return cnt > 0 ? sum / cnt : null
            }
        } else if (catPalette.size > 0) {
            colorResolver = (node) => {
                if (!Array.isArray(node.featureIds) || !node.featureIds.length) {
                    return null
                }
                const seen = new Set()
                const counts = new Map()
                for (const rawFid of node.featureIds) {
                    const fid = String(rawFid)
                    if (seen.has(fid)) continue
                    seen.add(fid)
                    const vals = catByFeature.get(fid)
                    if (vals) {
                        for (const c of vals) {
                            counts.set(c, (counts.get(c) || 0) + 1)
                        }
                    }
                }
                let best = null
                let bestCnt = 0
                for (const [k, cnt] of counts.entries()) {
                    if (cnt > bestCnt) {
                        bestCnt = cnt
                        best = k
                    }
                }
                return best ? catPalette.get(best) : null
            }
        }
    }

    const nodes = rawNodes.map((n) =>
        decorateSunburstNode(
            n,
            activeIds,
            hoveredIds,
            colorResolver,
            numericValueResolver
        )
    )
    const minAngle = toFiniteNumber(config.minLabelAngle)
    const sortVal = config.sort === 'none' ? null : config.sort || 'desc'
    const baseOpt = baseThemeOption(config)
    const sizeLabel = config.valueField
        ? formatFieldLabel(config.valueField, config.valueField, config)
        : 'Count'
    const colorLabel = colorField
        ? formatFieldLabel(colorField, config.colorLabel || colorField, config)
        : ''

    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'item',
            formatter: (params) => {
                const d = params?.data
                if (!d) return ''
                const lines = [`<strong>${escapeHtml(d.name)}</strong>`]
                if (Array.isArray(d.value)) {
                    if (d.value[0] != null) {
                        lines.push(`${escapeHtml(sizeLabel)}: ${escapeHtml(d.value[0])}`)
                    }
                    if (d.value[1] != null && colorLabel) {
                        lines.push(`${escapeHtml(colorLabel)} (mean): ${escapeHtml(d.value[1])}`)
                    }
                } else if (d.value != null) {
                    lines.push(`${escapeHtml(sizeLabel)}: ${escapeHtml(d.value)}`)
                }
                return lines.join('<br/>')
            },
        },
        visualMap,
        series: [
            {
                name: config.title || 'Sunburst',
                type: 'sunburst',
                radius: ['14%', visualMap ? '80%' : '88%'],
                center: [visualMap ? '45%' : '50%', '52%'],
                sort: sortVal,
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
                    minAngle: minAngle != null && minAngle >= 0 ? minAngle : 8,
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

function resolveSunburstMatchIds(params, data, config = {}) {
    if (data?.root) {
        const matchedIds = new Set()
        if (Array.isArray(params?.data?.featureIds)) {
            for (const id of params.data.featureIds) {
                if (id != null) matchedIds.add(String(id))
            }
        }
        const nodeId = params?.data?.nodeId ?? params?.data?.id ?? params?.name
        if (nodeId != null) {
            const ids = collectDescendantIds(
                data.root,
                nodeId,
                config.nodeKey || 'id'
            )
            for (const id of ids) matchedIds.add(id)
            matchedIds.add(String(nodeId))
        }
        return matchedIds
    }
    return defaultResolveMatchIds(params, data, config)
}

const graphType = {
    ...meta,
    buildOption: buildSunburstOption,
    resolveMatchIds: resolveSunburstMatchIds,
}

export default graphType
