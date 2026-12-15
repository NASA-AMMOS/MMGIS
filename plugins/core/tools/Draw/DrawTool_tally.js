/**
 * The `tally` template field: rendering and taps. The rules are in
 * `tallyLogic.js`; see there for the stored shape.
 *
 * A plain `number` field can hold a count. In the field it is the wrong tool:
 * counting forty seedlings is forty keyboard interactions on a phone held in
 * one hand, and losing your place once means starting again. Big targets and a
 * running total per category or cell is the whole feature. It works the same
 * with a mouse.
 *
 * Built in rather than contributed by a plugin so that a template holding one
 * can be designed, filled in and read in any MMGIS, not only in the field app
 * that first needed it.
 */
import {
    bump,
    gridStateFrom,
    listStateFrom,
    sumCounts,
    tallyCategories,
    tallyGrid,
    tallySeries,
    tallyValue,
} from './tallyLogic'

const esc = (s) =>
    String(s == null ? '' : s).replace(
        /[&<>"']/g,
        (c) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            })[c]
    )

const stop = (e) => {
    e.preventDefault()
    e.stopPropagation()
}

const tallyType = {
    markup: function (t, idx, label) {
        const grid = tallyGrid(t)
        if (grid) {
            /*
             * A frame laid on the ground, divided into cells, counted cell by
             * cell. Laid out as a real grid, not a list of A1..F3 rows, because
             * the person tapping is looking at the physical frame: what is on
             * screen has to match what is at their feet, or every tap needs a
             * translation step and miscounts follow.
             *
             * Several things can be counted over the same cells (seedlings,
             * then flowering heads). Each is a SERIES with its own counts,
             * chosen by the chips above the grid.
             */
            return [
                `<li id='drawToolTemplater_${idx}' class='drawToolTemplatertally drawToolTemplaterGridTally'>`,
                `<div class='drawToolTemplaterFieldHeader'>`,
                `<div title='${esc(t.field)}'>${esc(label)}:</div>`,
                `<div class='drawToolTemplaterGridMode' id='drawToolTemplaterGridMode_${idx}'>`,
                `<button data-mode='add' class='active' title='Each tap adds one'>+</button>`,
                `<button data-mode='sub' title='Each tap takes one away'>&minus;</button>`,
                `</div>`,
                `</div>`,
                `<div class='drawToolTemplaterSeries' id='drawToolTemplaterSeries_${idx}'></div>`,
                `<div class='drawToolTemplaterGrid' id='drawToolTemplaterGrid_${idx}' style='grid-template-columns: repeat(${grid.cols}, 1fr);'>`,
                grid.cells
                    .map(
                        (c, i) =>
                            `<button class='drawToolTemplaterGridCell' data-cell='${esc(c)}' data-cell-idx='${i}'>` +
                            `<span class='drawToolTemplaterGridCellName'>${esc(c)}</span>` +
                            `<span class='drawToolTemplaterGridCellCount' id='drawToolTemplaterGridCount_${idx}_${i}'>0</span>` +
                            `</button>`
                    )
                    .join(''),
                `</div>`,
                `<div class='drawToolTemplaterTallyTotal'>Total: <span id='drawToolTemplaterTallyTotal_${idx}'>0</span></div>`,
                `</li>`,
            ].join('\n')
        }
        return [
            `<li id='drawToolTemplater_${idx}' class='drawToolTemplatertally'>`,
            `<div title='${esc(t.field)}'>${esc(label)}:</div>`,
            `<div class='drawToolTemplaterTallyRows'>`,
            tallyCategories(t)
                .map((c, i) =>
                    [
                        `<div class='drawToolTemplaterTallyRow' data-cat-idx='${i}'>`,
                        `<div class='drawToolTemplaterTallyName'>${esc(c)}</div>`,
                        `<button class='drawToolTemplaterTallyBtn' data-delta='-1' data-cat-idx='${i}'>&minus;</button>`,
                        `<div class='drawToolTemplaterTallyCount' id='drawToolTemplaterTally_${idx}_${i}'>0</div>`,
                        `<button class='drawToolTemplaterTallyBtn' data-delta='1' data-cat-idx='${i}'>+</button>`,
                        `</div>`,
                    ].join('')
                )
                .join(''),
            `</div>`,
            `<div class='drawToolTemplaterTallyTotal'>Total: <span id='drawToolTemplaterTallyTotal_${idx}'>0</span></div>`,
            `</li>`,
        ].join('\n')
    },

    attach: function (t, idx, helperStates, properties) {
        const li = document.getElementById(`drawToolTemplater_${idx}`)
        const stored = (properties || {})[t.field]

        if (tallyGrid(t)) {
            const state = gridStateFrom(t, stored)
            helperStates[idx] = state
            if (!li) return
            const allowed = tallySeries(t)

            li.querySelectorAll(
                `#drawToolTemplaterGridMode_${idx} button`
            ).forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    stop(e)
                    state.mode = btn.getAttribute('data-mode') === 'sub' ? -1 : 1
                    li.querySelectorAll(
                        `#drawToolTemplaterGridMode_${idx} button`
                    ).forEach((b) => b.classList.toggle('active', b === btn))
                })
            })
            li.querySelectorAll('.drawToolTemplaterGridCell').forEach((cell) => {
                cell.addEventListener('click', (e) => {
                    stop(e)
                    const name = cell.getAttribute('data-cell')
                    const series =
                        state.counts[state.active] ||
                        (state.counts[state.active] = {})
                    // Never below zero: a mis-tap must not leave a total
                    // that still looks plausible.
                    const next = bump(series[name], state.mode)
                    if (next === 0) delete series[name]
                    else series[name] = next
                    tallyType._paintGrid(t, idx, helperStates)
                })
            })
            tallyType._paintSeries(t, idx, helperStates, allowed)
            tallyType._paintGrid(t, idx, helperStates)
            return
        }

        const cats = tallyCategories(t)
        helperStates[idx] = listStateFrom(t, stored)
        tallyType._paint(t, idx, helperStates)
        if (!li) return
        li.querySelectorAll('.drawToolTemplaterTallyBtn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                stop(e)
                const cat = cats[parseInt(btn.getAttribute('data-cat-idx'), 10)]
                if (cat == null) return
                const cur = helperStates[idx] || {}
                cur[cat] = bump(cur[cat], parseInt(btn.getAttribute('data-delta'), 10))
                helperStates[idx] = cur
                tallyType._paint(t, idx, helperStates)
            })
        })
    },

    read: function (t, idx, helperStates) {
        return tallyValue(t, helperStates[idx])
    },

    /**
     * The chips: one per thing being counted, each with its own running total
     * ("have I counted the seedlings yet" should not need a tap per series),
     * plus a way to start counting the next thing.
     */
    _paintSeries: function (t, idx, helperStates, allowed) {
        const host = document.getElementById(`drawToolTemplaterSeries_${idx}`)
        if (!host) return
        const state = helperStates[idx] || {}
        const named = Object.keys(state.counts || {})
        const remaining = (allowed || []).filter((n) => named.indexOf(n) === -1)
        const repaint = () => {
            tallyType._paintSeries(t, idx, helperStates, allowed)
            tallyType._paintGrid(t, idx, helperStates)
        }
        const start = (name) => {
            state.counts[name] = {}
            state.active = name
        }

        host.innerHTML =
            named
                .map(
                    (name) =>
                        `<button class='drawToolTemplaterSeriesChip${name === state.active ? ' active' : ''}' data-series='${esc(name)}'>` +
                        `${esc(name)}<span class='drawToolTemplaterSeriesCount'>${sumCounts(state.counts[name])}</span>` +
                        `</button>`
                )
                .join('') +
            (remaining.length
                ? `<button class='drawToolTemplaterSeriesAdd'><i class='mdi mdi-plus mdi-14px'></i> Count something else</button>`
                : '')

        host.querySelectorAll('.drawToolTemplaterSeriesChip').forEach((chip) => {
            chip.addEventListener('click', (e) => {
                stop(e)
                state.active = chip.getAttribute('data-series')
                repaint()
            })
        })

        const add = host.querySelector('.drawToolTemplaterSeriesAdd')
        if (!add) return
        add.addEventListener('click', (e) => {
            stop(e)
            // A picker only when there is a choice to make.
            if (remaining.length === 1) {
                start(remaining[0])
                repaint()
                return
            }
            host.innerHTML =
                `<div class='drawToolTemplaterSeriesPicker'>` +
                remaining.map((n) => `<button data-pick='${esc(n)}'>${esc(n)}</button>`).join('') +
                `<button data-pick='' class='drawToolTemplaterSeriesCancel'>Cancel</button>` +
                `</div>`
            host.querySelectorAll('[data-pick]').forEach((b) => {
                b.addEventListener('click', (ev) => {
                    stop(ev)
                    const pick = b.getAttribute('data-pick')
                    if (pick) start(pick)
                    repaint()
                })
            })
        })
    },

    _paintGrid: function (t, idx, helperStates) {
        const grid = tallyGrid(t)
        if (!grid) return
        const state = helperStates[idx] || {}
        const cells = (state.counts && state.counts[state.active]) || {}
        const gridEl = document.getElementById(`drawToolTemplaterGrid_${idx}`)
        grid.cells.forEach((c, i) => {
            const n = cells[c] || 0
            const el = document.getElementById(`drawToolTemplaterGridCount_${idx}_${i}`)
            if (el) el.textContent = String(n)
            const cell = gridEl
                ? gridEl.querySelector(`.drawToolTemplaterGridCell[data-cell-idx='${i}']`)
                : null
            // Counted cells are shaded, so a half-finished quadrat is legible
            // at a glance.
            if (cell) cell.classList.toggle('counted', n > 0)
        })

        // Every series together: "how many did this frame hold".
        const totalEl = document.getElementById(`drawToolTemplaterTallyTotal_${idx}`)
        if (totalEl) totalEl.textContent = String(tallyValue(t, state)._total)

        const host = document.getElementById(`drawToolTemplaterSeries_${idx}`)
        if (!host) return
        host.querySelectorAll('.drawToolTemplaterSeriesChip').forEach((chip) => {
            const name = chip.getAttribute('data-series')
            const span = chip.querySelector('.drawToolTemplaterSeriesCount')
            if (span) span.textContent = String(sumCounts((state.counts || {})[name]))
        })
    },

    _paint: function (t, idx, helperStates) {
        const state = helperStates[idx] || {}
        tallyCategories(t).forEach((c, i) => {
            const el = document.getElementById(`drawToolTemplaterTally_${idx}_${i}`)
            if (el) el.textContent = String(state[c] || 0)
        })
        const totalEl = document.getElementById(`drawToolTemplaterTallyTotal_${idx}`)
        if (totalEl) totalEl.textContent = String(sumCounts(state))
    },
}

export default tallyType
