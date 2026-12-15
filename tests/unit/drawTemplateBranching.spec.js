/**
 * Conditional fields in Draw templates, and the label that fronts them.
 *
 * A template used to be a flat list where every question was always asked. That
 * is unusable past about a dozen fields: an in-situ vegetation plot asks canopy
 * closure and canopy height, and asking them of a bare gravel plot is how a form
 * teaches the person filling it to stop reading it.
 *
 * The predicate grammar is deliberately the one the Configure app already uses
 * for its own forms (`configure/src/core/Maker.js`), so there is one conditional
 * language in the product rather than two.
 *
 * WHAT BREAKS IF THIS REGRESSES: nothing throws. Either every question is shown
 * unconditionally again — merely noisy — or, far worse, `appliesTo` starts
 * returning true for a branch that was not taken and `enforceTemplate` writes a
 * default into it. A canopy height then appears on a plot with no canopy, and
 * afterwards it is indistinguishable from an answer somebody actually gave.
 *
 * These are pure functions, so none of this needs a map or a DOM.
 */

import { test, expect } from '@playwright/test'
import {
    appliesTo,
    editorToShowIf,
    labelOf,
    passesShowIf,
    resolveDynamicDefault,
    showIfToEditor,
} from '../../plugins/core/tools/Draw/templateLogic.js'

/** Read answers out of a plain object, the way a saved feature carries them. */
const from = (props) => (field) => props[field]

test.describe('passesShowIf', () => {
    test('an entry with no showIf is always shown', () => {
        expect(passesShowIf({ field: 'a' }, from({}))).toBe(true)
    })

    test('truthy follows the controlling answer', () => {
        const t = { field: 'canopy_height_m', showIf: { field: 'top_cover', truthy: true } }
        expect(passesShowIf(t, from({ top_cover: true }))).toBe(true)
        expect(passesShowIf(t, from({ top_cover: false }))).toBe(false)
        // Never answered at all is not the same as answered "no", but it must
        // behave the same way here: the branch was not taken.
        expect(passesShowIf(t, from({}))).toBe(false)
    })

    test('truthy:false is the inverse, not a disabled test', () => {
        const t = { field: 'why_not', showIf: { field: 'ok', truthy: false } }
        expect(passesShowIf(t, from({ ok: false }))).toBe(true)
        expect(passesShowIf(t, from({ ok: true }))).toBe(false)
    })

    test('in and notIn match a set of answers', () => {
        const t = { field: 'sward_height_cm', showIf: { field: 'lifeform', in: ['Grass', 'Forb'] } }
        expect(passesShowIf(t, from({ lifeform: 'Grass' }))).toBe(true)
        expect(passesShowIf(t, from({ lifeform: 'Tree' }))).toBe(false)

        const u = { field: 'lai', showIf: { field: 'method', notIn: ['None'] } }
        expect(passesShowIf(u, from({ method: 'Ceptometer' }))).toBe(true)
        expect(passesShowIf(u, from({ method: 'None' }))).toBe(false)
    })

    test('an unset field reads as null, so a default can be matched', () => {
        const t = { field: 'x', showIf: { field: 'style', in: [null, 'fillColor'] } }
        expect(passesShowIf(t, from({}))).toBe(true)
        // Empty string is treated as unset too — a text input the user cleared
        // is not an answer.
        expect(passesShowIf(t, from({ style: '' }))).toBe(true)
        expect(passesShowIf(t, from({ style: 'stroke' }))).toBe(false)
    })

    test('equals and not compare a single answer', () => {
        const t = { field: 'other', showIf: { field: 'kind', equals: 'Other' } }
        expect(passesShowIf(t, from({ kind: 'Other' }))).toBe(true)
        expect(passesShowIf(t, from({ kind: 'Fire' }))).toBe(false)

        const u = { field: 'z', showIf: { field: 'kind', not: 'Other' } }
        expect(passesShowIf(u, from({ kind: 'Fire' }))).toBe(true)
        expect(passesShowIf(u, from({ kind: 'Other' }))).toBe(false)
    })

    test('an array of tests means ALL of them', () => {
        // The real case this exists for: a sub-question of a sub-question. Its
        // parent dropdown keeps its last answer when the checkbox above is
        // cleared, so testing only the dropdown would bring this field back on
        // screen under a question that is switched off.
        const t = {
            field: 'disturbance_other',
            showIf: [
                { field: 'disturbance_observed', truthy: true },
                { field: 'disturbance_type', equals: 'Other' },
            ],
        }
        expect(passesShowIf(t, from({ disturbance_observed: true, disturbance_type: 'Other' }))).toBe(true)
        expect(passesShowIf(t, from({ disturbance_observed: false, disturbance_type: 'Other' }))).toBe(false)
        expect(passesShowIf(t, from({ disturbance_observed: true, disturbance_type: 'Fire' }))).toBe(false)
    })

    test('a malformed test is ignored rather than hiding the field', () => {
        // A template is authored elsewhere and may be older than this code.
        // Failing open keeps the question askable; failing closed would delete
        // it from the form with nothing to say so.
        expect(passesShowIf({ field: 'a', showIf: {} }, from({}))).toBe(true)
        expect(passesShowIf({ field: 'a', showIf: null }, from({}))).toBe(true)
        expect(passesShowIf({ field: 'a', showIf: [null] }, from({}))).toBe(true)
    })
})

