/**
 * Pure logic for the stac layer type: turning a STAC collection URL and a map
 * centre into a CMR (or STAC) search, and the answer into GeoJSON scene
 * footprints. No imports from `src/essence`, so it is unit tested in Node.
 */

export const CMR_GRANULES = 'https://cmr.earthdata.nasa.gov/search/granules.json'

// Most scenes the layer will draw / ask for; CMR allows much more.
export const DEFAULT_MAX_SCENES = 50
export const MAX_SCENES_LIMIT = 200

// Same caps the emit-data-streamer applies to a footprint.
const MAX_RINGS = 8
const MAX_RING_POINTS = 100

// ---------------------------------------------------------------------------
// Cloud colour ramp (from the emit-data-streamer's scenes.js): clear is gold,
// overcast is navy, unknown is grey.
// ---------------------------------------------------------------------------
const RAMP = [
    [0, '#162848'],
    [0.25, '#285549'],
    [0.37, '#397f4a'],
    [0.5, '#7dad69'],
    [0.62, '#c9db8b'],
    [0.75, '#d4c97a'],
    [0.87, '#d5af62'],
    [1, '#d6a659'],
]
export const UNKNOWN_CLOUD_COLOR = '#6f8189'

const hex = (n) => n.toString(16).padStart(2, '0')
const channels = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

/** Colour for a cloud cover percentage (0 clear .. 100 overcast), or null. */
export function cloudColor(pct) {
    if (pct == null || !Number.isFinite(pct)) return UNKNOWN_CLOUD_COLOR
    const t = 1 - Math.min(1, Math.max(0, pct / 100))
    for (let i = 1; i < RAMP.length; i++) {
        const [t1, c1] = RAMP[i]
        if (t <= t1) {
            const [t0, c0] = RAMP[i - 1]
            const f = t1 === t0 ? 0 : (t - t0) / (t1 - t0)
            const a = channels(c0)
            const b = channels(c1)
            return '#' + a.map((v, k) => hex(Math.round(v + (b[k] - v) * f))).join('')
        }
    }
    return RAMP[RAMP.length - 1][1]
}

/** CMR reports cloud cover as a string, and null when unknown. */
export function parseCloud(v) {
    if (v == null || v === '') return null
    const n = Number(v)
    return Number.isFinite(n) ? n : null
}

// ---------------------------------------------------------------------------
// Collection url -> CMR collection concept id
// ---------------------------------------------------------------------------
const CONCEPT_RE = /\/concepts\/(C\d+-[A-Z0-9_]+)/i

/**
 * Find the CMR collection concept id in a STAC collection document: any link
 * whose href mentions `/concepts/C123-PROVIDER`. Returns null if there is none
 * (then the layer falls back to a plain STAC /items search).
 */
export function conceptIdFromCollection(collection) {
    for (const link of collection?.links || []) {
        const m = CONCEPT_RE.exec(link?.href || '')
        if (m) return m[1].toUpperCase()
    }
    return null
}

