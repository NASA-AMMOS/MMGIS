/**
 * The cmr layer's CMR requests, with the network and the console passed in so
 * they can be unit tested in Node (no imports from `src/essence`).
 *
 * A search that finds no scenes is normal for a real collection (ocean, poles, a
 * time window before it began), so it is not an error. A mistyped `collectionId`
 * looks exactly the same (CMR answers 200 with no results), so when a search
 * finds nothing the collection itself is checked once, and only a collection CMR
 * does not hold is reported.
 */
import {
    clampScenes,
    cmrCollectionExistsUrl,
    cmrSearchUrl,
    cmrToFeatureCollection,
    collectionKey,
    describeCollection,
} from './search'

export const ACCEPTED_FORMS =
    'collectionId must be a CMR concept id such as C4284742737-LPCLOUD, or an entry id (the short name, an underscore and the version) such as EMITL3RFL_002.'

export class CollectionCheck {
    /**
     * @param {{ fetch: Function, log: {error: Function, warn: Function} }} deps
     *   `fetch(url, init)` is window.fetch; `log` is the console.
     */
    constructor({ fetch, log }) {
        this.fetch = fetch
        this.log = log
        this.known = new Map() // collectionKey -> true | false
        this.reported = new Set() // collectionKey already reported as missing
    }

    clear() {
        this.known.clear()
        this.reported.clear()
    }

    /** Does CMR hold this collection? true / false, or null when the check itself failed. */
    async exists(parsed, signal) {
        const key = collectionKey(parsed)
        if (this.known.has(key)) return this.known.get(key)
        try {
            const res = await this.fetch(cmrCollectionExistsUrl(parsed), {
                signal,
                headers: { Accept: 'application/json' },
            })
            if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
            // Number(null) is 0, which would read a missing header as "no such collection"
            const header = res.headers.get('CMR-Hits')
            const hits = header == null || header === '' ? NaN : Number(header)
            if (!Number.isFinite(hits)) throw new Error('no CMR-Hits header')
            this.known.set(key, hits > 0)
            return hits > 0
        } catch (e) {
            if (e?.name === 'AbortError') throw e
            // A failed check is not "no such collection": say so, and ask again next time.
            this.log.warn('cmr layer: could not check that the collection exists', e)
            return null
        }
    }

    /** Log once per collection, and only when CMR holds no such collection. */
    async reportIfMissing(parsed, signal) {
        const key = collectionKey(parsed)
        if (this.reported.has(key)) return
        if ((await this.exists(parsed, signal)) !== false) return
        this.reported.add(key)
        this.log.error(
            `cmr layer: no collection with ${describeCollection(parsed)} in NASA CMR. ${ACCEPTED_FORMS}`
        )
    }
}

/**
 * The layer's search: scenes touching one point, newest first, inside `time` if
 * given. Results are cached; a search that finds nothing checks the collection.
 *
 * @param {{ getJson: Function, results: object, check: CollectionCheck }} deps
 */
export function makeSearchAt({ getJson, results, check }) {
    return async function searchAt(parsed, lng, lat, maxScenes, signal, time = null) {
        const source = collectionKey(parsed)
        const hit = results.get(source, lng, lat, maxScenes, time)
        if (hit) return hit

        const body = await getJson(cmrSearchUrl(parsed, lng, lat, maxScenes, time), signal)
        const fc = cmrToFeatureCollection(body)
        const entries = (body?.feed?.entry || []).length
        // A page that is not full means CMR had no more scenes for this window.
        results.set(source, lng, lat, maxScenes, time, fc, entries < clampScenes(maxScenes))
        if (entries === 0) await check.reportIfMissing(parsed, signal)
        return fc
    }
}
