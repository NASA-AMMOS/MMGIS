/**
 * The Draw template `tally` field: counting by tapping.
 *
 * WHAT BREAKS IF THIS REGRESSES: nothing throws. A stored count that is not
 * read back opens as zero, and saving the form then writes those zeros over
 * the real counts. The record still looks complete afterwards.
 *
 * The stored shapes here are the ones already in use by field-collected data
 * (from before tally was built in), so they must not change.
 */
import { test, expect } from '@playwright/test'
import {
    bump,
    gridCells,
    gridStateFrom,
    listStateFrom,
    tallyCategories,
    tallyGrid,
    tallyValue,
    TALLY_MAX_ROWS,
} from '../../plugins/core/tools/Draw/tallyLogic.js'

const quadrat = { type: 'tally', field: 'q', gridRows: 3, gridCols: 6, series: ['Seedlings', 'Flowering heads'] }
const list = { type: 'tally', field: 'p', categories: ['Grass', 'Forb', 'Shrub'] }

test.describe('tally', () => {
    test('cells are named row letter + column number', () => {
        expect(gridCells(2, 3)).toEqual(['A1', 'A2', 'A3', 'B1', 'B2', 'B3'])
    })

    test('a grid needs both rows and columns, and is clamped', () => {
        expect(tallyGrid(list)).toBeNull()
        expect(tallyGrid({ gridRows: 3 })).toBeNull()
        expect(tallyGrid({ gridRows: '3', gridCols: '6' }).cells.length).toBe(18)
        expect(tallyGrid({ gridRows: 99, gridCols: 2 }).rows).toBe(TALLY_MAX_ROWS)
    })

    test('a categories tally with none counts "Count"', () => {
        expect(tallyCategories({ type: 'tally' })).toEqual(['Count'])
    })

    test('categories: a stored value round-trips, junk reads as zero', () => {
        const stored = { Grass: 3, Forb: '2', Shrub: -4, Tree: 9, _total: 5 }
        const state = listStateFrom(list, stored)
        // Only the template's categories; negatives and unknowns do not survive.
        expect(state).toEqual({ Grass: 3, Forb: 2, Shrub: 0 })
        expect(tallyValue(list, state)).toEqual({ Grass: 3, Forb: 2, Shrub: 0, _total: 5 })
    })

    test('grid: a stored value round-trips, counted series first', () => {
        const stored = { 'Flowering heads': { A1: 2, C6: 1, Z9: 4, B2: 0 }, _total: 3 }
        const state = gridStateFrom(quadrat, stored)
        expect(state.active).toBe('Flowering heads')
        // Cells outside the grid, and zero cells, are not kept.
        expect(state.counts).toEqual({ 'Flowering heads': { A1: 2, C6: 1 } })
        expect(tallyValue(quadrat, state)).toEqual({ 'Flowering heads': { A1: 2, C6: 1 }, _total: 3 })
    })

    test('grid: an empty value still has a series to count into', () => {
        const state = gridStateFrom(quadrat, undefined)
        expect(state.active).toBe('Seedlings')
        expect(tallyValue(quadrat, state)).toEqual({ Seedlings: {}, _total: 0 })
    })

    test('the total adds every series', () => {
        const state = { counts: { Seedlings: { A1: 2 }, 'Flowering heads': { B3: 5 } } }
        expect(tallyValue(quadrat, state)._total).toBe(7)
    })

    test('a counter never goes below zero', () => {
        expect(bump(0, -1)).toBe(0)
        expect(bump(undefined, 1)).toBe(1)
        expect(bump(4, -1)).toBe(3)
    })
})
