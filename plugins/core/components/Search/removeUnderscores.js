// Use the same text for autocomplete labels and submitted feature searches.
export function removeUnderscores(value) {
    return value == null ? '' : String(value).replace(/_/g, ' ')
}
