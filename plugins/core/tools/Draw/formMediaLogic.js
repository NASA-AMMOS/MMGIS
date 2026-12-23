/**
 * The `photo` and `track_ref` template fields, with no DOM.
 *
 * photo       an array of `{id, name, coords, capturedAt, heading, url?}`: the
 *             photographs answering one question. `coords` is [lng, lat] of
 *             where each was taken. `url` is present once the image is on a
 *             server; a photo taken on a device that has not published yet has
 *             only its `id`, which that device resolves.
 *
 * track_ref   `{name, distance_m, start_time, end_time, local_hint}` or null:
 *             a link to a line feature (a recorded track) in a Draw file.
 *             `local_hint.{file_id, feature_id}` are ids on the machine that
 *             made the link and can point at nothing elsewhere (ids are re-minted
 *             when a feature moves between machines), so the descriptive half is
 *             what is relied on and what a reader sees.
 *
 * These shapes are already in use by field-collected data and must not change.
 */

/** The stored photo list, junk dropped. */
export function photoList(value) {
    return Array.isArray(value)
        ? value.filter((p) => p && typeof p === 'object' && p.id != null)
        : []
}

/** Can another photo be added under this question's limit? */
export function photoRoom(t, list) {
    const max = parseInt(t && t.maxPhotos, 10)
    return !(max > 0) || (list || []).length < max
}

/** The record to store for a newly added photo. */
export function photoRecord(t, list, photo) {
    const rec = {
        id: photo.id,
        name: `${(t && (t.label || t.field)) || 'Photo'} ${(list || []).length + 1}`,
        coords: Array.isArray(photo.coords) ? photo.coords : null,
        capturedAt: photo.capturedAt || null,
        heading: photo.heading != null ? photo.heading : null,
    }
    if (typeof photo.url === 'string' && photo.url !== '') rec.url = photo.url
    return rec
}

/**
 * The compass heading a photo was taken facing, in degrees, or null.
 *
 * Null when there is none, not 0: 0 is due north, and a photo with no heading
 * must draw without a direction rather than pointing north for no reason.
 */
export function photoHeading(p) {
    if (!p || p.heading == null || p.heading === '') return null
    const h = Number(p.heading)
    return Number.isFinite(h) ? ((h % 360) + 360) % 360 : null
}

/**
 * Line features that can be linked, newest first.
 *
 * `files` is `[{ id, file_name, features: [GeoJSON Feature] }]`, read by the
 * caller from the layers MMGIS has already built.
 */
export function lineCandidates(files) {
    const out = []
    ;(files || []).forEach((file) => {
        ;(file.features || []).forEach((f) => {
            if (!f || !f.geometry) return
            const type = f.geometry.type
            if (type !== 'LineString' && type !== 'MultiLineString') return
            const p = f.properties || {}
            out.push({
                fileId: file.id,
                fileName: file.file_name,
                featureId: p._ && p._.id,
                name: p.name || 'Unnamed track',
                distance: p.distance || '',
                distanceMeters: p._distance_m != null ? p._distance_m : null,
                startTime: p.start_time || null,
                endTime: p.end_time || null,
                createdAt: p.created_at || '',
            })
        })
    })
    out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return out
}

/** The value to store for a chosen candidate. */
export function trackRefValue(c) {
    return {
        name: c.name,
        distance_m: c.distanceMeters,
        start_time: c.startTime,
        end_time: c.endTime,
        // Machine-local, and named so nobody mistakes it for an identity that
        // survives a move between machines.
        local_hint: { file_id: c.fileId, feature_id: c.featureId },
    }
}
