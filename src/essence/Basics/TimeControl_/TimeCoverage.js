/**
 * TimeCoverage.js
 *
 * The Time UI's coverage lanes and date-picker marks, minus the DOM: turning
 * `time.availability` answers into data days, merging days into spans, and
 * caching the answers.
 */

export const DAY_MS = 86400000

/**
 * The 'YYYY-MM-DD' days and 'YYYY-MM' months of year `year` (UTC) that
 * `times` (a `time.availability` answer) has data in. Entries outside the
 * year are left out: a query for a year ends at the next January 1 00:00Z,
 * inclusively, so a reading then is in both years' answers and belongs to
 * the later one. Entries with a `total` of 0 have no data.
 */
export function availabilityKeys(times, year) {
    const keys = new Set()
    if (!Array.isArray(times)) return keys
    const prefix = `${year}-`
    times.forEach((entry) => {
        const at = new Date(entry?.t)
        if (isNaN(at.getTime())) return
        if (entry.total != null && !(parseInt(entry.total) > 0)) return
        const iso = at.toISOString()
        if (!iso.startsWith(prefix)) return
        keys.add(iso.slice(0, 10))
        keys.add(iso.slice(0, 7))
    })
    return keys
}

/** The UTC years `times` (a `time.availability` answer) has data in. */
export function availabilityYears(times) {
    const years = new Set()
    if (!Array.isArray(times)) return years
    times.forEach((entry) => {
        const at = new Date(entry?.t)
        if (isNaN(at.getTime())) return
        if (entry.total != null && !(parseInt(entry.total) > 0)) return
        years.add(at.getUTCFullYear())
    })
    return years
}

/**
 * The data days in `keySets` (Sets from availabilityKeys) as merged
 * [start, end) spans in ms, each day counted once, plus the number of days.
 */
export function mergeDays(keySets) {
    const unique = new Set()
    keySets.forEach((keys) => {
        keys.forEach((key) => {
            if (key.length === 10) unique.add(Date.parse(`${key}T00:00:00Z`))
        })
    })
    const days = [...unique].sort((a, b) => a - b)
    const spans = []
    days.forEach((day) => {
        const last = spans[spans.length - 1]
        if (last != null && last[1] === day) last[1] = day + DAY_MS
        else spans.push([day, day + DAY_MS])
    })
    return { spans, days: days.length }
}

/**
 * A cache of availability answers, keyed by string.
 *
 * `get(key, ask)` returns the answer once known, undefined while it is being
 * asked, or null if asking failed. `ask` returns the answer or a Promise of
 * it; a throw or rejection is a failure.
 * - A failure isn't kept: after `retryMs` the next `get` asks again (and
 *   still returns null meanwhile), so a passing outage or a 429 doesn't
 *   leave a layer looking empty until reload.
 * - An answer older than `ttlMs` is asked again on the next `get`, which
 *   keeps returning it until the new one lands, so new data shows on a map
 *   left open.
 * - `forget(prefix)` drops every answer whose key starts with `prefix`; an
 *   answer still being asked for such a key is discarded when it lands.
 * - At most `maxConcurrent` asks run at once; the rest wait their turn.
 * `onSettle(key)` runs after each answer or failure is stored.
 */
export function createAvailabilityCache({
    maxConcurrent = 4,
    ttlMs = 10 * 60 * 1000,
    retryMs = 30 * 1000,
    now = () => Date.now(),
    onSettle = () => {},
} = {}) {
    // key -> { value?, failed?, at?, pending? }
    const entries = new Map()
    const queue = []
    let running = 0

    const done = () => {
        running--
        pump()
    }
    const start = ({ key, entry, ask }) => {
        running++
        Promise.resolve()
            .then(ask)
            .then(
                (value) => settle(key, entry, { value }),
                () => settle(key, entry, { failed: true })
            )
            .finally(done)
    }
    const pump = () => {
        while (running < maxConcurrent && queue.length) {
            const item = queue.shift()
            // Forgotten while it waited: don't ask
            if (entries.get(item.key) === item.entry) start(item)
        }
    }

    const settle = (key, entry, result) => {
        if (entries.get(key) !== entry) return // forgotten meanwhile
        const prev = entry.prev
        const next = { at: now() }
        if (result.failed) {
            next.failed = true
            // A refresh that fails keeps the answer it was refreshing
            if (prev && !prev.failed) {
                next.value = prev.value
                next.failed = false
            }
        } else next.value = result.value
        entries.set(key, next)
        onSettle(key)
    }

    const request = (key, ask, prev) => {
        const entry = { pending: true, prev }
        entries.set(key, entry)
        queue.push({ key, entry, ask })
        pump()
    }

    return {
        get(key, ask) {
            const entry = entries.get(key)
            if (entry == null) {
                request(key, ask)
                return undefined
            }
            if (entry.pending) {
                const prev = entry.prev
                if (prev == null) return undefined
                return prev.failed ? null : prev.value
            }
            const age = now() - entry.at
            if (entry.failed) {
                if (age >= retryMs) request(key, ask, entry)
                return null
            }
            if (age >= ttlMs) request(key, ask, entry)
            return entry.value
        },
        forget(prefix) {
            ;[...entries.keys()].forEach((key) => {
                if (key.startsWith(prefix)) entries.delete(key)
            })
        },
    }
}
