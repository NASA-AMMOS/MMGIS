/**
 * Pure data adapters, scope filters, and temporal filters for Viewer graphs.
 *
 * Keeps all vector/dataset/geodataset/tree acquisition and normalization logic
 * free of jQuery and app globals so it can be unit-tested directly in Node.
 * The one DOM read is in `getMapViewportBounds`, which subtracts the `#timeUI`
 * overlay when a document exists.
 */

export function extractRepresentativeCoords(geometry) {
    if (!geometry) return null
    if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
        for (const g of geometry.geometries) {
            const c = extractRepresentativeCoords(g)
            if (c) return c
        }
        return null
    }
    let cur = geometry.coordinates
    while (Array.isArray(cur) && cur.length > 0 && Array.isArray(cur[0])) {
        cur = cur[0]
    }
    if (Array.isArray(cur) && typeof cur[0] === 'number' && typeof cur[1] === 'number') {
        return cur
    }
    return null
}

export function getProp(obj, path) {
    if (obj == null || typeof path !== 'string' || path.length === 0) {
        return undefined
    }
    if (Object.prototype.hasOwnProperty.call(obj, path)) {
        return obj[path]
    }
    const parts = path.split('.')
    let cur = obj
    for (let i = 0; i < parts.length; i++) {
        if (cur == null || typeof cur !== 'object') return undefined
        cur = cur[parts[i]]
    }
    return cur
}

export function getFeatureId(feature, idField) {
    if (!feature) return null
    const props = feature.properties || {}
    if (idField) {
        if (idField === '$id') {
            if (feature.id != null) return String(feature.id)
            if (props.id != null) return String(props.id)
        } else {
            const val = getProp(props, idField)
            if (val != null) return String(val)
        }
    }
    if (feature.id != null) return String(feature.id)
    if (props.id != null) return String(props.id)
    if (props.name != null) return String(props.name)
    return null
}

/**
 * Computes the live visible viewport bounds `{ south, west, north, east }`
 * from a Leaflet map instance using the DOM container's live bounding rect
 * (so features near the right/bottom edge aren't dropped if Leaflet's cached
 * `_size` lags behind a panel or window resize), falling back to `getBounds()`.
 */
export function getMapViewportBounds(map) {
    if (!map) return null
    try {
        const container =
            typeof map.getContainer === 'function' ? map.getContainer() : null
        if (
            container &&
            typeof container.getBoundingClientRect === 'function' &&
            typeof map.containerPointToLatLng === 'function'
        ) {
            const rect = container.getBoundingClientRect()
            if (rect && rect.width > 0 && rect.height > 0) {
                let effectiveHeight = rect.height
                if (typeof document !== 'undefined') {
                    const timeEl = document.getElementById('timeUI')
                    if (timeEl) {
                        const tRect = timeEl.getBoundingClientRect()
                        if (
                            tRect.height > 0 &&
                            tRect.top < rect.bottom &&
                            tRect.bottom > rect.top
                        ) {
                            effectiveHeight = Math.max(
                                1,
                                Math.min(rect.height, tRect.top - rect.top)
                            )
                        }
                    }
                }
                const nw = map.containerPointToLatLng([0, 0])
                const se = map.containerPointToLatLng([
                    rect.width,
                    effectiveHeight,
                ])
                if (
                    nw &&
                    se &&
                    Number.isFinite(nw.lat) &&
                    Number.isFinite(nw.lng) &&
                    Number.isFinite(se.lat) &&
                    Number.isFinite(se.lng)
                ) {
                    return {
                        south: Math.min(nw.lat, se.lat),
                        north: Math.max(nw.lat, se.lat),
                        west: Math.min(nw.lng, se.lng),
                        east: Math.max(nw.lng, se.lng),
                    }
                }
            }
        }
        const b = typeof map.getBounds === 'function' ? map.getBounds() : null
        if (!b) return null
        return {
            south: b.getSouth(),
            west: b.getWest(),
            north: b.getNorth(),
            east: b.getEast(),
        }
    } catch {
        return null
    }
}

