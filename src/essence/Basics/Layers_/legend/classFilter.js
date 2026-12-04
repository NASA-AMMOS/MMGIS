/**
 * classFilter — drawing only some of a classified raster's classes.
 *
 * A layer colored by a discrete color table is drawn by TiTiler from the table
 * sent with each tile request, and a value the table leaves out is not drawn.
 * So a choice of classes is a shorter table: nothing about the data changes.
 * The choice lives on the layer for the session (`_shownClasses`); it is not
 * part of its configuration.
 *
 * @module classFilter
 */

import { discreteColortable } from './stacClassLegend.js'

// Color table keys by the number they stand for, drawn ones only.
function drawnKeys(table) {
    const keys = new Map()
    if (table == null) return keys
    Object.keys(table).forEach((key) => {
        const number = Number(key)
        const rgba = table[key]
        if (key.trim() === '' || !isFinite(number) || !Array.isArray(rgba))
            return
        if ((rgba[3] == null ? 255 : rgba[3]) <= 0) return
        keys.set(number, key)
    })
    return keys
}

/**
 * True if an entry's label says more than the pixel value it records. Only a
 * legend with names in it is offered for choosing from.
 *
 * @param {object} entry - a legend entry
 * @returns {boolean}
 */
export function namesClass(entry) {
    const label = entry?.value == null ? '' : String(entry.value).trim()
    return label !== '' && label !== String(entry?.propertyValue ?? '').trim()
}

/**
 * For each legend entry, the color table key of the class it stands for, or
 * null for an entry that stands for none. An entry stands for a class when it
 * is a row (not a stop on a scale), records the pixel value it stands for, and
 * the table draws that value.
 *
 * @param {Array<object>} legend - a layer's legend entries
 * @param {object|string} cogColormapJson - the layer's GDAL color table
 * @returns {Array<string|null>} parallel to `legend`
 */
export function legendClassKeys(legend, cogColormapJson) {
    if (!Array.isArray(legend)) return []
    const keys = drawnKeys(discreteColortable(cogColormapJson))
    return legend.map((entry) => {
        if (keys.size === 0 || entry == null || typeof entry !== 'object')
            return null
        if (entry.hideFromLegend === true) return null
        if (entry.shape === 'continuous' || entry.shape === 'discreet')
            return null
        const recorded = entry.propertyValue
        if (recorded == null || String(recorded).trim() === '') return null
        const number = Number(recorded)
        if (!isFinite(number) || !keys.has(number)) return null
        return keys.get(number)
    })
}

/**
 * The classes chosen for a layer, as color table keys, or null if it draws
 * them all. Keys the table no longer has are dropped.
 *
 * @param {object} layerObj
 * @returns {Set<string>|null}
 */
export function shownClasses(layerObj) {
    const chosen = layerObj?._shownClasses
    if (!Array.isArray(chosen) || chosen.length === 0) return null
    const table = discreteColortable(layerObj.cogColormapJson)
    if (table == null) return null
    const shown = new Set(
        chosen.filter((key) => Object.prototype.hasOwnProperty.call(table, key))
    )
    return shown.size > 0 ? shown : null
}

/**
 * Choose the classes a layer draws. None chosen means all of them.
 *
 * @param {object} layerObj
 * @param {Array<string>|null} keys - color table keys
 */
export function setShownClasses(layerObj, keys) {
    if (layerObj == null) return
    if (Array.isArray(keys) && keys.length > 0)
        layerObj._shownClasses = keys.map(String)
    else delete layerObj._shownClasses
}

/**
 * The color table to request a layer's tiles with: its own, or only the
 * chosen classes of it.
 *
 * @param {object} layerObj
 * @returns {object|string|undefined}
 */
export function shownColorTable(layerObj) {
    const shown = shownClasses(layerObj)
    if (shown == null) return layerObj?.cogColormapJson
    const table = discreteColortable(layerObj.cogColormapJson)
    const reduced = {}
    Object.keys(table).forEach((key) => {
        if (shown.has(key)) reduced[key] = table[key]
    })
    return reduced
}

const ClassFilter = {
    namesClass,
    legendClassKeys,
    shownClasses,
    setShownClasses,
    shownColorTable,
}

export default ClassFilter
