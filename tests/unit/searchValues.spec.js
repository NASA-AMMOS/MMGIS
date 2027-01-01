import { test, expect } from '@playwright/test'
import { fieldsForTargets } from '../../plugins/core/components/Search/fieldsForTargets'
import { removeUnderscores } from '../../plugins/core/components/Search/removeUnderscores'

test.describe('rmunder search values', () => {
    test('preserves numeric and boolean property values as text', () => {
        expect(removeUnderscores(42)).toBe('42')
        expect(removeUnderscores(0)).toBe('0')
        expect(removeUnderscores(true)).toBe('true')
        expect(removeUnderscores(false)).toBe('false')
    })

    test('keeps missing values empty and replaces every underscore', () => {
        expect(removeUnderscores(null)).toBe('')
        expect(removeUnderscores(undefined)).toBe('')
        expect(removeUnderscores('')).toBe('')
        expect(removeUnderscores('Rock_A_B')).toBe('Rock A B')
    })
})

test('grouped filters and zoom retain each layer’s fields across a reload', () => {
    const fields = { active: false }
    const cache = { sites: new Map([['false', { fields: { name: 'false' } }]]) }
    const targets = ['flags', 'sites']
    const selected = fieldsForTargets(targets, cache, 'false', fields)
    expect(fieldsForTargets(targets, cache, 'false', null).get('sites')).toBeNull()
    expect(selected.get('flags')).toEqual(fields)
    expect(selected.get('sites')).toEqual({ name: 'false' })
    cache.sites.clear()
    expect(selected.get('sites')).toEqual({ name: 'false' })
})
