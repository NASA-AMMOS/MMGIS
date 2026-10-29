/**
 * StacAddScene's decision, with nothing imported from `src/essence` so it can
 * be unit tested in Node: does this click name a scene we can open?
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
