/**
 * Pure ECharts graph type registry.
 *
 * Each built-in graph type lives in its own standalone folder under `./types/<id>/`
 * with `<id>.json` (declarative metadata) and `<id>.js`
 * (`buildOption` + optional `resolveMatchIds` hook).
 */

import { isPlainObject, deepMerge, defaultResolveMatchIds } from './GraphHelpers.js'

import lineType from './types/line/line.js'
import scatterType from './types/scatter/scatter.js'
import barType from './types/bar/bar.js'
import histogramType from './types/histogram/histogram.js'
import boxplotType from './types/boxplot/boxplot.js'
import heatmapType from './types/heatmap/heatmap.js'
import parallelType from './types/parallel/parallel.js'
import sunburstType from './types/sunburst/sunburst.js'
import sankeyType from './types/sankey/sankey.js'

const BUILTIN_GRAPH_TYPES = [
    lineType,
    scatterType,
    barType,
    histogramType,
    boxplotType,
    heatmapType,
    parallelType,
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
