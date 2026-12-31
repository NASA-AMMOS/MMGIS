import $ from 'jquery'
import * as moment from 'moment'
import F_ from '../Formulae_/Formulae_'
import L_ from '../Layers_/Layers_'
import Map_ from '../Map_/Map_'
import calls from '../../../pre/calls'

const TIER1_THRESHOLD = 200
const TIER2_THRESHOLD = 25
const DEFAULT_MAX_HEIGHT = 240
// Tall enough for the Inspector's item view (title, 3 rows, action buttons)
const MIN_AUTO_HEIGHT = 158
// Point marks closer than this (% of the timeline) are drawn as one stacked mark
const STACK_PCT = 0.6
const MAX_REMOTE_CACHE = 120
const REMOTE_ERROR_COOLDOWN_MS = 4000
const REMOTE_MAX_TRIES = 3
const MIN_LEFT_RAIL_WIDTH = 165

function _escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
}

function _toMs(val) {
    if (val == null) return NaN
    if (val instanceof Date) return val.getTime()
    if (typeof val === 'number') return val
    return Date.parse(val)
}

function _parseTimeVal(val) {
    if (val == null || val === '') return null
    if (typeof val === 'number') {
        if (!Number.isFinite(val)) return null
        // Scale epoch seconds (1e8..1e11) to ms just like numeric strings
        if (val > 1e8 && val < 1e11) return val * 1000
        return val
    }
    const num = Number(val)
    if (Number.isFinite(num) && String(val).trim() !== '') {
        // Treat small integers (< 1e11) as seconds only if > 1e8, otherwise ms
        if (num > 1e11) return num
        if (num > 1e8) return num * 1000
    }
    const ts = new Date(val).getTime()
    return Number.isFinite(ts) ? ts : null
}

function _contrastTextColor(cssColor) {
    if (!cssColor || typeof cssColor !== 'string') return '#0b1117'
    const c = cssColor.trim()
    let r = 0,
        g = 0,
        b = 0
    const hex3 = /^#([0-9a-f]{3})$/i.exec(c)
    const hex6 = /^#([0-9a-f]{6})$/i.exec(c)
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c)
    if (hex3) {
        r = parseInt(hex3[1][0] + hex3[1][0], 16)
        g = parseInt(hex3[1][1] + hex3[1][1], 16)
        b = parseInt(hex3[1][2] + hex3[1][2], 16)
    } else if (hex6) {
        r = parseInt(hex6[1].slice(0, 2), 16)
        g = parseInt(hex6[1].slice(2, 4), 16)
        b = parseInt(hex6[1].slice(4, 6), 16)
    } else if (rgb) {
        r = parseInt(rgb[1], 10)
        g = parseInt(rgb[2], 10)
        b = parseInt(rgb[3], 10)
    } else {
        return '#0b1117'
    }
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return lum < 0.52 ? '#ffffff' : '#0b1117'
}

function _isGeodatasetLayer(layerObj) {
    const url = layerObj?.url || ''
    return typeof url === 'string' && url.startsWith('geodatasets:')
}

function _geodatasetName(layerObj) {
    const url = layerObj?.url || ''
    return url.replace(/^geodatasets:/, '').split('?')[0]
}

function _featureDisplayName(feature, layerObj, fallbackIdx) {
    const props = feature?.properties || {}
    const useKey = layerObj?.variables?.useKeyAsName
    if (useKey) {
        const v = F_.getIn(props, useKey)
        if (v != null && v !== '') return String(v)
    }
    return String(
        props.name ??
            props.Name ??
            props.title ??
            props.Title ??
            props.id ??
            feature?.id ??
            `Feature #${fallbackIdx + 1}`
    )
}

function _formatShortSpan(s, e) {
    if (s == null && e == null) return '—'
    const ms = s != null ? s : e
    const me = e != null ? e : s
    const fmtFull = (ts) => moment.utc(ts).format('YYYY-MM-DD HH:mm')
    if (ms === me || Math.abs(me - ms) < 60000) return fmtFull(ms)
    const sm = moment.utc(ms)
    const em = moment.utc(me)
    if (sm.year() === em.year()) {
        return `${sm.format('MMM D')} → ${em.format('MMM D, YYYY')}`
    }
    return `${sm.format('MMM D, YYYY')} → ${em.format('MMM D, YYYY')}`
}

function _formatDuration(s, e) {
    if (s == null || e == null || Math.abs(e - s) < 1000) return 'Point event'
    const diff = Math.abs(e - s)
    if (diff < 60000) return `${Math.round(diff / 1000)}s`
    if (diff < 3600000) return `${(diff / 60000).toFixed(1)}m`
    if (diff < 86400000) return `${(diff / 3600000).toFixed(1)}h`
    return `${(diff / 86400000).toFixed(1)}d`
}

function _packLanes(items) {
    const sorted = [...items].sort((a, b) => a.sPct - b.sPct)
    const laneEnds = []
    const placed = []
    sorted.forEach((it) => {
        const minW = Math.max(it.ePct - it.sPct, 0.8)
        let lane = laneEnds.findIndex((end) => end + 0.4 <= it.sPct)
        if (lane === -1) {
            lane = laneEnds.length
            laneEnds.push(it.sPct + minW)
        } else {
            laneEnds[lane] = it.sPct + minW
        }
        placed.push({ ...it, lane })
    })
    return { placed, laneCount: Math.max(1, laneEnds.length) }
}

