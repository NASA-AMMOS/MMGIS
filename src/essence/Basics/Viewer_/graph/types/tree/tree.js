import meta from './tree.json'
import { getProp, getFeatureId } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    PATH_HIGHLIGHT_COLOR,
    baseThemeOption,
} from '../../GraphHelpers.js'

/**
 * Returns the node key value for a tree node (defaults to `node[nodeKey] ?? node.id ?? node.name`).
 */
export function getTreeNodeId(node, nodeKey = 'id') {
    if (!node || typeof node !== 'object') return null
    if (nodeKey && node[nodeKey] != null) return String(node[nodeKey])
    if (node.id != null) return String(node.id)
    if (node.name != null) return String(node.name)
    return null
}

/**
 * Walks a hierarchy tree and returns the set of all node IDs on any root-to-target
 * ancestor path, plus the set of matched target node IDs.
 */
export function findAncestorPath(root, targetIds, nodeKey = 'id') {
    const targets = new Set(
        Array.isArray(targetIds)
            ? targetIds.filter((v) => v != null).map(String)
            : targetIds instanceof Set
            ? Array.from(targetIds).map(String)
            : targetIds != null
            ? [String(targetIds)]
            : []
    )
    const pathIds = new Set()
    const matchedTargets = new Set()

    if (!root || targets.size === 0) {
        return { pathIds, matchedTargets }
    }

    function dfs(node, ancestors) {
        if (!node || typeof node !== 'object') return
        const id = getTreeNodeId(node, nodeKey)
        const nextAncestors = id != null ? [...ancestors, id] : ancestors

        if (id != null && targets.has(id)) {
            matchedTargets.add(id)
            for (const aid of nextAncestors) {
                pathIds.add(aid)
            }
        }

        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                dfs(child, nextAncestors)
            }
        }
    }

    dfs(root, [])
    return { pathIds, matchedTargets }
}

/**
 * Collects a node's ID and all of its descendant node IDs (for clade -> Map highlighting).
 */
export function collectDescendantIds(root, targetNodeId, nodeKey = 'id') {
    const result = new Set()
    if (!root || targetNodeId == null) return result
    const targetStr = String(targetNodeId)

    function gather(node) {
        if (!node || typeof node !== 'object') return
        const id = getTreeNodeId(node, nodeKey)
        if (id != null) result.add(id)
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                gather(child)
            }
        }
    }

    function find(node) {
        if (!node || typeof node !== 'object') return false
        const id = getTreeNodeId(node, nodeKey)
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

/**
 * Decorates a cloned tree hierarchy with path highlight styles so root-to-leaf
 * paths for active map feature(s) stand out clearly against dimmed siblings.
 */
export function styleTreeForHighlight(root, targetIds, options = {}) {
    if (!root) return null
    const nodeKey = options.nodeKey || 'id'
    const pathColor = options.pathColor || PATH_HIGHLIGHT_COLOR
    const leafColor = options.leafColor || HIGHLIGHT_COLOR
    const { pathIds, matchedTargets } = findAncestorPath(root, targetIds, nodeKey)
    const hasActivePath = pathIds.size > 0

    function cloneAndStyle(node) {
        const id = getTreeNodeId(node, nodeKey)
        const onPath = id != null && pathIds.has(id)
        const isTarget = id != null && matchedTargets.has(id)
        const baseColor = node.color || node.itemStyle?.color || '#6b7280'
        const baseSize =
            typeof node.symbolSize === 'number'
                ? node.symbolSize
                : typeof node.count === 'number' && node.count > 1
                ? Math.min(14, Math.max(5, 4 + Math.round(Math.log2(node.count + 1) * 1.6)))
                : 5

        const styled = {
            ...node,
            name: node.name ?? id ?? '',
            nodeId: id,
            symbolSize: isTarget
                ? Math.max(12, baseSize + 3)
                : onPath
                ? Math.max(8, baseSize + 1)
                : baseSize,
            itemStyle: isTarget
                ? { color: leafColor, borderColor: '#fff', borderWidth: 2, opacity: 1 }
                : onPath
                ? { color: pathColor, borderColor: '#fff', borderWidth: 1.5, opacity: 1 }
                : { color: baseColor, opacity: hasActivePath ? 0.35 : 0.88 },
            lineStyle: onPath
                ? { color: pathColor, width: 3, opacity: 1 }
                : { color: '#4b5563', width: 1.2, opacity: hasActivePath ? 0.25 : 0.6 },
            label: isTarget
                ? { color: '#fff', fontWeight: 'bold', fontSize: 12 }
                : onPath
                ? { color: '#e5e7eb', fontWeight: 600, fontSize: 11 }
                : { color: '#9ca3af', opacity: hasActivePath ? 0.55 : 0.9, fontSize: 10 },
        }

        if (Array.isArray(node.children)) {
            styled.children = node.children.map(cloneAndStyle)
        }
        return styled
    }

    return cloneAndStyle(root)
}

/**
 * Built-in Tree builder (defaults to radial layout for phylogenetic trees).
 */
export function buildTreeOption(data, selection = {}, config = {}) {
    const root = data?.root || null
    const nodeKey = config.nodeKey || 'id'
    const nodeIdField = config.nodeIdField || config.idField || 'node_id'
    const layout = config.layout || 'radial'

    const targetIds = []
    const activeFeatures = []
    if (Array.isArray(selection.activeFeatures)) {
        activeFeatures.push(...selection.activeFeatures)
    }
    if (selection.activeFeature) {
        activeFeatures.push(selection.activeFeature)
    }
    if (selection.hoveredFeature) {
        activeFeatures.push(selection.hoveredFeature)
    }
    for (const f of activeFeatures) {
        const val = getProp(f?.properties, nodeIdField) ?? getFeatureId(f, nodeIdField)
        if (val != null) targetIds.push(String(val))
    }

    const styledRoot = root
        ? styleTreeForHighlight(root, targetIds, {
              nodeKey,
              pathColor: config.pathColor,
              leafColor: config.highlightColor,
          })
        : null

    return {
        ...baseThemeOption(config),
        series: [
            {
                type: 'tree',
                layout,
                data: styledRoot ? [styledRoot] : [],
                top: layout === 'radial' ? '12%' : '8%',
                bottom: layout === 'radial' ? '12%' : '8%',
                left: layout === 'radial' ? '12%' : '10%',
                right: layout === 'radial' ? '12%' : '18%',
                roam: true,
                initialTreeDepth:
                    typeof config.initialTreeDepth === 'number'
                        ? config.initialTreeDepth
                        : -1,
                expandAndCollapse: config.expandAndCollapse === true,
                emphasis: {
                    focus: config.highlightMode || 'descendant',
                },
                animationDuration: 250,
                animationDurationUpdate: 250,
            },
        ],
    }
}

export function resolveTreeMatchIds(params, data, config = {}) {
    const matchedIds = new Set()
    if (Array.isArray(params?.data?.featureIds)) {
        for (const id of params.data.featureIds) {
            if (id != null) matchedIds.add(String(id))
        }
    }
    const nodeId = params?.data?.nodeId ?? params?.data?.id ?? params?.name
    if (nodeId != null && data?.root) {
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

const graphType = {
    ...meta,
    buildOption: buildTreeOption,
    resolveMatchIds: resolveTreeMatchIds,
}

export default graphType
