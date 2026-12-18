/**
 * Where a layer's images live, so features can name them relatively.
 *
 * A feature names an image as `images: [{ url: 'field-photos/a.jpg' }]`. A
 * relative url used to have one prefix only: the data's own
 * `metadata.base_url` — a member of a GeoJSON file that geodatasets never
 * store — and then the mission folder. So images for a geodataset layer had
 * to sit in the mission folder at exactly the path each feature named, or
 * every feature had to carry an absolute url baked in at publish time.
 *
 * A layer's Image Root (Configure → the layer → GeoDataset Settings,
 * `variables.imageRoot`) is that prefix, set per layer. It may be:
 *   - absolute: `https://bucket.s3.amazonaws.com/photos/` — used as written;
 *   - relative: `Data/field/` — inside the mission folder, served like any
 *     other mission file (and behind the same mission permission).
 * It wins over `metadata.base_url`: it is the admin's statement of where the
 * files are now, which can change without touching a single feature.
 *
 * WHAT IT LOOKS LIKE WHEN THIS IS WRONG: broken images in the Viewer and on
 * Thumbnail markers, nothing else. The browser's network panel shows the
 * resolved url; compare it with where the files actually are.
 *
 * Pure: no imports, so it is unit-tested in tests/unit.
 */

/** The layer's image prefix: its Image Root, else the data's base_url, else ''. */
export function imageRootFor(layerObj, metadata) {
    const v = layerObj && layerObj.variables
    const root =
        v && typeof v.imageRoot === 'string' ? v.imageRoot.trim() : ''
    if (root) return root.endsWith('/') ? root : `${root}/`
    const base = metadata && metadata.base_url
    return typeof base === 'string' ? base : ''
}

/**
 * An image url as the browser should fetch it. An absolute url is untouched;
 * a relative one gets the root, then — if still relative — the mission path.
 */
export function resolveImageUrl(url, root, missionPath, isAbsolute) {
    if (typeof url !== 'string' || url === '') return url
    if (isAbsolute(url)) return url
    const rooted = (root || '') + url
    if (isAbsolute(rooted)) return rooted
    return (missionPath || '') + rooted
}