const TimeUITracks = {
    _timeUI: null,
    _expandedLayers: new Set(),
    _pinnedLayers: new Set(),
    _inViewOnly: false,
    _hasDataOnly: false,
    _searchQuery: '',
    _hoveredKey: null,
    _selectedKey: null,
    _highlightedLeafletLayer: null,
    _highlightedOrigStyle: null,
    _remoteCache: new Map(), // key -> { mode, total, times, features, fetchedAt }
    _remoteInflight: new Set(),
    _remoteDebounceTimer: null,
    _remotePending: new Map(), // cacheKey -> { name, layerObj, winStart, winEnd, bounds }
    _remoteErrors: new Map(), // cacheKey -> { at, tries, message }; retried up to REMOTE_MAX_TRIES
    _remoteRetryTimer: null,
    _localParseCache: new Map(), // name -> { srcRef, len, startProp, endProp, parsed }
    _loadedIndexCache: new Map(), // name -> { group, index: { byId, byName } }
    _renderRaf: null,
    _renderThrottleTimer: null,
    _lastRenderAt: 0,
    _delegatedRoot: null,
    _mapViewportBound: false,
    _mapViewportTimer: null,
    _hoverClearTimer: null,
    _windowResizeBound: false,
    _layerReloadBound: false,
    _lastSummary: null,
    _lastExpandableNames: null,
    _customHeight: null,
    _itemIndex: new Map(), // key -> { layerName, layerColor, item }

    init(timeUI) {
        this._timeUI = timeUI
        this._bindMapViewportSync()
        this._bindWindowResizeClamp()
        this._bindLayerReloadSync()
    },

    _setRemoteCache(key, value) {
        if (this._remoteCache.has(key)) {
            this._remoteCache.delete(key)
        }
        this._remoteCache.set(key, value)
        while (this._remoteCache.size > MAX_REMOTE_CACHE) {
            const oldestKey = this._remoteCache.keys().next().value
            this._remoteCache.delete(oldestKey)
        }
    },

    _bindMapViewportSync() {
        if (this._mapViewportBound) return
        const tryBind = () => {
            if (this._mapViewportBound) return
            if (Map_?.map && typeof Map_.map.on === 'function') {
                this._mapViewportBound = true
                const onMove = () => {
                    if (!this._inViewOnly) return
                    if (
                        !this._timeUI?.expanded ||
                        this._timeUI?._expandedTab !== 'tracks'
                    )
                        return
                    clearTimeout(this._mapViewportTimer)
                    this._mapViewportTimer = setTimeout(() => {
                        this._remoteErrors.clear()
                        this.render()
                    }, 220)
                }
                Map_.map.on('moveend zoomend', onMove)
            }
        }
        tryBind()
        if (!this._mapViewportBound) {
            setTimeout(tryBind, 1500)
        }
    },

    _bindWindowResizeClamp() {
        if (this._windowResizeBound || typeof window === 'undefined') return
        this._windowResizeBound = true
        window.addEventListener('resize', () => {
            if (this._customHeight != null) {
                const maxH = Math.max(110, Math.round(window.innerHeight * 0.62))
                if (this._customHeight > maxH) {
                    this._customHeight = maxH
                    const split = document.querySelector(
                        '#mmgisTimeUITracksRoot .mmgisTracksSplit'
                    )
                    if (split) split.style.height = `${maxH}px`
                }
            }
        })
    },

    _bindLayerReloadSync() {
        if (this._layerReloadBound || typeof document === 'undefined') return
        this._layerReloadBound = true
        document.addEventListener('layersToolLayerDataLoaded', (ev) => {
            const layerName = ev?.detail?.layerName
            if (!layerName) return
            this.invalidateLayer(layerName)
            if (
                this._timeUI?.expanded &&
                this._timeUI?._expandedTab === 'tracks'
            ) {
                this.renderThrottled()
            }
        })
    },

    renderThrottled() {
        const now = Date.now()
        const elapsed = now - this._lastRenderAt
        if (elapsed >= 60) {
            if (this._renderRaf) cancelAnimationFrame(this._renderRaf)
            this._renderRaf = requestAnimationFrame(() => {
                this._renderRaf = null
                this.render()
            })
        } else if (!this._renderThrottleTimer) {
            this._renderThrottleTimer = setTimeout(() => {
                this._renderThrottleTimer = null
                this.render()
            }, 60 - elapsed)
        }
    },

    getActiveTimeLayers() {
        const list = []
        const data = L_?.layers?.data || {}
        const on = L_?.layers?.on || {}
        Object.keys(data).forEach((name) => {
            const layerObj = data[name]
            if (
                layerObj != null &&
                layerObj.time?.enabled === true &&
                on[name] === true
            ) {
                list.push({
                    name,
                    displayName: layerObj.display_name || layerObj.name || name,
                    layerObj,
                    pinned: this._pinnedLayers.has(name),
                })
            }
        })
        // Pinned layers float to top, preserving original order otherwise
        list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
        return list
    },

    _getMapBounds() {
        try {
            if (Map_?.map && typeof Map_.map.getBounds === 'function') {
                return Map_.map.getBounds()
            }
        } catch (_e) {
            // ignore
        }
        return null
    },

    _isLeafletLayerInBounds(leafletLayer, bounds) {
        if (!bounds || !leafletLayer) return true
        try {
            if (typeof leafletLayer.getBounds === 'function') {
                return bounds.intersects(leafletLayer.getBounds())
            }
            if (typeof leafletLayer.getLatLng === 'function') {
                return bounds.contains(leafletLayer.getLatLng())
            }
        } catch (_e) {
            return true
        }
        return true
    },

    _isFeatureGeomInBounds(feature, bounds) {
        if (!bounds || !feature?.geometry?.coordinates) return true
        const coords = feature.geometry.coordinates
        let minLon = Infinity
        let maxLon = -Infinity
        let minLat = Infinity
        let maxLat = -Infinity
        const scan = (c) => {
            if (!Array.isArray(c) || c.length === 0) return
            if (typeof c[0] === 'number' && typeof c[1] === 'number') {
                if (c[0] < minLon) minLon = c[0]
                if (c[0] > maxLon) maxLon = c[0]
                if (c[1] < minLat) minLat = c[1]
                if (c[1] > maxLat) maxLat = c[1]
                return
            }
            for (let i = 0; i < c.length; i++) scan(c[i])
        }
        try {
            scan(coords)
            if (!Number.isFinite(minLon)) return true
            return (
                maxLon >= bounds.getWest() &&
                minLon <= bounds.getEast() &&
                maxLat >= bounds.getSouth() &&
                minLat <= bounds.getNorth()
            )
        } catch (_e) {
            return true
        }
    },

    _getParsedLocalFeatures(name, layerObj) {
        const startProp = layerObj.time?.startProp
        const endProp = layerObj.time?.endProp
        const leafletGroup = L_?.layers?.layer?.[name]
        const unfilteredSrc =
            L_?._localTimeFilterCache?.[name]?.features ||
            leafletGroup?._sourceGeoJSON?.features ||
            null

        if (unfilteredSrc) {
            const cached = this._localParseCache.get(name)
            if (
                cached &&
                cached.srcRef === unfilteredSrc &&
                cached.len === unfilteredSrc.length &&
                cached.startProp === startProp &&
                cached.endProp === endProp
            ) {
                return cached.parsed
            }
            const parsed = []
            for (let idx = 0; idx < unfilteredSrc.length; idx++) {
                const feature = unfilteredSrc[idx]
                if (!feature) continue
                const props = feature.properties || {}
                const sRaw = startProp ? F_.getIn(props, startProp) : null
                const eRaw = endProp ? F_.getIn(props, endProp) : null
                let s = _parseTimeVal(sRaw)
                let e = _parseTimeVal(eRaw)
                if (s == null && e == null) continue
                if (s == null) s = e
                if (e == null) e = s
                parsed.push({
                    idx,
                    fid: feature.id ?? props.feature_id ?? props.id ?? null,
                    name: _featureDisplayName(feature, layerObj, idx),
                    start: s,
                    end: e,
                    isPoint: Math.abs(e - s) < 1000,
                    feature,
                })
            }
            this._localParseCache.set(name, {
                srcRef: unfilteredSrc,
                len: unfilteredSrc.length,
                startProp,
                endProp,
                parsed,
            })
            return parsed
        }
        return null
    },

    _extractLocalVectorItems(name, layerObj, winStart, winEnd, bounds) {
        const items = []
        const startProp = layerObj.time?.startProp
        const endProp = layerObj.time?.endProp
        const leafletGroup = L_?.layers?.layer?.[name]

        // Prefer unfiltered source GeoJSON (_localTimeFilterCache / _sourceGeoJSON)
        // so out-of-selection features across [winStart, winEnd] remain visible
        // and startProp-only layers work even if endProp is empty.
        const parsedUnfiltered = this._getParsedLocalFeatures(name, layerObj)
        if (parsedUnfiltered) {
            const viewOnly = Boolean(this._inViewOnly && bounds)
            const hits = []
            for (let i = 0; i < parsedUnfiltered.length; i++) {
                const p = parsedUnfiltered[i]
                if (p.end < winStart || p.start > winEnd) continue
                hits.push(p)
            }
            // Above the bins threshold only start/end are drawn: skip the Leaflet
            // sublayer lookup and the per-item objects
            if (!viewOnly && hits.length > TIER1_THRESHOLD) return hits
            const loaded = this._indexLoadedLeafletLayers(name, layerObj)
            const matches = []
            const kept = []
            for (let i = 0; i < hits.length; i++) {
                const p = hits[i]
                const match =
                    (p.fid != null && loaded.byId.get(String(p.fid))) ||
                    loaded.byName.get(p.name) ||
                    null
                if (viewOnly) {
                    if (match?.leafletLayer) {
                        if (
                            !this._isLeafletLayerInBounds(
                                match.leafletLayer,
                                bounds
                            )
                        )
                            continue
                    } else if (!this._isFeatureGeomInBounds(p.feature, bounds)) {
                        continue
                    }
                }
                kept.push(p)
                matches.push(match)
            }
            if (kept.length > TIER1_THRESHOLD) return kept
            for (let i = 0; i < kept.length; i++) {
                const p = kept[i]
                const match = matches[i]
                items.push({
                    key: `${name}::${p.fid ?? p.idx}`,
                    id: p.fid ?? p.idx,
                    name: p.name,
                    start: p.start,
                    end: p.end,
                    isPoint: p.isPoint,
                    leafletLayer: match?.leafletLayer || null,
                    feature: p.feature,
                })
            }
            return items
        }

        const pushFeature = (feature, leafletLayer, idx) => {
            if (!feature) return
            if (this._inViewOnly && bounds && leafletLayer) {
                if (!this._isLeafletLayerInBounds(leafletLayer, bounds)) return
            }
            const props = feature.properties || {}
            const sRaw = startProp ? F_.getIn(props, startProp) : null
            const eRaw = endProp ? F_.getIn(props, endProp) : null
            let s = _parseTimeVal(sRaw)
            let e = _parseTimeVal(eRaw)
            if (s == null && e == null) return
            if (s == null) s = e
            if (e == null) e = s
            if (e < winStart || s > winEnd) return

            items.push({
                key: `${name}::${feature.id ?? idx}`,
                id: feature.id ?? idx,
                name: _featureDisplayName(feature, layerObj, idx),
                start: s,
                end: e,
                isPoint: Math.abs(e - s) < 1000,
                leafletLayer: leafletLayer || null,
                feature,
            })
        }

        if (leafletGroup && typeof leafletGroup.eachLayer === 'function') {
            let idx = 0
            leafletGroup.eachLayer((sub) => {
                if (sub?.feature) {
                    pushFeature(sub.feature, sub, idx++)
                } else if (typeof sub?.eachLayer === 'function') {
                    sub.eachLayer((nested) => {
                        if (nested?.feature) {
                            pushFeature(nested.feature, nested, idx++)
                        }
                    })
                }
            })
        }

        return items
    },

    _scheduleRemoteQueue() {
        clearTimeout(this._remoteDebounceTimer)
        this._remoteDebounceTimer = setTimeout(() => {
            this._remoteDebounceTimer = null
            const pending = Array.from(this._remotePending.entries())
            this._remotePending.clear()
            pending.forEach(([cacheKey, req]) => {
                if (
                    this._remoteCache.has(cacheKey) ||
                    this._remoteInflight.has(cacheKey)
                )
                    return
                this._executeRemoteFetch(cacheKey, req)
            })
        }, 180)
    },

    _recordRemoteError(cacheKey, message) {
        const tries = (this._remoteErrors.get(cacheKey)?.tries || 0) + 1
        if (this._remoteErrors.size >= MAX_REMOTE_CACHE) this._remoteErrors.clear()
        this._remoteErrors.set(cacheKey, {
            at: Date.now(),
            tries,
            message: typeof message === 'string' ? message : null,
        })
        this._scheduleRemoteRetry()
    },

    _scheduleRemoteRetry() {
        if (this._remoteRetryTimer) return
        const retryable = () =>
            Array.from(this._remoteErrors.values()).some(
                (e) => e.tries < REMOTE_MAX_TRIES
            )
        if (!retryable()) return
        this._remoteRetryTimer = setTimeout(() => {
            this._remoteRetryTimer = null
            if (
                this._timeUI?.expanded &&
                this._timeUI?._expandedTab === 'tracks'
            ) {
                this.render()
                this._scheduleRemoteRetry()
            }
        }, REMOTE_ERROR_COOLDOWN_MS + 100)
    },

    _executeRemoteFetch(cacheKey, { name, layerObj, winStart, winEnd, bounds }) {
        if (_isGeodatasetLayer(layerObj)) {
            this._remoteInflight.add(cacheKey)
            const params = {
                layer: _geodatasetName(layerObj),
                starttime: winStart,
                endtime: winEnd,
                bins: 60,
                maxFeatures: TIER1_THRESHOLD,
            }
            if (layerObj.variables?.useKeyAsName) {
                params.nameProp = layerObj.variables.useKeyAsName
            }
            if (this._inViewOnly && bounds) {
                params.minx = bounds.getWest()
                params.miny = bounds.getSouth()
                params.maxx = bounds.getEast()
                params.maxy = bounds.getNorth()
            }
            calls.api(
                'geodatasets_times',
                params,
                (res) => {
                    this._remoteInflight.delete(cacheKey)
                    if (res?.status === 'failure') {
                        this._recordRemoteError(cacheKey, res.message)
                        this.renderThrottled()
                        return
                    }
                    this._remoteErrors.delete(cacheKey)
                    const body = res?.body || {
                        mode: 'bins',
                        total: 0,
                        times: [],
                        features: [],
                    }
                    this._setRemoteCache(cacheKey, body)
                    this.renderThrottled()
                },
                (res) => {
                    // Never poison _remoteCache on errors or HTTP 429
                    this._remoteInflight.delete(cacheKey)
                    this._recordRemoteError(cacheKey, res?.message)
                    this.renderThrottled()
                }
            )
            return
        }
    },

    _fetchRemoteTrack(name, layerObj, winStart, winEnd, bounds) {
        const bboxKey =
            this._inViewOnly && bounds
                ? `${bounds.getWest().toFixed(3)},${bounds.getSouth().toFixed(3)},${bounds.getEast().toFixed(3)},${bounds.getNorth().toFixed(3)}`
                : 'all'
        // Quantize window bounds to nearest second to avoid cache-key churn on sub-ms zooms
        const qStart = Math.floor(winStart / 1000) * 1000
        const qEnd = Math.ceil(winEnd / 1000) * 1000
        const cacheKey = `${name}|${qStart}|${qEnd}|${bboxKey}`
        const cached = this._remoteCache.get(cacheKey)
        if (cached) return cached

        if (this._remoteInflight.has(cacheKey)) {
            return { loading: true, mode: 'bins', total: 0, times: [], features: [] }
        }
        const failed = this._remoteErrors.get(cacheKey)
        if (
            failed &&
            (failed.tries >= REMOTE_MAX_TRIES ||
                Date.now() - failed.at < REMOTE_ERROR_COOLDOWN_MS)
        ) {
            return {
                loading: false,
                mode: 'bins',
                total: 0,
                times: [],
                features: [],
                error: failed.message || 'Request failed',
            }
        }

        if (_isGeodatasetLayer(layerObj)) {
            // Replace any older pending fetch for this same layer so rapid zoom only fires the latest window
            for (const [k, v] of this._remotePending.entries()) {
                if (v.name === name && k !== cacheKey) {
                    this._remotePending.delete(k)
                }
            }
            this._remotePending.set(cacheKey, {
                name,
                layerObj,
                winStart: qStart,
                winEnd: qEnd,
                bounds,
            })
            this._scheduleRemoteQueue()
            return { loading: true, mode: 'bins', total: 0, times: [], features: [] }
        }

        return null
    },

    _indexLoadedLeafletLayers(name, layerObj) {
        const byId = new Map()
        const byFeatureId = new Map()
        const byRowIdx = new Map()
        const byName = new Map()
        const leafletGroup = L_?.layers?.layer?.[name]
        if (!leafletGroup || typeof leafletGroup.eachLayer !== 'function') {
            return { byId, byFeatureId, byRowIdx, byName }
        }
        // Reuse the index until the group's sublayers change
        // (the count covers groups that do not fire layeradd/layerremove)
        const count =
            typeof leafletGroup.getLayers === 'function'
                ? leafletGroup.getLayers().length
                : -1
        const cached = this._loadedIndexCache.get(name)
        if (cached && cached.group === leafletGroup && cached.count === count)
            return cached.index
        if (typeof leafletGroup.once === 'function') {
            this._loadedIndexCache.set(name, {
                group: leafletGroup,
                count,
                index: { byId, byFeatureId, byRowIdx, byName },
            })
            leafletGroup.once('layeradd layerremove', () => {
                if (this._loadedIndexCache.get(name)?.group === leafletGroup)
                    this._loadedIndexCache.delete(name)
            })
        }
        let idx = 0
        const visit = (sub) => {
            const feat = sub?.feature
            if (feat) {
                const props = feat.properties || {}
                const entry = { leafletLayer: sub, feature: feat }
                if (props.feature_id != null)
                    byFeatureId.set(String(props.feature_id), entry)
                if (props._?.idx != null)
                    byRowIdx.set(String(props._.idx), entry)
                const fid = feat.id ?? props.feature_id ?? props.id
                if (fid != null) byId.set(String(fid), entry)
                const dName = _featureDisplayName(feat, layerObj, idx++)
                if (dName) byName.set(dName, entry)
            } else if (typeof sub?.eachLayer === 'function') {
                sub.eachLayer(visit)
            }
        }
        leafletGroup.eachLayer(visit)
        return { byId, byFeatureId, byRowIdx, byName }
    },

    _buildTrackData(layerEntry, winStart, winEnd, bounds) {
        const { name, displayName, layerObj, color, pinned, coverage, exact } =
            layerEntry
        const hasLocalFeatureProps =
            Boolean(layerObj.time?.startProp || layerObj.time?.endProp) &&
            (layerObj.time?.type === 'local' || !_isGeodatasetLayer(layerObj))

        // Per-feature times of a GeoDataset come from its /times endpoint
        if (_isGeodatasetLayer(layerObj)) {
            const remote = this._fetchRemoteTrack(
                name,
                layerObj,
                winStart,
                winEnd,
                bounds
            )
            if (remote) {
                const loaded = this._indexLoadedLeafletLayers(name, layerObj)
                const items = (remote.features || []).map((f, idx) => {
                    const s = f.start_time ?? f.end_time
                    const e = f.end_time ?? f.start_time
                    const itemName = f.name || `Feature #${f.id ?? idx + 1}`
                    const match =
                        (f.feature_id != null &&
                            loaded.byFeatureId.get(String(f.feature_id))) ||
                        (f.id != null && loaded.byRowIdx.get(String(f.id))) ||
                        loaded.byName.get(itemName) ||
                        null
                    return {
                        key: `${name}::${f.feature_id ?? f.id ?? idx}`,
                        id: f.feature_id ?? f.id ?? idx,
                        name: itemName,
                        start: s,
                        end: e,
                        isPoint: Math.abs(e - s) < 1000,
                        leafletLayer: match?.leafletLayer || null,
                        feature: match?.feature || null,
                    }
                })
                return {
                    name,
                    displayName,
                    layerObj,
                    color,
                    pinned,
                    coverage,
                    loading: !!remote.loading,
                    error: remote.error || null,
                    binning: remote.binning || null,
                    total: remote.total || items.length,
                    mode:
                        remote.mode === 'features' && items.length <= TIER1_THRESHOLD
                            ? items.length <= TIER2_THRESHOLD
                                ? 'rows'
                                : 'packed'
                            : 'bins',
                    times: remote.times || [],
                    items,
                }
            }
        }

        // A layer whose type says when it has data (time.availability) has
        // no features to list: its row is its coverage lane, which TimeUI
        // keeps (cached per year, retried on failure)
        if (exact) {
            return {
                name,
                displayName,
                layerObj,
                color,
                pinned,
                coverage,
                loading: false,
                error: null,
                total: coverage?.days || 0,
                mode: 'coverage',
                times: [],
                items: [],
            }
        }

        // Local feature layer (or loaded requery layer fallback)
        const items = hasLocalFeatureProps
            ? this._extractLocalVectorItems(name, layerObj, winStart, winEnd, bounds)
            : []
        const total = items.length
        let mode = 'rows'
        if (total > TIER1_THRESHOLD) mode = 'bins'
        else if (total > TIER2_THRESHOLD) mode = 'packed'

        // Compute bins if Tier 1
        let times = []
        if (mode === 'bins' && total > 0) {
            const NUM = 48
            const span = Math.max(1, winEnd - winStart)
            const counts = new Array(NUM).fill(0)
            const binOf = (ts) =>
                Math.min(
                    NUM - 1,
                    Math.max(0, Math.floor(((ts - winStart) / span) * NUM))
                )
            // A feature counts in every bin it overlaps
            items.forEach((it) => {
                const last = binOf(it.end)
                for (let bi = binOf(it.start); bi <= last; bi++) counts[bi]++
            })
            times = counts
                .map((n, bi) => ({
                    t: winStart + ((bi + 0.5) / NUM) * span,
                    n,
                }))
                .filter((b) => b.n > 0)
        }

        return {
            name,
            displayName,
            layerObj,
            color,
            pinned,
            coverage,
            loading: false,
            binning: 'overlap',
            total,
            mode,
            times,
            items,
        }
    },

    highlightMapFeature(item) {
        this.clearMapHighlight()
        const ll = item?.leafletLayer
        // The selected feature keeps its selection styling
        if (!ll || L_.activeFeature?.layer === ll) return
        try {
            if (typeof ll.setStyle === 'function') {
                this._highlightedLeafletLayer = ll
                this._highlightedOrigStyle = {
                    weight: ll.options?.weight,
                    color: ll.options?.color,
                    fillOpacity: ll.options?.fillOpacity,
                    radius: ll.options?.radius,
                }
                ll.setStyle({
                    weight: Math.max((Number(ll.options?.weight) || 2) + 3, 5),
                    color: '#ffffff',
                    fillOpacity: 0.9,
                })
                if (typeof ll.bringToFront === 'function') ll.bringToFront()
            } else if (ll._icon) {
                this._highlightedLeafletLayer = ll
                ll._icon.classList.add('mmgisTimeUITrackMapHighlight')
            }
        } catch (_e) {
            // ignore
        }
    },

    clearMapHighlight() {
        const ll = this._highlightedLeafletLayer
        if (!ll) return
        try {
            if (
                this._highlightedOrigStyle &&
                typeof ll.setStyle === 'function'
            ) {
                ll.setStyle(this._highlightedOrigStyle)
                // L_.highlight paints the selection without keeping it in
                // layer.options, so restoring from options would erase it
                if (L_.activeFeature?.layer === ll) L_.highlight(ll)
            } else if (ll._icon) {
                ll._icon.classList.remove('mmgisTimeUITrackMapHighlight')
            }
        } catch (_e) {
            // ignore
        }
        this._highlightedLeafletLayer = null
        this._highlightedOrigStyle = null
    },

    panToItem(item) {
        const ll = item?.leafletLayer
        if (!ll || !Map_?.map) return
        try {
            if (typeof ll.getBounds === 'function') {
                Map_.map.fitBounds(ll.getBounds(), {
                    maxZoom: Math.max(Map_.map.getZoom(), 14),
                    padding: [40, 40],
                })
            } else if (typeof ll.getLatLng === 'function') {
                Map_.map.panTo(ll.getLatLng())
            }
        } catch (_e) {
            // ignore
        }
    },

    snapToItem(item) {
        if (!item || !this._timeUI) return
        const ui = this._timeUI
        const s = item.start
        const e = item.end
        if (s == null && e == null) return
        const isPointMode = ui.modes[ui.modeIndex] === 'Point'
        if (ui.now) ui.toggleTimeNow(false)
        if (isPointMode) {
            const winStart = _toMs(ui._timelineStartTimestamp)
            const winEnd = _toMs(ui._timelineEndTimestamp)
            let target
            if (s != null && e != null && !item.isPoint) {
                const visStart =
                    Number.isFinite(winStart) && winStart <= e
                        ? Math.max(s, winStart)
                        : s
                const visEnd =
                    Number.isFinite(winEnd) && winEnd >= s
                        ? Math.min(e, winEnd)
                        : e
                target =
                    visEnd >= visStart
                        ? Math.round((visStart + visEnd) / 2)
                        : Math.round((s + e) / 2)
            } else {
                target = s ?? e
            }
            if (
                !Number.isFinite(winStart) ||
                !Number.isFinite(winEnd) ||
                target <= winStart ||
                target >= winEnd
            ) {
                const halfSpan =
                    Number.isFinite(winStart) &&
                    Number.isFinite(winEnd) &&
                    winEnd > winStart
                        ? Math.round((winEnd - winStart) / 2)
                        : 1800000
                ui._drawTimeLine(target - halfSpan, target + halfSpan)
            }
            const targetIso = new Date(target).toISOString()
            ui.updateTimes(null, targetIso, targetIso)
        } else {
            const pad = item.isPoint ? 1800000 : Math.max(60000, (e - s) * 0.05)
            const targetStart = new Date(s - pad).toISOString()
            const targetEnd = new Date(e + pad).toISOString()
            ui.updateTimes(targetStart, targetEnd, targetEnd)
        }
        ui._remakeTimeSlider(true)
    },

    syncRailWidths() {
        const tlEl = document.getElementById('mmgisTimeUITimeline')
        const splitEl = document.querySelector(
            '#mmgisTimeUITracksRoot .mmgisTracksSplit'
        )
        const scrollEl = document.querySelector(
            '#mmgisTimeUITracksRoot .mmgisTracksScroll'
        )
        const insp = document.getElementById('mmgisTimeUITracksInspector')
        if (!tlEl || !splitEl) return

        const tlRect = tlEl.getBoundingClientRect()
        const splitRect = splitEl.getBoundingClientRect()
        if (tlRect.width <= 0 || splitRect.width <= 0) return

        // Match left rail exactly to the timeline's left edge (with readable minimum)
        const lw = Math.max(
            MIN_LEFT_RAIL_WIDTH,
            Math.round(tlRect.left - splitRect.left)
        )
        // Compensate Inspector width for vertical scrollbar width so .mmgisTrackCanvas
        // aligns 1:1 pixel-for-pixel with #mmgisTimeUITimeline on BOTH left & right edges
        const sbW = scrollEl
            ? Math.max(0, scrollEl.offsetWidth - scrollEl.clientWidth)
            : 0
        const rw = Math.max(
            120,
            Math.round(splitRect.right - tlRect.right - sbW)
        )

        document
            .querySelectorAll('#mmgisTimeUITracksRoot .mmgisTrackLeft')
            .forEach((el) => {
                el.style.width = `${lw}px`
            })
        if (insp) insp.style.width = `${rw}px`
        // The toolbar sits over the top of the Inspector's column
        const tools = document.getElementById('mmgisTimeUIDrawerTools')
        if (tools) {
            tools.style.width = `${rw}px`
            if (insp) insp.style.paddingTop = `${tools.offsetHeight + 6}px`
        }
    },

    setCrosshair(pct) {
        const lines = document.querySelectorAll(
            '#mmgisTimeUITracksRoot .mmgisTrackCrosshair'
        )
        if (pct == null) {
            lines.forEach((el) => (el.style.opacity = '0'))
            return
        }
        lines.forEach((el) => {
            el.style.opacity = '0.75'
            el.style.left = `${pct}%`
        })
    },

    render() {
        const root = document.getElementById('mmgisTimeUITracksRoot')
        if (!root || !this._timeUI) return
        this._lastRenderAt = Date.now()
        this._bindRootDelegatedEvents(root)

        // Preserve vertical scroll position across re-renders (pin, expand, scrub)
        const prevScrollEl = root.querySelector('.mmgisTracksScroll')
        const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0

        const ui = this._timeUI
        const winStart = _toMs(ui._timelineStartTimestamp)
        const winEnd = _toMs(ui._timelineEndTimestamp)
        if (
            !Number.isFinite(winStart) ||
            !Number.isFinite(winEnd) ||
            winEnd <= winStart
        ) {
            root.innerHTML = `<div class="mmgisTracksEmpty">No active time window.</div>`
            return
        }

        const activeStart = _toMs(ui.removeOffset(ui._startTimestamp))
        const activeEnd =
            ui.play === true
                ? _toMs(ui.getCurrentTimestamp(true))
                : _toMs(ui.removeOffset(ui._endTimestamp))
        const isPointMode = ui.modes[ui.modeIndex] === 'Point'
        const span = winEnd - winStart
        const pct = (ts) =>
            Math.max(0, Math.min(100, ((ts - winStart) / span) * 100))

        const bandLeft = isPointMode ? pct(activeEnd) : pct(activeStart)
        const bandWidth = isPointMode
            ? 0
            : Math.max(0, pct(activeEnd) - pct(activeStart))
        const bandHtml = isPointMode
            ? `<div class="mmgisTrackBand mmgisTrackBandPoint" style="left:${bandLeft}%"></div>`
            : `<div class="mmgisTrackBand" style="left:${bandLeft}%;width:${bandWidth}%"></div>`

        // The layers' coverage (TimeUI's lanes): their colors, and where
        // each has data or only an advertised range
        const coverageRows = ui._coverageRowsFor(winStart, winEnd)
        const coverageByName = new Map(coverageRows.map((r) => [r.name, r]))
        const exactLayers = new Set(ui._pickerAvailabilityLayers())
        const rootStyle = getComputedStyle(document.documentElement)
        const allActive = this.getActiveTimeLayers().map((l) => ({
            ...l,
            color:
                rootStyle
                    .getPropertyValue(
                        `--coverage-${(coverageRows.slots.get(l.name) || 0) + 1}`
                    )
                    .trim() || 'var(--coverage-1)',
            coverage: coverageByName.get(l.name) || null,
            exact: exactLayers.has(l.name),
        }))
        const showSearch = allActive.length > 6
        const searchBar = document.getElementById('mmgisTracksSearchWrap')
        if (searchBar) {
            searchBar.style.display = showSearch ? 'inline-flex' : 'none'
        }
        if (!showSearch && this._searchQuery) {
            this._searchQuery = ''
            const searchInput = document.getElementById('mmgisTracksSearch')
            if (searchInput) searchInput.value = ''
        }

        const bounds = this._inViewOnly ? this._getMapBounds() : null
        const q = showSearch ? this._searchQuery.trim().toLowerCase() : ''

        this._itemIndex.clear()
        const trackModels = allActive
            .filter(
                (l) =>
                    !q ||
                    l.displayName.toLowerCase().includes(q) ||
                    l.name.toLowerCase().includes(q)
            )
            .map((l) => this._buildTrackData(l, winStart, winEnd, bounds))
            .filter(
                (t) =>
                    !this._hasDataOnly || t.total > 0 || t.loading || t.error
            )

        const isItemInActive = (it) => {
            if (isPointMode) {
                if (!it.isPoint && it.end > it.start) {
                    return it.start <= activeEnd && it.end >= activeEnd
                }
                return Math.abs(it.start - activeEnd) <= span * 0.03
            }
            return it.end >= activeStart && it.start <= activeEnd
        }

        const rowsHtml = []
        let totalInActive = 0
        let totalLoaded = 0

        if (trackModels.length === 0) {
            rowsHtml.push(
                `<div class="mmgisTracksEmpty">${
                    allActive.length === 0
                        ? 'Turn on a time-enabled layer in the Layers tool to see tracks here.'
                        : 'No layers match the current filter.'
                }</div>`
            )
        } else {
            trackModels.forEach((t) => {
                let inCount = 0
                if (t.mode === 'bins' && t.items.length === 0) {
                    // Count binned items whose bin timestamp falls in the active range
                    // 'overlap' bins count a feature once per bin it spans, so the
                    // busiest bin is used rather than a sum that would count it twice
                    inCount = t.times.reduce((acc, b) => {
                        const inRange = isPointMode
                            ? Math.abs(b.t - activeEnd) <= span * 0.03
                            : b.t >= activeStart && b.t <= activeEnd
                        if (!inRange) return acc
                        return t.binning === 'overlap'
                            ? Math.max(acc, b.n || 1)
                            : acc + (b.n || 1)
                    }, 0)
                } else {
                    inCount = t.items.filter(isItemInActive).length
                }
                totalInActive += inCount
                totalLoaded += t.total

                if (t.mode !== 'bins')
                    t.items.forEach((it) => {
                        this._itemIndex.set(it.key, {
                            layerName: t.displayName,
                            layerColor: t.color,
                            item: it,
                        })
                    })

                const canExpand = t.mode === 'rows' && t.items.length > 0
                const isExp = canExpand && this._expandedLayers.has(t.name)
                const barTextColor = _contrastTextColor(t.color)
                const cov = t.coverage
                const hasCoverage = cov != null && cov.kind !== 'unknown'
                const hasAvailabilitySource =
                    _isGeodatasetLayer(t.layerObj) ||
                    hasCoverage ||
                    Boolean(
                        t.layerObj.time?.startProp || t.layerObj.time?.endProp
                    )
                // The layer's coverage lane: all of a coverage-only row, a
                // strip under a feature row's marks
                let coverageHtml = ''
                if (hasCoverage) {
                    const lane = ui._coverageLane(cov, winStart, winEnd)
                    coverageHtml = `<div class="mmgisTimeUILane mmgisTrackCoverage ${
                        t.mode === 'coverage' ? 'main' : ''
                    }" style="--lane-color:${t.color}" title="${_escapeHtml(lane.tip)}">${lane.bars}</div>`
                }

                let marksHtml = ''
                if (t.loading) {
                    marksHtml = `<div class="mmgisTrackLoading">Loading availability…</div>`
                } else if (t.error) {
                    marksHtml = `<div class="mmgisTrackLoading mmgisTrackError"><i class="mdi mdi-alert-circle-outline mdi-14px"></i> Couldn't load availability: ${_escapeHtml(t.error)}</div>`
                } else if (t.mode === 'coverage') {
                    if (cov?.failed)
                        marksHtml = `<div class="mmgisTrackLoading mmgisTrackError"><i class="mdi mdi-alert-circle-outline mdi-14px"></i> Couldn't load availability; retrying</div>`
                    else if (!hasCoverage)
                        marksHtml = `<div class="mmgisTrackLoading">No availability info</div>`
                } else if (!hasAvailabilitySource && t.total === 0) {
                    marksHtml = `<div class="mmgisTrackLoading">No availability info</div>`
                } else if (t.mode === 'bins') {
                    const maxN = Math.max(
                        1,
                        ...t.times.map((b) => b.n || 1)
                    )
                    marksHtml = `<div class="mmgisTrackHeatmap">${t.times
                        .map((b) => {
                            const lp = pct(b.t)
                            const h = Math.max(18, Math.round((b.n / maxN) * 100))
                            const op = (0.28 + (b.n / maxN) * 0.72).toFixed(2)
                            return `<div class="mmgisTrackHmBin" style="left:${lp}%;height:${h}%;opacity:${op};background:${t.color}" title="${b.n} items around ${moment.utc(b.t).format('YYYY-MM-DD HH:mm')} UTC"></div>`
                        })
                        .join('')}</div>`
                } else if (t.mode === 'packed') {
                    const withPct = t.items.map((it) => ({
                        ...it,
                        sPct: pct(it.start),
                        ePct: pct(it.end),
                    }))
                    const { placed, laneCount } = _packLanes(withPct)
                    const maxLanes = Math.min(laneCount, 5)
                    const laneH = Math.max(3, Math.floor(18 / maxLanes))
                    marksHtml = placed
                        .map((it) => {
                            const top = 3 + (it.lane % maxLanes) * (laneH + 1)
                            const w = Math.max(it.ePct - it.sPct, 0.7)
                            const hl =
                                this._hoveredKey === it.key ? 'hovered' : ''
                            return `<div class="mmgisTrackPackedBar ${hl}" data-tkey="${_escapeHtml(it.key)}" style="left:${it.sPct}%;width:${w}%;top:${top}px;height:${laneH}px;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                        })
                        .join('')
                } else {
                    // Summary strip on collapsed/expanded header row
                    // Point marks at (nearly) the same time are drawn once, with a
                    // chevron under the diamond; clicking it expands the layer
                    const stacks = []
                    t.items
                        .filter((it) => it.isPoint)
                        .sort((a, b) => a.start - b.start)
                        .forEach((it) => {
                            const p = pct(it.start)
                            const top = stacks[stacks.length - 1]
                            if (top && p - top.pct <= STACK_PCT) top.items.push(it)
                            else stacks.push({ pct: p, items: [it] })
                        })
                    const stackOf = new Map()
                    stacks.forEach((st) =>
                        st.items.forEach((it) => stackOf.set(it.key, st))
                    )
                    marksHtml = t.items
                        .map((it) => {
                            const sP = pct(it.start)
                            const eP = pct(it.end)
                            const hl =
                                this._hoveredKey === it.key ? 'hovered' : ''
                            const sel =
                                this._selectedKey === it.key ? 'selected' : ''
                            if (it.isPoint) {
                                const st = stackOf.get(it.key)
                                if (st.items.length > 1) {
                                    if (st.items[0] !== it) return ''
                                    const keys = st.items.map((s) => s.key)
                                    const dP = Math.max(1.2, Math.min(98.8, st.pct))
                                    const stHl = keys.includes(this._hoveredKey) ? 'hovered' : ''
                                    const stSel = keys.includes(this._selectedKey) ? 'selected' : ''
                                    return `<div class="mmgisTrackDiamond stacked ${stHl} ${stSel}" data-tstack="${_escapeHtml(t.name)}" style="left:${dP}%;background:${t.color}" title="${st.items.length} items at this time — click to expand the layer"></div><i class="mdi mdi-chevron-down mmgisTrackStackChev" style="left:${dP}%"></i>`
                                }
                                const dP = Math.max(1.2, Math.min(98.8, sP))
                                return `<div class="mmgisTrackDiamond ${hl} ${sel}" data-tkey="${_escapeHtml(it.key)}" style="left:${dP}%;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                            }
                            return `<div class="mmgisTrackAvailBlock ${hl} ${sel}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;width:${Math.max(eP - sP, 0.7)}%;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                        })
                        .join('')
                }

                const badgeText = t.error
                    ? '!'
                    : !hasAvailabilitySource && t.total === 0
                        ? '—'
                        : t.mode === 'coverage'
                          ? cov?.kind === 'exact' && !cov.failed
                              ? `${cov.days}d`
                              : '—'
                          : t.mode === 'bins'
                          ? t.total >= 1000
                              ? `${(t.total / 1000).toFixed(1)}k`
                              : `${t.total}`
                          : `${inCount}/${t.total}`

                rowsHtml.push(`
                    <div class="mmgisTrackRow mmgisTrackLayerRow">
                        <div class="mmgisTrackLeft">
                            ${
                                canExpand
                                    ? `<button type="button" class="mmgisTrackChev" data-texp="${_escapeHtml(t.name)}" title="Expand / Collapse layer">${isExp ? '▾' : '▸'}</button>`
                                    : `<span class="mmgisTrackChevSpacer"></span>`
                            }
                            <button type="button" class="mmgisTrackPin ${t.pinned ? 'pinned' : ''}" data-tpin="${_escapeHtml(t.name)}" title="${t.pinned ? 'Unpin layer' : 'Pin layer to top'}">
                                <i class="mdi mdi-pin${t.pinned ? '' : '-outline'} mdi-14px"></i>
                            </button>
                            <span class="mmgisTrackDot" style="background:${t.color}"></span>
                            <span class="mmgisTrackName" title="${_escapeHtml(t.displayName)}">${_escapeHtml(t.displayName)}</span>
                            <span class="mmgisTrackBadge ${t.mode === 'bins' ? 'lod' : ''}">${badgeText}</span>
                        </div>
                        <div class="mmgisTrackCanvas">
                            ${coverageHtml}
                            ${bandHtml}
                            ${marksHtml}
                            <div class="mmgisTrackCrosshair"></div>
                        </div>
                    </div>
                `)

                if (isExp) {
                    t.items.forEach((it) => {
                        const sP = pct(it.start)
                        const eP = pct(it.end)
                        const isH = this._hoveredKey === it.key
                        const isS = this._selectedKey === it.key
                        const outside = !isItemInActive(it)
                        const dP = Math.max(1.2, Math.min(98.8, sP))
                        const mark = it.isPoint
                            ? `<div class="mmgisTrackDiamond ${isH ? 'hovered' : ''} ${isS ? 'selected' : ''}" data-tkey="${_escapeHtml(it.key)}" style="left:${dP}%;background:${t.color}"></div>`
                            : `<div class="mmgisTrackGanttBar ${isH ? 'hovered' : ''} ${isS ? 'selected' : ''} ${outside ? 'outside' : ''}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;width:${Math.max(eP - sP, 1.2)}%;background:${t.color};color:${barTextColor}">${_escapeHtml(it.name)}</div>`
                        rowsHtml.push(`
                            <div class="mmgisTrackRow mmgisTrackSubRow ${isH || isS ? 'highlighted' : ''}">
                                <div class="mmgisTrackLeft sub">
                                    <span class="mmgisTrackName" title="${_escapeHtml(it.name)}">${_escapeHtml(it.name)}</span>
                                </div>
                                <div class="mmgisTrackCanvas">
                                    ${bandHtml}
                                    ${mark}
                                    <div class="mmgisTrackCrosshair"></div>
                                </div>
                            </div>
                        `)
                    })
                }
            })
        }

        const durText = isPointMode
            ? 'Point Snapshot'
            : `${_formatDuration(activeStart, activeEnd)} Range`
        this._lastSummary = {
            layerCount: trackModels.length,
            totalInActive,
            totalLoaded,
            durText,
        }

        // Build Contextual Right Inspector
        const activeEntry =
            this._itemIndex.get(this._hoveredKey) ||
            this._itemIndex.get(this._selectedKey)
        const inspHtml = this._buildInspectorHtml(activeEntry, isItemInActive)

        // Auto-height up to DEFAULT_MAX_HEIGHT unless user drag-resized (always clamped to 62vh)
        const maxViewportH =
            typeof window !== 'undefined'
                ? Math.max(110, Math.round(window.innerHeight * 0.62))
                : 600
        if (this._customHeight != null && this._customHeight > maxViewportH) {
            this._customHeight = maxViewportH
        }
        const scrollH =
            this._customHeight != null
                ? `${this._customHeight}px`
                : `${Math.min(DEFAULT_MAX_HEIGHT, Math.max(MIN_AUTO_HEIGHT, rowsHtml.length * 29 + 10))}px`

        root.innerHTML = `
            <div class="mmgisTracksSplit" style="height:${scrollH}">
                <div class="mmgisTracksScroll">${rowsHtml.join('')}</div>
                <div class="mmgisTracksInspector" id="mmgisTimeUITracksInspector">${inspHtml}</div>
            </div>
        `

        const nextScrollEl = root.querySelector('.mmgisTracksScroll')
        if (nextScrollEl && prevScrollTop > 0) {
            nextScrollEl.scrollTop = prevScrollTop
        }

        this._syncExpandAllButton(trackModels)
        this.syncRailWidths()
        requestAnimationFrame(() => this.syncRailWidths())
    },

    _syncExpandAllButton(trackModels) {
        const expandable = trackModels.filter(
            (t) => t.mode === 'rows' && t.items.length > 0
        )
        this._lastExpandableNames = expandable.map((t) => t.name)
        const btn = document.getElementById('mmgisTracksExpandAllBtn')
        if (!btn) return
        const allExpanded =
            expandable.length > 0 &&
            expandable.every((t) => this._expandedLayers.has(t.name))
        const label = allExpanded ? 'Collapse All layers' : 'Expand All layers'
        btn.title = label
        btn.setAttribute('aria-label', label)
        btn.setAttribute('aria-pressed', allExpanded ? 'true' : 'false')
        btn.classList.toggle('active', allExpanded)
        const icon = btn.querySelector('i')
        if (icon) {
            icon.classList.toggle('mdi-unfold-more-horizontal', !allExpanded)
            icon.classList.toggle('mdi-unfold-less-horizontal', allExpanded)
        }
    },

    _buildInspectorHtml(activeEntry, isItemInActive) {
        if (activeEntry) {
            const it = activeEntry.item
            const inAct = isItemInActive(it)
            return `
                <div class="mmgisInspEyebrow">
                    <span class="mmgisTrackDot" style="background:${activeEntry.layerColor}"></span>
                    <span>${_escapeHtml(activeEntry.layerName)}</span>
                </div>
                <div class="mmgisInspTitle" title="${_escapeHtml(it.name)}">${_escapeHtml(it.name)}</div>
                <div class="mmgisInspKv"><span>Time</span><strong>${_formatShortSpan(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Duration</span><strong>${_formatDuration(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Status</span><strong class="${inAct ? 'in-range' : 'out-range'}">${inAct ? 'In range' : 'Outside'}</strong></div>
                <div class="mmgisInspActs">
                    ${it.leafletLayer ? `<button type="button" class="mmgisInspBtn" id="mmgisInspPanBtn">Pan Map</button>` : ''}
                    <button type="button" class="mmgisInspBtn pri" id="mmgisInspSnapBtn">Snap Time</button>
                </div>
            `
        }
        const sum = this._lastSummary || {
            layerCount: 0,
            totalInActive: 0,
            totalLoaded: 0,
            durText: 'Active Window',
        }
        return `
            <div class="mmgisInspEyebrow">Active Window</div>
            <div class="mmgisInspTitle">${sum.durText}</div>
            <div class="mmgisInspKv"><span>Layers</span><strong>${sum.layerCount} active</strong></div>
            <div class="mmgisInspKv"><span>Items</span><strong>${sum.totalInActive} / ${sum.totalLoaded}</strong></div>
            <div class="mmgisInspActs">
                <button type="button" class="mmgisInspBtn" id="mmgisInspFitWinBtn" title="Fit Time-Window to Time">Zoom Fit</button>
                <button type="button" class="mmgisInspBtn" id="mmgisInspFitAllBtn" title="Fit Time to Time-Window">Select Window</button>
            </div>
        `
    },

    _bindRootDelegatedEvents(root) {
        // Bind ONCE on root using event delegation so innerHTML swaps never leak listeners
        if (this._delegatedRoot === root) return
        this._delegatedRoot = root
        const $root = $(root)
        $root.off('.mmgisTracks')

        $root.on('click.mmgisTracks', '[data-texp]', (e) => {
            const name = e.currentTarget.dataset.texp
            if (this._expandedLayers.has(name))
                this._expandedLayers.delete(name)
            else this._expandedLayers.add(name)
            this.render()
        })

        $root.on('click.mmgisTracks', '[data-tpin]', (e) => {
            const name = e.currentTarget.dataset.tpin
            if (this._pinnedLayers.has(name)) this._pinnedLayers.delete(name)
            else this._pinnedLayers.add(name)
            this.render()
        })

        $root.on('click.mmgisTracks', '[data-tstack]', (e) => {
            this._expandedLayers.add(e.currentTarget.dataset.tstack)
            this.render()
        })

        const clearHover = () => {
            clearTimeout(this._hoverClearTimer)
            this._hoverClearTimer = null
            if (this._hoveredKey == null) return
            this._hoveredKey = null
            this.clearMapHighlight()
            this._updateInspectorOnly()
        }

        $root.on('mouseenter.mmgisTracks', '[data-tkey]', (e) => {
            clearTimeout(this._hoverClearTimer)
            const key = e.currentTarget.dataset.tkey
            this._hoveredKey = key
            const entry = this._itemIndex.get(key)
            if (entry) this.highlightMapFeature(entry.item)
            this._updateInspectorOnly()
        })

        // Keep the hovered item's Inspector (Pan Map / Snap Time) up long enough
        // for the pointer to travel to it, and for as long as it stays there
        $root.on('mouseleave.mmgisTracks', '[data-tkey]', () => {
            clearTimeout(this._hoverClearTimer)
            this._hoverClearTimer = setTimeout(clearHover, 400)
        })
        $root.on('mouseenter.mmgisTracks', '.mmgisTracksInspector', () => {
            clearTimeout(this._hoverClearTimer)
        })
        $root.on('mouseleave.mmgisTracks', '.mmgisTracksInspector', clearHover)

        $root.on('click.mmgisTracks', '[data-tkey]', (e) => {
            const key = e.currentTarget.dataset.tkey
            this._selectedKey = key
            const entry = this._itemIndex.get(key)
            if (entry?.item?.leafletLayer && entry.item.feature) {
                try {
                    L_.setActiveFeature(entry.item.leafletLayer)
                } catch (_err) {
                    // ignore
                }
            }
            this.render()
        })

        $root.on('mousemove.mmgisTracks', '.mmgisTrackCanvas', (e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            if (rect.width <= 0) return
            const p = Math.max(
                0,
                Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)
            )
            this.setCrosshair(p)
        })

        $root.on('mouseleave.mmgisTracks', '.mmgisTrackCanvas', () => {
            this.setCrosshair(null)
        })

        $root.on('click.mmgisTracks', '#mmgisInspPanBtn', () => {
            const entry =
                this._itemIndex.get(this._hoveredKey) ||
                this._itemIndex.get(this._selectedKey)
            if (entry) this.panToItem(entry.item)
        })

        $root.on('click.mmgisTracks', '#mmgisInspSnapBtn', () => {
            const entry =
                this._itemIndex.get(this._hoveredKey) ||
                this._itemIndex.get(this._selectedKey)
            if (entry) this.snapToItem(entry.item)
        })

        $root.on('click.mmgisTracks', '#mmgisInspFitWinBtn', () => {
            this._timeUI?.fitWindowToTime()
        })

        $root.on('click.mmgisTracks', '#mmgisInspFitAllBtn', () => {
            this._timeUI?.fitTimeToWindow()
        })
    },

    _updateInspectorOnly() {
        // Lightweight re-render of just the inspector panel on hover (avoids DOM thrash)
        const insp = document.getElementById('mmgisTimeUITracksInspector')
        if (!insp || !this._timeUI) return
        const ui = this._timeUI
        const activeStart = _toMs(ui.removeOffset(ui._startTimestamp))
        const activeEnd =
            ui.play === true
                ? _toMs(ui.getCurrentTimestamp(true))
                : _toMs(ui.removeOffset(ui._endTimestamp))
        const winStart = _toMs(ui._timelineStartTimestamp)
        const winEnd = _toMs(ui._timelineEndTimestamp)
        const isPointMode = ui.modes[ui.modeIndex] === 'Point'
        const span = Math.max(1, winEnd - winStart)

        const isItemInActive = (it) => {
            if (isPointMode) {
                if (!it.isPoint && it.end > it.start) {
                    return it.start <= activeEnd && it.end >= activeEnd
                }
                return Math.abs(it.start - activeEnd) <= span * 0.03
            }
            return it.end >= activeStart && it.start <= activeEnd
        }

        const entry =
            this._itemIndex.get(this._hoveredKey) ||
            this._itemIndex.get(this._selectedKey)
        insp.innerHTML = this._buildInspectorHtml(entry, isItemInActive)
    },

    toggleExpandAll() {
        const names =
            this._lastExpandableNames != null
                ? this._lastExpandableNames
                : this.getActiveTimeLayers().map((l) => l.name)
        const allExpanded =
            names.length > 0 &&
            names.every((name) => this._expandedLayers.has(name))
        if (allExpanded) {
            names.forEach((name) => this._expandedLayers.delete(name))
            // Reset custom drag height on Collapse All so drawer doesn't leave large empty space
            this._customHeight = null
        } else {
            names.forEach((name) => this._expandedLayers.add(name))
        }
        this.render()
        return !allExpanded
    },

    toggleInViewOnly() {
        this._inViewOnly = !this._inViewOnly
        this._remoteCache.clear()
        this._remoteErrors.clear()
        this._bindMapViewportSync()
        this.render()
        return this._inViewOnly
    },

    toggleHasDataOnly() {
        this._hasDataOnly = !this._hasDataOnly
        this.render()
        return this._hasDataOnly
    },

    setSearchQuery(q) {
        this._searchQuery = q || ''
        this.render()
    },

    invalidateLayer(layerName) {
        if (!layerName) return
        const prefix = `${layerName}|`
        for (const k of Array.from(this._remoteCache.keys())) {
            if (k.startsWith(prefix)) this._remoteCache.delete(k)
        }
        for (const k of Array.from(this._remoteErrors.keys())) {
            if (k.startsWith(prefix)) this._remoteErrors.delete(k)
        }
        this._localParseCache.delete(layerName)
        this._loadedIndexCache.delete(layerName)
    },

    invalidateCache() {
        this._remoteCache.clear()
        this._remoteErrors.clear()
        this._localParseCache.clear()
        this._loadedIndexCache.clear()
    },
}

export default TimeUITracks
