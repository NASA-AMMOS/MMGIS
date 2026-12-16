/**
 * The Info tool's Form view (plugins/core/tools/Info/infoFormLogic.js).
 *
 * The rule under test: NOTHING IS HIDDEN. Every property is either a form row
 * or under "Other properties", whatever the form, the branching or the field
 * types say. A value that falls out of both lists is the silent failure.
 */

import { test, expect } from '@playwright/test'
import {
    FORM_NAME_KEY,
    displayValue,
    findForm,
    formRows,
    missionTemplates,
} from '../../plugins/core/tools/Info/infoFormLogic.js'

const SURVEY = [
    { type: 'header', field: 'sec_site', label: 'Site' },
    { type: 'text', field: 'observer', label: 'Observer' },
    { type: 'dropdown', field: 'cover', label: 'Ground cover', items: ['Bare', 'Grass'] },
    { type: 'header', field: 'sec_grass', label: 'Grass' },
    {
        type: 'number',
        field: 'grass_height',
        label: 'Grass height (cm)',
        showIf: { field: 'cover', equals: 'Grass' },
    },
    { type: 'checkbox', field: 'grazed', label: 'Grazed' },
]

const TOOLS = [
    { name: 'Layers' },
    { name: 'Draw', variables: { templates: { Survey: SURVEY } } },
]

test.describe('finding the form', () => {
    test('reads the Draw tool’s templates from the config', () => {
        expect(Object.keys(missionTemplates(TOOLS))).toEqual(['Survey'])
    })

    test('no Draw tool, or the old list shape: no templates', () => {
        expect(missionTemplates([{ name: 'Layers' }])).toEqual({})
        expect(
            missionTemplates([{ name: 'Draw', variables: { templates: [{ field: 'a' }] } }])
        ).toEqual({})
        expect(missionTemplates(null)).toEqual({})
    })

    test('found by the name the feature carries', () => {
        const form = findForm({ [FORM_NAME_KEY]: 'Survey' }, missionTemplates(TOOLS))
        expect(form && form.name).toBe('Survey')
    })

    test('no name, or a name the mission does not have: no form (and no toggle)', () => {
        const t = missionTemplates(TOOLS)
        expect(findForm({ observer: 'Jane' }, t)).toBeNull()
        expect(findForm({ [FORM_NAME_KEY]: 'Gone' }, t)).toBeNull()
        expect(findForm({ [FORM_NAME_KEY]: null }, t)).toBeNull()
    })
})

test.describe('laying out the answers', () => {
    test('labels, order and sections as the form has them', () => {
        const { rows } = formRows(SURVEY, {
            observer: 'Jane',
            cover: 'Grass',
            grass_height: 12,
            grazed: true,
        })
        expect(rows.map((r) => (r.kind === 'section' ? `# ${r.label}` : `${r.label}=${r.value}`))).toEqual([
            '# Site',
            'Observer=Jane',
            'Ground cover=Grass',
            '# Grass',
            'Grass height (cm)=12',
            'Grazed=Yes',
        ])
    })

    test('a branch that does not apply is not a row; its section stays if anything in it shows', () => {
        const { rows } = formRows(SURVEY, { observer: 'Jane', cover: 'Bare', grazed: false })
        expect(rows.map((r) => r.label)).toEqual(['Site', 'Observer', 'Ground cover', 'Grass', 'Grazed'])
    })

    test('a section whose questions are all hidden leaves no empty heading', () => {
        const fields = [
            { type: 'header', field: 'h1', label: 'Only for grass' },
            { type: 'number', field: 'h', showIf: { field: 'cover', equals: 'Grass' } },
            { type: 'header', field: 'h2', label: 'Always' },
            { type: 'text', field: 'note' },
        ]
        const { rows } = formRows(fields, { cover: 'Bare', note: 'x' })
        expect(rows.map((r) => r.label)).toEqual(['Always', 'note'])
    })

    test('unanswered questions are rows, marked unanswered', () => {
        const { rows } = formRows(SURVEY, { cover: 'Bare' })
        const observer = rows.find((r) => r.key === 'observer')
        expect(observer.answered).toBe(false)
        expect(observer.value).toBe('')
    })
})

test.describe('nothing is hidden', () => {
    test('properties the form does not ask for go under Other properties, untouched', () => {
        const props = {
            observer: 'Jane',
            cover: 'Bare',
            collected_by: 'Jane Doe',
            field_folder: 'Site-A',
            [FORM_NAME_KEY]: 'Survey',
            nested: { a: 1 },
        }
        const { other } = formRows(SURVEY, props)
        expect(other).toEqual({
            collected_by: 'Jane Doe',
            field_folder: 'Site-A',
            [FORM_NAME_KEY]: 'Survey',
            nested: { a: 1 },
        })
    })

    test('an answer the branching now hides is still shown, under Other properties', () => {
        const { rows, other } = formRows(SURVEY, { cover: 'Bare', grass_height: 30 })
        expect(rows.some((r) => r.key === 'grass_height')).toBe(false)
        expect(other.grass_height).toBe(30)
    })

    test('every property is accounted for exactly once', () => {
        const props = { observer: 'J', cover: 'Grass', grass_height: 3, extra: 1, grazed: false }
        const { rows, other } = formRows(SURVEY, props)
        const inRows = rows.filter((r) => r.kind === 'field').map((r) => r.key)
        const all = inRows.concat(Object.keys(other)).sort()
        expect(all).toEqual(Object.keys(props).sort())
    })

    test('junk in the template is skipped, not fatal', () => {
        const { rows, other } = formRows([null, 7, { type: 'text' }, { type: 'text', field: 'a' }], { a: 1, b: 2 })
        expect(rows.map((r) => r.key)).toEqual(['a'])
        expect(other).toEqual({ b: 2 })
    })
})

test.describe('showing a value', () => {
    test('a type this build does not know shows its plain value', () => {
        expect(displayValue({ type: 'brand_new' }, 'raw')).toBe('raw')
        expect(displayValue({ type: 'brand_new' }, { a: 1 })).toBe('{"a":1}')
    })

    test('checkbox, photo, track, tally read as a person would say them', () => {
        expect(displayValue({ type: 'checkbox' }, false)).toBe('No')
        expect(displayValue({ type: 'photo' }, [{ id: 1 }, { id: 2 }])).toBe('2 photos')
        expect(displayValue({ type: 'track_ref' }, { name: 'Morning walk', distance_m: 1234.4 })).toBe(
            'Morning walk (1234 m)'
        )
        expect(displayValue({ type: 'tally' }, { Grass: 3, Forb: 1, _total: 4 })).toBe(
            'Grass 3, Forb 1, total 4'
        )
    })

    test('empty is empty', () => {
        expect(displayValue({ type: 'text' }, null)).toBe('')
        expect(displayValue({ type: 'text' }, '')).toBe('')
        expect(displayValue({ type: 'number' }, 0)).toBe('0')
    })
})