test.describe('labelOf', () => {
    test('falls back to the field name, which is stock behaviour', () => {
        expect(labelOf({ field: 'plot_id' })).toBe('plot_id')
        expect(labelOf({ field: 'plot_id', label: '' })).toBe('plot_id')
    })

    test('lets the property key and the question differ', () => {
        // The whole point: `cover_green_veg_pct` is a bad thing to ask a person
        // and `Green vegetation cover (%)` is a bad thing to key a property on.
        expect(labelOf({ field: 'cover_green_veg_pct', label: 'Green vegetation cover (%)' })).toBe(
            'Green vegetation cover (%)'
        )
    })
})

test.describe('appliesTo', () => {
    test('a header never applies', () => {
        // It asks nothing. Without this it stores `undefined` under a property
        // named after a section heading.
        expect(appliesTo({ type: 'header', field: 'sec_cover' }, {})).toBe(false)
    })

    test('an ordinary field with no predicate always applies', () => {
        expect(appliesTo({ type: 'text', field: 'observer' }, {})).toBe(true)
    })

    test('a branch that was not taken does not apply', () => {
        const t = {
            type: 'number',
            field: 'canopy_height_m',
            showIf: { field: 'top_cover_present', truthy: true },
        }
        expect(appliesTo(t, { top_cover_present: true })).toBe(true)
        expect(appliesTo(t, { top_cover_present: false })).toBe(false)
        expect(appliesTo(t, {})).toBe(false)
    })

    test('tolerates missing properties entirely', () => {
        // enforceTemplate reaches this with features that have no properties
        // object at all.
        expect(appliesTo({ type: 'text', field: 'a' }, undefined)).toBe(true)
        expect(appliesTo(null, {})).toBe(false)
    })
})

test.describe('resolveDynamicDefault', () => {
    test('$USER becomes whoever is collecting', () => {
        // The point: a form can say who filled it in without asking. An Observer
        // field is on almost every prescribed form and its answer is the same
        // for every record that person creates.
        expect(resolveDynamicDefault('$USER', { user: 'Jane Doe' })).toBe('Jane Doe')
    })

    test('an unknown user becomes empty, never the token', () => {
        // An empty Observer is obviously unanswered. The literal "$USER" would
        // be stored, exported, published and eventually analysed.
        expect(resolveDynamicDefault('$USER', {})).toBe('')
        expect(resolveDynamicDefault('$USER', null)).toBe('')
        expect(resolveDynamicDefault('$USER', { user: 42 })).toBe('')
    })

    test('leaves every other default alone', () => {
        expect(resolveDynamicDefault('VP-#', { user: 'Jane' })).toBe('VP-#')
        expect(resolveDynamicDefault('NOW', { user: 'Jane' })).toBe('NOW')
        expect(resolveDynamicDefault('', { user: 'Jane' })).toBe('')
    })

    test('passes non-strings through untouched', () => {
        // checkbox defaults are booleans, slider defaults numbers, point
        // defaults arrays.
        expect(resolveDynamicDefault(false, { user: 'Jane' })).toBe(false)
        expect(resolveDynamicDefault(0, { user: 'Jane' })).toBe(0)
        expect(resolveDynamicDefault(null, { user: 'Jane' })).toBe(null)
        expect(resolveDynamicDefault(undefined, { user: 'Jane' })).toBe(undefined)
    })
})

