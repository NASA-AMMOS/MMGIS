/**
 * Pure ECharts graph type registry and built-in option builders:
 * - line (including time-series)
 * - scatter
 * - bar
 * - tree (radial / orthogonal with ancestor-path highlighting for phylogenetic &
 *   hierarchical visualizations)
 *
 * Pure ES module (no DOM/jQuery globals) so every builder and tree path helper
 * is directly unit-testable in Node.
 */

import { getProp, getFeatureId } from './GraphDataAdapters.js'

const DEFAULT_PALETTE = [
    '#08aeea',
    '#2af598',
    '#f6c85f',
    '#ff6b6b',
    '#a78bfa',
    '#fb923c',
    '#38bdf8',
    '#f472b6',
]

const HIGHLIGHT_COLOR = '#ff4d4f'
const PATH_HIGHLIGHT_COLOR = '#08aeea'

function isPlainObject(v) {
    return v != null && typeof v === 'object' && !Array.isArray(v)
}

export function deepMerge(target, source) {
    if (!isPlainObject(source)) return target
    const out = { ...target }
    for (const key of Object.keys(source)) {
        if (isPlainObject(source[key]) && isPlainObject(out[key])) {
            out[key] = deepMerge(out[key], source[key])
        } else {
            out[key] = source[key]
        }
    }
    return out
}

function baseThemeOption(config = {}) {
    return {
        backgroundColor: 'transparent',
        color: DEFAULT_PALETTE,
        animationDuration: 250,
        title: config.title
            ? {
                  text: config.title,
                  left: 12,
                  top: 8,
                  textStyle: {
                      color: '#e5e5e5',
                      fontSize: 13,
                      fontWeight: 500,
                  },
              }
            : undefined,
        tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(20, 20, 20, 0.94)',
            borderColor: '#444',
            textStyle: { color: '#eee', fontSize: 12 },
        },
        textStyle: { color: '#ccc', fontSize: 11 },
    }
}

function cartesianAxes(config = {}, xType = 'category') {
    const isHorizontal = Boolean(config.horizontal)
    const primaryAxis = {
        type: xType,
        name: config.xLabel || config.xField || '',
        nameLocation: 'middle',
        nameGap: 26,
        nameTextStyle: { color: '#aaa', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 11 },
        splitLine: { lineStyle: { color: '#2c2c2c' } },
    }
    const secondaryAxis = {
        type: config.yType || 'value',
        name: config.yLabel || (Array.isArray(config.yFields) ? config.yFields.join(', ') : config.yField || ''),
        nameLocation: 'middle',
        nameGap: 40,
        nameTextStyle: { color: '#aaa', fontSize: 11 },
        axisLine: { lineStyle: { color: '#555' } },
        axisLabel: { color: '#bbb', fontSize: 11 },
        splitLine: { lineStyle: { color: '#2c2c2c' } },
    }
    return isHorizontal
        ? { xAxis: secondaryAxis, yAxis: primaryAxis }
        : { xAxis: primaryAxis, yAxis: secondaryAxis }
}

function getActiveFeatureIdSet(selection = {}, config = {}) {
    const idField = config.idField || config.nodeIdField || null
    const ids = new Set()
    const list = []
    if (Array.isArray(selection.activeFeatures)) {
        list.push(...selection.activeFeatures)
    }
    if (selection.activeFeature) {
        list.push(selection.activeFeature)
    }
    for (const f of list) {
        const id = getFeatureId(f, idField)
        if (id != null) ids.add(id)
    }
    return ids
}

function resolveYFields(config = {}) {
    if (Array.isArray(config.yFields) && config.yFields.length > 0) {
        return config.yFields
    }
    if (typeof config.yField === 'string' && config.yField.length > 0) {
        return [config.yField]
    }
    return []
}

function inferXType(rows, config = {}) {
    if (config.xType) return config.xType
    if (config.temporalMode === 'over-time') return 'time'
    const xField = config.xField
    if (!xField || !rows.length) return 'category'
    const sample = getProp(rows[0].values, xField)
    if (typeof sample === 'number') return 'value'
    return 'category'
}

/**
 * Built-in Line / Time-Series builder.
 */
