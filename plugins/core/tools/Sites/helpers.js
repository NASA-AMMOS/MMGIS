function toFiniteNumber(value, fallback) {
    if (value === null || value === undefined) return fallback
    if (typeof value === 'string' && value.trim() === '') return fallback
    const num = Number(value)
    return Number.isFinite(num) ? num : fallback
}

function slugifyCode(name, fallbackPrefix, index) {
    const base = String(name || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    return base || `${fallbackPrefix}-${index + 1}`
}

function normalizeLayers(layers) {
    if (!Array.isArray(layers)) return []
    return layers
        .map((l) => (typeof l === 'string' ? l.trim() : ''))
        .filter(Boolean)
}

function normalizeTimestamp(value) {
    if (typeof value !== 'string') return ''
    const trimmed = value.trim()
    if (!trimmed) return ''
    const parsed = Date.parse(trimmed)
    return Number.isFinite(parsed) ? new Date(parsed).toISOString().split('.')[0] + 'Z' : ''
}

export function normalizeSites(rawSites, fallbackView = [0, 0, 2]) {
    if (!Array.isArray(rawSites)) return []
    const baseLat = toFiniteNumber(fallbackView?.[0], 0)
    const baseLng = toFiniteNumber(fallbackView?.[1], 0)
    const baseZoom = toFiniteNumber(fallbackView?.[2], 2)

    const usedCodes = new Set()

    return rawSites
        .filter((entry) => entry && typeof entry === 'object')
        .map((entry, idx) => {
            const name = String(entry.name || `Site ${idx + 1}`).trim()
            let code = String(entry.code || '').trim() || slugifyCode(name, 'site', idx)
            if (usedCodes.has(code)) {
                let suffix = 2
                while (usedCodes.has(`${code}-${suffix}`)) suffix += 1
                code = `${code}-${suffix}`
            }
            usedCodes.add(code)

            const lat = toFiniteNumber(entry.lat, baseLat)
            const lng = toFiniteNumber(entry.lng, baseLng)
            const zoom = toFiniteNumber(entry.zoom, baseZoom)
            const layers = normalizeLayers(entry.layers)

            const rawSubsites = Array.isArray(entry.subsites) ? entry.subsites : []
            const usedSubCodes = new Set()
            const subsites = rawSubsites
                .filter((sub) => sub && typeof sub === 'object')
                .map((sub, subIdx) => {
                    const subName = String(sub.name || `Stop ${subIdx + 1}`).trim()
                    let subCode =
                        String(sub.code || '').trim() ||
                        slugifyCode(subName, 'stop', subIdx)
                    if (usedSubCodes.has(subCode)) {
                        let suffix = 2
                        while (usedSubCodes.has(`${subCode}-${suffix}`)) suffix += 1
                        subCode = `${subCode}-${suffix}`
                    }
                    usedSubCodes.add(subCode)

                    return {
                        name: subName,
                        code: subCode,
                        lat: toFiniteNumber(sub.lat, lat),
                        lng: toFiniteNumber(sub.lng, lng),
                        zoom: toFiniteNumber(sub.zoom, zoom),
                        image: typeof sub.image === 'string' ? sub.image.trim() : '',
                        imageCaption:
                            typeof sub.imageCaption === 'string'
                                ? sub.imageCaption.trim()
                                : '',
                        description:
                            typeof sub.description === 'string' ? sub.description : '',
                        layers: normalizeLayers(sub.layers),
                        time: normalizeTimestamp(sub.time),
                        startTime: normalizeTimestamp(sub.startTime),
                        endTime: normalizeTimestamp(sub.endTime),
                    }
                })

            return {
                name,
                code,
                subtitle: typeof entry.subtitle === 'string' ? entry.subtitle.trim() : '',
                lat,
                lng,
                zoom,
                image: typeof entry.image === 'string' ? entry.image.trim() : '',
                imageCaption:
                    typeof entry.imageCaption === 'string'
                        ? entry.imageCaption.trim()
                        : '',
                description:
                    typeof entry.description === 'string' ? entry.description : '',
                layers,
                time: normalizeTimestamp(entry.time),
                startTime: normalizeTimestamp(entry.startTime),
                endTime: normalizeTimestamp(entry.endTime),
                subsites,
            }
        })
}

export function resolveStopTime(site, stop) {
    const pick = (source) => {
        if (!source) return null
        const start = source.startTime || ''
        const end = source.endTime || ''
        const current = source.time || ''
        if (!start && !end && !current) return null

        if (start && end) {
            if (Date.parse(start) > Date.parse(end)) {
                return { startTime: end, endTime: start, currentTime: current || start, isRange: true }
            }
            return {
                startTime: start,
                endTime: end,
                currentTime: current || end,
                isRange: start !== end,
            }
        }

        const single = current || start || end
        return { startTime: single, endTime: single, currentTime: single, isRange: false }
    }

    return pick(stop) || pick(site)
}

export function formatTimeSpec(timeSpec) {
    if (!timeSpec) return ''
    const fmt = (iso) => {
        if (!iso) return ''
        const [datePart, timePart = ''] = iso.split('T')
        const cleanTime = timePart.replace(/Z$/, '')
        return cleanTime && cleanTime !== '00:00:00'
            ? `${datePart} ${cleanTime.slice(0, 5)} UTC`
            : datePart
    }
    if (timeSpec.isRange) {
        return `${fmt(timeSpec.startTime)} → ${fmt(timeSpec.endTime)}`
    }
    return fmt(timeSpec.currentTime || timeSpec.startTime)
}

export function filterSites(sites, query = '', filterMode = 'all') {
    const q = String(query || '').trim().toLowerCase()
    const results = []

    for (const site of sites) {
        const isMulti = Array.isArray(site.subsites) && site.subsites.length > 0
        if (filterMode === 'multi' && !isMulti) continue
        if (filterMode === 'single' && isMulti) continue

        if (!q) {
            results.push({ site, matchedSubsiteName: null })
            continue
        }

        const directMatch =
            site.name.toLowerCase().includes(q) ||
            site.subtitle.toLowerCase().includes(q) ||
            site.code.toLowerCase().includes(q) ||
            site.description.toLowerCase().includes(q)

        const matchedSub = isMulti
            ? site.subsites.find(
                  (sub) =>
                      sub.name.toLowerCase().includes(q) ||
                      sub.code.toLowerCase().includes(q) ||
                      sub.description.toLowerCase().includes(q)
              )
            : null

        if (directMatch || matchedSub) {
            results.push({
                site,
                matchedSubsiteName: !directMatch && matchedSub ? matchedSub.name : null,
            })
        }
    }

    return results
}

export function resolveAssetUrl(rawUrl, missionPath = '') {
    if (typeof rawUrl !== 'string') return null
    const trimmed = rawUrl.trim()
    if (!trimmed) return null

    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
        try {
            const parsed = new URL(trimmed)
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                return trimmed
            }
            return null
        } catch {
            return null
        }
    }

    if (trimmed.startsWith('//')) return null
    if (trimmed.startsWith('/')) return trimmed

    const base = String(missionPath || '').replace(/\/+$/, '')
    const cleanRel = trimmed.replace(/^\/+/, '')
    if (!base) return cleanRel
    if (cleanRel.startsWith(base + '/')) return cleanRel
    return `${base}/${cleanRel}`
}

