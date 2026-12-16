/**
 * Draw-file folders a deployment promotes, and the folder New File uses.
 *
 * A folder is only a `~@Name` token in a file's description, so before
 * `preferredFolders` a folder could not exist until some file carried it, and
 * New File could not put a file in one at all.
 *
 * WHAT BREAKS IF THIS REGRESSES: nothing throws. A configured "Site A" written
 * unconverted becomes `~@Site A`, which the parser reads as folder `Site`, so
 * new files land in a folder nobody configured. Or New File ignores the open
 * folder and every new file lands in "unassigned" again.
 */

import { test, expect } from '@playwright/test'
import {
    NO_FOLDER,
    chosenFolder,
    defaultFolderIndex,
    descriptionForFolder,
    folderChoices,
    folderToken,
    preferredFolders,
} from '../../plugins/core/tools/Draw/folderLogic.js'
import { promotedTemplates } from '../../plugins/core/tools/Draw/templateLogic.js'

test.describe('folderToken', () => {
    test('turns spaces into dashes so the token is not cut short', () => {
        expect(folderToken('Site A')).toBe('Site-A')
        expect(folderToken('  North   ridge ')).toBe('North-ridge')
    })

    test('drops the markers that would start another token', () => {
        expect(folderToken('~@Plots#2^')).toBe('Plots2')
    })

    test('is empty for nothing usable', () => {
        expect(folderToken('   ')).toBe('')
        expect(folderToken(null)).toBe('')
    })
})

test.describe('preferredFolders', () => {
    test('reads what Configure textarray saves: split on commas, spaces kept', () => {
        expect(preferredFolders(['Site A', ' Site B', ''])).toEqual(['Site-A', 'Site-B'])
    })

    test('reads a comma-separated string, keeps order, drops repeats', () => {
        expect(preferredFolders('B, A, B')).toEqual(['B', 'A'])
    })

    test('is empty when unset', () => {
        expect(preferredFolders(undefined)).toEqual([])
        expect(preferredFolders({})).toEqual([])
    })
})

test.describe('folderChoices', () => {
    test('offers no folder, then promoted in order, then the rest alphabetically', () => {
        expect(folderChoices(['Site-B', 'Site-A'], ['zeta', 'Site-A', 'alpha', 'zeta'])).toEqual([
            NO_FOLDER,
            'Site-B',
            'Site-A',
            'alpha',
            'zeta',
        ])
    })

    test("never offers 'unassigned', which is a grouping, not a folder", () => {
        expect(folderChoices([], ['unassigned', 'x'])).toEqual([NO_FOLDER, 'x'])
    })
})

test.describe('defaultFolderIndex', () => {
    const choices = [NO_FOLDER, 'Site-A', 'Site B?']

    test('starts on the folder open in the list (stored URI-encoded)', () => {
        expect(defaultFolderIndex(choices, 'Site-A', 'folders')).toBe(1)
        expect(defaultFolderIndex(choices, encodeURIComponent('Site B?'), 'folders')).toBe(2)
    })

    test('ignores an open group when the list is grouped by something else', () => {
        expect(defaultFolderIndex(choices, 'Site-A', 'tags')).toBe(0)
    })

    test("starts on no folder when nothing is open or it is 'unassigned'", () => {
        expect(defaultFolderIndex(choices, null, 'folders')).toBe(0)
        expect(defaultFolderIndex(choices, 'unassigned', 'folders')).toBe(0)
    })
})

test.describe('chosenFolder', () => {
    test('a typed new folder wins over the dropdown', () => {
        expect(chosenFolder('Site-A', 'Day Two')).toBe('Day Two')
        expect(descriptionForFolder(chosenFolder('Site-A', 'Day Two'))).toBe('~@Day-Two')
    })

    test('blank typing falls back to the dropdown', () => {
        expect(chosenFolder('Site-A', '   ')).toBe('Site-A')
        expect(chosenFolder(NO_FOLDER, undefined)).toBe(NO_FOLDER)
    })
})

test.describe('descriptionForFolder', () => {
    test('writes the token the folder parser reads', () => {
        expect(descriptionForFolder('Site-A')).toBe('~@Site-A')
    })

    test('writes nothing for no folder', () => {
        expect(descriptionForFolder(NO_FOLDER)).toBe('')
        expect(descriptionForFolder(undefined)).toBe('')
    })
})

/*
 * The Configure page used to save `variables.templates` as a flat list of
 * field rows. Read as templates, the list showed "0, 1, 2" and opening a feature
 * died on `template.map is not a function`.
 */
test.describe('promotedTemplates', () => {
    test('passes an object of named templates through', () => {
        const t = { Plot: [{ field: 'a', type: 'text' }] }
        expect(promotedTemplates(t)).toBe(t)
    })

    test('offers nothing for the old list shape rather than numbered templates', () => {
        expect(promotedTemplates([{ name: 'Priority', field: 'p', type: 'text' }])).toEqual({})
    })

    test('offers nothing when unset or not an object', () => {
        expect(promotedTemplates(undefined)).toEqual({})
        expect(promotedTemplates('nope')).toEqual({})
    })
})
