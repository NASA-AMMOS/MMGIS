/**
 * Searches already made, so panning back over an area or narrowing the time
 * window does not ask the server again. Pure (no imports from `src/essence`).
 */
import { Lru, baseKey, cacheKey, covers, scenesInWindow } from './search'

// Complete results kept per search (without its window) to answer narrower windows from.
const COMPLETE_PER_BASE = 10

export class SearchCache {
    constructor(limit = 100) {
        this.results = new Lru(limit)
        this.completeByBase = new Map()
    }

    clear() {
        this.results.clear()
        this.completeByBase.clear()
    }

    /**
     * Scenes held for this search without asking the server: the same search
     * again, or a narrower time window inside a complete one made before.
     * Null when the server has to be asked. `onlyComplete` skips a result the
     * server may have cut short (a caller that needs every scene, not the newest few).
     */
    get(source, lng, lat, maxScenes, time, onlyComplete = false) {
        const hit = this.results.get(cacheKey(source, lng, lat, maxScenes, time))
        if (hit && (hit.complete || !onlyComplete)) return hit.fc
        for (const earlier of this.completeByBase.get(baseKey(source, lng, lat, maxScenes)) || []) {
            const entry = this.results.get(earlier.key)
            if (!entry || !covers(earlier.window, time)) continue
            const fc = scenesInWindow(entry.fc, time)
            this.set(source, lng, lat, maxScenes, time, fc, true)
            return fc
        }
        return null
    }

    /** `complete`: the server had no more scenes to give for this window. */
    set(source, lng, lat, maxScenes, time, fc, complete = false) {
        const key = cacheKey(source, lng, lat, maxScenes, time)
        this.results.set(key, { fc, complete })
        if (!complete) return
        const base = baseKey(source, lng, lat, maxScenes)
        const list = (this.completeByBase.get(base) || []).filter((e) => e.key !== key)
        list.push({ window: time, key })
        this.completeByBase.set(base, list.slice(-COMPLETE_PER_BASE))
    }
}
