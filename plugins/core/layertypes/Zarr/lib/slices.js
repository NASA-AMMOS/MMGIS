/**
 * A store's slices.json: the [{ i, time }, ...] list that gives the indices of
 * its time dimension their dates. Cached per url, since `timeChange` asks on
 * every scrub and `availability` whenever the time bar redraws.
 */
const cache = new Map()

/** `configuredUrl` relative to the store's root, `slices.json` by default. */
export function resolveSlicesUrl(storeUrl, configuredUrl) {
    const root = new URL(storeUrl)
    root.pathname = `${root.pathname.replace(/\/+$/, '')}/`
    const url = new URL(configuredUrl || 'slices.json', root)
    // Keep the credentials of a signed store url.
    if (!configuredUrl) url.search = root.search
    return url.href
}

/** The store's slices, or null when it has none. Never rejects. */
export async function getSlices(storeUrl, configuredUrl) {
    let url
    try {
        url = resolveSlicesUrl(storeUrl, configuredUrl)
    } catch (err) {
        console.warn(`Zarr: invalid slices url for ${storeUrl}`, err)
        return null
    }
    if (cache.has(url)) return cache.get(url)

    const promise = fetch(url, { cache: 'no-store' })
        .then((res) => {
            if (res.ok) return res.json()
            // The store has no such file, which asking again won't change.
            // Any other failure may pass, so it isn't remembered.
            if (res.status !== 404 && res.status !== 403) cache.delete(url)
            throw new Error(`HTTP ${res.status}`)
        })
        .then((slices) => {
            if (!Array.isArray(slices)) throw new Error('not an array')
            return slices
        })
        .catch((err) => {
            if (err instanceof TypeError) cache.delete(url) // network failure
            console.warn(`Zarr: could not read time slices from ${url}`, err)
            return null
        })

    cache.set(url, promise)
    return promise
}

/**
 * Milliseconds since the epoch, or NaN. A time without an offset is UTC, as
 * MMGIS' own times are; `Date` alone would read it in the browser's timezone.
 */
export function parseTime(time) {
    if (typeof time !== 'string') return new Date(time ?? NaN).getTime()
    let iso = time.trim().replace(' ', 'T')
    if (iso.includes('T') && !/(z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z'
    return new Date(iso).getTime()
}

/** A slice's own time, under either name stores use for it. */
export function sliceTime(slice) {
    return parseTime(slice.time ?? slice.date)
}

/** The selector index of the slice nearest a time, or null. */
export function nearestIndex(slices, time) {
    const target = parseTime(time)
    if (Number.isNaN(target) || !slices?.length) return null
    let best = null
    let bestDistance = Infinity
    slices.forEach((slice, position) => {
        const distance = Math.abs(sliceTime(slice) - target)
        if (distance < bestDistance) {
            bestDistance = distance
            best = slice.i ?? slice.index ?? position
        }
    })
    return best
}
