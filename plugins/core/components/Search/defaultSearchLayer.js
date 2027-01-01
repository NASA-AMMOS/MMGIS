export function getDefaultSearchLayer(candidates, layers) {
    const visible = candidates.find(({ value }) => layers.on[value] === true)
    if (visible) return visible

    // Selecting a local layer loads it for autocomplete. GeoDataset searches
    // run on the server and can keep the first layer hidden until submission.
    const first = candidates[0]
    return first && layers.data[first.value]?.url?.startsWith('geodatasets:')
        ? first
        : null
}
