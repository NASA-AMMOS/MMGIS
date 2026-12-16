/**
 * Template field logic, with no DOM and no dependencies.
 *
 * Split out of `DrawTool_Templater.js` so it can be unit tested: that module
 * pulls in jQuery, Map_, TimeControl, Dropy and a date picker at import time, so
 * nothing inside it can be reached from a test without a browser. Everything
 * here is a pure function over a template entry and a bag of values.
 */

/**
 * Does an entry's `showIf` predicate hold?
 *
 * The grammar is NOT new. It is `passesShowIf` from the Configure app's own form
 * renderer (`configure/src/core/Maker.js`), which already shows and hides fields
 * in the admin UI by exactly these tests. Capture forms and config forms now
 * branch the same way — a second conditional language in the same product would
 * be a worse outcome than no branching at all.
 *
 * One test is `{ field, equals | not | in | notIn | truthy }`. An array of them
 * must ALL pass. An unset field reads as null, so `in: [null, 'Other']` covers a
 * default.
 *
 * `read(field)` is supplied by the caller rather than read from anywhere here,
 * because where an answer lives depends entirely on the context: a rendered form
 * keeps a dropdown's answer as an index in `helperStates` with nothing queryable
 * in the markup, while `enforceTemplate` has only stored properties and no form
 * at all.
 */
export function passesShowIf(t, read) {
    if (t == null || t.showIf == null) return true
    const tests = Array.isArray(t.showIf) ? t.showIf : [t.showIf]
    return tests.every(function (test) {
        if (test == null || typeof test.field !== 'string') return true
        const value = read(test.field)
        const at = value === undefined || value === '' ? null : value
        if (test.in !== undefined) return (test.in || []).indexOf(at) !== -1
        if (test.notIn !== undefined) return (test.notIn || []).indexOf(at) === -1
        if (test.not !== undefined) return at !== test.not
        if (test.truthy !== undefined) return test.truthy ? !!at : !at
        if (test.equals !== undefined) return at === test.equals
        return true
    })
}

/**
 * The question as a person reads it.
 *
 * Stock MMGIS shows the field name, which is also the GeoJSON property key —
 * so the key had to be readable English or the question did. `label` lets the
 * key stay a terse stable identifier while the question stays a question.
 */
export function labelOf(t) {
    return t.label != null && t.label !== '' ? t.label : t.field
}

/**
 * Should this entry hold a value on a feature with these properties?
 *
 * The predicate as everything OUTSIDE the rendered form must ask it —
 * `enforceTemplate` filling in defaults, `getTemplateDefaults` computing them —
 * where there is no DOM and no `helperStates`, only stored properties.
 *
 * A `header` never applies: it asks nothing, so nothing should be stored under
 * its name. Without this it writes `undefined` to a property named after a
 * section heading.
 */
export function appliesTo(t, properties) {
    if (t == null) return false
    if (t.type === 'header') return false
    const props = properties || {}
    return passesShowIf(t, (field) => props[field])
}

/**
 * Resolve a dynamic default token.
 *
 * `date` already has `NOW` / `STARTTIME` / `ENDTIME`; this is the same idea for
 * the other types. `$USER` fills in whoever the deployment says is logged in.
 *
 * WHY IT IS WORTH HAVING: a field named "Observer", "Collected by" or "Reviewed
 * by" is on almost every prescribed form, the answer is the same for every
 * record that person creates, and typing it each time is both tedious and how
 * the same person ends up in the data under three spellings. A template can now
 * say who filled it in without asking.
 *
 * The user is PASSED IN rather than read from `mmgisglobal` here, so this stays
 * a pure function and so a caller with no user is an ordinary case rather than a
 * crash. An unknown user resolves to an empty string — an empty Observer is
 * obviously unanswered, where the literal text "$USER" would be stored, exported
 * and eventually analysed.
 */
export function resolveDynamicDefault(value, ctx) {
    if (typeof value !== 'string') return value
    if (value === '$USER') {
        const u = ctx && ctx.user
        return typeof u === 'string' ? u : ''
    }
    return value
}

/*
 * The designer's "Show only if" row, and the `showIf` it stands for.
 *
 * The row holds ONE test: a field, an operator, a value. That covers what
 * people build by hand; a `showIf` the row cannot show faithfully (several
 * tests, or a shape it does not know) is reported as not simple, and the
 * designer keeps it untouched rather than rewriting it into something else.
 *
 * Values are typed by the field they test. `passesShowIf` compares with ===,
 * and a rendered number field reads as a Number and a checkbox as a boolean,
 * so a test saved as the STRING "5" or "true" would never pass.
 * WHAT IT LOOKS LIKE WHEN THIS IS WRONG: the condition saves, looks right in
 * the designer, and the field is hidden for every answer, forever.
 */

/** The operators the row offers, in the order it offers them. */
export const SHOW_IF_OPS = [
    { op: 'equals', label: 'is', needsValue: true },
    { op: 'not', label: 'is not', needsValue: true },
    { op: 'in', label: 'is one of', needsValue: true, list: true },
    { op: 'notIn', label: 'is not one of', needsValue: true, list: true },
    { op: 'truthy', label: 'is checked / filled in', needsValue: false },
    { op: 'falsy', label: 'is unchecked / empty', needsValue: false },
]