/**
 * Extracts a representative [lng, lat] or bounding box for any GeoJSON geometry
 * and checks whether it intersects a Leaflet-like bounds object:
 * { south, west, north, east }.
 */
export function geometryIntersectsBounds(geometry, bounds) {
    if (!geometry || !bounds) return false
    const { south, west, north, east } = bounds
    if (
        !Number.isFinite(south) ||
        !Number.isFinite(west) ||
        !Number.isFinite(north) ||
        !Number.isFinite(east)
    ) {
        return true
    }

    let minLng = Infinity
    let maxLng = -Infinity
    let minLat = Infinity
    let maxLat = -Infinity

    function walkCoords(coords) {
        if (!Array.isArray(coords) || coords.length === 0) return
        if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
            const lng = coords[0]
            const lat = coords[1]
            if (lng < minLng) minLng = lng
            if (lng > maxLng) maxLng = lng
            if (lat < minLat) minLat = lat
            if (lat > maxLat) maxLat = lat
            return
        }
        for (let i = 0; i < coords.length; i++) {
            walkCoords(coords[i])
        }
    }

    if (geometry.type === 'GeometryCollection' && Array.isArray(geometry.geometries)) {
        for (const g of geometry.geometries) {
            if (geometryIntersectsBounds(g, bounds)) return true
        }
        return false
    }

    walkCoords(geometry.coordinates)
    if (!Number.isFinite(minLng)) return false

    if (maxLat < south || minLat > north) return false
    if (east - west >= 360) return true
    if (maxLng >= west && minLng <= east) return true
    // Handle world-copy longitude wrapping (±360°) when panned past ±180°
    if (maxLng + 360 >= west && minLng + 360 <= east) return true
    if (maxLng - 360 >= west && minLng - 360 <= east) return true
    return false
}

/**
 * Resolves the active feature list according to selection scope:
 * - 'feature'  -> [activeFeature] (or [] if none)
 * - 'layer'    -> all features in layerFeatures
 * - 'viewport' -> layerFeatures intersecting bounds
 */
export function selectScopedFeatures({
    scope = 'feature',
    activeFeature = null,
    layerFeatures = [],
    bounds = null,
} = {}) {
    if (scope === 'feature') {
        return activeFeature ? [activeFeature] : []
    }
    const all = Array.isArray(layerFeatures) ? layerFeatures : []
    if (scope === 'viewport' && bounds) {
        return all.filter((f) => geometryIntersectsBounds(f?.geometry, bounds))
    }
    return all
}

export function parseTimestamp(value) {
    if (value == null || value === '') return null
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null
    }
    if (value instanceof Date) {
        const ms = value.getTime()
        return Number.isFinite(ms) ? ms : null
    }
    if (typeof value === 'string') {
        const ms = Date.parse(value)
        return Number.isFinite(ms) ? ms : null
    }
    return null
}

/**
 * Applies temporal filtering/sorting to normalized rows:
 * - 'none'      -> pass through
 * - 'snapshot'  -> active at currentTime (or endTime); if endTimeField exists,
 *                  start <= t <= end, else <= t (keeping latest per entity if idField set)
 * - 'range'     -> rows whose time overlaps [startTime, endTime]
 * - 'over-time' -> sorted chronologically by timeField (optionally constrained to [startTime, endTime])
 */
