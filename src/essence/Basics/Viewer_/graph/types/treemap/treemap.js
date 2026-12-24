import meta from './treemap.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

export function buildTreemapOption(data, selection = {}, config = {}) {
    const activeIds = getActiveFeatureIdSet(selection, config)
    let nodes = []

    if (data?.kind === 'tree' && data.root) {
        nodes = Array.isArray(data.root.children) ? data.root.children : [data.root]
    } else {
        const rows = data?.rows || []
        const catField = config.categoryField || config.xField
        const subField = config.subCategoryField || config.seriesField || null
        const valField = config.valueField || config.yField || null

        const groups = new Map()
        for (const row of rows) {
            const cat = String(getProp(row.values, catField) ?? 'Other')
            const raw = valField ? Number(getProp(row.values, valField)) : 1
            const weight = Number.isFinite(raw) && raw > 0 ? raw : 1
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
                bottom: 12,
                left: 12,
                right: 12,
                roam: false,
                breadcrumb: { show: false },
                label: { color: '#fff', fontSize: 11 },
                data: nodes,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildTreemapOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
