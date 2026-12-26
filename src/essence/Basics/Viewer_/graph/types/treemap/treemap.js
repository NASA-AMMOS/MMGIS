import meta from './treemap.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'
import { resolveTreeMatchIds } from '../tree/tree.js'

function decorateTreeNodes(node, activeIds) {
    if (!node || typeof node !== 'object') return node
    const hasActive =
        (node.id != null && activeIds.has(String(node.id))) ||
        (Array.isArray(node.featureIds) && node.featureIds.some((fid) => activeIds.has(String(fid))))
    const baseColor = node.color || node.itemStyle?.color || undefined
    const out = {
        ...node,
        itemStyle: hasActive
            ? { color: baseColor, borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
            : baseColor
            ? { color: baseColor }
            : node.itemStyle,
    }
    if (Array.isArray(node.children)) {
        out.children = node.children.map((c) => decorateTreeNodes(c, activeIds))
    }
    return out
}

export function buildTreemapOption(data, selection = {}, config = {}) {
    const activeIds = getActiveFeatureIdSet(selection, config)
    const isTreeSource = data?.kind === 'tree' && Boolean(data.root)
    let nodes = []

    if (isTreeSource) {
        const rawNodes = Array.isArray(data.root.children)
            ? data.root.children
            : [data.root]
        nodes = rawNodes.map((n) => decorateTreeNodes(n, activeIds))
    } else {
        const rows = data?.rows || []
        const hierarchy = Array.isArray(config.hierarchyFields)
            ? config.hierarchyFields.filter(Boolean)
            : []
        const catField =
            config.categoryField || hierarchy[0] || config.xField
        const subField =
            config.subCategoryField ||
            hierarchy[1] ||
            config.seriesField ||
            null
        const valField = config.valueField || config.yField || null

        const groups = new Map()
        for (const row of rows) {
            const cat = String(getProp(row.values, catField) ?? 'Other')
            const raw = valField ? toFiniteNumber(getProp(row.values, valField)) : 1
            const weight = raw != null && raw > 0 ? raw : 1
            if (!groups.has(cat)) {
                groups.set(cat, {
                    name: cat,
                    value: 0,
                    featureIds: [],
                    hasActive: false,
                    children: new Map(),
                })
            }
            const g = groups.get(cat)
            g.value += weight
            g.featureIds.push(row.featureId)
            if (activeIds.has(row.featureId)) g.hasActive = true

            if (subField) {
                const sub = String(getProp(row.values, subField) ?? 'Other')
                if (!g.children.has(sub)) {
                    g.children.set(sub, {
                        name: sub,
                        value: 0,
                        featureIds: [],
                        hasActive: false,
                    })
                }
                const s = g.children.get(sub)
                s.value += weight
                s.featureIds.push(row.featureId)
                if (activeIds.has(row.featureId)) s.hasActive = true
            }
        }

        nodes = Array.from(groups.values()).map((g) => {
            const node = {
                name: g.name,
                value: Number(g.value.toFixed(4)),
                featureIds: g.featureIds,
                itemStyle: g.hasActive
                    ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                    : undefined,
            }
            if (g.children.size > 0) {
                node.children = Array.from(g.children.values()).map((s) => ({
                    name: s.name,
                    value: Number(s.value.toFixed(4)),
                    featureIds: s.featureIds,
                    itemStyle: s.hasActive
                        ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2 }
                        : undefined,
                }))
            }
            return node
        })
    }

    return {
        ...baseThemeOption(config),
        series: [
            {
                name: config.title || 'Treemap',
                type: 'treemap',
                top: config.title ? 38 : 12,
                bottom: isTreeSource ? 28 : 12,
                left: 12,
                right: 12,
                roam: false,
                breadcrumb: { show: isTreeSource },
                label: { color: '#fff', fontSize: 11 },
                data: nodes,
            },
        ],
    }
}

export function resolveTreemapMatchIds(params, data, config = {}) {
    if (data?.kind === 'tree' && data.root) {
        return resolveTreeMatchIds(params, data, config)
    }
    return defaultResolveMatchIds(params, data, config)
}

const graphType = {
    ...meta,
    buildOption: buildTreemapOption,
    resolveMatchIds: resolveTreemapMatchIds,
}

export default graphType