export function applyTemporalFilter(rows, config = {}, timeState = null) {
    const mode = config.temporalMode || 'none'
    if (!Array.isArray(rows) || rows.length === 0 || mode === 'none') {
        return Array.isArray(rows) ? rows : []
    }

    const timeField = config.timeField || config.xField
    const endTimeField = config.endTimeField || null
    const startMs = parseTimestamp(timeState?.startTime)
    const endMs = parseTimestamp(timeState?.endTime)
    const currentMs = parseTimestamp(timeState?.currentTime) ?? endMs

    if (mode === 'over-time') {
        let filtered = rows
        if (config.constrainToTimeWindow && startMs != null && endMs != null && timeField) {
            filtered = rows.filter((row) => {
                const t = parseTimestamp(getProp(row.values, timeField))
                return t != null && t >= startMs && t <= endMs
            })
        }
        if (!timeField) return filtered
        return [...filtered].sort((a, b) => {
            const ta = parseTimestamp(getProp(a.values, timeField)) ?? 0
            const tb = parseTimestamp(getProp(b.values, timeField)) ?? 0
            return ta - tb
        })
    }

    if (!timeField) return rows

    if (mode === 'range') {
        if (startMs == null && endMs == null) return rows
        return rows.filter((row) => {
            const rowStart = parseTimestamp(getProp(row.values, timeField))
            if (rowStart == null) return false
            const rowEnd = endTimeField
                ? parseTimestamp(getProp(row.values, endTimeField)) ?? rowStart
                : rowStart
            if (startMs != null && rowEnd < startMs) return false
            if (endMs != null && rowStart > endMs) return false
            return true
        })
    }

    if (mode === 'snapshot') {
        if (currentMs == null) return rows
        const hasDistinctEnd = Boolean(endTimeField && endTimeField !== timeField)
        const matching = rows.filter((row) => {
            const rowStart = parseTimestamp(getProp(row.values, timeField))
            if (rowStart == null) return false
            if (hasDistinctEnd) {
                const rowEnd =
                    parseTimestamp(getProp(row.values, endTimeField)) ?? rowStart
                return rowStart <= currentMs && currentMs <= rowEnd
            }
            return rowStart <= currentMs
        })
        if (!hasDistinctEnd && config.idField) {
            // Keep the most recent reading at or before currentMs per entity
            const latestById = new Map()
            for (const row of matching) {
                const key = String(getProp(row.values, config.idField) ?? row.featureId ?? '')
                const t = parseTimestamp(getProp(row.values, timeField)) ?? -Infinity
                const prev = latestById.get(key)
                if (!prev || t > prev.t) {
                    latestById.set(key, { t, row })
                }
            }
            return Array.from(latestById.values()).map((entry) => entry.row)
        }
        return matching
    }

    return rows
}

export function extractCoordVertices(geometry) {
    const out = []
    if (!geometry) return out
    if (
        geometry.type === 'GeometryCollection' &&
        Array.isArray(geometry.geometries)
    ) {
        for (const g of geometry.geometries) {
            out.push(...extractCoordVertices(g))
        }
        return out
    }
    const walk = (coords) => {
        if (!Array.isArray(coords) || coords.length === 0) return
        if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
            out.push(coords)
            return
        }
        for (let i = 0; i < coords.length; i++) {
            walk(coords[i])
        }
    }
    walk(geometry.coordinates)
    return out
}

/**
 * Converts GeoJSON features into normalized table rows.
 * Supports:
 * - One row per feature (default)
 * - Expanding an array property (e.g. `measurements` or `_dataset.results`)
 * - Expanding MMGIS Enhanced GeoJSON `coord_properties` vertices
 *   (`arrayProperty: '$coord_properties'` or `expandCoordProperties: true`)
 */
