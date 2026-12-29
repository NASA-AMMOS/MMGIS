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
 * `onSettle(key)` runs after each answer or failure is stored. `version`
 * changes whenever an answer is stored or forgotten, so work derived from
 * the answers can be kept until it does.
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
    let version = 0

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
        version++
        onSettle(key)
    }

    const request = (key, ask, prev) => {
        const entry = { pending: true, prev }
        entries.set(key, entry)
        queue.push({ key, entry, ask })
        pump()
    }

    return {
        get version() {
            return version
        },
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
            version++
        },
    }
}

/**
 * A configured time (`dataStartTime`, `dataEndTime`) in ms. One that names no
 * zone is UTC, as everywhere else in the Time UI, rather than the browser's
 * local time. NaN if it isn't a time.
 */
export function parseUtc(value) {
    if (value == null || value === '') return NaN
    if (value instanceof Date) return value.getTime()
    if (typeof value === 'number') return value
    const text = String(value).trim()
    const local =
        /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/.exec(
            text
        )
    if (local) return Date.parse(`${local[1]}T${local[2] || '00:00:00'}Z`)
    return Date.parse(text)
}

/**
 * Day spans (from mergeDays) cut to the days that [startMs, endMs] touches,
 * and how many days that leaves, so a lane's counts are about the window
 * shown rather than the whole years asked about.
 */
export function clipSpans(spans, startMs, endMs) {
    const a = Math.floor(startMs / DAY_MS) * DAY_MS
    let b = Math.ceil(endMs / DAY_MS) * DAY_MS
    if (b <= a) b = a + DAY_MS
    const out = []
    let days = 0
    spans.forEach(([s, e]) => {
        const from = Math.max(s, a)
        const to = Math.min(e, b)
        if (to <= from) return
        out.push([from, to])
        days += Math.round((to - from) / DAY_MS)
    })
    return { spans: out, days }
}

/** The union of lists of [start, end) spans, as sorted, merged spans. */
export function mergeSpans(spanLists) {
    const all = []
    spanLists.forEach((spans) => (spans || []).forEach((s) => all.push(s)))
    all.sort((x, y) => x[0] - y[0])
    const out = []
    all.forEach(([s, e]) => {
        const last = out[out.length - 1]
        if (last != null && s <= last[1]) last[1] = Math.max(last[1], e)
        else out.push([s, e])
    })
    return out
}

/**
 * A color slot (0 to size - 1) for each of `names`, the on layers in order.
 * `remembered` (name -> slot, updated in place) keeps a layer's color while
 * others are toggled and when it is turned off and on again, unless an on
 * layer took it meanwhile. A new layer takes the least used slot, so on
 * layers only share a color once there are more of them than slots.
 */
export function assignColorSlots(names, remembered, size) {
    const assigned = new Map()
    const use = new Array(size).fill(0)
    names.forEach((name) => {
        const slot = remembered.get(name)
        if (slot != null && slot < size && use[slot] === 0) {
            assigned.set(name, slot)
            use[slot]++
        }
    })
    names.forEach((name) => {
        if (assigned.has(name)) return
        let best = 0
        for (let i = 1; i < size; i++) if (use[i] < use[best]) best = i
        assigned.set(name, best)
        use[best]++
        remembered.set(name, best)
    })
    return assigned
}

/** `text` cut in the middle to at most `max` characters. */
export function middleTruncate(text, max) {
    const s = String(text)
    if (s.length <= max) return s
    if (max < 3) return s.slice(0, max)
    const head = Math.ceil((max - 1) / 2)
    const tail = Math.floor((max - 1) / 2)
    return `${s.slice(0, head)}\u2026${s.slice(s.length - tail)}`
}

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * A lane's tooltip. A row is `{ label, kind, spans, approxSpans, days,
 * failed?, members? }`: kind 'exact' (real data days), 'approx' (only an
 * advertised dataStartTime/dataEndTime), 'unknown' (neither), or 'more' (the
 * layers that didn't get a lane of their own, in `members`). `dayLevel` says
 * the window is short enough that whole data days are drawn as approximate.
 */
export function coverageTip(row, { dayLevel = false } = {}) {
    if (row.kind === 'more')
        return row.members.map((m) => coverageTip(m, { dayLevel })).join('\n')
    if (row.kind === 'approx') {
        const [a, b] = row.approxSpans[0]
        return `${row.label} · ${isoDay(a)} → ${isoDay(
            b
        )} UTC · advertised range, exact dates unknown${
            row.failed ? ' (its data days could not be fetched; retrying)' : ''
        }`
    }
    if (row.kind === 'unknown')
        return `${row.label} · no coverage information (no data range configured)`
    if (row.failed)
        return `${row.label} · coverage could not be fetched; retrying`
    if (!row.spans.length) return `${row.label} · no data in this window`
    const gaps = row.spans.length - 1
    return `${row.label} · ${isoDay(row.spans[0][0])} → ${isoDay(
        row.spans[gaps][1] - DAY_MS
    )} UTC · ${plural(row.days, 'day')}${
        gaps ? ` · ${plural(gaps, 'gap')}` : ''
    }${dayLevel ? ' · day resolution' : ''}`
}

/**
 * For each row (members of a 'more' row in its place), whether it has data
 * at `ms`: 'data', 'approx' (inside an advertised range only) or 'none'.
 */
export function rowsAt(rows, ms) {
    const inside = (spans) => (spans || []).some(([s, e]) => ms >= s && ms < e)
    const out = []
    rows.forEach((row) => {
        if (row.kind === 'more') return out.push(...rowsAt(row.members, ms))
        out.push({
            row,
            state: inside(row.spans)
                ? 'data'
                : inside(row.approxSpans)
                ? 'approx'
                : 'none',
        })
    })
    return out
}