const NUMERIC_TYPES = ['number', 'slider', 'range']

/**
 * A `showIf` as the row shows it.
 * @returns {{simple: true, field: string, op: string, value: string} | {simple: false}}
 */
export function showIfToEditor(showIf) {
    const empty = { simple: true, field: '', op: 'equals', value: '' }
    if (showIf == null) return empty
    const tests = Array.isArray(showIf) ? showIf : [showIf]
    if (tests.length === 0) return empty
    if (tests.length !== 1) return { simple: false }
    const t = tests[0]
    if (t == null || typeof t !== 'object' || typeof t.field !== 'string')
        return { simple: false }
    const known = ['field', 'equals', 'not', 'in', 'notIn', 'truthy']
    const keys = Object.keys(t)
    if (keys.some((k) => known.indexOf(k) === -1) || keys.length !== 2)
        return { simple: false }
    const show = (v) => (v == null ? '' : String(v))
    if (t.truthy !== undefined)
        return { simple: true, field: t.field, op: t.truthy ? 'truthy' : 'falsy', value: '' }
    if (t.in !== undefined || t.notIn !== undefined) {
        const list = t.in !== undefined ? t.in : t.notIn
        if (!Array.isArray(list)) return { simple: false }
        return {
            simple: true,
            field: t.field,
            op: t.in !== undefined ? 'in' : 'notIn',
            value: list.map(show).join(', '),
        }
    }
    const op = t.equals !== undefined ? 'equals' : 'not'
    return { simple: true, field: t.field, op, value: show(t[op]) }
}

/**
 * The row's contents as a `showIf`.
 *
 * `refType` is the type of the field being tested, which decides how the
 * typed value is read. An empty field means "always show" (`showIf: null`).
 *
 * @returns {{showIf: object|null, error: string|null}}
 */
export function editorToShowIf(row, refType) {
    const field = row && typeof row.field === 'string' ? row.field : ''
    if (field === '') return { showIf: null, error: null }
    const spec = SHOW_IF_OPS.find((o) => o.op === row.op)
    if (spec == null) return { showIf: null, error: `unknown condition '${row.op}'` }
    if (!spec.needsValue)
        return { showIf: { field, truthy: spec.op === 'truthy' }, error: null }

    const coerce = (raw) => {
        // A dropdown's options are compared exactly as saved, spaces and all:
        // the designer stores them untrimmed, and a trimmed test never matches.
        const str = String(raw == null ? '' : raw)
        const s = refType === 'dropdown' ? str : str.trim()
        if (NUMERIC_TYPES.indexOf(refType) !== -1) {
            if (s === '') return { error: 'needs a number' }
            const n = Number(s)
            return isNaN(n) ? { error: `'${s}' is not a number` } : { value: n }
        }
        if (refType === 'checkbox') {
            if (/^true$/i.test(s)) return { value: true }
            if (/^false$/i.test(s)) return { value: false }
            return { error: 'a checkbox is true or false' }
        }
        return { value: s }
    }

    if (spec.list) {
        // An array comes from the designer's checkbox list (a dropdown's own
        // options, which may contain commas); a string is typed, comma-separated.
        const parts = (
            Array.isArray(row.value)
                ? row.value.map((v) => String(v))
                : String(row.value == null ? '' : row.value)
                      .split(',')
                      .map((s) => s.trim())
        ).filter((s) => s !== '')
        if (parts.length === 0) return { showIf: null, error: 'needs at least one value' }
        const values = []
        for (const p of parts) {
            const c = coerce(p)
            if (c.error) return { showIf: null, error: c.error }
            values.push(c.value)
        }
        return { showIf: { field, [spec.op]: values }, error: null }
    }

    const c = coerce(row.value)
    if (c.error) return { showIf: null, error: c.error }
    return { showIf: { field, [spec.op]: c.value }, error: null }
}

/**
 * The promoted templates, as the Draw tool reads them: an object mapping each
 * template's name to its list of fields.
 *
 * Anything else is ignored, and an ARRAY gets a warning, because an array is
 * the shape the Configure page used to save. That page edited
 * `variables.templates` as a flat list of field rows, while everything that
 * reads it uses `Object.keys(templates)` for names and `templates[name]` for
 * fields. An array answered both: the template list read "0, 1, 2", each
 * "template" was a single field object rather than a list, and opening a
 * feature died in `renderTemplate` on `template.map is not a function`.
 *
 * The rows of such an array cannot be turned back into templates: the page
 * wrote the template's name and the field's key to the same `name` key, so
 * which fields belonged to which template was never stored.
 */
export function promotedTemplates(value) {
    if (value == null) return {}
    if (Array.isArray(value)) {
        console.warn(
            '[DrawTool] variables.templates is a list, not an object of named templates, so no promoted templates are offered. Re-enter them in Configure as { "Template name": [ ...fields ] }.'
        )
        return {}
    }
    if (typeof value !== 'object') return {}
    return value
}