export function featuresToRows(features, config = {}) {
    const rows = []
    const list = Array.isArray(features) ? features : []
    const arrayProp = config.expandCoordProperties
        ? '$coord_properties'
        : config.arrayProperty || null
    const idField = config.idField || config.nodeIdField || null

    for (let i = 0; i < list.length; i++) {
        const feature = list[i]
        if (!feature) continue
        const props = feature.properties || {}
        const featureId = getFeatureId(feature, idField) ?? String(i)

        const coords = extractRepresentativeCoords(feature.geometry)
        const enrichedProps = { ...props }
        if (enrichedProps.$id === undefined) {
            enrichedProps.$id = feature.id != null ? String(feature.id) : featureId
        }
        if (coords) {
            if (enrichedProps.$lon === undefined) enrichedProps.$lon = coords[0]
            if (enrichedProps.$lat === undefined) enrichedProps.$lat = coords[1]
            if (typeof coords[2] === 'number' && enrichedProps.$depth === undefined) {
                enrichedProps.$depth = coords[2]
            }
        }

        const mapColor =
            feature._mapColor ||
            props?.style?.fillColor ||
            props?.style?.color ||
            null

        if (arrayProp === '$coord_properties') {
            const coordProps =
                (Array.isArray(props.coord_properties) && props.coord_properties) ||
                (Array.isArray(feature._coord_properties) && feature._coord_properties) ||
                (Array.isArray(config.coordProperties) && config.coordProperties) ||
                null
            const vertices = extractCoordVertices(feature.geometry)
            for (let j = 0; j < vertices.length; j++) {
                const v = vertices[j]
                const values = {
                    ...enrichedProps,
                    $lon: v[0],
                    $lat: v[1],
                    $vertexIndex: j,
                }
                if (typeof v[2] === 'number') {
                    values.$depth = v[2]
                }
                delete values.coord_properties
                if (coordProps) {
                    for (let k = 0; k < coordProps.length && k < v.length; k++) {
                        const key = coordProps[k]
                        if (typeof key === 'string' && key.trim()) {
                            values[key.trim()] = v[k]
                        }
                    }
                }
                const vertexFeatureId =
                    featureId != null ? `${featureId}::${j}` : `v::${j}`
                rows.push({
                    values,
                    feature,
                    featureId: vertexFeatureId,
                    parentFeatureId: featureId,
                    vertexIndex: j,
                    mapColor,
                })
            }
        } else if (arrayProp) {
            const arr = getProp(enrichedProps, arrayProp)
            if (Array.isArray(arr)) {
                for (let j = 0; j < arr.length; j++) {
                    const elem = arr[j]
                    const values =
                        elem && typeof elem === 'object' && !Array.isArray(elem)
                            ? { ...enrichedProps, ...elem }
                            : { ...enrichedProps, index: j, value: elem }
                    rows.push({ values, feature, featureId, mapColor })
                }
            }
        } else {
            rows.push({ values: enrichedProps, feature, featureId, mapColor })
        }
    }
    return rows
}

/**
 * Builds a nested hierarchy tree directly from tabular rows using `config.hierarchyFields`
 * (e.g. `['kingdom', 'phylum', 'class', 'order', 'family', 'genus', 'species']`).
 * Skips null/empty intermediate ranks gracefully when `skipNullRanks !== false`.
 */
export function buildHierarchyFromRows(rows, config = {}) {
    const rawFields = config.hierarchyFields
    const fields = Array.isArray(rawFields)
        ? rawFields.map((f) => String(f).trim()).filter(Boolean)
        : typeof rawFields === 'string'
        ? rawFields
              .split(',')
              .map((f) => f.trim())
              .filter(Boolean)
        : []
    if (fields.length === 0) return null
    if (!Array.isArray(rows) || rows.length === 0) return null

    const skipNullRanks = config.skipNullRanks !== false
    const valueField = config.valueField || null
    const colorField = config.colorField || null
    const colorMap = config.colorMap && typeof config.colorMap === 'object' ? config.colorMap : null
    const rootName = config.rootName || config.title || 'All'

    const root = {
        id: '__root__',
        name: rootName,
        rank: 'root',
        value: 0,
        count: 0,
        featureIds: [],
        _childrenMap: new Map(),
        _catCounts: new Map(),
    }

    for (const row of rows) {
        let weight = 1
        if (valueField != null) {
            const rawVal = getProp(row.values, valueField)
            if (rawVal == null || rawVal === '') continue
            const parsed = Number(rawVal)
            if (!Number.isFinite(parsed) || parsed <= 0) continue
            weight = parsed
        }
        const catVal = colorField ? getProp(row.values, colorField) : null

        const bump = (node) => {
            node.value += weight
            node.count += 1
            if (row.featureId != null) node.featureIds.push(row.featureId)
            if (catVal != null && catVal !== '') {
                const k = String(catVal)
                node._catCounts.set(k, (node._catCounts.get(k) || 0) + 1)
            }
        }

        bump(root)
        let cur = root
        for (let i = 0; i < fields.length; i++) {
            const rank = fields[i]
            const rawVal = getProp(row.values, rank)
            const isEmpty = rawVal == null || String(rawVal).trim() === ''
            if (isEmpty) {
                if (skipNullRanks) continue
            }
            const label = isEmpty ? `Unknown ${rank}` : String(rawVal).trim()
            const nodeId = i === fields.length - 1 && config.nodeIdField
                ? String(getProp(row.values, config.nodeIdField) ?? label)
                : label

            if (!cur._childrenMap.has(label)) {
                cur._childrenMap.set(label, {
                    id: nodeId,
                    name: label,
                    rank,
                    value: 0,
                    count: 0,
                    featureIds: [],
                    _childrenMap: new Map(),
                    _catCounts: new Map(),
                })
            }
            cur = cur._childrenMap.get(label)
            bump(cur)
        }
    }

    function finalize(node) {
        const out = {
            id: node.id,
            name: node.name,
            rank: node.rank,
            value: Number(node.value.toFixed(4)),
            count: node.count,
            featureIds: node.featureIds,
        }
        if (node._catCounts.size > 0 && colorMap) {
            let topCat = null
            let topCount = -1
            for (const [k, v] of node._catCounts.entries()) {
                if (v > topCount) {
                    topCount = v
                    topCat = k
                }
            }
            if (topCat && colorMap[topCat]) {
                out.color = colorMap[topCat]
            }
        }
        if (node._childrenMap.size > 0) {
            out.children = Array.from(node._childrenMap.values()).map(finalize)
        }
        return out
    }

    return finalize(root)
}

