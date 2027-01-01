// A missing override leaves the caller's existing name selection intact.
export function featureLabelKey(properties, key) {
    if (typeof key !== 'string' || !key || properties == null) return null
    if (!Object.prototype.hasOwnProperty.call(properties, key)) return null
    const value = properties[key]
    return typeof value === 'string' || typeof value === 'number' ? key : null
}

// Projected labels live outside the top-level name candidates so they never
// displace a style property or a built-in feature ID in legacy tooltips.
export function featureLabelValue(properties, key) {
    const labels = properties?._?.labelValues
    if (featureLabelKey(labels, key)) return labels[key]
    if (featureLabelKey(properties, key)) return properties[key]
    return null
}

export function infoId(properties, layer, currentLayerName, data) {
    const name = layer?.options?.layerName ?? currentLayerName
    return featureLabelValue(properties, data[name]?.variables?.useKeyAsID)
}

export function requestLabelKeys(body, variables) {
    if (!Array.isArray(body._source)) return
    // Feature links use the legacy spelling useKeyAsId. These lookups need
    // ordinary properties even before the click loads the full feature.
    const links = Array.isArray(variables?.datasetLinks) ? variables.datasetLinks : []
    for (const key of [variables?.useKeyAsId, ...links.map((link) => link?.prop)]) {
        if (typeof key === 'string' && key && key !== '_.idx' && !body._source.includes(key)) body._source.push(key)
    }
    for (const option of ['useKeyAsID', 'useKeyAsDisplay']) {
        const key = variables?.[option]
        if (typeof key === 'string' && key) body[option] = key
    }
}
