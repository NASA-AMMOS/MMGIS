// A missing override leaves the caller's existing name selection intact.
export function featureLabelKey(properties, key) {
    if (typeof key !== 'string' || !key || properties == null) return null
    if (!Object.prototype.hasOwnProperty.call(properties, key)) return null
    const value = properties[key]
    return typeof value === 'string' || typeof value === 'number' ? key : null
}
