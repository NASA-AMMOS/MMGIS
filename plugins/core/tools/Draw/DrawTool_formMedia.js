/**
 * The `photo` and `track_ref` template fields: rendering and interaction. The
 * stored shapes are in `formMediaLogic.js`.
 *
 * Built in so a form holding them can be designed, filled in and read in any
 * MMGIS: forms are authored in a browser, so a field type that exists only in
 * one client cannot be put on a form at all.
 *
 * WHERE A PHOTO COMES FROM IS A PROVIDER, not part of the type. MMGIS has no
 * image upload yet, so by default "Add photo" is hidden and the field says
 * photos are added from a supported device; existing photos still list and
 * draw. A client that can take or attach photos (the field app, which has a
 * camera and stores images on the device) sets
 *
 *   DrawTool.Templater.providers.photo = {
 *     // -> { ok: true, photo: { id, coords, capturedAt, heading, url? } }
 *     //  | { ok: false, message }   (message '' for a silent cancel)
 *     capture({ field, properties, fileId }),
 *     // optional: where this client can show a photo's image, or null
 *     thumbUrl(photo),
 *   }
 *
 * WHAT IT LOOKS LIKE WHEN THIS IS WRONG: a provider set under another name, or
 * after the form opened, leaves the button hidden with the "supported device"
 * note, on the device that should have a camera. The provider is read when a
 * form opens, so it must be set before then.
 */
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'
import { claimedOrAsWritten } from '@basics/Layers_/inspect/imageResolvers'
import ToolController_ from '@basics/ToolController_/ToolController_'
import UserInterfaceBridge from '@basics/UserInterface_/UserInterfaceBridge'
import Viewer_ from '@basics/Viewer_/Viewer_'
import Bearing from '../../layerattachments/Bearing/bearing'
import Thumbnail from '../../layerattachments/Thumbnail/thumbnail'
import { safeLinkUrl } from '@essence/services/Sanitize'
import {
    lineCandidates,
    photoHeading,
    photoList,
    photoRecord,
    photoRoom,
    trackRefValue,
} from './formMediaLogic'

