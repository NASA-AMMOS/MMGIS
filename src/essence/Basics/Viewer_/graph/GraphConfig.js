/**
 * Pure helpers for extracting and normalizing per-layer graph definitions
 * into Viewer items compatible with ViewerHost & GraphRenderer.
 */

export function isLayerCustomGraphsEnabled(layerData) {
    return Boolean(layerData?.variables?.customGraphsEnabled === true)
}

export function isLayerGraphable(layerData, layerName) {
    if (!layerData || typeof layerData !== 'object') return false
    if (isLayerCustomGraphsEnabled(layerData)) return true
    return layerGraphsToItems(layerData, layerName).length > 0
}

export function normalizeGraphSpec(
    spec,
    index,
    layerName,
    layerTime = null,
    layerData = null
) {
    if (!spec || typeof spec !== 'object') return null
    if (spec.enabled === false) return null
    const chartType = spec.chartType || spec.type || 'line'
    const name =
        (spec.title !== undefined ? spec.title : spec.name) ||
        `Graph ${index + 1}`
    const graphId =
        (spec.id !== undefined ? spec.id : spec.graphId) ||
        `${layerName || 'layer'}::${chartType}::${index}`

    // Infer geodataset name from layer metadata when not explicitly set
    let geodataset = spec.geodataset
    if (!geodataset && !spec.dataset && layerData && typeof layerData === 'object') {
        const layerUrl = typeof layerData.url === 'string' ? layerData.url : ''
        if (layerUrl.toLowerCase().startsWith('geodatasets:')) {
            geodataset = layerUrl.split(':').slice(1).join(':').split('?')[0]
        } else if (layerData.sourceType === 'geodatasets' && layerUrl) {
            geodataset = layerUrl.split('?')[0]
        }
    }

    const source =
        spec.source ||
        (spec.dataset
            ? 'dataset'
            : geodataset
            ? 'geodataset'
            : chartType === 'tree'
            ? 'tree'
            : 'geojson')
    const scope = spec.scope || 'layer'
    const idField = spec.idField || layerData?.variables?.useKeyAsId || undefined

    // Box plot accepts either valueField (Viewer) or legacy yField (Configure)
    const valueField =
        chartType === 'boxplot'
            ? spec.valueField || spec.yField
            : spec.valueField

    const isTimeEnabledLayer = Boolean(layerTime && layerTime.enabled === true)
    const timeField =
        spec.timeField ||
        (isTimeEnabledLayer ? layerTime.startProp || layerTime.endProp || undefined : undefined)
    const rawEndTimeField =
        spec.endTimeField ||
        (isTimeEnabledLayer ? layerTime.endProp || undefined : undefined)
    const endTimeField =
        rawEndTimeField && rawEndTimeField !== timeField
            ? rawEndTimeField
            : undefined

    let xField = spec.xField
    let temporalMode = spec.temporalMode
    if (isTimeEnabledLayer && chartType === 'line') {
        if (!xField && timeField) xField = timeField
        if (!temporalMode || temporalMode === 'none') temporalMode = 'over-time'
    }

    return {
        type: 'graph',
        graphId,
        name,
        layerName: layerName || null,
        config: {
            ...spec,
            chartType,
            source,
            geodataset,
            scope,
            idField,
            valueField,
            xField,
            timeField,
            endTimeField,
            temporalMode: temporalMode || 'none',
            layerTimeEnabled: isTimeEnabledLayer,
            title: spec.title || name,
        },
    }
}

/**
 * Extracts configured graphs from a layer's config object (`L_.layers.data[layerName]`).
 * Supports:
 * 1. `layerData.variables.graphs` (array of graph specs)
 * 2. `layerData.variables.interactions.viewerGraph` (single declarative graph config or `.graphs` JSON/array)
 */
export function layerGraphsToItems(layerData, layerName) {
    if (!layerData || typeof layerData !== 'object') return []
    const vars = layerData.variables || {}
    const layerTime = layerData.time || null
    const items = []

    if (Array.isArray(vars.graphs)) {
        vars.graphs.forEach((spec, i) => {
            const item = normalizeGraphSpec(spec, i, layerName, layerTime, layerData)
            if (item) items.push(item)
        })
    }

    const vg = vars.interactions?.viewerGraph
    if (vg && typeof vg === 'object') {
        if (Array.isArray(vg.graphs)) {
            vg.graphs.forEach((spec, i) => {
                const item = normalizeGraphSpec(
                    spec,
                    items.length + i,
                    layerName,
                    layerTime,
                    layerData
                )
                if (item) items.push(item)
            })
        } else if (typeof vg.graphs === 'string' && vg.graphs.trim()) {
            try {
                const parsed = JSON.parse(vg.graphs)
                if (Array.isArray(parsed)) {
                    parsed.forEach((spec, i) => {
                        const item = normalizeGraphSpec(
                            spec,
                            items.length + i,
                            layerName,
                            layerTime,
                            layerData
                        )
                        if (item) items.push(item)
                    })
                }
            } catch (e) {
                // Ignore malformed JSON in partial Configure edits
            }
        } else if (vg.chartType) {
            const item = normalizeGraphSpec(vg, items.length, layerName, layerTime, layerData)
            if (item) items.push(item)
        }
    }

    return items
}
