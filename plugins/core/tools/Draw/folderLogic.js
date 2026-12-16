/**
 * Draw-file folders: the ones a deployment promotes, and the one a new file
 * goes into.
 *
 * A folder is not a record anywhere. It is a `~@Name` token in a file's
 * description (`DrawTool.getTagsFoldersFromFileDescription`), so a folder exists
 * exactly as long as some file carries it. That had two consequences:
 *
 *   - A deployment could not hand out a folder structure. "Put each site's
 *     survey in its own folder" was advice with nothing behind it until someone
 *     made a file and then went into that file's info to type the folder.
 *   - The New File dialog could not put a file in a folder at all, so even with
 *     a folder open in the list, a new file landed in "unassigned".
 *
 * `variables.preferredFolders` names folders that are always listed, empty or
 * not, and New File offers them (defaulting to the folder that is open), or
 * takes a new folder name typed beside them.
 * Moving a file later is unchanged: the folder is still just the token in its
 * description, edited from the file's info panel.
 *
 * Pure functions, so they need neither a map nor a DOM.
 */

/**
 * A name as a folder token.
 *
 * The token is matched by `/~@([^\s])+/`, so whitespace would end it early, and
 * the `~#@^` markers would start another one. Whitespace becomes `-` rather than
 * being dropped, so "Site A" stays readable as `Site-A`.
 *
 * WHAT BREAKS WITHOUT THIS: a configured "Site A" is written as `~@Site A`,
 * which the parser reads as a folder named `Site`. The file lands in a folder
 * nobody configured, and the configured one stays empty.
 */
export function folderToken(name) {
    if (typeof name !== 'string') return ''
    return name
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[~#@^]/g, '')
}

/**
 * The configured folders as tokens, in configured order, once each.
 *
 * Tolerates what Configure's `textarray` writes (a list split on commas, with
 * the spaces after each comma still on), a plain comma-separated string, and
 * nothing at all.
 */
export function preferredFolders(value) {
    let list = []
    if (Array.isArray(value)) list = value
    else if (typeof value === 'string') list = value.split(',')
    const out = []
    list.forEach((v) => {
        const t = folderToken(v)
        if (t !== '' && !out.includes(t)) out.push(t)
    })
    return out
}

/** The choice that puts a new file in no folder. */
export const NO_FOLDER = 'NONE'

/**
 * What New File offers: no folder, then the promoted ones in configured order,
 * then every other folder already in use, alphabetically.
 *
 * `existing` is the folder names found on the files the user can see.
 * 'unassigned' is a display grouping for files with no folder, not a folder,
 * so it is never offered.
 */
export function folderChoices(preferred, existing) {
    const others = (existing || [])
        .filter((f) => f !== 'unassigned' && !preferred.includes(f))
        .filter((f, i, a) => a.indexOf(f) === i)
        .sort((a, b) => a.localeCompare(b))
    return [NO_FOLDER].concat(preferred).concat(others)
}

/**
 * Where New File starts: the folder open in the list, when the list is grouped
 * by folder and that folder is one of the choices. Otherwise no folder.
 *
 * `openGroup` is the list's open group name, which the list stores URI-encoded.
 */
export function defaultFolderIndex(choices, openGroup, groupingType) {
    if (groupingType !== 'folders' || openGroup == null) return 0
    let name = openGroup
    try {
        name = decodeURIComponent(openGroup)
    } catch (err) {
        // Not encoded after all; compare as-is.
    }
    const i = choices.indexOf(name)
    return i > 0 ? i : 0
}

/**
 * The folder New File uses: a typed new folder when there is one, otherwise
 * the dropdown's choice.
 */
export function chosenFolder(picked, typed) {
    return folderToken(typed) !== '' ? typed : picked
}

/** A new file's description: the folder token, or nothing. */
export function descriptionForFolder(choice) {
    if (choice == null || choice === NO_FOLDER) return ''
    const t = folderToken(choice)
    return t === '' ? '' : `~@${t}`
}
