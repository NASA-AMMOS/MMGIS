import meta from './sankey.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    escapeHtml,
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    resolveFieldList,
    defaultResolveMatchIds,
    getGraphThemeColors,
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

    const theme = getGraphThemeColors()
    const parsedNodeCap = toFiniteNumber(config.maxNodesPerStage)
    const MAX_STAGE_NODES =
        parsedNodeCap != null && parsedNodeCap >= 2
            ? Math.min(80, Math.round(parsedNodeCap))
            : 18
    const isVertical = config.orient === 'vertical'
    const linkColorMode =
        config.linkColor === 'source' || config.linkColor === 'target'
            ? config.linkColor
            : 'gradient'
    let totalWeight = 0
    const stageCounts = stages.map(() => new Map())
    for (const row of rows) {
        const rawWeight = valueField ? toFiniteNumber(getProp(row.values, valueField)) : 1
        if (valueField && (rawWeight == null || rawWeight <= 0)) continue
        const weight = rawWeight != null && rawWeight > 0 ? rawWeight : 1
        totalWeight += weight
        for (let i = 0; i < stages.length; i++) {
            const field = stages[i]
            const raw = getProp(row.values, field)
            const val = raw != null && String(raw).trim() !== '' ? String(raw).trim() : `Unknown ${field}`
            stageCounts[i].set(val, (stageCounts[i].get(val) || 0) + weight)
        }
    }
    const allowedStageValues = stageCounts.map((counts) => {
        if (counts.size <= MAX_STAGE_NODES) return null
        const top = Array.from(counts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, MAX_STAGE_NODES - 1)
            .map(([k]) => k)
        return new Set(top)
    })

    for (const row of rows) {
        const rawWeight = valueField ? toFiniteNumber(getProp(row.values, valueField)) : 1
        if (valueField && (rawWeight == null || rawWeight <= 0)) continue
        const weight = rawWeight != null && rawWeight > 0 ? rawWeight : 1

        const rowStageKeys = []
        for (let i = 0; i < stages.length; i++) {
            const field = stages[i]
            const raw = getProp(row.values, field)
            const rawVal = raw != null && String(raw).trim() !== '' ? String(raw).trim() : `Unknown ${field}`
            const val =
                allowedStageValues[i] && !allowedStageValues[i].has(rawVal)
                    ? 'Other'
                    : rawVal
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
                color: theme.text,
                fontSize: 11,
                position: isVertical
                    ? isLastStage
                        ? 'top'
                        : 'bottom'
                    : isLastStage
                    ? 'left'
                    : 'right',
                overflow: 'truncate',
                width: 96,
            },
            itemStyle: n.hasActive
                ? { color: baseColor || HIGHLIGHT_COLOR, borderColor: theme.highlightBorder, borderWidth: 2 }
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

    const stripStagePrefix = (name) => String(name || '').replace(/^\d+:/, '')
    const denom = totalWeight > 0 ? totalWeight : 1
    const baseOpt = baseThemeOption(config)
    return {
        ...baseOpt,
        tooltip: {
            ...baseOpt.tooltip,
            trigger: 'item',
            formatter: (params) => {
                const val = Number(params?.value || 0)
                const pct = ((val / denom) * 100).toFixed(1)
                if (params?.dataType === 'edge') {
                    const src = stripStagePrefix(params.data?.source)
                    const tgt = stripStagePrefix(params.data?.target)
                    return `<strong>${escapeHtml(src)} → ${escapeHtml(tgt)}</strong><br/>${escapeHtml(valueField || 'Count')}: ${val} (${pct}%)`
                }
                const label = stripStagePrefix(params?.name)
                return `<strong>${escapeHtml(label)}</strong><br/>${escapeHtml(valueField || 'Count')}: ${val} (${pct}%)`
            },
        },
        series: [
            {
                name: config.title || 'Flow',
                type: 'sankey',
                orient: isVertical ? 'vertical' : 'horizontal',
                top: config.title ? 40 : 16,
                bottom: 16,
                left: 14,
                right: 16,
                emphasis: { focus: 'adjacency' },
                lineStyle: { color: linkColorMode, curveness: 0.5 },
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