/** Strip a trailing slash / query so it can be used as a cache key and base. */
export function normalizeCollectionUrl(url) {
    return String(url || '')
        .trim()
        .replace(/[?#].*$/, '')
        .replace(/\/+$/, '')
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------
export function clampScenes(n) {
    const v = Math.floor(Number(n))
    if (!Number.isFinite(v) || v < 1) return DEFAULT_MAX_SCENES
    return Math.min(v, MAX_SCENES_LIMIT)
}

const round5 = (v) => Math.round(v * 1e5) / 1e5

/** CMR granule search at a point (longitude first, as CMR wants). */
export function cmrSearchUrl(conceptId, lng, lat, maxScenes) {
    const q = new URLSearchParams({
        collection_concept_id: conceptId,
        point: `${round5(lng)},${round5(lat)}`,
        sort_key: '-start_date',
        page_size: String(clampScenes(maxScenes)),
    })
    return `${CMR_GRANULES}?${q}`
}

/** STAC API search at a point; the fallback when no CMR id is available. */
export function stacItemsUrl(collectionUrl, lng, lat, maxScenes) {
    const point = JSON.stringify({
        type: 'Point',
        coordinates: [round5(lng), round5(lat)],
    })
    const q = new URLSearchParams({
        limit: String(clampScenes(maxScenes)),
        intersects: point,
    })
    return `${normalizeCollectionUrl(collectionUrl)}/items?${q}`
}

/** Cache key: the search point rounded to ~1 m, plus what was asked for. */
export function cacheKey(source, lng, lat, maxScenes) {
    return `${source}|${round5(lng)},${round5(lat)}|${clampScenes(maxScenes)}`
}

// ---------------------------------------------------------------------------
// Footprints
// ---------------------------------------------------------------------------
/**
 * CMR polygons are `["lat lon lat lon ..."]` (latitude FIRST). The first string
 * is the outer ring and any others are holes. Returns GeoJSON coordinates
 * (`[[ [lon, lat], ... ], ...]`), closed, or null if there is no usable ring.
 */
export function cmrPolygonToCoordinates(polygons) {
    const rings = []
    for (const s of (polygons?.[0] ? polygons : []).slice(0, MAX_RINGS)) {
        for (const part of Array.isArray(s) ? s : [s]) {
            const nums = String(part).trim().split(/\s+/).map(Number)
            if (nums.length < 6 || nums.length % 2 || nums.some((n) => !Number.isFinite(n)))
                continue
            const ring = []
            for (let i = 0; i < nums.length; i += 2) ring.push([nums[i + 1], nums[i]])
            const a = ring[0]
            const z = ring[ring.length - 1]
            if (a[0] !== z[0] || a[1] !== z[1]) ring.push([a[0], a[1]])
            if (ring.length >= 4) rings.push(ring.slice(0, MAX_RING_POINTS))
        }
    }
    return rings.length ? rings : null
}

// ---------------------------------------------------------------------------
// Scenes -> features
// ---------------------------------------------------------------------------
const GRANULE_ID_RE = /(EMIT_[A-Z0-9]+_[A-Z]+_\d{3}_\d{8}T\d{6})/

export const STYLE_DEFAULTS = { fillOpacity: 0.14, weight: 1.5, opacity: 1 }

/** Style a footprint by cloud cover; the active scene gets a heavier outline. */
export function featureStyle(cloud, active = false) {
    const color = cloudColor(cloud)
    return {
        color,
        fillColor: color,
        weight: active ? 4 : STYLE_DEFAULTS.weight,
        fillOpacity: active ? 0.35 : STYLE_DEFAULTS.fillOpacity,
        opacity: STYLE_DEFAULTS.opacity,
    }
}

const STYLE_LIMITS = { fillOpacity: [0, 1], weight: [0, 16], opacity: [0, 1] }

/** The layer's Style settings, each a finite number in range or left out. */
export function styleOverrides(style) {
    const out = {}
    for (const [key, [lo, hi]] of Object.entries(STYLE_LIMITS)) {
        const raw = style?.[key]
        if (raw == null || raw === '') continue
        const n = Number(raw)
        if (Number.isFinite(n)) out[key] = Math.min(hi, Math.max(lo, n))
    }
    return out
}

/**
 * The scenes with the layer's fill opacity, stroke weight and stroke opacity
 * applied. Returns a new collection: the one passed in is the cached search
 * result and is shared by every layer, so it is never changed.
 */
export function applyStyle(fc, style) {
    const overrides = styleOverrides(style)
    if (!fc || Object.keys(overrides).length === 0) return fc
    return {
        ...fc,
        features: fc.features.map((f) => ({
            ...f,
            properties: {
                ...f.properties,
                style: { ...f.properties.style, ...overrides },
            },
        })),
    }
}

function pickLink(links, test) {
    for (const l of links || []) {
        const href = l?.href || ''
        if (test(href, l)) return href
    }
    return null
}

const isReflectanceNc = (href) =>
    /\.nc$/i.test(href) && !/(RFLUNCERT|_OBS_|_MASK_)/i.test(href)

/**
 * A footprint's stroke and fill opacity once the Layers tool's Opacity slider
 * is applied. Core's setLayerOpacity restyles a whole vector layer in one go,
 * which would flatten every footprint to the same values; the slider instead
 * scales what the footprint (and the layer's Style tab) says.
 */
export function scaledFootprintStyle(style, opacity) {
    const n = Number(opacity)
    const o = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1
    return {
        opacity: (style?.opacity ?? STYLE_DEFAULTS.opacity) * o,
        fillOpacity: (style?.fillOpacity ?? STYLE_DEFAULTS.fillOpacity) * o,
    }
}

/**
 * Hide or show a footprint. Hidden means fully transparent, not "no stroke /
 * no fill": core restyles features when the map is clicked (resetLayerFills
 * sets the stroke from the colour again) but carries opacity through, so only
 * opacity stays hidden. Pointer events are switched off separately (map.js),
 * since a transparent polygon is still painted and would be hit.
 */
export function footprintVisibility(hidden) {
    return hidden ? { opacity: 0, fillOpacity: 0 } : {}
}

/** Most footprints kept on the map at once when panning keeps them. */
export const KEEP_LIMIT = 500

/**
 * Add a search's scenes to the ones already kept. `kept` is a Map of scene id to
 * feature, oldest first: a scene found again moves to the newest end, and past
 * `limit` the ones least recently found go first. Returns `kept`.
 */
export function mergeKept(kept, features, limit = KEEP_LIMIT) {
    for (const feature of features || []) {
        const id = feature?.properties?.scene
        if (!id) continue
        kept.delete(id)
        kept.set(id, feature)
    }
    while (kept.size > limit) kept.delete(kept.keys().next().value)
    return kept
}

/** Layer filters ({ 'mix-blend-mode': 'overlay' }) as the tile layer's filter list. */
export function filterArray(filters) {
    return Object.entries(filters || {})
        .filter(([, value]) => value != null)
        .map(([name, value]) => `${name}:${value}`)
}

/** One CMR granule entry (granules.json) -> a GeoJSON Feature, or null. */
export function cmrGranuleToFeature(entry) {
    const coordinates = cmrPolygonToCoordinates(entry?.polygons)
    if (!coordinates) return null
    const cloud = parseCloud(entry.cloud_cover)
    const links = entry.links || []
    const https = pickLink(
        links,
        (h) => /^https:\/\//i.test(h) && isReflectanceNc(h)
    )
    const s3 = pickLink(links, (h) => /^s3:\/\//i.test(h) && isReflectanceNc(h))
    return {
        type: 'Feature',
        id: entry.title || entry.id,
        geometry: { type: 'Polygon', coordinates },
        properties: {
            // flat, human-readable keys: variables.useKeyAsName shows these on hover
            scene: entry.title || entry.id,
            acquired: formatAcquired(entry.time_start),
            cloud_cover: cloud == null ? 'unknown' : `${Math.round(cloud)}%`,
            // data for the click action; not shown on hover
            cloud: cloud,
            start: entry.time_start || null,
            asset_url: https,
            asset_s3: s3,
            style: featureStyle(cloud),
        },
    }
}

/** A STAC Feature (from /items) -> the same shape of Feature, or null. */
export function stacItemToFeature(item) {
    if (!item?.geometry) return null
    const cloudRaw = item.properties?.['eo:cloud_cover']
    const cloud = parseCloud(cloudRaw)
    const assets = Object.values(item.assets || {})
    const find = (re) =>
        assets.find((a) => re.test(a?.href || '') && isReflectanceNc(a.href))?.href ||
        null
    const start = item.properties?.datetime || item.properties?.start_datetime || null
    return {
        type: 'Feature',
        id: item.id,
        geometry: item.geometry,
        properties: {
            scene: item.id,
            acquired: formatAcquired(start),
            cloud_cover: cloud == null ? 'unknown' : `${Math.round(cloud)}%`,
            cloud,
            start,
            asset_url: find(/^https:\/\//i),
            asset_s3: find(/^s3:\/\//i),
            style: featureStyle(cloud),
        },
    }
}

/** '2024-01-04T13:57:03.000Z' -> '2024-01-04 13:57 UTC' */
export function formatAcquired(iso) {
    if (!iso) return 'unknown'
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso)
    return m ? `${m[1]} ${m[2]} UTC` : String(iso)
}

/**
 * Newest first from the server; draw order is the reverse of "most important
 * last": cloudiest first, so the clearest scene ends up on top and receives the
 * hover and click.
 */
export function drawOrder(features) {
    return [...features].sort(
        (a, b) => (b.properties.cloud ?? 101) - (a.properties.cloud ?? 101)
    )
}

export function featureCollection(features) {
    return { type: 'FeatureCollection', features: drawOrder(features) }
}

/** CMR granules.json body -> FeatureCollection. */
export function cmrToFeatureCollection(body) {
    const entries = body?.feed?.entry || []
    return featureCollection(entries.map(cmrGranuleToFeature).filter(Boolean))
}

/** STAC /items body -> FeatureCollection. */
export function stacToFeatureCollection(body) {
    return featureCollection(
        (body?.features || []).map(stacItemToFeature).filter(Boolean)
    )
}

// ---------------------------------------------------------------------------
// Tile access: which of a scene's two data links goes to titiler-xarray
// ---------------------------------------------------------------------------
export const TILE_ACCESS = ['https', 's3']

/**
 * The data url for a scene under the layer's `stacTileAccess` choice. Never
 * falls back to the other link: that would hide a credentials / region problem.
 */
export function assetForAccess(properties, access = 'https') {
    const mode = TILE_ACCESS.includes(access) ? access : 'https'
    const url = mode === 's3' ? properties?.asset_s3 : properties?.asset_url
    if (!url) {
        return {
            url: null,
            error: `This scene has no ${mode} data link, so its tiles cannot be loaded with "${mode}" tile access.`,
        }
    }
    return { url, error: null }
}

/** The granule id as it appears in names, e.g. EMIT_L3_RFL_002_20240104T135703. */
export function sceneId(properties) {
    const s = properties?.scene || ''
    return GRANULE_ID_RE.exec(s)?.[1] || s
}

// ---------------------------------------------------------------------------
// A small LRU so panning back over an area does not search again.
// ---------------------------------------------------------------------------
export class Lru {
    constructor(limit = 100) {
        this.limit = limit
        this.map = new Map()
    }
    get(key) {
        if (!this.map.has(key)) return undefined
        const v = this.map.get(key)
        this.map.delete(key)
        this.map.set(key, v)
        return v
    }
    set(key, value) {
        this.map.delete(key)
        this.map.set(key, value)
        while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value)
    }
    clear() {
        this.map.clear()
    }
}
