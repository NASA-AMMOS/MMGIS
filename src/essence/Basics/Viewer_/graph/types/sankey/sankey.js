import meta from './sankey.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

export function buildSankeyOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const activeIds = getActiveFeatureIdSet(selection, config)
    const valueField = config.valueField || null
    const colorMap = config.colorMap && typeof config.colorMap === 'object' ? config.colorMap : null

    let stages = resolveFieldList(config.stageFields || config.hierarchyFields)
    if (stages.length < 2) {
        const src = config.sourceField || config.xField
        const tgt = config.targetField || config.yField || config.seriesField
        stages = [src, tgt].filter(Boolean)
    }

    const nodeMap = new Map()
    const linkMap = new Map()

    const ensureNode = (key, label, depth, featureId) => {
        if (!nodeMap.has(key)) {
            nodeMap.set(key, {
                name: key,
                displayName: label,
                depth,
                featureIds: [],
                hasActive: false,
            })
        }
        const n = nodeMap.get(key)
        n.featureIds.push(featureId)
        if (activeIds.has(featureId)) n.hasActive = true
        return n
    }

    for (const row of rows) {
        const rawWeight = valueField ? toFiniteNumber(getProp(row.values, valueField)) : 1
        const weight = rawWeight != null && rawWeight > 0 ? rawWeight : 1

        const rowStageKeys = []
        for (let i = 0; i < stages.length; i++) {
            const field = stages[i]
            const raw = getProp(row.values, field)
            const val = raw != null && String(raw).trim() !== '' ? String(raw).trim() : `Unknown ${field}`
            const key = `${i}:${val}`
            ensureNode(key, val, i, row.featureId)
            rowStageKeys.push(key)
        }

        for (let i = 0; i < rowStageKeys.length - 1; i++) {
            const source = rowStageKeys[i]
            const target = rowStageKeys[i + 1]
            const linkKey = `${source}__${target}`
            if (!linkMap.has(linkKey)) {
                linkMap.set(linkKey, {
                    source,
                    target,
                    value: 0,
                    featureIds: [],
                    hasActive: false,
                })
            }
            const l = linkMap.get(linkKey)
            l.value += weight
            l.featureIds.push(row.featureId)
            if (activeIds.has(row.featureId)) l.hasActive = true
        }
    }

    const maxDepth = Math.max(0, stages.length - 1)
    const nodes = Array.from(nodeMap.values()).map((n) => {
        const baseColor = colorMap && colorMap[n.displayName] ? colorMap[n.displayName] : undefined
        const isLastStage = n.depth >= maxDepth && maxDepth > 0
        return {
            name: n.name,
            depth: n.depth,
            featureIds: n.featureIds,
            label: {
                formatter: () => n.displayName,
                color: '#ddd',
                fontSize: 11,
                position: isLastStage ? 'left' : 'right',
            },
            itemStyle: n.hasActive
                ? { color: baseColor || HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 2 }
                : baseColor
                ? { color: baseColor }
                : undefined,
        }
    })

    const links = Array.from(linkMap.values()).map((l) => ({
        source: l.source,
        target: l.target,
        value: Number(l.value.toFixed(4)),
        featureIds: l.featureIds,
        lineStyle: l.hasActive
            ? { color: HIGHLIGHT_COLOR, opacity: 0.7 }
            : { opacity: 0.35 },
    }))

    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'item',
        },
        series: [
            {
                name: config.title || 'Flow',
                type: 'sankey',
                top: config.title ? 40 : 16,
                bottom: 16,
                left: 14,
                right: 14,
                emphasis: { focus: 'adjacency' },
                lineStyle: { color: 'gradient', curveness: 0.5 },
                data: nodes,
                links,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildSankeyOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
