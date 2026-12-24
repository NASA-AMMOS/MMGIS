import $ from 'jquery'
import * as moment from 'moment'
import F_ from '../Formulae_/Formulae_'
import L_ from '../Layers_/Layers_'
import Map_ from '../Map_/Map_'
import LayerTypeRegistry from '../Layers_/registry/LayerTypeRegistry'
import LayerInterface from '../Layers_/interface/LayerInterface'
import calls from '../../../pre/calls'

const TIER1_THRESHOLD = 200
const TIER2_THRESHOLD = 25
const DEFAULT_MAX_HEIGHT = 240

const LAYER_PALETTE = [
    '#38bdf8',
    '#f59e0b',
    '#34d399',
    '#a78bfa',
    '#fb7185',
    '#2dd4bf',
    '#facc15',
    '#60a5fa',
]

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
    if (typeof val === 'number') return Number.isFinite(val) ? val : null
    const num = Number(val)
    if (Number.isFinite(num) && String(val).trim() !== '') {
        // Treat small integers (< 1e11) as seconds only if > 1e8, otherwise ms
        if (num > 1e11) return num
        if (num > 1e8) return num * 1000
    }
    const ts = new Date(val).getTime()
    return Number.isFinite(ts) ? ts : null
}

function _layerColor(layerObj, idx) {
    const style = layerObj?.style || {}
    return (
        style.color ||
        style.fillColor ||
        style.strokeColor ||
        LAYER_PALETTE[idx % LAYER_PALETTE.length]
    )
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
    const fmt = (ts) => moment.utc(ts).format('MMM D HH:mm')
    if (ms === me || Math.abs(me - ms) < 60000) return fmt(ms)
    return `${moment.utc(ms).format('MMM D')} → ${moment.utc(me).format('MMM D')}`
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
    _customHeight: null,
    _itemIndex: new Map(), // key -> { layerName, layerColor, item }

    init(timeUI) {
        this._timeUI = timeUI
        this._bindMapHoverSync()
    },

    _bindMapHoverSync() {
        // Listen for map feature selection changes if L_ fires events or on mouseover
        // Lightweight non-invasive sync: when a user clicks/hovers a track, we highlight on map.
    },

    getActiveTimeLayers() {
        const list = []
        const data = L_?.layers?.data || {}
        const on = L_?.layers?.on || {}
        let idx = 0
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
                    color: _layerColor(layerObj, idx++),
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

    _extractLocalVectorItems(name, layerObj, winStart, winEnd, bounds) {
        const items = []
        const startProp = layerObj.time?.startProp
        const endProp = layerObj.time?.endProp
        const leafletGroup = L_?.layers?.layer?.[name]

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

    _fetchRemoteTrack(name, layerObj, winStart, winEnd, bounds) {
        const bboxKey =
            this._inViewOnly && bounds
                ? `${bounds.getWest().toFixed(3)},${bounds.getSouth().toFixed(3)},${bounds.getEast().toFixed(3)},${bounds.getNorth().toFixed(3)}`
                : 'all'
        const cacheKey = `${name}|${winStart}|${winEnd}|${bboxKey}`
        const cached = this._remoteCache.get(cacheKey)
        if (cached) return cached

        if (this._remoteInflight.has(cacheKey)) {
            return { loading: true, mode: 'bins', total: 0, times: [], features: [] }
        }

        // 1) GeoDatasets lightweight /api/geodatasets/times endpoint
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
                    const body = res?.body || {
                        mode: 'bins',
                        total: 0,
                        times: [],
                        features: [],
                    }
                    this._remoteCache.set(cacheKey, body)
                    this.render()
                },
                () => {
                    this._remoteInflight.delete(cacheKey)
                    this._remoteCache.set(cacheKey, {
                        mode: 'bins',
                        total: 0,
                        times: [],
                        features: [],
                    })
                    this.render()
                }
            )
            return { loading: true, mode: 'bins', total: 0, times: [], features: [] }
        }

        // 2) LayerTypeRegistry time.availability (Tile / STAC)
        if (LayerTypeRegistry.providesTimeHistogram(layerObj.type)) {
            const timeModule = LayerTypeRegistry.get(layerObj.type)?.time
            if (LayerInterface.hasOp(timeModule, 'availability')) {
                this._remoteInflight.add(cacheKey)
                const ctx = {
                    startTime: new Date(winStart).toISOString(),
                    endTime: new Date(winEnd).toISOString(),
                    bins: 60,
                }
                Promise.resolve(
                    LayerInterface.run(timeModule, 'availability', [layerObj, ctx])
                )
                    .then((times) => {
                        this._remoteInflight.delete(cacheKey)
                        const normalized = Array.isArray(times)
                            ? times
                                  .map((entry) => ({
                                      t: new Date(entry?.t).getTime(),
                                      n:
                                          entry?.total != null
                                              ? parseInt(entry.total, 10) || 1
                                              : entry?.n != null
                                                ? parseInt(entry.n, 10) || 1
                                                : 1,
                                  }))
                                  .filter((e) => Number.isFinite(e.t))
                            : []
                        const total = normalized.reduce((acc, e) => acc + e.n, 0)
                        this._remoteCache.set(cacheKey, {
                            mode: 'bins',
                            total,
                            times: normalized,
                            features: [],
                        })
                        this.render()
                    })
                    .catch(() => {
                        this._remoteInflight.delete(cacheKey)
                        this._remoteCache.set(cacheKey, {
                            mode: 'bins',
                            total: 0,
                            times: [],
                            features: [],
                        })
                        this.render()
                    })
                return { loading: true, mode: 'bins', total: 0, times: [], features: [] }
            }
        }

        return null
    },

    _indexLoadedLeafletLayers(name, layerObj) {
        const byId = new Map()
        const byName = new Map()
        const leafletGroup = L_?.layers?.layer?.[name]
        if (!leafletGroup || typeof leafletGroup.eachLayer !== 'function') {
            return { byId, byName }
        }
        let idx = 0
        const visit = (sub) => {
            const feat = sub?.feature
            if (feat) {
                const props = feat.properties || {}
                const fid = feat.id ?? props.feature_id ?? props.id
                if (fid != null) byId.set(String(fid), { leafletLayer: sub, feature: feat })
                const dName = _featureDisplayName(feat, layerObj, idx++)
                if (dName) byName.set(dName, { leafletLayer: sub, feature: feat })
            } else if (typeof sub?.eachLayer === 'function') {
                sub.eachLayer(visit)
            }
        }
        leafletGroup.eachLayer(visit)
        return { byId, byName }
    },

    _buildTrackData(layerEntry, winStart, winEnd, bounds) {
        const { name, displayName, layerObj, color, pinned } = layerEntry
        const hasLocalFeatureProps =
            Boolean(layerObj.time?.startProp || layerObj.time?.endProp) &&
            (layerObj.time?.type === 'local' || !_isGeodatasetLayer(layerObj))

        // Try remote availability first for GeoDatasets and Tile/STAC
        if (
            _isGeodatasetLayer(layerObj) ||
            LayerTypeRegistry.providesTimeHistogram(layerObj.type)
        ) {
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
                            loaded.byId.get(String(f.feature_id))) ||
                        (f.id != null && loaded.byId.get(String(f.id))) ||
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
                    loading: !!remote.loading,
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
            items.forEach((it) => {
                const bi = Math.min(
                    NUM - 1,
                    Math.max(0, Math.floor(((it.start - winStart) / span) * NUM))
                )
                counts[bi]++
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
            loading: false,
            total,
            mode,
            times,
            items,
        }
    },

    highlightMapFeature(item) {
        this.clearMapHighlight()
        const ll = item?.leafletLayer
        if (!ll) return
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
                    weight: Math.max((ll.options?.weight || 2) + 3, 5),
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
        const pad = item.isPoint ? 1800000 : Math.max(60000, (e - s) * 0.05)
        const targetStart = new Date(s - pad).toISOString()
        const targetEnd = new Date(e + pad).toISOString()
        if (ui.now) ui.toggleTimeNow(false)
        ui.updateTimes(targetStart, targetEnd, targetEnd)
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

        // Match left rail exactly to the timeline's left edge
        const lw = Math.max(0, Math.round(tlRect.left - splitRect.left))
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
        const activeEnd = _toMs(ui.removeOffset(ui._endTimestamp))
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

        const allActive = this.getActiveTimeLayers()
        const showSearch = allActive.length > 6
        const searchBar = document.getElementById('mmgisTracksSearchWrap')
        if (searchBar) {
            searchBar.style.display = showSearch ? 'inline-flex' : 'none'
        }

        const bounds = this._inViewOnly ? this._getMapBounds() : null
        const q = this._searchQuery.trim().toLowerCase()

        this._itemIndex.clear()
        const trackModels = allActive
            .filter(
                (l) =>
                    !q ||
                    l.displayName.toLowerCase().includes(q) ||
                    l.name.toLowerCase().includes(q)
            )
            .map((l) => this._buildTrackData(l, winStart, winEnd, bounds))
            .filter((t) => !this._hasDataOnly || t.total > 0 || t.loading)

        const isItemInActive = (it) => {
            if (isPointMode) {
                return (
                    Math.abs((it.start + it.end) / 2 - activeEnd) <= span * 0.03
                )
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
                const inCount = t.items.filter(isItemInActive).length
                totalInActive += inCount
                totalLoaded += t.total

                t.items.forEach((it) => {
                    this._itemIndex.set(it.key, {
                        layerName: t.displayName,
                        layerColor: t.color,
                        item: it,
                    })
                })

                const canExpand = t.mode === 'rows' && t.items.length > 0
                const isExp = canExpand && this._expandedLayers.has(t.name)

                let marksHtml = ''
                if (t.loading) {
                    marksHtml = `<div class="mmgisTrackLoading">Loading availability…</div>`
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
                    const laneH = Math.max(3, Math.floor(20 / maxLanes))
                    marksHtml = placed
                        .map((it) => {
                            const top = 4 + (it.lane % maxLanes) * (laneH + 1)
                            const w = Math.max(it.ePct - it.sPct, 0.7)
                            const hl =
                                this._hoveredKey === it.key ? 'hovered' : ''
                            return `<div class="mmgisTrackPackedBar ${hl}" data-tkey="${_escapeHtml(it.key)}" style="left:${it.sPct}%;width:${w}%;top:${top}px;height:${laneH}px;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                        })
                        .join('')
                } else {
                    // Summary strip on collapsed/expanded header row
                    marksHtml = t.items
                        .map((it) => {
                            const sP = pct(it.start)
                            const eP = pct(it.end)
                            const hl =
                                this._hoveredKey === it.key ? 'hovered' : ''
                            const sel =
                                this._selectedKey === it.key ? 'selected' : ''
                            if (it.isPoint) {
                                return `<div class="mmgisTrackDiamond ${hl} ${sel}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                            }
                            return `<div class="mmgisTrackAvailBlock ${hl} ${sel}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;width:${Math.max(eP - sP, 0.7)}%;background:${t.color}" title="${_escapeHtml(it.name)}"></div>`
                        })
                        .join('')
                }

                const badgeText =
                    t.mode === 'bins'
                        ? t.total >= 1000
                            ? `${(t.total / 1000).toFixed(1)}k`
                            : `${t.total}`
                        : `${inCount}/${t.total}`

                rowsHtml.push(`
                    <div class="mmgisTrackRow mmgisTrackLayerRow">
                        <div class="mmgisTrackLeft">
                            ${
                                canExpand
                                    ? `<button class="mmgisTrackChev" data-texp="${_escapeHtml(t.name)}" title="Expand / Collapse layer">${isExp ? '▾' : '▸'}</button>`
                                    : `<span class="mmgisTrackChevSpacer"></span>`
                            }
                            <button class="mmgisTrackPin ${t.pinned ? 'pinned' : ''}" data-tpin="${_escapeHtml(t.name)}" title="${t.pinned ? 'Unpin layer' : 'Pin layer to top'}">
                                <i class="mdi mdi-pin${t.pinned ? '' : '-outline'} mdi-14px"></i>
                            </button>
                            <span class="mmgisTrackDot" style="background:${t.color}"></span>
                            <span class="mmgisTrackName" title="${_escapeHtml(t.displayName)}">${_escapeHtml(t.displayName)}</span>
                            <span class="mmgisTrackBadge ${t.mode === 'bins' ? 'lod' : ''}">${badgeText}</span>
                        </div>
                        <div class="mmgisTrackCanvas">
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
                        const mark = it.isPoint
                            ? `<div class="mmgisTrackDiamond ${isH ? 'hovered' : ''} ${isS ? 'selected' : ''}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;background:${t.color}"></div>`
                            : `<div class="mmgisTrackGanttBar ${isH ? 'hovered' : ''} ${isS ? 'selected' : ''} ${outside ? 'outside' : ''}" data-tkey="${_escapeHtml(it.key)}" style="left:${sP}%;width:${Math.max(eP - sP, 1.2)}%;background:${t.color}">${_escapeHtml(it.name)}</div>`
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

        // Build Contextual Right Inspector
        const activeEntry =
            this._itemIndex.get(this._hoveredKey) ||
            this._itemIndex.get(this._selectedKey)
        let inspHtml = ''
        if (activeEntry) {
            const it = activeEntry.item
            const inAct = isItemInActive(it)
            inspHtml = `
                <div class="mmgisInspEyebrow">
                    <span class="mmgisTrackDot" style="background:${activeEntry.layerColor}"></span>
                    <span>${_escapeHtml(activeEntry.layerName)}</span>
                </div>
                <div class="mmgisInspTitle" title="${_escapeHtml(it.name)}">${_escapeHtml(it.name)}</div>
                <div class="mmgisInspKv"><span>Time</span><strong>${_formatShortSpan(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Duration</span><strong>${_formatDuration(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Status</span><strong class="${inAct ? 'in-range' : 'out-range'}">${inAct ? 'In range' : 'Outside'}</strong></div>
                <div class="mmgisInspActs">
                    ${it.leafletLayer ? `<button class="mmgisInspBtn" id="mmgisInspPanBtn">Pan Map</button>` : ''}
                    <button class="mmgisInspBtn pri" id="mmgisInspSnapBtn">Snap Time</button>
                </div>
            `
        } else {
            const durText = isPointMode
                ? 'Point Snapshot'
                : `${_formatDuration(activeStart, activeEnd)} Range`
            inspHtml = `
                <div class="mmgisInspEyebrow">Active Window</div>
                <div class="mmgisInspTitle">${durText}</div>
                <div class="mmgisInspKv"><span>Layers</span><strong>${trackModels.length} active</strong></div>
                <div class="mmgisInspKv"><span>Items</span><strong>${totalInActive} / ${totalLoaded}</strong></div>
                <div class="mmgisInspActs">
                    <button class="mmgisInspBtn" id="mmgisInspFitWinBtn" title="Fit Time-Window to Time">Zoom Fit</button>
                    <button class="mmgisInspBtn" id="mmgisInspFitAllBtn" title="Fit Time to Time-Window">Select All</button>
                </div>
            `
        }

        // Auto-height up to DEFAULT_MAX_HEIGHT unless user drag-resized
        const scrollH =
            this._customHeight != null
                ? `${this._customHeight}px`
                : `${Math.min(DEFAULT_MAX_HEIGHT, Math.max(118, rowsHtml.length * 29 + 10))}px`

        root.innerHTML = `
            <div class="mmgisTracksSplit" style="height:${scrollH}">
                <div class="mmgisTracksScroll">${rowsHtml.join('')}</div>
                <div class="mmgisTracksInspector" id="mmgisTimeUITracksInspector">${inspHtml}</div>
            </div>
        `

        this.syncRailWidths()
        requestAnimationFrame(() => this.syncRailWidths())
        this._bindRenderedEvents(root, activeEntry)
    },

    _bindRenderedEvents(root, activeEntry) {
        const $root = $(root)

        $root.find('[data-texp]').on('click', (e) => {
            const name = e.currentTarget.dataset.texp
            if (this._expandedLayers.has(name))
                this._expandedLayers.delete(name)
            else this._expandedLayers.add(name)
            this.render()
        })

        $root.find('[data-tpin]').on('click', (e) => {
            const name = e.currentTarget.dataset.tpin
            if (this._pinnedLayers.has(name)) this._pinnedLayers.delete(name)
            else this._pinnedLayers.add(name)
            this.render()
        })

        $root.find('[data-tkey]').on('mouseenter', (e) => {
            const key = e.currentTarget.dataset.tkey
            this._hoveredKey = key
            const entry = this._itemIndex.get(key)
            if (entry) this.highlightMapFeature(entry.item)
            this._updateInspectorOnly()
        })

        $root.find('[data-tkey]').on('mouseleave', () => {
            this._hoveredKey = null
            this.clearMapHighlight()
            this._updateInspectorOnly()
        })

        $root.find('[data-tkey]').on('click', (e) => {
            const key = e.currentTarget.dataset.tkey
            this._selectedKey = key
            const entry = this._itemIndex.get(key)
            if (entry?.item?.leafletLayer && entry.item.feature) {
                try {
                    L_.setActiveFeature({
                        feature: entry.item.feature,
                        layer: entry.item.leafletLayer,
                    })
                } catch (_err) {
                    // ignore
                }
            }
            this.render()
        })

        $root.find('[data-tkey]').on('dblclick', (e) => {
            const key = e.currentTarget.dataset.tkey
            const entry = this._itemIndex.get(key)
            if (entry) this.snapToItem(entry.item)
        })

        $root.find('.mmgisTrackCanvas').on('mousemove', (e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            const p = Math.max(
                0,
                Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)
            )
            this.setCrosshair(p)
        })

        $root.find('.mmgisTrackCanvas').on('mouseleave', () => {
            this.setCrosshair(null)
        })

        if (activeEntry) {
            $('#mmgisInspPanBtn').on('click', () =>
                this.panToItem(activeEntry.item)
            )
            $('#mmgisInspSnapBtn').on('click', () =>
                this.snapToItem(activeEntry.item)
            )
        } else {
            $('#mmgisInspFitWinBtn').on('click', () =>
                this._timeUI?.fitWindowToTime()
            )
            $('#mmgisInspFitAllBtn').on('click', () =>
                this._timeUI?.fitTimeToWindow()
            )
        }
    },

    _updateInspectorOnly() {
        // Lightweight re-render of just the inspector panel on hover (avoids DOM thrash)
        const insp = document.getElementById('mmgisTimeUITracksInspector')
        if (!insp || !this._timeUI) return
        const ui = this._timeUI
        const activeStart = _toMs(ui.removeOffset(ui._startTimestamp))
        const activeEnd = _toMs(ui.removeOffset(ui._endTimestamp))
        const winStart = _toMs(ui._timelineStartTimestamp)
        const winEnd = _toMs(ui._timelineEndTimestamp)
        const isPointMode = ui.modes[ui.modeIndex] === 'Point'
        const span = Math.max(1, winEnd - winStart)

        const entry =
            this._itemIndex.get(this._hoveredKey) ||
            this._itemIndex.get(this._selectedKey)

        if (entry) {
            const it = entry.item
            const inAct = isPointMode
                ? Math.abs((it.start + it.end) / 2 - activeEnd) <= span * 0.03
                : it.end >= activeStart && it.start <= activeEnd
            insp.innerHTML = `
                <div class="mmgisInspEyebrow">
                    <span class="mmgisTrackDot" style="background:${entry.layerColor}"></span>
                    <span>${_escapeHtml(entry.layerName)}</span>
                </div>
                <div class="mmgisInspTitle" title="${_escapeHtml(it.name)}">${_escapeHtml(it.name)}</div>
                <div class="mmgisInspKv"><span>Time</span><strong>${_formatShortSpan(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Duration</span><strong>${_formatDuration(it.start, it.end)}</strong></div>
                <div class="mmgisInspKv"><span>Status</span><strong class="${inAct ? 'in-range' : 'out-range'}">${inAct ? 'In range' : 'Outside'}</strong></div>
                <div class="mmgisInspActs">
                    ${it.leafletLayer ? `<button class="mmgisInspBtn" id="mmgisInspPanBtn">Pan Map</button>` : ''}
                    <button class="mmgisInspBtn pri" id="mmgisInspSnapBtn">Snap Time</button>
                </div>
            `
            $('#mmgisInspPanBtn').on('click', () => this.panToItem(it))
            $('#mmgisInspSnapBtn').on('click', () => this.snapToItem(it))
        } else {
            const durText = isPointMode
                ? 'Point Snapshot'
                : `${_formatDuration(activeStart, activeEnd)} Range`
            insp.innerHTML = `
                <div class="mmgisInspEyebrow">Active Window</div>
                <div class="mmgisInspTitle">${durText}</div>
                <div class="mmgisInspKv"><span>Items</span><strong>${this._itemIndex.size} loaded</strong></div>
                <div class="mmgisInspActs">
                    <button class="mmgisInspBtn" id="mmgisInspFitWinBtn">Zoom Fit</button>
                    <button class="mmgisInspBtn" id="mmgisInspFitAllBtn">Select All</button>
                </div>
            `
            $('#mmgisInspFitWinBtn').on('click', () => ui.fitWindowToTime())
            $('#mmgisInspFitAllBtn').on('click', () => ui.fitTimeToWindow())
        }
    },

    toggleExpandAll() {
        const layers = this.getActiveTimeLayers()
        const anyExpanded = layers.some((l) => this._expandedLayers.has(l.name))
        if (anyExpanded) {
            this._expandedLayers.clear()
        } else {
            layers.forEach((l) => this._expandedLayers.add(l.name))
        }
        this.render()
        return !anyExpanded
    },

    toggleInViewOnly() {
        this._inViewOnly = !this._inViewOnly
        this._remoteCache.clear()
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

    invalidateCache() {
        this._remoteCache.clear()
    },
}

export default TimeUITracks