export function formatCoordinates(lat, lng, zoom) {
    const latNum = toFiniteNumber(lat, 0)
    const lngNum = toFiniteNumber(lng, 0)
    const ns = latNum >= 0 ? 'N' : 'S'
    const ew = lngNum >= 0 ? 'E' : 'W'
    const zoomPart =
        zoom != null && Number.isFinite(Number(zoom))
            ? ` · z${Math.round(Number(zoom))}`
            : ''
    return `${Math.abs(latNum).toFixed(4)}° ${ns}, ${Math.abs(lngNum).toFixed(4)}° ${ew}${zoomPart}`
}

export function encodeToolState(siteCode, stopCode) {
    if (!siteCode) return ''
    const safeSite = encodeURIComponent(String(siteCode))
    if (!stopCode) return safeSite
    return `${safeSite}~${encodeURIComponent(String(stopCode))}`
}

export function decodeToolState(rawToken, sites) {
    if (!rawToken || !Array.isArray(sites) || sites.length === 0) return null
    const [rawSite, rawStop] = String(rawToken).split('~')
    if (!rawSite) return null

    let siteCode
    let stopCode = null
    try {
        siteCode = decodeURIComponent(rawSite)
        if (rawStop) stopCode = decodeURIComponent(rawStop)
    } catch {
        return null
    }

    const site = sites.find((s) => s.code === siteCode)
    if (!site) return null

    let stopIndex = 0
    if (stopCode && Array.isArray(site.subsites) && site.subsites.length > 0) {
        const byCode = site.subsites.findIndex((sub) => sub.code === stopCode)
        if (byCode >= 0) {
            stopIndex = byCode
        } else if (/^\d+$/.test(stopCode)) {
            const idx = Number(stopCode)
            if (idx >= 0 && idx < site.subsites.length) stopIndex = idx
        }
    }

    return { siteCode: site.code, stopIndex }
}

export function splitHighlightParts(text, query) {
    const str = String(text || '')
    const q = String(query || '').trim()
    if (!q) return [{ text: str, match: false }]

    const lowerStr = str.toLowerCase()
    const lowerQ = q.toLowerCase()
    const parts = []
    let start = 0
    let idx = lowerStr.indexOf(lowerQ, start)

    while (idx !== -1) {
        if (idx > start) {
            parts.push({ text: str.slice(start, idx), match: false })
        }
        parts.push({ text: str.slice(idx, idx + q.length), match: true })
        start = idx + q.length
        idx = lowerStr.indexOf(lowerQ, start)
    }

    if (start < str.length) {
        parts.push({ text: str.slice(start), match: false })
    }

    return parts.length ? parts : [{ text: str, match: false }]
}

export function addExternalLinkAttrs(html) {
    if (typeof html !== 'string' || !html) return ''
    return html.replace(/<a\b([^>]*)>/gi, (match, attrs) => {
        if (!/\bhref\s*=/i.test(attrs)) return match
        const cleaned = attrs
            .replace(/\s+target\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/\s+rel\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        return `<a${cleaned} target="_blank" rel="noopener noreferrer">`
    })
}
