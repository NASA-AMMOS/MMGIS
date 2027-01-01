import F_ from '../../../Formulae_/Formulae_'
import { NAV_DEFAULT_FIELD } from './featureBarStore'

const collator = new Intl.Collator('en')

// Numbers, then everything else as text, then missing values.
// Must order the same as compareValues in
// plugins/core/backend/Geodatasets/lib/step.js, which continues the order
// past the features loaded in the browser.
export function compareValues(a, b) {
    if (a == null || b == null) return (a == null) - (b == null)
    const aIsNumber = typeof a === 'number'
    const bIsNumber = typeof b === 'number'
    if (aIsNumber && bIsNumber) return a - b
    if (aIsNumber !== bIsNumber) return aIsNumber ? -1 : 1
    return collator.compare(String(a), String(b))
}

// Property names may themselves contain dots, otherwise dots reach into objects
export function getFieldValue(feature, field) {
    return F_.getIn(feature.properties, [field]) ?? F_.getIn(feature.properties, field)
}

/**
 * Finds the feature a step lands on.
 *
 * @param {object[]} features in feature order
 * @param {number} currentIdx index of the active feature
 * @param {'first'|'previous'|'next'|'last'} direction
 * @param {string} field property to order by, or NAV_DEFAULT_FIELD
 * @param {function} isAllowed whether a feature may be stepped to
 * @returns {number|null} index into features, null if there's nowhere to go
 */
export function findStep(features, currentIdx, direction, field, isAllowed) {
    let order = features
        .map((feature, idx) => ({ feature, idx }))
        .filter(({ feature, idx }) => idx === currentIdx || isAllowed(feature))

    if (field != null && field !== NAV_DEFAULT_FIELD) {
        order.forEach((o) => {
            o.value = getFieldValue(o.feature, field)
        })
        order.sort((a, b) => compareValues(a.value, b.value) || a.idx - b.idx)
    }

    if (direction === 'first' || direction === 'last') {
        order = order.filter(({ feature }) => isAllowed(feature))
        const end = order[direction === 'first' ? 0 : order.length - 1]
        return end == null || end.idx === currentIdx ? null : end.idx
    }

    const at = order.findIndex(({ idx }) => idx === currentIdx)
    if (at === -1) return null
    return order[at + (direction === 'previous' ? -1 : 1)]?.idx ?? null
}

// Keys pressed in these already mean something to the element
const ARROW_KEY_ELEMENTS = [
    'input:not([type="checkbox"]):not([type="button"])',
    'textarea',
    'select',
    '[contenteditable="true"]',
    ...[
        'combobox',
        'listbox',
        'menu',
        'menubar',
        'radiogroup',
        'slider',
        'spinbutton',
        'tab',
        'tablist',
        'textbox',
        'tree',
    ].map((role) => `[role="${role}"]`),
].join(',')

export function usesArrowKeys(target) {
    return target?.closest?.(ARROW_KEY_ELEMENTS) != null
}