const esc = (s) =>
    String(s == null ? '' : s).replace(
        /[&<>"']/g,
        (c) =>
            ({
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
            })[c]
    )

const stop = (e) => {
    e.preventDefault()
    e.stopPropagation()
}

/** The Draw tool module, or null. There is no window.DrawTool. */
const drawTool = () => {
    try {
        return ToolController_?.toolModules?.DrawTool || null
    } catch (e) {
        return null
    }
}

export const providers = { photo: null }

const photoProvider = () => {
    const p = providers.photo
    return p && typeof p.capture === 'function' ? p : null
}

/** Where to show a photo's image here, or null. */
const thumbOf = (p) => {
    const provider = providers.photo
    if (provider && typeof provider.thumbUrl === 'function') {
        const u = provider.thumbUrl(p)
        if (u) return u
    }
    // Only http(s) or relative: the url is stored feature data. A plugin may
    // say where a relative one lives (Layers_/inspect/imageResolvers.js).
    return typeof p.url === 'string'
        ? safeLinkUrl(claimedOrAsWritten(p.url, L_.missionPath, F_.isUrlAbsolute))
        : null
}

export const photoType = {
    markup: function (t, idx, label) {
        const canAdd = photoProvider() != null
        const max = parseInt(t.maxPhotos, 10) || 0
        return [
            `<li id='drawToolTemplater_${idx}' class='drawToolTemplaterphoto'>`,
            `<div class='drawToolTemplaterFieldHeader'>`,
            `<div title='${esc(t.field)}'>${esc(label)}:</div>`,
            canAdd
                ? `<button class='drawToolTemplaterPhotoAddBtn' data-field-idx='${idx}'><i class='mdi mdi-camera-plus mdi-14px'></i> Photo</button>`
                : '',
            `</div>`,
            `<div class='drawToolTemplaterPhotoHint'>${
                canAdd
                    ? max
                        ? 'Up to ' + max
                        : ''
                    : 'Photos are added from a supported device, such as the field app.'
            }</div>`,
            `<ul class='drawToolTemplaterPhotoList' id='drawToolTemplaterPhotoList_${idx}'></ul>`,
            `</li>`,
        ].join('\n')
    },

    attach: function (t, idx, helperStates, properties) {
        helperStates[idx] = photoList((properties || {})[t.field]).slice()
        photoType._renderList(t, idx, helperStates)

        const btn = document.querySelector(
            `#drawToolTemplater_${idx} .drawToolTemplaterPhotoAddBtn`
        )
        const provider = photoProvider()
        if (!btn || !provider) return

        btn.addEventListener('click', async (e) => {
            stop(e)
            if (!photoRoom(t, helperStates[idx])) {
                photoType._say(idx, 'That is the maximum for this question.')
                return
            }
            btn.disabled = true
            photoType._say(idx, 'Adding a photo…')
            let reply
            try {
                reply = await provider.capture({
                    field: t,
                    properties: properties || {},
                    fileId: drawTool()?.currentFileId ?? null,
                })
            } catch (err) {
                console.warn('DrawTool photo: provider failed', err)
                reply = { ok: false, message: 'Could not add that photo.' }
            }
            btn.disabled = false
            if (!reply || reply.ok !== true || !reply.photo || reply.photo.id == null) {
                photoType._say(idx, reply && typeof reply.message === 'string' ? reply.message : 'Could not add that photo.')
                return
            }
            const list = helperStates[idx] || []
            list.push(photoRecord(t, list, reply.photo))
            helperStates[idx] = list
            photoType._say(idx, '')
            photoType._renderList(t, idx, helperStates)
        })
    },

    read: function (t, idx, helperStates) {
        return helperStates[idx] || []
    },

    /**
     * The markers on the map, one per photo, where it was taken: the photo
     * itself in a bubble whose tail points the way the camera faced — the same
     * marker a vector layer's Thumbnail attachment draws, turned by the same
     * Bearing maths. A photo with no heading gets the bubble with no tail; one
     * whose image cannot be shown here gets a camera glyph in it. Clicking one
     * opens the question's photos in the Viewer at that photo.
     *
     * Returned, not added: the caller puts them on the parent file's layer,
     * which ties their visibility to the file and to the feature being edited.
     *
     * WHAT IT LOOKS LIKE WHEN THIS BREAKS: a bubble with an empty frame is an
     * image url that did not load (the console says which); a bubble with no
     * tail on a photo that has a heading means Map_ was not ready to turn it.
     */
    associatedMarkers: function (t, value, feature) {
        const L = window.L
        if (!L) return []
        const parent = feature?.properties?.name || 'Unnamed Feature'
        const list = photoList(value)
        const markers = []
        list.forEach((p, i) => {
            if (!Array.isArray(p.coords) || p.coords.length < 2) return
            const lng = Number(p.coords[0])
            const lat = Number(p.coords[1])
            if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
            const thumb = thumbOf(p)
            const marker = L.marker([lat, lng], {
                icon: photoType._icon(L, p, thumb, L.latLng(lat, lng)),
                pane: 'drawToolPoints',
                title: p.name || 'Photo',
            })
            marker.bindPopup(
                [
                    `<div style="font-size: 13px;">`,
                    `<strong>${esc(p.name || 'Photo')}</strong><br>`,
                    `<em>Parent: ${esc(parent)}</em>`,
                    `</div>`,
                ].join('')
            )
            marker.on('click', () => photoType._view(list, i, parent))
            markers.push(marker)
        })
        return markers
    },

    /** The photo bubble for one photo, or a plain dot if it cannot be built. */
    _icon: function (L, p, thumb, latlng) {
        try {
            const heading = photoHeading(p)
            const turn =
                heading == null
                    ? null
                    : Bearing.decorateFeature({
                          config: { angleProp: 'heading' },
                          feature: { properties: { heading } },
                          latlong: latlng,
                      })
            const deco = Thumbnail.decorateFeature({
                config: {
                    pathProp: 'thumb',
                    sizePixels: 40,
                    emptyIcon: 'camera',
                },
                feature: { properties: { thumb: thumb || '' } },
                featureStyle: { fillColor: '#ffc400' },
            })
            if (deco) {
                return L.divIcon({
                    html: deco.html(turn ? turn.yaw : undefined),
                    iconSize: deco.iconSize,
                    className: deco.className,
                })
            }
        } catch (e) {
            console.warn('DrawTool photo: could not draw a photo marker', e)
        }
        return L.divIcon({
            html: `<div style="width:12px;height:12px;border-radius:50%;background:#ffc400;border:2px solid #000;"></div>`,
            iconSize: [16, 16],
            className: '',
        })
    },

    /** Open a question's photos in the Viewer, at photo `i`. */
    _view: function (list, i, parent) {
        const withUrl = list.filter((p) => typeof p.url === 'string' && p.url !== '')
        const at = withUrl.indexOf(list[i])
        if (at < 0) return
        try {
            L_.FUTURES.viewerImg = at
            Viewer_.changeImages(
                {
                    type: 'Feature',
                    geometry: null,
                    properties: {
                        name: parent,
                        images: withUrl.map((p) => ({
                            url: p.url,
                            name: p.name || 'Photo',
                        })),
                    },
                },
                { options: { layerName: 'DrawTool_photos' } }
            )
            const pp = UserInterfaceBridge.getPanelPercents()
            if (pp && pp.viewer === 0) UserInterfaceBridge.openViewerPanel()
        } catch (e) {
            console.warn('DrawTool photo: could not open the photo in the Viewer', e)
        }
    },

    _say: function (idx, text) {
        const el = document.querySelector(
            `#drawToolTemplater_${idx} .drawToolTemplaterPhotoHint`
        )
        if (el) el.textContent = text
    },

    _renderList: function (t, idx, helperStates) {
        const ul = document.getElementById(`drawToolTemplaterPhotoList_${idx}`)
        if (!ul) return
        const list = helperStates[idx] || []
        ul.innerHTML = list
            .map((p, i) => {
                const thumb = thumbOf(p)
                return [
                    `<li class='drawToolTemplaterPhotoItem'>`,
                    thumb
                        ? `<img src='${esc(thumb)}' alt='' />`
                        : `<div class='drawToolTemplaterPhotoNoThumb' title='The image is on the device that took it'><i class='mdi mdi-image-off mdi-18px'></i></div>`,
                    `<div class='drawToolTemplaterPhotoMeta'>`,
                    `<div>${esc(p.name || 'Photo ' + (i + 1))}</div>`,
                    `<div class='drawToolTemplaterPhotoSub'>${
                        Number.isFinite(Number(p.heading)) && p.heading != null
                            ? Math.round(Number(p.heading)) + '&deg;'
                            : 'no heading'
                    }</div>`,
                    `</div>`,
                    `<button class='drawToolTemplaterPhotoRemove' data-photo-idx='${i}' title='Remove'><i class='mdi mdi-close mdi-14px'></i></button>`,
                    `</li>`,
                ].join('')
            })
            .join('')

        ul.querySelectorAll('.drawToolTemplaterPhotoRemove').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                stop(e)
                // Unlinks the photo from this answer. It does not delete the
                // image: the edit can still be cancelled, and whoever stores
                // images cleans up when the parent feature is deleted.
                const cur = helperStates[idx] || []
                cur.splice(parseInt(btn.getAttribute('data-photo-idx'), 10), 1)
                helperStates[idx] = cur
                photoType._renderList(t, idx, helperStates)
            })
        })
    },
}

