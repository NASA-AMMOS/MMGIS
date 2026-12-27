import meta from './treemap.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    buildContinuousVisualMap,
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

function buildMultiLevelTreemapNodes(rows, fields, valField, colorField, activeIds) {
    const rootMap = new Map()
    const colorSamples = []

    const ensureBucket = (map, name) => {
        if (!map.has(name)) {
            map.set(name, {
                name,
                value: 0,
                colorSum: 0,
                colorCount: 0,
                featureIds: [],
                hasActive: false,
                children: new Map(),
            })
        }
        return map.get(name)
    }

    for (const row of rows) {
        const raw = valField ? toFiniteNumber(getProp(row.values, valField)) : 1
        const weight = raw != null && raw > 0 ? raw : 1
        const cVal = colorField ? toFiniteNumber(getProp(row.values, colorField)) : null
        if (cVal != null) colorSamples.push(cVal)
        const isAct = activeIds.has(row.featureId)

        let curMap = rootMap
        for (let i = 0; i < fields.length; i++) {
            const rawName = getProp(row.values, fields[i])
            const name =
                rawName != null && String(rawName).trim() !== ''
                    ? String(rawName).trim()
                    : 'Other'
            const bucket = ensureBucket(curMap, name)
            bucket.value += weight
            if (cVal != null) {
                bucket.colorSum += cVal
                bucket.colorCount += 1
            }
            bucket.featureIds.push(row.featureId)
            if (isAct) bucket.hasActive = true
            curMap = bucket.children
        }
    }

    const useColorMetric = Boolean(colorField) && colorSamples.length > 0
    const toNodes = (map) =>
        Array.from(map.values()).map((b) => {
            const sizeVal = Number(b.value.toFixed(4))
            const meanColor =
                useColorMetric && b.colorCount > 0
                    ? Number((b.colorSum / b.colorCount).toFixed(4))
                    : null
            const node = {
                name: b.name,
                value: useColorMetric ? [sizeVal, meanColor ?? 0] : sizeVal,
                featureIds: b.featureIds,
                itemStyle: b.hasActive
                    ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
                    : undefined,
            }
            if (b.children.size > 0) {
                node.children = toNodes(b.children)
            }
            return node
        })

    return {
        nodes: toNodes(rootMap),
        useColorMetric,
        colorSamples,
    }
}

export function buildTreemapOption(data, selection = {}, config = {}) {
    const activeIds = getActiveFeatureIdSet(selection, config)
    const isTreeSource = data?.kind === 'tree' && Boolean(data.root)
    let nodes = []
    let useColorMetric = false
    let visualMap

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
        const fields =
            hierarchy.length >= 2
                ? hierarchy
                : [
                      config.categoryField || hierarchy[0] || config.xField,
                      config.subCategoryField || hierarchy[1] || config.seriesField || null,
                  ].filter(Boolean)
        const valField = config.valueField || config.yField || null
        const colorField = config.colorField || null

        if (fields.length > 0) {
            const built = buildMultiLevelTreemapNodes(
                rows,
                fields,
                valField,
                colorField,
                activeIds
            )
            nodes = built.nodes
            useColorMetric = built.useColorMetric
            if (useColorMetric) {
                visualMap = buildContinuousVisualMap(built.colorSamples, config, 1)
            }
        }
    }

    const leafDepth = toFiniteNumber(config.leafDepth)
    const hasDrill = isTreeSource || (leafDepth != null && leafDepth >= 1)

    return {
        ...baseThemeOption(config),
        visualMap,
        series: [
            {
                name: config.title || 'Treemap',
                type: 'treemap',
                top: config.title ? 38 : 12,
                bottom: hasDrill ? 28 : 12,
                left: 12,
                right: visualMap ? 72 : 12,
                roam: false,
                leafDepth: leafDepth != null && leafDepth >= 1 ? Math.round(leafDepth) : undefined,
                visualDimension: useColorMetric ? 1 : undefined,
                colorMappingBy: useColorMetric ? 'value' : undefined,
                breadcrumb: { show: hasDrill },
                upperLabel: config.upperLabel
                    ? {
                          show: true,
                          height: 20,
                          color: '#ffffff',
                          fontSize: 10,
                          backgroundColor: 'rgba(15, 23, 42, 0.72)',
                      }
                    : undefined,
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
