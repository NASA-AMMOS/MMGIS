import { test, expect } from '@playwright/test'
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