function getActiveFeatureIdValue(feature, idField) {
    if (!feature || !idField) return null
    const direct = getProp(feature.properties, idField)
    if (direct != null) return direct
    const deferred = feature.properties?._geodataset?.results
    if (Array.isArray(deferred) && deferred.length > 0) {
        const activeIdx = feature.properties?._?.idx
        const matched =
            activeIdx != null
                ? deferred.find((row) => row?._?.idx === activeIdx)
                : deferred.length === 1
                ? deferred[0]
                : null
        if (matched) {
            const val = getProp(matched, idField)
            if (val != null) return val
        }
    }
    return null
}

/**
 * Builds the query URL for GET /api/geodatasets/get.
 */
export function buildGeodatasetUrl(config = {}, ctx = {}) {
    const rootPath = ctx.rootPath || ''
    const layer = config.geodataset || config.sourceLayer || ''
    const params = new URLSearchParams()
    params.set('layer', layer)
    params.set('type', 'geojson')

    const scope = config.scope || 'layer'
    const temporalMode = config.temporalMode || 'none'

    if (scope === 'viewport' && ctx.bounds) {
        const { south, west, north, east } = ctx.bounds
        if (
            Number.isFinite(west) &&
            Number.isFinite(south) &&
            Number.isFinite(east) &&
            Number.isFinite(north)
        ) {
            params.set('minx', String(west))
            params.set('miny', String(south))
            params.set('maxx', String(east))
            params.set('maxy', String(north))
        }
    }

    if (
        (temporalMode === 'range' ||
            (temporalMode === 'over-time' && config.constrainToTimeWindow)) &&
        ctx.timeState
    ) {
        if (ctx.timeState.startTime) {
            params.set('starttime', String(ctx.timeState.startTime))
        }
        if (ctx.timeState.endTime) {
            params.set('endtime', String(ctx.timeState.endTime))
        }
        if (config.timeField) {
            params.set('startProp', config.timeField)
        }
        if (config.endTimeField) {
            params.set('endProp', config.endTimeField)
        }
    }

    if (scope === 'feature' && ctx.activeFeature && config.idField) {
        const idVal = getActiveFeatureIdValue(ctx.activeFeature, config.idField)
        if (idVal != null) {
            const valType = typeof idVal === 'number' ? 'number' : 'string'
            params.set('filters', `${config.idField}+eq+${valType}+${idVal}`)
        }
    }

    if (config.limit != null) {
        params.set('limit', String(config.limit))
    }

    return `${rootPath}/api/geodatasets/get?${params.toString()}`
}

