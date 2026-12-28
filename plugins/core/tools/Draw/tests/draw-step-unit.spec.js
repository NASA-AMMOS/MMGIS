import { test, expect } from '@playwright/test'
import { isStepMultiple } from '../DrawTool_step.js'

/**
 * The step check of Draw template number fields (#1129).
 */

test.describe('Draw template number step', { tag: '@unit' }, () => {
    test('accepts the decimal multiples that the exact division rejected', () => {
        // The values of #1129: 1.2 / 0.1 is 11.999999999999998 in IEEE-754
        for (const value of [0.3, 0.6, 0.7, 1.2, 1.4, 1.9, 2.3, 2.4, 2.8, 2.9, 3.3, 3.8, 4.1, 4.3, 4.6, 4.8]) {
            expect(isStepMultiple(value, 0.1), `${value} with step 0.1`).toBe(true)
        }
        for (let i = 1; i <= 500; i++) {
            const value = Number((i / 100).toFixed(2))
            expect(isStepMultiple(value, 0.01), `${value} with step 0.01`).toBe(true)
        }
        expect(isStepMultiple(0.1 + 0.2, 0.1)).toBe(true)
        expect(isStepMultiple(-1.2, 0.1)).toBe(true)
        expect(isStepMultiple(0, 0.1)).toBe(true)
        expect(isStepMultiple(7.5, 2.5)).toBe(true)
        expect(isStepMultiple(15, '5')).toBe(true)
    })

    test('rejects values that are not a multiple of the step', () => {
        expect(isStepMultiple(1.25, 0.1)).toBe(false)
        expect(isStepMultiple(0.05, 0.1)).toBe(false)
        expect(isStepMultiple(2.5, 1)).toBe(false)
        expect(isStepMultiple(7, 5)).toBe(false)
        expect(isStepMultiple(0.333, 0.01)).toBe(false)
        expect(isStepMultiple(1.0000000001, 1)).toBe(false)
        // A quotient that overflows cannot be checked
        expect(isStepMultiple(1e308, 1e-10)).toBe(false)
    })

    test('a step that is not a positive number constrains nothing', () => {
        for (const step of [0, '0', '', -1, NaN, 'abc', Infinity]) {
            expect(isStepMultiple(1.23, step), `step ${String(step)}`).toBe(true)
        }
    })
})
