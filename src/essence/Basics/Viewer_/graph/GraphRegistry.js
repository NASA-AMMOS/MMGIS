/**
 * Pure ECharts graph type registry.
 *
 * Each built-in graph type lives in its own standalone folder under `./types/<id>/`
 * with `<id>.json` (declarative metadata + Configure field schema) and `<id>.js`
 * (`buildOption` + optional `resolveMatchIds` hook).
 */

import { isPlainObject, deepMerge, defaultResolveMatchIds } from './GraphHelpers.js'

import lineType, { buildLineOption } from './types/line/line.js'
import scatterType, { buildScatterOption } from './types/scatter/scatter.js'
import barType, { buildBarOption } from './types/bar/bar.js'
import treeType, {
    getTreeNodeId,
    findAncestorPath,
    collectDescendantIds,
    styleTreeForHighlight,
    buildTreeOption,
} from './types/tree/tree.js'
import histogramType, { buildHistogramOption } from './types/histogram/histogram.js'
import boxplotType, { buildBoxplotOption, computeBoxStats } from './types/boxplot/boxplot.js'
import heatmapType, { buildHeatmapOption } from './types/heatmap/heatmap.js'
import pieType, { buildPieOption } from './types/pie/pie.js'
import treemapType, { buildTreemapOption } from './types/treemap/treemap.js'
import polarType, { buildPolarOption } from './types/polar/polar.js'
import radarType, { buildRadarOption } from './types/radar/radar.js'
import parallelType, { buildParallelOption } from './types/parallel/parallel.js'
import imageOverlayType, {
    buildImageOverlayOption,
} from './types/image-overlay/image-overlay.js'
import sunburstType, { buildSunburstOption } from './types/sunburst/sunburst.js'
import sankeyType, { buildSankeyOption } from './types/sankey/sankey.js'

export {
    deepMerge,
    buildLineOption,
    buildScatterOption,
    buildBarOption,
    getTreeNodeId,
    findAncestorPath,
    collectDescendantIds,
    styleTreeForHighlight,
    buildTreeOption,
    buildHistogramOption,
    buildBoxplotOption,
    computeBoxStats,
    buildHeatmapOption,
    buildPieOption,
    buildTreemapOption,
    buildPolarOption,
    buildRadarOption,
    buildParallelOption,
    buildImageOverlayOption,
    buildSunburstOption,
    buildSankeyOption,
}

export const BUILTIN_GRAPH_TYPES = [
    lineType,
    scatterType,
    barType,
    treeType,
    histogramType,
    boxplotType,
    heatmapType,
    pieType,
    treemapType,
    polarType,
    radarType,
    parallelType,
    imageOverlayType,
    sunburstType,
    sankeyType,
]

export function createGraphRegistry({ includeBuiltins = true } = {}) {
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

    function resolveMatchIds(chartTypeId, params, data, config = {}) {
        const typeDef = types.get(chartTypeId)
        if (typeDef && typeof typeDef.resolveMatchIds === 'function') {
            return typeDef.resolveMatchIds(params, data, config)
        }
        return defaultResolveMatchIds(params, data, config)
    }

    if (includeBuiltins) {
        for (const typeDef of BUILTIN_GRAPH_TYPES) {
            registerGraphType(typeDef)
        }
    }

    return {
        registerGraphType,
        getGraphType,
        listGraphTypes,
        buildOption,
        resolveMatchIds,
    }
}

export const defaultGraphRegistry = createGraphRegistry()

export default defaultGraphRegistry
