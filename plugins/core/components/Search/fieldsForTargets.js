// The same suggestion label can represent different fields in each layer.
export function fieldsForTargets(targets, cache, label, fields) {
    return new Map(targets.map((name) => [
        name,
        fields ? cache[name]?.get(label)?.fields ?? fields : fields,
    ]))
}
