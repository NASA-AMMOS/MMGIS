import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L_ from '@basics/Layers_/Layers_'
import Help from '@basics/UserInterface_/components/Help/Help'
import marked from '@essence/services/Markdown'
import { safeHTML } from '@essence/services/Sanitize'
import {
    Button,
    IconButton,
    Modal,
    Select,
    TextInput,
    Tooltip,
} from '@design/components'
import {
    addExternalLinkAttrs,
    encodeToolState,
    filterSites,
    formatCoordinates,
    formatTimeSpec,
    normalizeSites,
    resolveAssetUrl,
    resolveStopTime,
    splitHighlightParts,
} from '../helpers'
import '../SitesTool.css'

const HELP_KEY = 'SitesTool'
const DEFAULT_VIEW = [0, 0, 2]

function HighlightText({ text, query }) {
    const parts = splitHighlightParts(text, query)
    return (
        <>
            {parts.map((part, idx) =>
                part.match ? (
                    <mark key={idx}>{part.text}</mark>
                ) : (
                    <React.Fragment key={idx}>{part.text}</React.Fragment>
                )
            )}
        </>
    )
}

function navigateMapAndGlobe(stop, flyToEnabled) {
    const view = [stop.lat, stop.lng, stop.zoom]
    L_.view = view

    const leafletMap = L_.Map_?.map
    if (leafletMap) {
        if (flyToEnabled && typeof leafletMap.flyTo === 'function') {
            leafletMap.flyTo([stop.lat, stop.lng], stop.zoom, {
                duration: 0.75,
            })
        } else if (typeof L_.Map_?.resetView === 'function') {
            L_.Map_.resetView(view)
        } else if (typeof leafletMap.setView === 'function') {
            leafletMap.setView([stop.lat, stop.lng], stop.zoom)
        }
    } else if (typeof L_.Map_?.resetView === 'function') {
        L_.Map_.resetView(view)
    }

    if (L_.hasGlobe && typeof L_.Globe_?.litho?.setCenter === 'function') {
        L_.Globe_.litho.setCenter(view)
    }
}

function applyStopLayers(site, stop) {
    const wanted = stop?.layers?.length ? stop.layers : site?.layers || []
    if (!wanted.length || !L_.layers?.data) return

    for (const name of wanted) {
        const layerObj =
            L_.layers.data[name] ||
            (L_.layers.dataFlat || []).find(
                (l) => l.name === name || l.display_name === name
            )
        if (layerObj && L_.layers.on?.[layerObj.name] !== true) {
            L_.toggleLayer(layerObj)
        }
    }
}

function applyStopTime(site, stop) {
    const timeSpec = resolveStopTime(site, stop)
    if (!timeSpec) return
    const tc = L_.TimeControl_
    if (!tc?.enabled || typeof tc.setTime !== 'function') return
    const timeUI = tc.timeUI
    if (timeUI?.now === true && typeof timeUI.toggleTimeNow === 'function') {
        timeUI.toggleTimeNow(false)
    }
    const targetMode = timeSpec.isRange ? 'Range' : 'Point'
    if (
        Array.isArray(timeUI?.modes) &&
        timeUI.modes[timeUI.modeIndex] !== targetMode &&
        typeof timeUI.changeMode === 'function'
    ) {
        const modeIdx = timeUI.modes.indexOf(targetMode)
        if (modeIdx >= 0) {
            timeUI.changeMode(modeIdx)
        }
    }
    const startTime = timeSpec.isRange
        ? timeSpec.startTime
        : new Date(0).toISOString()
    tc.setTime(
        startTime,
        timeSpec.endTime,
        false,
        '00:00:00',
        timeSpec.currentTime
    )
}

