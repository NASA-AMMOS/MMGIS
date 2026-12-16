/**
 * The Info tool's Form view: a feature's properties laid out by the Draw
 * template it was filled in from.
 *
 * Draw shows a feature through its file's template, but once features leave a
 * Draw file (published into a geodataset, say) the Info tool listed them as a
 * bare property list: no labels, no sections, no order, and every bookkeeping
 * key mixed in with the answers. A feature that names its form in
 * `field_template`, and whose mission still has a Draw template of that name,
 * can be shown the way it was filled in.
 *
 * NOTHING IS HIDDEN. That is the rule everything here bends to:
 *   - a property the form does not ask for goes under "Other properties";
 *   - an answer to a question the branching now hides (the form changed, or
 *     the data was edited after) also goes there;
 *   - a field type this build cannot draw shows its plain value.
 * The Properties view is unchanged and always one tap away.
 *
 * WHAT IT LOOKS LIKE WHEN THIS BREAKS: nothing throws. A missing template name
 * shows no toggle at all; a wrong match would show the wrong labels. A value
 * that went missing from both lists is the failure to watch for, which is why
 * `formRows` accounts for every key it is given.
 *
 * Pure: no DOM, no globals, so it is unit-tested in tests/unit.
 */
import { appliesTo, labelOf } from '../Draw/templateLogic.js'
import { tallyGrid } from '../Draw/tallyLogic.js'
import { photoList } from '../Draw/formMediaLogic.js'

/** The property naming the form a feature was filled in from. */
export const FORM_NAME_KEY = 'field_template'

/**
 * The mission's Draw templates, `{ name: [fields] }`, from the config's tools
 * list. Empty when there is no Draw tool or no usable templates — an array is
 * the old broken Configure shape and names no templates (see
 * promotedTemplates).
 */
export function missionTemplates(tools) {
    if (!Array.isArray(tools)) return {}
    const draw = tools.find((t) => t && t.name === 'Draw')
    const value = draw && draw.variables ? draw.variables.templates : null
    if (value == null || typeof value !== 'object' || Array.isArray(value))
        return {}
    return value
}

/**
 * The form for these properties, or null.
 * `{ name, fields }` only when the named template exists and is a field list.
 */
export function findForm(properties, templates) {
    if (!properties || typeof properties !== 'object') return null
    const name = properties[FORM_NAME_KEY]
    if (typeof name !== 'string' || name === '') return null
    const fields = templates ? templates[name] : null
    if (!Array.isArray(fields) || fields.length === 0) return null
    return { name, fields }
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/**
 * An answer as text. Known types read as a person would say them; anything
 * else — including a type this build has never heard of — is its plain value.
 * Empty answers are '' so the caller can mark them unanswered.
 */
export function displayValue(t, value) {
    if (value === undefined || value === null || value === '') return ''
    const type = t ? t.type : null
    if (type === 'checkbox') {
        if (value === true || value === 'true') return 'Yes'
        if (value === false || value === 'false') return 'No'
    }
    if (type === 'photo') {
        const list = photoList(value)
        if (Array.isArray(value)) return plural(list.length, 'photo', 'photos')
    }
    if (type === 'track_ref' && typeof value === 'object') {
        const name = value.name != null ? String(value.name) : 'Track'
        const d = Number(value.distance_m)
        return Number.isFinite(d) ? `${name} (${Math.round(d)} m)` : name
    }
    if (type === 'tally' && typeof value === 'object' && !Array.isArray(value)) {
        const total = Number(value._total)
        if (tallyGrid(t)) return Number.isFinite(total) ? `Total ${total}` : ''
        const parts = Object.keys(value)
            .filter((k) => k !== '_total')
            .map((k) => `${k} ${value[k]}`)
        if (Number.isFinite(total)) parts.push(`total ${total}`)
        return parts.join(', ')
    }
    if (typeof value === 'object') {
        try {
            return JSON.stringify(value)
        } catch (e) {
            return String(value)
        }
    }
    return String(value)
}

/**
 * The Form view, as rows, plus what the form does not account for.
 *
 * rows:  { kind: 'section', label }
 *      | { kind: 'field', key, label, value, answered }
 * other: every property not shown as a field row, untouched.
 *
 * A section heading is kept only when at least one of its questions shows,
 * so a branch that hid a whole section leaves no empty heading behind.
 * `labelOf` is the Draw tool's own, so a question reads the same here as on
 * the form.
 */
export function formRows(fields, properties) {
    const props = properties || {}
    const rows = []
    const shown = new Set()
    let pendingSection = null

    ;(fields || []).forEach((t) => {
        if (!t || typeof t !== 'object') return
        if (t.type === 'header') {
            pendingSection = { kind: 'section', label: String(labelOf(t) || '') }
            return
        }
        if (typeof t.field !== 'string' || t.field === '') return
        if (!appliesTo(t, props)) return
        if (pendingSection) {
            rows.push(pendingSection)
            pendingSection = null
        }
        const value = displayValue(t, props[t.field])
        rows.push({
            kind: 'field',
            key: t.field,
            label: String(labelOf(t)),
            value,
            answered: value !== '',
        })
        shown.add(t.field)
    })

    const other = {}
    Object.keys(props).forEach((k) => {
        if (!shown.has(k)) other[k] = props[k]
    })
    return { rows, other }
}