export function buildLineOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField || config.timeField
    const yFields = resolveYFields(config)
    const seriesField = config.seriesField || null
    const xType = inferXType(rows, config)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const seriesList = []

    if (seriesField && yFields.length > 0) {
        const yKey = yFields[0]
        const groups = new Map()
        for (const row of rows) {
            const g = String(getProp(row.values, seriesField) ?? 'Series')
            if (!groups.has(g)) groups.set(g, [])
            groups.get(g).push(row)
        }
        for (const [groupName, groupRows] of groups.entries()) {
            seriesList.push({
                name: groupName,
                type: 'line',
                smooth: Boolean(config.smooth),
                areaStyle: config.area ? { opacity: 0.18 } : undefined,
                showSymbol: groupRows.length <= 80,
                data: groupRows.map((row) => {
                    const x = getProp(row.values, xField)
                    const y = getProp(row.values, yKey)
                    const isActive = activeIds.has(row.featureId)
                    return {
                        value: [x, y],
                        featureId: row.featureId,
                        symbolSize: isActive ? 11 : 5,
                        itemStyle: isActive
                            ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 2 }
                            : undefined,
                    }
                }),
            })
        }
    } else {
        for (const yKey of yFields) {
            seriesList.push({
                name: yKey,
                type: 'line',
                smooth: Boolean(config.smooth),
                areaStyle: config.area ? { opacity: 0.18 } : undefined,
                showSymbol: rows.length <= 80,
                data: rows.map((row) => {
                    const x = getProp(row.values, xField)
                    const y = getProp(row.values, yKey)
                    const isActive = activeIds.has(row.featureId)
                    return {
                        value: [x, y],
                        featureId: row.featureId,
                        symbolSize: isActive ? 11 : 5,
                        itemStyle: isActive
                            ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 2 }
                            : undefined,
                    }
                }),
            })
        }
    }

    const axes = cartesianAxes(config, xType)
    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'axis',
        },
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 30 : 8,
                      textStyle: { color: '#ccc', fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 56,
            right: 20,
            top: config.title ? (seriesList.length > 1 ? 58 : 40) : seriesList.length > 1 ? 38 : 20,
            bottom: 48,
        },
        dataZoom: [
            { type: 'inside', xAxisIndex: 0 },
            {
                type: 'slider',
                xAxisIndex: 0,
                height: 16,
                bottom: 6,
                borderColor: '#444',
                textStyle: { color: '#aaa' },
            },
        ],
        ...axes,
        series: seriesList,
    }
}

/**
 * Built-in Scatter builder with active feature highlighting.
 */
export function buildScatterOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yField = config.yField || resolveYFields(config)[0]
    const sizeField = config.sizeField || null
    const seriesField = config.seriesField || config.colorField || null
    const labelField = config.labelField || config.idField || null
    const activeIds = getActiveFeatureIdSet(selection, config)

    const groups = new Map()
    for (const row of rows) {
        const g = seriesField
            ? String(getProp(row.values, seriesField) ?? 'Other')
            : config.title || 'Features'
        if (!groups.has(g)) groups.set(g, [])
        groups.get(g).push(row)
    }

    const seriesList = []
    for (const [groupName, groupRows] of groups.entries()) {
        seriesList.push({
            name: groupName,
            type: 'scatter',
            data: groupRows.map((row) => {
                const x = getProp(row.values, xField)
                const y = getProp(row.values, yField)
                const rawSize = sizeField ? Number(getProp(row.values, sizeField)) : null
                const baseSize = Number.isFinite(rawSize)
                    ? Math.max(6, Math.min(28, rawSize))
                    : 8
                const isActive = activeIds.has(row.featureId)
                return {
                    name: labelField ? String(getProp(row.values, labelField) ?? row.featureId) : row.featureId,
                    value: [x, y],
                    featureId: row.featureId,
                    symbolSize: isActive ? Math.max(14, baseSize + 6) : baseSize,
                    itemStyle: isActive
                        ? {
                              color: HIGHLIGHT_COLOR,
                              borderColor: '#fff',
                              borderWidth: 2,
                              opacity: 1,
                          }
                        : { opacity: activeIds.size > 0 ? 0.55 : 0.85 },
                }
            }),
        })
    }

    const axes = cartesianAxes(config, config.xType || 'value')
    return {
        ...baseThemeOption(config),
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 30 : 8,
                      textStyle: { color: '#ccc', fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 56,
            right: 20,
            top: config.title ? (seriesList.length > 1 ? 58 : 40) : seriesList.length > 1 ? 38 : 20,
            bottom: 44,
        },
        ...axes,
        series: seriesList,
    }
}