/**
 * A link to a track that has already been recorded: any line feature in the
 * Draw files on the map.
 *
 * It does not start a recording. A track runs for minutes, and saving one
 * re-renders the edit panel this form lives in, so recording from inside a
 * half-filled form would discard it. Record first (Draw's Track Me), then link.
 */
export const trackRefType = {
    markup: function (t, idx, label) {
        return [
            `<li id='drawToolTemplater_${idx}' class='drawToolTemplatertrack_ref'>`,
            `<div class='drawToolTemplaterFieldHeader'>`,
            `<div title='${esc(t.field)}'>${esc(label)}:</div>`,
            `<button class='drawToolTemplaterTrackPickBtn' data-field-idx='${idx}'>`,
            `<i class='mdi mdi-map-marker-path mdi-14px'></i> Link`,
            `</button>`,
            `</div>`,
            `<div class='drawToolTemplaterTrackChosen' id='drawToolTemplaterTrack_${idx}'></div>`,
            `<ul class='drawToolTemplaterTrackList' id='drawToolTemplaterTrackList_${idx}' style='display:none;'></ul>`,
            `</li>`,
        ].join('\n')
    },

    attach: function (t, idx, helperStates, properties) {
        const v = (properties || {})[t.field]
        helperStates[idx] = v && typeof v === 'object' ? v : null
        trackRefType._paint(t, idx, helperStates)

        const btn = document.querySelector(
            `#drawToolTemplater_${idx} .drawToolTemplaterTrackPickBtn`
        )
        if (!btn) return
        btn.addEventListener('click', (e) => {
            stop(e)
            const list = document.getElementById(`drawToolTemplaterTrackList_${idx}`)
            if (!list) return
            if (list.style.display !== 'none') {
                list.style.display = 'none'
                return
            }
            const candidates = trackRefType._candidates()
            if (!candidates.length) {
                const chosen = document.getElementById(`drawToolTemplaterTrack_${idx}`)
                if (chosen)
                    chosen.textContent =
                        'No tracks (line features) in the Draw files on the map yet.'
                return
            }
            list.innerHTML = candidates
                .map((c, i) =>
                    [
                        `<li class='drawToolTemplaterTrackItem' data-cand-idx='${i}'>`,
                        `<div>${esc(c.name)}</div>`,
                        `<div class='drawToolTemplaterTrackSub'>${esc(c.distance || '')} &middot; ${esc(c.fileName)}</div>`,
                        `</li>`,
                    ].join('')
                )
                .join('')
            list.style.display = ''
            list.querySelectorAll('.drawToolTemplaterTrackItem').forEach((item) => {
                item.addEventListener('click', (ev) => {
                    stop(ev)
                    const c = candidates[parseInt(item.getAttribute('data-cand-idx'), 10)]
                    if (!c) return
                    helperStates[idx] = trackRefValue(c)
                    list.style.display = 'none'
                    trackRefType._paint(t, idx, helperStates)
                })
            })
        })
    },

    read: function (t, idx, helperStates) {
        return helperStates[idx] || null
    },

    /** Line features from the Draw layers already built, not re-fetched. */
    _candidates: function () {
        const DT = drawTool()
        if (!DT || !Array.isArray(DT.files)) return []
        return lineCandidates(
            DT.files.map((file) => {
                const layer = L_.layers?.layer?.['DrawTool_' + file.id]
                const features = Array.isArray(layer)
                    ? layer
                          .map(
                              (entry) =>
                                  entry?.feature ||
                                  entry?._layers?.[Object.keys(entry._layers || {})[0]]?.feature
                          )
                          .filter(Boolean)
                    : []
                return { id: file.id, file_name: file.file_name, features }
            })
        )
    },

    _paint: function (t, idx, helperStates) {
        const el = document.getElementById(`drawToolTemplaterTrack_${idx}`)
        if (!el) return
        const v = helperStates[idx]
        if (!v) {
            el.textContent = 'None linked.'
            return
        }
        const m = Number(v.distance_m)
        el.innerHTML = [
            `<div class='drawToolTemplaterTrackChip'>`,
            `<i class='mdi mdi-map-marker-path mdi-14px'></i>`,
            `<span>${esc(v.name)}</span>`,
            v.distance_m != null && Number.isFinite(m)
                ? `<span class='drawToolTemplaterTrackSub'>${Math.round(m)} m</span>`
                : '',
            `<button class='drawToolTemplaterTrackClear' title='Unlink'><i class='mdi mdi-close mdi-14px'></i></button>`,
            `</div>`,
        ].join('')
        const clear = el.querySelector('.drawToolTemplaterTrackClear')
        if (clear)
            clear.addEventListener('click', (e) => {
                stop(e)
                // Unlinks only; the track stays where it is.
                helperStates[idx] = null
                trackRefType._paint(t, idx, helperStates)
            })
    },
}
