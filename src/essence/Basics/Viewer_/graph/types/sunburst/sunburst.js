import meta from './sunburst.json'
import { buildHierarchyFromRows, getProp } from '../../GraphDataAdapters.js'
import {
    DEFAULT_PALETTE,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getGraphThemeColors,
    getActiveFeatureIdSet,
    getHoveredFeatureIdSet,
    defaultResolveMatchIds,
    buildContinuousVisualMap,
} from '../../GraphHelpers.js'
import { resolveTreeMatchIds } from '../tree/tree.js'

function interpolateRampColor(t, ramp) {
    const clamped = Math.max(0, Math.min(1, t))
    const scaled = clamped * (ramp.length - 1)
    const idx = Math.min(ramp.length - 2, Math.floor(scaled))
    const frac = scaled - idx
    const parseHex = (h) => [
        parseInt(h.slice(1, 3), 16),
        parseInt(h.slice(3, 5), 16),
        parseInt(h.slice(5, 7), 16),
    ]
    const a = parseHex(ramp[idx])
    const b = parseHex(ramp[idx + 1])
    const r = Math.round(a[0] + (b[0] - a[0]) * frac)
    const g = Math.round(a[1] + (b[1] - a[1]) * frac)
    const bl = Math.round(a[2] + (b[2] - a[2]) * frac)
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`
}

function decorateSunburstNode(node, activeIds, hoveredIds, colorResolver) {
    if (!node || typeof node !== 'object') return node
    const hasActive =
        (node.id != null && activeIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => activeIds.has(String(fid))))
    const hasHover =
        (node.id != null && hoveredIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => hoveredIds.has(String(fid))))
    const resolvedColor = colorResolver ? colorResolver(node) : null
    const baseColor = resolvedColor || node.color || node.itemStyle?.color || undefined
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
        out.children = node.children.map((c) =>
            decorateSunburstNode(c, activeIds, hoveredIds, colorResolver)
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
    let visualMap
    const colorField = config.colorField || null
    if (colorField && Array.isArray(data?.rows) && data.rows.length > 0) {
        const byFeature = new Map()
        const numericVals = []
        const catPalette = new Map()
        for (const row of data.rows) {
            const raw = getProp(row.values, colorField)
            if (raw == null || raw === '') continue
            const num = toFiniteNumber(raw)
            if (num != null) {
                byFeature.set(String(row.featureId), num)
                numericVals.push(num)
            } else {
                const s = String(raw)
                byFeature.set(String(row.featureId), s)
                if (!catPalette.has(s)) {
                    const mapped = config.colorMap?.[s]
                    catPalette.set(
                        s,
                        mapped || DEFAULT_PALETTE[catPalette.size % DEFAULT_PALETTE.length]
                    )
                }
            }
        }
        if (numericVals.length > 0) {
            visualMap = buildContinuousVisualMap(numericVals, config, 0)
            const ramp = visualMap.inRange.color
            const vMin = visualMap.min
            const vMax = visualMap.max
            const span = vMax - vMin || 1
            colorResolver = (node) => {
                if (!Array.isArray(node.featureIds) || !node.featureIds.length) return null
                let sum = 0
                let cnt = 0
                for (const fid of node.featureIds) {
                    const v = byFeature.get(String(fid))
                    if (typeof v === 'number') {
                        sum += v
                        cnt++
                    }
                }
                if (cnt === 0) return null
                return interpolateRampColor((sum / cnt - vMin) / span, ramp)
            }
        } else if (catPalette.size > 0) {
            colorResolver = (node) => {
                if (!Array.isArray(node.featureIds) || !node.featureIds.length) return null
                const counts = new Map()
                for (const fid of node.featureIds) {
                    const c = byFeature.get(String(fid))
                    if (typeof c === 'string') counts.set(c, (counts.get(c) || 0) + 1)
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
        decorateSunburstNode(n, activeIds, hoveredIds, colorResolver)
    )
    const minAngle = toFiniteNumber(config.minLabelAngle)
    const sortVal = config.sort === 'none' ? null : config.sort || 'desc'

    return {
        ...baseThemeOption(config),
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