export default function SitesToolApp({
    vars = {},
    initialSelection = null,
    onSelectionChange,
    onRegisterCleanup,
}) {
    const fallbackView = L_.configData?.msv?.view || DEFAULT_VIEW
    const missionPath = L_.missionPath || ''
    const flyToEnabled = vars.flyTo !== false
    const showMapPins = vars.showMapPins !== false

    const sites = useMemo(
        () => normalizeSites(vars.sites, fallbackView),
        [vars.sites, fallbackView]
    )

    const [search, setSearch] = useState('')
    const [filterMode, setFilterMode] = useState('all')
    const [activeSiteCode, setActiveSiteCode] = useState(
        initialSelection?.siteCode || null
    )
    const [activeStopIdx, setActiveStopIdx] = useState(
        initialSelection?.stopIndex || 0
    )
    const [drawerOpen, setDrawerOpen] = useState(Boolean(initialSelection?.siteCode))
    const [lightboxOpen, setLightboxOpen] = useState(false)
    const [toastMessage, setToastMessage] = useState(null)

    const searchInputRef = useRef(null)
    const drawerBodyRef = useRef(null)
    const toastTimerRef = useRef(null)
    const mapLayerGroupRef = useRef(null)

    const showToast = useCallback((msg) => {
        setToastMessage(msg)
        clearTimeout(toastTimerRef.current)
        toastTimerRef.current = setTimeout(() => setToastMessage(null), 2400)
    }, [])

    useEffect(() => {
        Help.finalize(HELP_KEY)
        return () => clearTimeout(toastTimerRef.current)
    }, [])

    const clearMapOverlay = useCallback(() => {
        const leafletMap = L_.Map_?.map
        if (mapLayerGroupRef.current && leafletMap) {
            try {
                leafletMap.removeLayer(mapLayerGroupRef.current)
            } catch {
                // ignore cleanup errors if map already cleared
            }
        }
        mapLayerGroupRef.current = null
    }, [])

    useEffect(() => {
        if (typeof onRegisterCleanup === 'function') {
            onRegisterCleanup(clearMapOverlay)
        }
        return () => clearMapOverlay()
    }, [clearMapOverlay, onRegisterCleanup])

    const activeSite = useMemo(
        () => sites.find((s) => s.code === activeSiteCode) || null,
        [sites, activeSiteCode]
    )

    const hasSubsites = Boolean(activeSite?.subsites?.length > 0)
    const clampedStopIdx = hasSubsites
        ? Math.min(Math.max(activeStopIdx, 0), activeSite.subsites.length - 1)
        : 0
    const activeStop = activeSite
        ? hasSubsites
            ? activeSite.subsites[clampedStopIdx]
            : activeSite
        : null

    const filtered = useMemo(
        () => filterSites(sites, search, filterMode),
        [sites, search, filterMode]
    )

    const totalFilteredStops = useMemo(
        () =>
            filtered.reduce(
                (acc, item) => acc + (item.site.subsites?.length || 1),
                0
            ),
        [filtered]
    )

    const visitSiteStop = useCallback(
        (site, stopIdx, options = {}) => {
            if (!site) return
            const subs = site.subsites || []
            const safeIdx = subs.length
                ? Math.min(Math.max(stopIdx, 0), subs.length - 1)
                : 0
            const stop = subs.length ? subs[safeIdx] : site

            setActiveSiteCode(site.code)
            setActiveStopIdx(safeIdx)
            setDrawerOpen(true)

            if (!options.skipNavigate) {
                navigateMapAndGlobe(stop, flyToEnabled)
            }
            applyStopLayers(site, stop)
            applyStopTime(site, stop)

            if (typeof onSelectionChange === 'function') {
                onSelectionChange({
                    siteCode: site.code,
                    stopCode: subs.length ? stop.code : null,
                    stopIndex: safeIdx,
                })
            }

            if (drawerBodyRef.current) {
                drawerBodyRef.current.scrollTop = 0
            }
        },
        [flyToEnabled, onSelectionChange]
    )

    // Trigger initial navigation when opened via deep link
    const appliedInitialRef = useRef(false)
    useEffect(() => {
        if (appliedInitialRef.current || !initialSelection?.siteCode) return
        const site = sites.find((s) => s.code === initialSelection.siteCode)
        if (site) {
            appliedInitialRef.current = true
            visitSiteStop(site, initialSelection.stopIndex || 0, {
                skipNavigate: Boolean(initialSelection.preserveMapView),
            })
        }
    }, [initialSelection, sites, visitSiteStop])

    // Render numbered stop pins and connecting route polyline on the 2D Leaflet map
    useEffect(() => {
        clearMapOverlay()
        if (!showMapPins || !drawerOpen || !activeSite) return

        const leafletMap = L_.Map_?.map
        const Leaflet = typeof window !== 'undefined' ? window.L : null
        if (!leafletMap || !Leaflet) return

        const stops = hasSubsites ? activeSite.subsites : [activeSite]
        const group = Leaflet.layerGroup()

        if (stops.length > 1) {
            const coords = stops.map((s) => [s.lat, s.lng])
            Leaflet.polyline(coords, {
                color: '#08aeea',
                weight: 2,
                opacity: 0.85,
                dashArray: '6 4',
                interactive: false,
            }).addTo(group)
        }

        stops.forEach((stop, idx) => {
            const isCurrent = idx === (hasSubsites ? clampedStopIdx : 0)
            const icon = Leaflet.divIcon({
                className: 'st-mapPinWrapper',
                html: `<div class="st-mapPin${isCurrent ? ' st-mapPinActive' : ''}">${idx + 1}</div>`,
                iconSize: [24, 24],
                iconAnchor: [12, 12],
            })
            const marker = Leaflet.marker([stop.lat, stop.lng], {
                icon,
                title: `${idx + 1}. ${stop.name}`,
                zIndexOffset: isCurrent ? 1000 : 100,
            })
            marker.on('click', () => {
                visitSiteStop(activeSite, idx)
            })
            marker.addTo(group)
        })

        group.addTo(leafletMap)
        mapLayerGroupRef.current = group
    }, [
        activeSite,
        clampedStopIdx,
        clearMapOverlay,
        drawerOpen,
        hasSubsites,
        showMapPins,
        visitSiteStop,
    ])

    const handleCloseDrawer = useCallback(() => {
        setDrawerOpen(false)
        clearMapOverlay()
        if (typeof onSelectionChange === 'function') {
            onSelectionChange(null)
        }
    }, [clearMapOverlay, onSelectionChange])

    const handleResetOverview = useCallback(() => {
        setDrawerOpen(false)
        setActiveSiteCode(null)
        setActiveStopIdx(0)
        clearMapOverlay()
        if (typeof onSelectionChange === 'function') {
            onSelectionChange(null)
        }
        if (typeof L_.home === 'function') {
            L_.home()
        } else if (typeof L_.Map_?.resetView === 'function') {
            L_.Map_.resetView(fallbackView)
        }
    }, [clearMapOverlay, fallbackView, onSelectionChange])

    const handleStep = useCallback(
        (delta) => {
            if (!activeSite || !hasSubsites) return
            const next = clampedStopIdx + delta
            if (next < 0 || next >= activeSite.subsites.length) return
            visitSiteStop(activeSite, next)
        },
        [activeSite, clampedStopIdx, hasSubsites, visitSiteStop]
    )

    const handleCopyLink = useCallback(() => {
        if (!activeSite || !activeStop) return
        const token = encodeToolState(
            activeSite.code,
            hasSubsites ? activeStop.code : null
        )
        const url = new URL(window.location.href)
        if (url.searchParams.has('s')) {
            url.searchParams.delete('s')
            if (!url.searchParams.has('mission') && L_.mission) {
                url.searchParams.set('mission', L_.mission)
            }
        }
        url.searchParams.delete('mapLat')
        url.searchParams.delete('mapLon')
        url.searchParams.delete('mapZoom')
        url.searchParams.set('tools', `SitesTool$${token}`)
        const link = url.toString()

        const fallbackCopy = () => {
            let copied = false
            try {
                const ta = document.createElement('textarea')
                ta.value = link
                ta.setAttribute('readonly', '')
                ta.style.position = 'fixed'
                ta.style.opacity = '0'
                document.body.appendChild(ta)
                ta.select()
                copied = document.execCommand('copy')
                document.body.removeChild(ta)
            } catch {
                copied = false
            }
            if (copied) {
                showToast('Copied site link to clipboard')
            } else if (typeof window.prompt === 'function') {
                window.prompt('Copy site link:', link)
            } else {
                showToast(link)
            }
        }

        if (navigator.clipboard?.writeText) {
            navigator.clipboard
                .writeText(link)
                .then(() => showToast('Copied site link to clipboard'))
                .catch(fallbackCopy)
        } else {
            fallbackCopy()
        }
    }, [activeSite, activeStop, hasSubsites, showToast])

    const stopImageUrl = useMemo(
        () => resolveAssetUrl(activeStop?.image, missionPath),
        [activeStop?.image, missionPath]
    )

    const stopMarkdownHtml = useMemo(() => {
        if (!activeStop?.description) return ''
        return safeHTML(addExternalLinkAttrs(marked.parse(activeStop.description)))
    }, [activeStop?.description])

    const stopSelectOptions = useMemo(() => {
        if (!hasSubsites) return []
        return activeSite.subsites.map((sub, idx) => ({
            value: String(idx),
            label: `${idx + 1} / ${activeSite.subsites.length} · ${sub.name}`,
        }))
    }, [activeSite, hasSubsites])

    const activeStopLayers = useMemo(() => {
        if (!activeSite) return []
        return activeStop?.layers?.length
            ? activeStop.layers
            : activeSite.layers || []
    }, [activeSite, activeStop])

    const activeStopTimeLabel = useMemo(
        () => formatTimeSpec(resolveStopTime(activeSite, activeStop)),
        [activeSite, activeStop]
    )

    return (
        <div className="st-root">
            <div className="st-listPane">
                <div className="st-toolbar">
                    <div className="st-toolbarTitle">
                        <div className="left">
                            <div className="mmgisToolTitle">Sites</div>
                            <span
                                className="st-helpSlot"
                                dangerouslySetInnerHTML={{
                                    __html: Help.getComponent(HELP_KEY),
                                }}
                            />
                        </div>
                        <div className="right">
                            <Tooltip content="Reset to mission overview" placement="bottom">
                                <IconButton
                                    size="sm"
                                    aria-label="Reset to mission overview"
                                    onClick={handleResetOverview}
                                >
                                    <i className="mdi mdi-home-variant-outline mdi-16px" />
                                </IconButton>
                            </Tooltip>
                        </div>
                    </div>

                    <div className="st-searchWrap">
                        <div className="st-search">
                            <i className="mdi mdi-magnify mdi-16px" aria-hidden="true" />
                            <TextInput
                                ref={searchInputRef}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Filter sites, tours, or subsites…"
                                aria-label="Filter sites, tours, or subsites"
                            />
                            {search && (
                                <IconButton
                                    size="sm"
                                    aria-label="Clear filter"
                                    onClick={() => {
                                        setSearch('')
                                        searchInputRef.current?.focus()
                                    }}
                                >
                                    <i className="mdi mdi-close mdi-14px" />
                                </IconButton>
                            )}
                        </div>
                    </div>

                    <div className="st-viewBar">
                        <div className="st-viewSummary">
                            {search.trim()
                                ? `${filtered.length} of ${sites.length} match · ${totalFilteredStops} stops`
                                : `${filtered.length} sites · ${totalFilteredStops} stops`}
                        </div>
                        <div className="st-viewPill" role="group" aria-label="Filter by type">
                            {[
                                { id: 'all', label: 'All' },
                                { id: 'multi', label: 'Tours' },
                                { id: 'single', label: 'Sites' },
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    aria-pressed={filterMode === opt.id}
                                    onClick={() => setFilterMode(opt.id)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="st-scroll mmgisScrollbar" role="list">
                    {sites.length === 0 ? (
                        <div className="st-empty">
                            <i className="mdi mdi-map-marker-outline mdi-24px" />
                            <div>No sites configured yet.</div>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="st-empty">
                            <div>
                                {search.trim()
                                    ? `No sites or tours match \u201c${search.trim()}\u201d`
                                    : filterMode === 'tours'
                                    ? 'No multi-stop tours configured.'
                                    : 'No single sites configured.'}
                            </div>
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                    setSearch('')
                                    setFilterMode('all')
                                }}
                            >
                                Reset filter
                            </Button>
                        </div>
                    ) : (
                        filtered.map(({ site, matchedSubsiteName }) => {
                            const isMulti = site.subsites.length > 0
                            const isActive = activeSiteCode === site.code
                            const thumbUrl = resolveAssetUrl(
                                site.image || site.subsites[0]?.image,
                                missionPath
                            )
                            return (
                                <button
                                    key={site.code}
                                    type="button"
                                    role="listitem"
                                    className={`st-row${isActive ? ' st-active' : ''}`}
                                    onClick={() => visitSiteStop(site, 0)}
                                >
                                    <div className="st-rowThumb">
                                        {thumbUrl ? (
                                            <img src={thumbUrl} alt="" loading="lazy" />
                                        ) : (
                                            <i
                                                className={`mdi ${
                                                    isMulti
                                                        ? 'mdi-flag-variant-outline'
                                                        : 'mdi-map-marker-outline'
                                                } mdi-16px`}
                                                aria-hidden="true"
                                            />
                                        )}
                                    </div>
                                    <div className="st-rowMain">
                                        <div className="st-rowTitle">
                                            <HighlightText text={site.name} query={search} />
                                        </div>
                                        {(matchedSubsiteName || site.subtitle) && (
                                            <div className="st-rowMeta">
                                                {matchedSubsiteName ? (
                                                    <>
                                                        Matches stop:{' '}
                                                        <HighlightText
                                                            text={matchedSubsiteName}
                                                            query={search}
                                                        />
                                                    </>
                                                ) : (
                                                    <HighlightText
                                                        text={site.subtitle}
                                                        query={search}
                                                    />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <span className="st-count">
                                        {isMulti
                                            ? `${site.subsites.length} stops`
                                            : 'Site'}
                                    </span>
                                    <i
                                        className="mdi mdi-chevron-right mdi-16px st-chevron"
                                        aria-hidden="true"
                                    />
                                </button>
                            )
                        })
                    )}
                </div>
            </div>

            {drawerOpen && activeSite && activeStop && (
                <>
                    <button
                        type="button"
                        className="st-drawerScrim"
                        onClick={handleCloseDrawer}
                        aria-label="Back to sites list"
                        title="Back to sites list"
                    >
                        <i className="mdi mdi-chevron-left" aria-hidden="true" />
                    </button>

                    <section className="st-drawer" aria-label={activeSite.name}>
                        <div className="st-hero">
                            <div className="st-heroTop">
                                <div className="st-heroHeading">
                                    <div className="st-heroTitle">{activeSite.name}</div>
                                    <div className="st-heroSubtitle">
                                        {hasSubsites
                                            ? `${activeSite.subtitle ? `${activeSite.subtitle} · ` : ''}Stop ${clampedStopIdx + 1} of ${activeSite.subsites.length}`
                                            : activeSite.subtitle || 'Single site'}
                                    </div>
                                </div>
                                <div className="st-heroActions">
                                    <Tooltip content="Fly to location" placement="bottom">
                                        <IconButton
                                            size="sm"
                                            aria-label="Fly to location"
                                            onClick={() =>
                                                navigateMapAndGlobe(
                                                    activeStop,
                                                    flyToEnabled
                                                )
                                            }
                                        >
                                            <i className="mdi mdi-crosshairs-gps mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip content="Copy link to this stop" placement="bottom">
                                        <IconButton
                                            size="sm"
                                            aria-label="Copy link to this stop"
                                            onClick={handleCopyLink}
                                        >
                                            <i className="mdi mdi-link-variant mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                    <Tooltip content="Close site" placement="bottom">
                                        <IconButton
                                            size="sm"
                                            aria-label="Close site"
                                            onClick={handleCloseDrawer}
                                        >
                                            <i className="mdi mdi-close mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                </div>
                            </div>
                        </div>

                        {hasSubsites && (
                            <div className="st-stepper">
                                <div className="st-stepperRow">
                                    <IconButton
                                        size="md"
                                        aria-label="Previous subsite"
                                        title="Previous subsite"
                                        disabled={clampedStopIdx === 0}
                                        onClick={() => handleStep(-1)}
                                    >
                                        <i className="mdi mdi-chevron-left mdi-18px" />
                                    </IconButton>
                                    <div className="st-stopSelectWrap">
                                        <Select
                                            className="st-stopSelect"
                                            value={String(clampedStopIdx)}
                                            onValueChange={(val) =>
                                                visitSiteStop(activeSite, Number(val))
                                            }
                                            options={stopSelectOptions}
                                            aria-label="Select subsite"
                                        />
                                    </div>
                                    <IconButton
                                        size="md"
                                        aria-label="Next subsite"
                                        title="Next subsite"
                                        disabled={
                                            clampedStopIdx >=
                                            activeSite.subsites.length - 1
                                        }
                                        onClick={() => handleStep(1)}
                                    >
                                        <i className="mdi mdi-chevron-right mdi-18px" />
                                    </IconButton>
                                </div>
                                <div
                                    className="st-stepDots"
                                    role="tablist"
                                    aria-label="Tour stops"
                                >
                                    {activeSite.subsites.map((sub, idx) => (
                                        <button
                                            key={sub.code}
                                            type="button"
                                            role="tab"
                                            aria-selected={idx === clampedStopIdx}
                                            title={`${idx + 1}. ${sub.name}`}
                                            className={`st-stepDot${
                                                idx === clampedStopIdx ? ' st-active' : ''
                                            }`}
                                            onClick={() => visitSiteStop(activeSite, idx)}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        <div
                            className="st-drawerBody mmgisScrollbar"
                            ref={drawerBodyRef}
                        >
                            <div className="st-stopHeader">
                                <h3 className="st-stopName">{activeStop.name}</h3>
                                {hasSubsites && (
                                    <span className="st-stopBadge">
                                        {clampedStopIdx + 1}/{activeSite.subsites.length}
                                    </span>
                                )}
                            </div>

                            {stopImageUrl && (
                                <figure
                                    className="st-figure"
                                    onClick={() => setLightboxOpen(true)}
                                    title="Click to enlarge image"
                                >
                                    <img src={stopImageUrl} alt={activeStop.name} />
                                    <figcaption className="st-figureCaption">
                                        <span>
                                            {activeStop.imageCaption || activeStop.name}
                                        </span>
                                        <i
                                            className="mdi mdi-fullscreen mdi-14px"
                                            aria-hidden="true"
                                        />
                                    </figcaption>
                                </figure>
                            )}

                            <div className="st-metaChips">
                                <span className="st-chip">
                                    {formatCoordinates(
                                        activeStop.lat,
                                        activeStop.lng,
                                        activeStop.zoom
                                    )}
                                </span>
                                {activeStopTimeLabel && (
                                    <span className="st-chip st-timeChip">
                                        <i
                                            className="mdi mdi-clock-outline mdi-12px"
                                            aria-hidden="true"
                                        />
                                        {activeStopTimeLabel}
                                    </span>
                                )}
                                {activeStopLayers.map((layerName) => (
                                    <span
                                        key={layerName}
                                        className="st-chip st-layerChip"
                                    >
                                        {layerName}
                                    </span>
                                ))}
                            </div>

                            {stopMarkdownHtml && (
                                <div
                                    className="st-markdown"
                                    dangerouslySetInnerHTML={{ __html: stopMarkdownHtml }}
                                />
                            )}
                        </div>

                        <div className="st-drawerFooter">
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={handleCloseDrawer}
                            >
                                ← All Sites
                            </Button>
                        </div>
                    </section>
                </>
            )}

            {toastMessage && (
                <div className="st-toast" role="status" aria-live="polite">
                    <span>{toastMessage}</span>
                </div>
            )}

            {stopImageUrl && (
                <Modal
                    open={lightboxOpen}
                    onOpenChange={setLightboxOpen}
                    className="st-lightboxPopup"
                >
                    <div className="st-lightboxHeader">
                        <Modal.Title className="st-lightboxTitle">
                            {activeStop?.name || 'Image'}
                        </Modal.Title>
                        <IconButton
                            size="sm"
                            aria-label="Close image"
                            onClick={() => setLightboxOpen(false)}
                        >
                            <i className="mdi mdi-close mdi-16px" />
                        </IconButton>
                    </div>
                    <div className="st-lightboxBody">
                        <img
                            className="st-lightboxImg"
                            src={stopImageUrl}
                            alt={activeStop?.name || ''}
                        />
                    </div>
                    {activeStop?.imageCaption && (
                        <div className="st-lightboxCaption">
                            {activeStop.imageCaption}
                        </div>
                    )}
                </Modal>
            )}
        </div>
    )
}