/*
 * The designer's "Show only if" row. What it saves must be what passesShowIf
 * tests: a number field reads as a Number and a checkbox as a boolean, and ===
 * never matches the string "5" or "true". If the row saves the wrong type, the
 * field is hidden for every answer and nothing says why.
 */
test.describe('designer Show-only-if row', () => {
    const roundTrip = (row, refType, answer) => {
        const { showIf, error } = editorToShowIf(row, refType)
        expect(error).toBeNull()
        return passesShowIf({ showIf }, () => answer)
    }

    test('an empty field means always show', () => {
        expect(editorToShowIf({ field: '', op: 'equals', value: 'x' }, 'text')).toEqual({
            showIf: null,
            error: null,
        })
    })

    test('a number field saves a number, and the condition then passes', () => {
        expect(editorToShowIf({ field: 'n', op: 'equals', value: ' 5 ' }, 'number').showIf).toEqual({
            field: 'n',
            equals: 5,
        })
        expect(roundTrip({ field: 'n', op: 'equals', value: '5' }, 'number', 5)).toBe(true)
        expect(roundTrip({ field: 'n', op: 'in', value: '1, 2' }, 'slider', 2)).toBe(true)
        expect(editorToShowIf({ field: 'n', op: 'equals', value: 'five' }, 'number').error).toMatch(
            /not a number/
        )
    })

    test('a checkbox saves a boolean', () => {
        expect(roundTrip({ field: 'c', op: 'equals', value: 'true' }, 'checkbox', true)).toBe(true)
        expect(roundTrip({ field: 'c', op: 'equals', value: 'false' }, 'checkbox', true)).toBe(false)
        expect(roundTrip({ field: 'c', op: 'truthy', value: '' }, 'checkbox', true)).toBe(true)
        expect(roundTrip({ field: 'c', op: 'falsy', value: '' }, 'checkbox', true)).toBe(false)
    })

    test("a dropdown's options are kept exactly, commas and spaces included", () => {
        // From the checkbox list: an array, never split or trimmed.
        expect(
            editorToShowIf({ field: 'p', op: 'in', value: ['Shrub, dense', ' Forest'] }, 'dropdown')
                .showIf
        ).toEqual({ field: 'p', in: ['Shrub, dense', ' Forest'] })
        expect(roundTrip({ field: 'p', op: 'not', value: ' Forest' }, 'dropdown', ' Forest')).toBe(
            false
        )
    })

    test('a list condition needs at least one value', () => {
        expect(editorToShowIf({ field: 'p', op: 'in', value: ' , ' }, 'text').error).toMatch(
            /at least one/
        )
    })

    test('a condition opens in the row as it was saved', () => {
        expect(showIfToEditor(null)).toEqual({ simple: true, field: '', op: 'equals', value: '' })
        expect(showIfToEditor({ field: 'p', equals: 'Forest' })).toEqual({
            simple: true,
            field: 'p',
            op: 'equals',
            value: 'Forest',
        })
        expect(showIfToEditor([{ field: 'p', in: ['A', 'B'] }])).toEqual({
            simple: true,
            field: 'p',
            op: 'in',
            value: 'A, B',
        })
        expect(showIfToEditor({ field: 'c', truthy: false }).op).toBe('falsy')
    })

    test('a condition the row cannot show is reported, so the designer carries it untouched', () => {
        expect(showIfToEditor([{ field: 'a', truthy: true }, { field: 'b', equals: 1 }]).simple).toBe(
            false
        )
        expect(showIfToEditor({ field: 'a', equals: 1, not: 2 }).simple).toBe(false)
        expect(showIfToEditor({ field: 'a', between: [1, 2] }).simple).toBe(false)
    })

    test('every condition the row produces opens back into the same row', () => {
        const rows = [
            [{ field: 'p', op: 'equals', value: 'Forest' }, 'text'],
            [{ field: 'p', op: 'notIn', value: 'A, B' }, 'text'],
            [{ field: 'c', op: 'truthy', value: '' }, 'checkbox'],
            [{ field: 'n', op: 'not', value: '3' }, 'number'],
        ]
        for (const [row, refType] of rows) {
            const back = showIfToEditor(editorToShowIf(row, refType).showIf)
            expect(back).toEqual({ simple: true, ...row })
        }
    })
})