/**
 * Main data acquisition entry point. Resolves the configured source, scope,
 * and temporal mode into a normalized `{ kind: 'table', rows }` or
 * `{ kind: 'tree', root, rows }` payload.
 */
export async function acquireGraphData(config = {}, ctx = {}) {
    const source =
        config.source ||
        (config.dataset
            ? 'dataset'
            : config.geodataset
            ? 'geodataset'
            : 'geojson')
    const scope = config.scope || 'layer'
    const fetchFn = ctx.fetchFn || (typeof fetch === 'function' ? fetch : null)
    const rootPath = ctx.rootPath || ''

    const scopedFeatures = selectScopedFeatures({
        scope,
        activeFeature: ctx.activeFeature,
        layerFeatures: ctx.layerFeatures,
        bounds: ctx.bounds,
    })

    if (source === 'geojson') {
        if (
            config.arrayProperty === '_dataset.results' &&
            scope !== 'feature' &&
            Array.isArray(ctx.datasetLinks)
        ) {
            const dataLink = ctx.datasetLinks.find(
                (dl) => dl?.dataset && dl?.type !== 'images'
            )
            if (dataLink) {
                return acquireGraphData(
                    {
                        ...config,
                        source: 'dataset',
                        dataset: dataLink.dataset,
                        joinKey: config.joinKey || dataLink.column,
                        featureJoinKey:
                            config.featureJoinKey || dataLink.prop,
                        idField: config.idField || dataLink.column,
                        arrayProperty: undefined,
                    },
                    ctx
                )
            }
        }
        let rawRows = featuresToRows(scopedFeatures, config)
        if (
            config.arrayProperty === '$coord_properties' &&
            scope === 'viewport' &&
            ctx.bounds
        ) {
            rawRows = rawRows.filter((r) => {
                const lon = r?.values?.$lon
                const lat = r?.values?.$lat
                if (typeof lon !== 'number' || typeof lat !== 'number') {
                    return false
                }
                return geometryIntersectsBounds(
                    { type: 'Point', coordinates: [lon, lat] },
                    ctx.bounds
                )
            })
        }
        const rows = applyTemporalFilter(rawRows, config, ctx.timeState)
        const allRows =
            scope === 'viewport' && Array.isArray(ctx.layerFeatures)
                ? applyTemporalFilter(
                      featuresToRows(ctx.layerFeatures, config),
                      config,
                      ctx.timeState
                  )
                : null
        const totalCount = allRows
            ? allRows.length
            : config.arrayProperty === '$coord_properties'
              ? rows.length
              : (ctx.layerFeatures || []).length || rows.length
        if (config.hierarchyFields) {
            const root = buildHierarchyFromRows(rows, config)
            return { kind: 'tree', root, rows, allRows, totalCount }
        }
        return { kind: 'table', rows, allRows, totalCount }
    }

    if (source === 'dataset') {
        if (scope === 'feature' && !ctx.activeFeature) {
            return { kind: 'table', rows: [], totalCount: 0 }
        }
        if (!fetchFn) {
            throw new Error('fetch is not available for dataset acquisition')
        }
        const matchedLink = Array.isArray(ctx.datasetLinks)
            ? ctx.datasetLinks.find(
                  (dl) =>
                      dl?.dataset &&
                      dl?.type !== 'images' &&
                      (!config.dataset || dl.dataset === config.dataset)
              )
            : null
        const datasetName =
            config.dataset || config.sourceLayer || matchedLink?.dataset
        if (!datasetName) {
            return { kind: 'table', rows: [], totalCount: 0 }
        }

        const layerFeatures = Array.isArray(ctx.layerFeatures)
            ? ctx.layerFeatures
            : []
        const datasetJoinKey =
            config.joinKey || matchedLink?.column || null
        const featureJoinKey =
            config.featureJoinKey ||
            matchedLink?.prop ||
            datasetJoinKey ||
            null

        let inViewJoinValues = null
        if (scope === 'viewport' && ctx.bounds && layerFeatures.length > 0) {
            const inViewFeatures = layerFeatures.filter((f) =>
                geometryIntersectsBounds(f?.geometry, ctx.bounds)
            )
            if (inViewFeatures.length === 0 || !featureJoinKey) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
            inViewJoinValues = new Set()
            for (const f of inViewFeatures) {
                const jv = getProp(f?.properties, featureJoinKey)
                if (jv != null) inViewJoinValues.add(String(jv))
            }
            if (inViewJoinValues.size === 0) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
        }

        const dsCache = ctx.datasetCache instanceof Map ? ctx.datasetCache : null
        let rawBody = null
        if (scope === 'feature' && ctx.activeFeature && datasetJoinKey) {
            const featureKey = featureJoinKey || datasetJoinKey
            const value = getProp(ctx.activeFeature.properties, featureKey)
            if (value == null) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
            const targetStr = String(value)
            if (dsCache && dsCache.has(datasetName)) {
                rawBody = dsCache
                    .get(datasetName)
                    .filter((item) => {
                        const vals = item?.properties ? item.properties : item || {}
                        const jv = getProp(vals, datasetJoinKey)
                        return jv != null && String(jv) === targetStr
                    })
            } else {
                const res = await fetchFn(`${rootPath}/api/datasets/search`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'include',
                    body: JSON.stringify({
                        layer: datasetName,
                        key: datasetJoinKey,
                        value: targetStr,
                    }),
                })
                if (!res.ok) {
                    throw new Error(`Dataset search failed (${res.status})`)
                }
                const payload = await res.json()
                if (payload?.status !== 'success' || !Array.isArray(payload.body)) {
                    return { kind: 'table', rows: [], totalCount: 0 }
                }
                rawBody = payload.body
            }
        } else if (dsCache && dsCache.has(datasetName)) {
            rawBody = dsCache.get(datasetName)
        } else {
            const url = `${rootPath}/api/datasets/download?layer=${encodeURIComponent(
                datasetName
            )}`
            const res = await fetchFn(url, { credentials: 'include' })
            if (!res.ok) {
                throw new Error(`Dataset download failed (${res.status})`)
            }
            const payload = await res.json()
            if (payload?.status !== 'success' || !Array.isArray(payload.body)) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
            rawBody = payload.body
            if (dsCache) dsCache.set(datasetName, rawBody)
        }

        const featureByJoinVal = new Map()
        if (featureJoinKey && layerFeatures.length > 0) {
            for (const f of layerFeatures) {
                const jv = getProp(f?.properties, featureJoinKey)
                if (jv != null && !featureByJoinVal.has(String(jv))) {
                    featureByJoinVal.set(String(jv), f)
                }
            }
        }

        const activeMapColor =
            scope === 'feature'
                ? ctx.activeFeature?._mapColor ||
                  ctx.activeFeature?.properties?.style?.fillColor ||
                  ctx.activeFeature?.properties?.style?.color ||
                  null
                : null

        const buildDatasetRow = (item, idx) => {
            const values = item?.properties ? item.properties : item || {}
            const joinVal =
                datasetJoinKey != null
                    ? getProp(values, datasetJoinKey)
                    : null
            const linkedFeature =
                item?.type === 'Feature'
                    ? item
                    : (joinVal != null
                          ? featureByJoinVal.get(String(joinVal))
                          : null) ||
                      (scope === 'feature' ? ctx.activeFeature : null) ||
                      null
            const rowMapColor =
                linkedFeature?._mapColor ||
                linkedFeature?.properties?.style?.fillColor ||
                linkedFeature?.properties?.style?.color ||
                activeMapColor
            const idVal =
                getProp(values, config.idField) ??
                (datasetJoinKey ? joinVal : null)
            return {
                values,
                feature: linkedFeature,
                featureId: idVal != null ? String(idVal) : String(idx),
                ...(rowMapColor ? { mapColor: rowMapColor } : {}),
            }
        }

        const allRawRows = []
        const filteredRawRows = []
        for (let idx = 0; idx < rawBody.length; idx++) {
            const item = rawBody[idx]
            const values = item?.properties ? item.properties : item || {}
            const joinVal =
                datasetJoinKey != null
                    ? getProp(values, datasetJoinKey)
                    : null
            const row = buildDatasetRow(item, idx)
            if (scope === 'viewport') allRawRows.push(row)
            if (inViewJoinValues) {
                if (joinVal == null || !inViewJoinValues.has(String(joinVal))) {
                    continue
                }
            }
            filteredRawRows.push(row)
        }
        const rows = applyTemporalFilter(filteredRawRows, config, ctx.timeState)
        const allRows =
            scope === 'viewport'
                ? applyTemporalFilter(allRawRows, config, ctx.timeState)
                : null
        const totalCount = allRows ? allRows.length : rawBody.length
        if (config.hierarchyFields) {
            const root = buildHierarchyFromRows(rows, config)
            return { kind: 'tree', root, rows, allRows, totalCount }
        }
        return { kind: 'table', rows, allRows, totalCount }
    }

    if (source === 'geodataset') {
        if (scope === 'feature') {
            if (!ctx.activeFeature) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
            if (!config.idField) {
                const { _geodataset, ...baseProps } =
                    ctx.activeFeature.properties || {}
                const deferred = _geodataset?.results
                const localFeatures =
                    config.arrayProperty !== '_geodataset.results' &&
                    Array.isArray(deferred) &&
                    deferred.length > 0
                        ? deferred.map((props) => ({
                              ...ctx.activeFeature,
                              properties: {
                                  ...baseProps,
                                  ...(props && typeof props === 'object'
                                      ? props
                                      : {}),
                              },
                          }))
                        : [ctx.activeFeature]
                const rawRows = featuresToRows(localFeatures, config)
                const rows = applyTemporalFilter(rawRows, config, ctx.timeState)
                if (config.hierarchyFields) {
                    const root = buildHierarchyFromRows(rows, config)
                    return { kind: 'tree', root, rows, totalCount: rows.length }
                }
                return { kind: 'table', rows, totalCount: rows.length }
            }
            const idVal = getActiveFeatureIdValue(ctx.activeFeature, config.idField)
            if (idVal == null) {
                return { kind: 'table', rows: [], totalCount: 0 }
            }
        }
        if (!fetchFn) {
            throw new Error('fetch is not available for geodataset acquisition')
        }
        const url = buildGeodatasetUrl(config, { ...ctx, rootPath })
        const res = await fetchFn(url, { credentials: 'include' })
        if (!res.ok) {
            throw new Error(`Geodataset query failed (${res.status})`)
        }
        const geojson = await res.json()
        const rawFeatures = Array.isArray(geojson?.features) ? geojson.features : []
        const layerFeatures = Array.isArray(ctx.layerFeatures) ? ctx.layerFeatures : []
        const colorById = new Map()
        let fallbackLayerColor = null
        for (const lf of layerFeatures) {
            const mc =
                lf?._mapColor ||
                lf?.properties?.style?.fillColor ||
                lf?.properties?.style?.color ||
                null
            if (!mc) continue
            if (!fallbackLayerColor) fallbackLayerColor = mc
            const fid = getFeatureId(lf, config.idField)
            if (fid != null) colorById.set(String(fid), mc)
        }
        const features =
            colorById.size > 0 || fallbackLayerColor
                ? rawFeatures.map((f) => {
                      const fid = getFeatureId(f, config.idField)
                      const mc =
                          f?._mapColor ||
                          (fid != null ? colorById.get(String(fid)) : null) ||
                          fallbackLayerColor
                      return mc ? { ...f, _mapColor: mc } : f
                  })
                : rawFeatures
        const rawRows = featuresToRows(features, config)
        const rows = applyTemporalFilter(rawRows, config, ctx.timeState)
        const totalCount = rows.length
        if (config.hierarchyFields) {
            const root = buildHierarchyFromRows(rows, config)
            return { kind: 'tree', root, rows, totalCount }
        }
        return { kind: 'table', rows, totalCount }
    }

    return { kind: 'table', rows: [] }
}
