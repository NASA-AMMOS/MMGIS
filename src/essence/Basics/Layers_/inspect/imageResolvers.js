/**
 * Where a relatively named image lives, when a plugin knows better than the
 * mission folder.
 *
 * A feature names an image as `images: [{ url: 'field-photos/a.jpg' }]`. Core
 * resolves a relative url against the data's `metadata.base_url`, then the
 * mission folder — which only works if the files sit in the mission folder at
 * exactly that path. Some deployments keep images elsewhere (an S3 bucket
 * behind CloudFront, a volume mounted at another path in a container), and
 * which urls those are is the business of whatever plugin produced them, not
 * of every layer that happens to show one.
 *
 * So a plugin registers a resolver: `fn(url) -> string | null`. Return null to
 * leave the url alone; return a new url to claim it. A claimed url that is
 * still relative is resolved against the mission folder like any other. The
 * first resolver to claim a url wins. Register at module load rather than in
 * an `init`: layers and their Thumbnail markers can be drawn before
 * components initialize, and a resolver registered late silently misses them.
 *
 * Used by the Viewer (via `propertiesToImages`), the Thumbnail layer
 * attachment, and the Draw tool's photo form field, so a marker, its full
 * image and a form's photo all come from the same place.
 *
 * WHAT IT LOOKS LIKE WHEN THIS IS WRONG: broken images and nothing else. The
 * browser's network panel shows the resolved url; compare it with where the
 * files actually are. A resolver that throws is skipped, as if it had
 * returned null.
 *
 * Pure: no imports, so it is unit-tested in tests/unit.
 */

const resolvers = []

/** Add a resolver. Returns a function that removes it again. */
export function registerImageResolver(fn) {
    if (typeof fn !== 'function') return () => {}
    if (!resolvers.includes(fn)) resolvers.push(fn)
    return () => {
        const i = resolvers.indexOf(fn)
        if (i !== -1) resolvers.splice(i, 1)
    }
}

/** What a registered resolver says this url is, or null if none claims it. */
export function claimedImageUrl(url) {
    if (typeof url !== 'string' || url === '') return null
    for (const fn of resolvers) {
        let r = null
        try {
            r = fn(url)
        } catch (e) {
            r = null
        }
        if (typeof r === 'string' && r !== '') return r
    }
    return null
}

/**
 * An image url as the browser should fetch it. An absolute url is untouched.
 * A relative one goes to a resolver that claims it, else gets `baseUrl` in
 * front; whatever is still relative then goes under the mission folder.
 */
export function resolveImageUrl(url, baseUrl, missionPath, isAbsolute) {
    if (typeof url !== 'string' || url === '') return url
    if (isAbsolute(url)) return url
    const claimed = claimedImageUrl(url)
    const rooted = claimed != null ? claimed : (baseUrl || '') + url
    if (isAbsolute(rooted)) return rooted
    return (missionPath || '') + rooted
}

/**
 * The url to show for a value used as written elsewhere (a Thumbnail marker, a
 * form's photo): a claimed url resolved like `resolveImageUrl`, else the value
 * unchanged — so nothing that worked before a resolver existed changes.
 */
export function claimedOrAsWritten(url, missionPath, isAbsolute) {
    if (typeof url !== 'string' || url === '' || isAbsolute(url)) return url
    const claimed = claimedImageUrl(url)
    if (claimed == null) return url
    return isAbsolute(claimed) ? claimed : (missionPath || '') + claimed
}

/** For tests only. */
export function _clearImageResolvers() {
    resolvers.length = 0
}
