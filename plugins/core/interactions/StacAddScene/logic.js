/**
 * StacAddScene's decisions, with nothing imported from `src/essence` so they can
 * be unit tested in Node: does this click name a scene, and should it open it?
 */

/**
 * @param {object|null} feature  the clicked GeoJSON feature, if any
 * @returns {object|null} the feature's properties when it is a stac scene
 */
export function sceneFromFeature(feature) {
    const p = feature?.properties
    if (p == null || typeof p.scene !== 'string' || p.scene === '') return null
    return p
}

/**
 * Should this click open the scene? Not while the Spectral tool is open: a click
 * then reads a spectrum from the scenes already open (the stac layer's own
 * map-click listener does that), and opening one too would add tiles and count
 * towards the 8-scene limit as a side effect of reading a spectrum.
 *
 * @param {boolean} spectralToolOpen
 * @returns {boolean}
 */
export function opensScene(spectralToolOpen) {
    return spectralToolOpen !== true
}
