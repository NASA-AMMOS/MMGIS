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
    encodeToolState,
    filterSites,
    formatCoordinates,
    normalizeSites,
    resolveAssetUrl,
    splitHighlightParts,
} from '../helpers'
import '../ToursTool.css'

const HELP_KEY = 'ToursTool'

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
    if (site?.code && L_.layers?.data?.[site.code]) {
        L_.disableAllBut(site.code)
    }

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

export default function ToursToolApp({
    vars = {},
    initialSelection = null,
    onSelectionChange,
    onRegisterCleanup,
}) {
    const fallbackView = L_.configData?.msv?.view || [0, 0, 2]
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
        (site, stopIdx) => {
            if (!site) return
            const subs = site.subsites || []
            const safeIdx = subs.length
                ? Math.min(Math.max(stopIdx, 0), subs.length - 1)
                : 0
            const stop = subs.length ? subs[safeIdx] : site

            setActiveSiteCode(site.code)
            setActiveStopIdx(safeIdx)
            setDrawerOpen(true)

            L_.site = site.code
            navigateMapAndGlobe(stop, flyToEnabled)
            applyStopLayers(site, stop)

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
            visitSiteStop(site, initialSelection.stopIndex || 0)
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
                className: 'tt-mapPinWrapper',
                html: `<div class="tt-mapPin${isCurrent ? ' tt-mapPinActive' : ''}">${idx + 1}</div>`,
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
    }, [clearMapOverlay])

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

    // Keyboard navigation when tour drawer is open
    useEffect(() => {
        if (!drawerOpen) return
        const onKeyDown = (event) => {
            if (lightboxOpen) return
            const tag = event.target?.tagName
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

            if (event.key === 'Escape') {
                event.preventDefault()
                handleCloseDrawer()
            } else if (event.key === 'ArrowLeft' && hasSubsites) {
                event.preventDefault()
                handleStep(-1)
            } else if (event.key === 'ArrowRight' && hasSubsites) {
                event.preventDefault()
                handleStep(1)
            }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [drawerOpen, handleCloseDrawer, handleStep, hasSubsites, lightboxOpen])

    const handleCopyLink = useCallback(() => {
        if (!activeSite || !activeStop) return
        const token = encodeToolState(
            activeSite.code,
            hasSubsites ? activeStop.code : null
        )
        const url = new URL(window.location.href)
        url.searchParams.set('tools', `ToursTool$${token}`)
        const link = url.toString()

        if (navigator.clipboard?.writeText) {
            navigator.clipboard
                .writeText(link)
                .then(() => showToast('Copied tour link to clipboard'))
                .catch(() => showToast(`Tour link: ?tools=ToursTool$${token}`))
        } else {
            showToast(`Tour link: ?tools=ToursTool$${token}`)
        }
    }, [activeSite, activeStop, hasSubsites, showToast])

    const stopImageUrl = useMemo(
        () => resolveAssetUrl(activeStop?.image, missionPath),
        [activeStop?.image, missionPath]
    )

    const stopMarkdownHtml = useMemo(() => {
        if (!activeStop?.description) return ''
        return safeHTML(marked.parse(activeStop.description))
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

    return (
        <div className="tt-root">
            <div className="tt-listPane">
                <div className="tt-toolbar">
                    <div className="tt-toolbarTitle">
                        <div className="left">
                            <div className="mmgisToolTitle">Tours</div>
                            <span
                                className="tt-helpSlot"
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

                    <div className="tt-searchWrap">
                        <div className="tt-search">
                            <i className="mdi mdi-magnify mdi-16px" aria-hidden="true" />
                            <TextInput
                                ref={searchInputRef}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder="Filter tours, sites, or subsites…"
                                aria-label="Filter tours, sites, or subsites"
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

                    <div className="tt-viewBar">
                        <div className="tt-viewSummary">
                            {search.trim()
                                ? `${filtered.length} of ${sites.length} match · ${totalFilteredStops} stops`
                                : `${filtered.length} sites · ${totalFilteredStops} stops`}
                        </div>
                        <div className="tt-viewPill" role="group" aria-label="Filter by type">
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

                <div className="tt-scroll mmgisScrollbar" role="list">
                    {sites.length === 0 ? (
                        <div className="tt-empty">
                            <i className="mdi mdi-flag-variant-outline mdi-24px" />
                            <div>No tours or sites configured yet.</div>
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="tt-empty">
                            <div>
                                No tours or sites match &ldquo;{search.trim()}&rdquo;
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
                                    className={`tt-row${isActive ? ' tt-active' : ''}`}
                                    onClick={() => visitSiteStop(site, 0)}
                                >
                                    <div className="tt-rowThumb">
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
                                    <div className="tt-rowMain">
                                        <div className="tt-rowTitle">
                                            <HighlightText text={site.name} query={search} />
                                        </div>
                                        {(matchedSubsiteName || site.subtitle) && (
                                            <div className="tt-rowMeta">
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
                                    <span className="tt-count">
                                        {isMulti
                                            ? `${site.subsites.length} stops`
                                            : 'Site'}
                                    </span>
                                    <i
                                        className="mdi mdi-chevron-right mdi-16px tt-chevron"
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
                        className="tt-drawerScrim"
                        onClick={handleCloseDrawer}
                        aria-label="Back to tours list"
                        title="Back to tours list"
                    >
                        <i className="mdi mdi-chevron-left" aria-hidden="true" />
                    </button>

                    <section className="tt-drawer" aria-label={activeSite.name}>
                        <div className="tt-hero">
                            <div className="tt-heroTop">
                                <div className="tt-heroHeading">
                                    <div className="tt-heroTitle">{activeSite.name}</div>
                                    <div className="tt-heroSubtitle">
                                        {hasSubsites
                                            ? `${activeSite.subtitle ? `${activeSite.subtitle} · ` : ''}Stop ${clampedStopIdx + 1} of ${activeSite.subsites.length}`
                                            : activeSite.subtitle || 'Single site'}
                                    </div>
                                </div>
                                <div className="tt-heroActions">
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
                                    <Tooltip content="Close tour (Esc)" placement="bottom">
                                        <IconButton
                                            size="sm"
                                            aria-label="Close tour"
                                            onClick={handleCloseDrawer}
                                        >
                                            <i className="mdi mdi-close mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                </div>
                            </div>
                        </div>

                        {hasSubsites && (
                            <div className="tt-stepper">
                                <div className="tt-stepperRow">
                                    <IconButton
                                        size="md"
                                        aria-label="Previous subsite"
                                        title="Previous subsite (←)"
                                        disabled={clampedStopIdx === 0}
                                        onClick={() => handleStep(-1)}
                                    >
                                        <i className="mdi mdi-chevron-left mdi-18px" />
                                    </IconButton>
                                    <div className="tt-stopSelectWrap">
                                        <Select
                                            className="tt-stopSelect"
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
                                        title="Next subsite (→)"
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
                                    className="tt-stepDots"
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
                                            className={`tt-stepDot${
                                                idx === clampedStopIdx ? ' tt-active' : ''
                                            }`}
                                            onClick={() => visitSiteStop(activeSite, idx)}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        <div
                            className="tt-drawerBody mmgisScrollbar"
                            ref={drawerBodyRef}
                        >
                            <div className="tt-stopHeader">
                                <h3 className="tt-stopName">{activeStop.name}</h3>
                                {hasSubsites && (
                                    <span className="tt-stopBadge">
                                        {clampedStopIdx + 1}/{activeSite.subsites.length}
                                    </span>
                                )}
                            </div>

                            {stopImageUrl && (
                                <figure
                                    className="tt-figure"
                                    onClick={() => setLightboxOpen(true)}
                                    title="Click to enlarge image"
                                >
                                    <img src={stopImageUrl} alt={activeStop.name} />
                                    <figcaption className="tt-figureCaption">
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

                            <div className="tt-metaChips">
                                <span className="tt-chip">
                                    {formatCoordinates(
                                        activeStop.lat,
                                        activeStop.lng,
                                        activeStop.zoom
                                    )}
                                </span>
                                {activeStopLayers.map((layerName) => (
                                    <span
                                        key={layerName}
                                        className="tt-chip tt-layerChip"
                                    >
                                        {layerName}
                                    </span>
                                ))}
                            </div>

                            {stopMarkdownHtml && (
                                <div
                                    className="tt-markdown"
                                    dangerouslySetInnerHTML={{ __html: stopMarkdownHtml }}
                                />
                            )}
                        </div>

                        <div className="tt-drawerFooter">
                            <Button
                                variant="secondary"
                                size="sm"
                                onClick={handleCloseDrawer}
                            >
                                ← All Tours
                            </Button>
                            {hasSubsites && (
                                <span className="tt-kbdHint">
                                    <kbd>←</kbd> <kbd>→</kbd> step · <kbd>Esc</kbd> back
                                </span>
                            )}
                        </div>
                    </section>
                </>
            )}

            {toastMessage && (
                <div className="tt-toast" role="status" aria-live="polite">
                    <span>{toastMessage}</span>
                </div>
            )}

            {stopImageUrl && (
                <Modal
                    open={lightboxOpen}
                    onOpenChange={setLightboxOpen}
                    className="tt-lightboxPopup"
                >
                    <div className="tt-lightboxHeader">
                        <Modal.Title>{activeStop?.name || 'Image'}</Modal.Title>
                        <IconButton
                            size="sm"
                            aria-label="Close image"
                            onClick={() => setLightboxOpen(false)}
                        >
                            <i className="mdi mdi-close mdi-16px" />
                        </IconButton>
                    </div>
                    <img
                        className="tt-lightboxImg"
                        src={stopImageUrl}
                        alt={activeStop?.name || ''}
                    />
                    {activeStop?.imageCaption && (
                        <div className="tt-lightboxCaption">
                            {activeStop.imageCaption}
                        </div>
                    )}
                </Modal>
            )}
        </div>
    )
}
