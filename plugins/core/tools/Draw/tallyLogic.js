/**
 * The `tally` template field, with no DOM: counting things by tapping rather
 * than typing a number.
 *
 * Two shapes, chosen by the template entry:
 *
 *   categories   { type: 'tally', categories: ['Grass', 'Forb'] }
 *                one counter per category. Stored as
 *                { Grass: 3, Forb: 1, _total: 4 }
 *
 *   grid         { type: 'tally', gridRows: 3, gridCols: 6, series: ['Seedlings'] }
 *                a quadrat laid on the ground, counted cell by cell, possibly for
 *                several things over the same cells. Stored as
 *                { Seedlings: { A1: 2, C4: 1 }, _total: 3 }
 *                Cells are named row letter + column number (A1..C6). Only
 *                counted cells are stored.
 *
 * `_total` is there so a reader who only wants "how many" has one number, and
 * the breakdown survives for anyone who wants it.
 *
 * WHAT IT LOOKS LIKE WHEN THIS IS WRONG: nothing throws. A stored value that is
 * not read back shows an empty counter on reopen, and saving then overwrites
 * the real counts with zeros, so the record still looks complete.
 */

export const TALLY_MAX_ROWS = 26 // rows are lettered A..Z
export const TALLY_MAX_COLS = 20

/** Cell labels for an r x c grid: A1..A5, B1..B5, ... */
export function gridCells(rows, cols) {
    const out = []
    for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++)
            out.push(String.fromCharCode(65 + r) + (c + 1))
    return out
}

/** The grid this entry describes, or null for a categories tally. */
export function tallyGrid(t) {
    const rows = parseInt(t && t.gridRows, 10)
    const cols = parseInt(t && t.gridCols, 10)
    if (!rows || !cols || rows < 1 || cols < 1) return null
    const r = Math.min(rows, TALLY_MAX_ROWS)
    const c = Math.min(cols, TALLY_MAX_COLS)
    return { rows: r, cols: c, cells: gridCells(r, c) }
}

/** The categories counted, never empty: a tally with none counts 'Count'. */
export function tallyCategories(t) {
    return t && Array.isArray(t.categories) && t.categories.length
        ? t.categories.slice()
        : ['Count']
}

/** The things a grid can count, never empty. */
export function tallySeries(t) {
    return t && Array.isArray(t.series) && t.series.length
        ? t.series.slice()
        : ['Count']
}

const count = (v) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

/**
 * Working state for a categories tally from a stored value:
 * `{ Grass: 3, Forb: 0 }`, one key per category, junk read as 0.
 */
export function listStateFrom(t, stored) {
    const existing = stored && typeof stored === 'object' ? stored : {}
    const state = {}
    tallyCategories(t).forEach((c) => {
        state[c] = count(existing[c])
    })
    return state
}

/**
 * Working state for a grid tally from a stored value:
 * `{ counts: { Seedlings: { A1: 2 } }, active: 'Seedlings', mode: 1 }`.
 *
 * Series already answered come back first, so reopening a form shows what was
 * counted. There is always at least one series to count into, or a tap on the
 * grid has nowhere to go and silently does nothing.
 */
export function gridStateFrom(t, stored) {
    const grid = tallyGrid(t)
    const existing = stored && typeof stored === 'object' ? stored : {}
    const allowed = tallySeries(t)
    const counts = {}
    allowed.forEach((name) => {
        if (existing[name] && typeof existing[name] === 'object') {
            const cells = {}
            ;(grid ? grid.cells : []).forEach((c) => {
                const n = count(existing[name][c])
                if (n > 0) cells[c] = n
            })
            counts[name] = cells
        }
    })
    if (Object.keys(counts).length === 0) counts[allowed[0]] = {}
    return { counts, active: Object.keys(counts)[0], mode: 1 }
}

/** Sum one series' cells, or one categories state. */
export function sumCounts(cells) {
    let n = 0
    Object.keys(cells || {}).forEach((k) => {
        n += cells[k] || 0
    })
    return n
}

/** Add `delta` to a counter, never below zero. */
export function bump(current, delta) {
    return Math.max(0, (current || 0) + delta)
}

/** The value to store, from working state. */
export function tallyValue(t, state) {
    const s = state || {}
    if (tallyGrid(t)) {
        const out = {}
        let total = 0
        Object.keys(s.counts || {}).forEach((name) => {
            out[name] = Object.assign({}, s.counts[name])
            total += sumCounts(s.counts[name])
        })
        out._total = total
        return out
    }
    return Object.assign({}, s, { _total: sumCounts(s) })
}