/**
 * Built-in Bar builder.
 */
export function buildBarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const xField = config.xField
    const yFields = resolveYFields(config)
    const activeIds = getActiveFeatureIdSet(selection, config)
    const categories = rows.map((row) => String(getProp(row.values, xField) ?? row.featureId))

    const seriesList = yFields.map((yKey) => ({
        name: yKey,
        type: 'bar',
        stack: config.stack ? 'total' : undefined,
        data: rows.map((row) => {
            const isActive = activeIds.has(row.featureId)
            return {
                value: getProp(row.values, yKey),
                featureId: row.featureId,
                itemStyle: isActive
                    ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                    : undefined,
            }
        }),
    }))

    const axes = cartesianAxes(config, 'category')
    if (config.horizontal) {
        axes.yAxis.data = categories
    } else {
        axes.xAxis.data = categories
    }

    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'axis',
            axisPointer: { type: 'shadow' },
        },
        legend:
            seriesList.length > 1
                ? {
                      top: config.title ? 30 : 8,
                      textStyle: { color: '#ccc', fontSize: 11 },
                  }
                : undefined,
        grid: {
            left: 56,
            right: 20,
            top: config.title ? (seriesList.length > 1 ? 58 : 40) : seriesList.length > 1 ? 38 : 20,
            bottom: 44,
        },
        ...axes,
        series: seriesList,
    }
}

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

        const styled = {
            ...node,
            name: node.name ?? id ?? '',
            nodeId: id,
            symbolSize: isTarget ? 12 : onPath ? 8 : 5,
            itemStyle: isTarget
                ? { color: leafColor, borderColor: '#fff', borderWidth: 2 }
                : onPath
                ? { color: pathColor, borderColor: '#fff', borderWidth: 1.5 }
                : { color: '#6b7280', opacity: hasActivePath ? 0.35 : 0.85 },
            lineStyle: onPath
                ? { color: pathColor, width: 3, opacity: 1 }
                : { color: '#4b5563', width: 1.2, opacity: hasActivePath ? 0.25 : 0.6 },
            label: isTarget
                ? { color: '#fff', fontWeight: 'bold', fontSize: 12 }
                : onPath
                ? { color: '#e5e7eb', fontWeight: 600, fontSize: 11 }
                : { color: '#9ca3af', opacity: hasActivePath ? 0.45 : 0.9, fontSize: 10 },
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
                    focus: config.highlightMode || 'ancestor',
                },
                animationDuration: 250,
                animationDurationUpdate: 250,
            },
        ],
    }
}

export function createGraphRegistry() {
    const types = new Map()

    function registerGraphType(typeDef) {
        if (!typeDef || typeof typeDef.id !== 'string' || !typeDef.id) {
            throw new Error('Graph type must have a non-empty string id')
        }
        if (typeof typeDef.buildOption !== 'function') {
            throw new Error(
                `Graph type "${typeDef.id}" must implement buildOption(data, selection, config)`
            )
        }
        types.set(typeDef.id, typeDef)
        return typeDef
    }

    function getGraphType(id) {
        return types.get(id) || null
    }

    function listGraphTypes() {
        return Array.from(types.values())
    }

    function buildOption(chartTypeId, data, selection = {}, config = {}) {
        const typeDef = types.get(chartTypeId)
        if (!typeDef) {
            throw new Error(`Unknown graph type: "${chartTypeId}"`)
        }
        const baseOption = typeDef.buildOption(data, selection, config)
        if (isPlainObject(config.echartsOverrides)) {
            return deepMerge(baseOption, config.echartsOverrides)
        }
        return baseOption
    }

    // Register built-in graph types through the same interface.
    registerGraphType({
        id: 'line',
        label: 'Line / Time Series',
        buildOption: buildLineOption,
    })
    registerGraphType({
        id: 'scatter',
        label: 'Scatter Plot',
        buildOption: buildScatterOption,
    })
    registerGraphType({
        id: 'bar',
        label: 'Bar Chart',
        buildOption: buildBarOption,
    })
    registerGraphType({
        id: 'tree',
        label: 'Radial / Phylogenetic Tree',
        buildOption: buildTreeOption,
    })

    return {
        registerGraphType,
        getGraphType,
        listGraphTypes,
        buildOption,
    }
}

const defaultGraphRegistry = createGraphRegistry()
export default defaultGraphRegistry
