import React, { useRef, useState, useEffect, useCallback } from 'react'
import {
    Button,
    Chip,
    IconButton,
    Select,
    Tooltip,
} from '../../../../design-system/components'
import {
    GraphHeroDataSourceSwitcher,
    GraphHeroDownloadButton,
    GraphHeroEditButton,
    GraphHeroRefreshButton,
} from './GraphControls'
import ImageFloatingControls from './ImageFloatingControls'
import LayerInfoModal from '../../UserInterface_/LayerSettings/LayerInfoModal/LayerInfoModal'

/**
 * Always-visible VSCode-style Viewer Top Chrome:
 *   Row 1: Layer Graphs (N) | Feature Media (0) or per-type media tabs
 *   Row 2 (Per-Renderer Sub-Bar): Breadcrumbs & multi-item Select (hidden on Step 1)
 */
export default function ViewerTopBar({
    visibleModes = [],
    graphableLayerCount = 0,
    activeMode = 'graph',
    savedPreferredMode = null,
    showModeChooser = false,
    modeFallbackInfo = null,
    onSelectMode,
    breadcrumbs = [],
    onBack,
    modeItems = [],
    activeIndex = 0,
    graphHeroMeta = null,
    graphHeroActions = null,
    mediaHeroMeta = null,
    mediaHeroActions = null,
    onSelectItem,
}) {
    const tabsRef = useRef(null)
    const [canScrollLeft, setCanScrollLeft] = useState(false)
    const [canScrollRight, setCanScrollRight] = useState(false)

    const updateTabOverflow = useCallback(() => {
        const el = tabsRef.current
        if (!el) {
            setCanScrollLeft(false)
            setCanScrollRight(false)
            return
        }
        setCanScrollLeft(el.scrollLeft > 2)
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
    }, [])

    useEffect(() => {
        updateTabOverflow()
        const el = tabsRef.current
        if (!el) return
        const ro =
            typeof ResizeObserver !== 'undefined'
                ? new ResizeObserver(updateTabOverflow)
                : null
        if (ro) ro.observe(el)
        return () => {
            if (ro) ro.disconnect()
        }
    }, [visibleModes.length, updateTabOverflow])

    // Keep the active mode tab scrolled into view when switching modes or chevron visibility changes
    useEffect(() => {
        const el = tabsRef.current
        if (!el) return
        const raf = requestAnimationFrame(() => {
            const activeBtn = el.querySelector(
                '[role="tab"][aria-selected="true"]'
            )
            if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
                activeBtn.scrollIntoView({
                    inline: 'nearest',
                    block: 'nearest',
                })
                updateTabOverflow()
            }
        })
        return () => cancelAnimationFrame(raf)
    }, [
        activeMode,
        visibleModes.length,
        showModeChooser,
        canScrollLeft,
        canScrollRight,
        updateTabOverflow,
    ])

    const scrollTabs = (dir) => {
        const el = tabsRef.current
        if (!el) return
        el.scrollBy({ left: dir * 120, behavior: 'smooth' })
    }

    const mediaModes = visibleModes.filter(
        (m) => m.id !== 'graph' && m.count > 0
    )
    const totalMediaCount = mediaModes.reduce((sum, m) => sum + m.count, 0)
    const isMediaActive =
        !showModeChooser &&
        activeMode != null &&
        activeMode !== 'graph' &&
        mediaModes.some((m) => m.id === activeMode)
    const isGraphActive = !showModeChooser && activeMode === 'graph'
    const hasGraphableLayers =
        graphableLayerCount > 0 ||
        visibleModes.some((m) => m.id === 'graph' && m.count > 0)

    const navigableTabIds = [
        ...(hasGraphableLayers ? ['graph'] : []),
        ...mediaModes.map((m) => m.id),
    ]

    const handleTabKeyDown = (e, tabId) => {
        if (
            e.key !== 'ArrowRight' &&
            e.key !== 'ArrowLeft' &&
            e.key !== 'Home' &&
            e.key !== 'End'
        )
            return
        if (navigableTabIds.length === 0) return
        e.preventDefault()
        e.stopPropagation()
        if (typeof e.nativeEvent?.stopImmediatePropagation === 'function') {
            e.nativeEvent.stopImmediatePropagation()
        }
        const idx = Math.max(0, navigableTabIds.indexOf(tabId))
        let nextIdx = idx
        if (e.key === 'ArrowRight') {
            nextIdx = (idx + 1) % navigableTabIds.length
        } else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + navigableTabIds.length) % navigableTabIds.length
        } else if (e.key === 'Home') {
            nextIdx = 0
        } else if (e.key === 'End') {
            nextIdx = navigableTabIds.length - 1
        }
        const nextId = navigableTabIds[nextIdx]
        if (nextId) {
            onSelectMode?.(nextId)
            const nextBtn = tabsRef.current?.querySelector(
                `[role="tab"][data-mode-id="${nextId}"]`
            )
            if (nextBtn) {
                nextBtn.focus()
                nextBtn.scrollIntoView?.({
                    inline: 'nearest',
                    block: 'nearest',
                })
            }
        }
    }

    const showGraphHero =
        !showModeChooser && activeMode === 'graph' && Boolean(graphHeroMeta)
    const showMediaHero =
        !showModeChooser &&
        activeMode != null &&
        activeMode !== 'graph' &&
        Boolean(mediaHeroMeta) &&
        modeItems.length > 0
    const showItemPicker = modeItems.length > 1
    const singleGraphTitle =
        activeMode === 'graph' && modeItems.length === 1
            ? modeItems[0]?.item?.name || null
            : null
    const hasInteractiveBreadcrumbs =
        Boolean(onBack) ||
        breadcrumbs.length > 1 ||
        breadcrumbs.some((c) => typeof c.onClick === 'function')
    const hasBreadcrumbs =
        breadcrumbs.length > 0 &&
        (hasInteractiveBreadcrumbs || showItemPicker || Boolean(singleGraphTitle))
    const showSubBar =
        !showModeChooser &&
        !showGraphHero &&
        !showMediaHero &&
        (hasBreadcrumbs || showItemPicker || Boolean(modeFallbackInfo))

    const itemOptions = modeItems.map(({ item, idx }, pos) => ({
        value: String(idx),
        label: item?.custom
            ? 'Custom Graph'
            : item?.name || `Item ${pos + 1}`,
    }))

    const hasCustomItemInMode = modeItems.some(({ item }) => Boolean(item?.custom))
    const graphDropdownOptions =
        activeMode === 'graph' &&
        graphHeroMeta?.customGraphsEnabled &&
        !hasCustomItemInMode
            ? [
                  ...itemOptions,
                  { value: '__custom_graph__', label: 'Custom Graph' },
              ]
            : itemOptions

    const activePosInMode = modeItems.findIndex(({ idx }) => idx === activeIndex)

    return (
        <div className="viewerChromeStack">
            {/* Band 1: Always-Visible VSCode-Style Top Tabs */}
            <div
                className={`viewerModeStrip viewerVscodeTabBar${
                    canScrollLeft ? ' hasScrollLeft' : ''
                }${canScrollRight ? ' hasScrollRight' : ''}`}
            >
                {canScrollLeft && (
                    <IconButton
                        size="sm"
                        aria-label="Scroll tabs left"
                        className="viewerModeStripScrollBtn"
                        onClick={() => scrollTabs(-1)}
                    >
                        <i className="mdi mdi-chevron-left mdi-16px" />
                    </IconButton>
                )}
                <div
                    className="viewerModeStripTabs viewerVscodeTabs"
                    role="tablist"
                    aria-label="Viewer tabs"
                    ref={tabsRef}
                    onScroll={updateTabOverflow}
                >
                    <Tooltip
                        placement="bottom"
                        content={
                            hasGraphableLayers
                                ? `Layer Graphs — ${graphableLayerCount} ${
                                      graphableLayerCount === 1
                                          ? 'layer supports'
                                          : 'layers support'
                                  } graphing${
                                      savedPreferredMode === 'graph'
                                          ? ' (saved default)'
                                          : ''
                                  }`
                                : 'No layers in this mission support graphs'
                        }
                    >
                        <span className="viewerVscodeTabWrap">
                            <button
                                type="button"
                                role="tab"
                                data-mode-id="graph"
                                disabled={!hasGraphableLayers}
                                aria-selected={isGraphActive}
                                tabIndex={
                                    isGraphActive || !isMediaActive ? 0 : -1
                                }
                                className={`viewerVscodeTab${
                                    isGraphActive && hasGraphableLayers
                                        ? ' active'
                                        : ''
                                }${!hasGraphableLayers ? ' disabled' : ''}`}
                                onClick={() => {
                                    if (hasGraphableLayers)
                                        onSelectMode?.('graph')
                                }}
                                onKeyDown={(e) => handleTabKeyDown(e, 'graph')}
                            >
                                <i className="mdi mdi-chart-scatter-plot mdi-14px" />
                                <span>Layer Graphs</span>
                                <span className="viewerVscodeCount">
                                    ({graphableLayerCount})
                                </span>
                            </button>
                        </span>
                    </Tooltip>

                    <span
                        className="viewerVscodeTabDivider"
                        aria-hidden="true"
                    />

                    {totalMediaCount === 0 ? (
                        <Tooltip
                            placement="bottom"
                            content="Select a feature with attached media to view"
                        >
                            <span className="viewerVscodeTabWrap">
                                <button
                                    type="button"
                                    role="tab"
                                    disabled
                                    aria-selected={false}
                                    tabIndex={-1}
                                    className="viewerVscodeTab disabled"
                                >
                                    <i className="mdi mdi-image-multiple-outline mdi-14px" />
                                    <span>Feature Media</span>
                                    <span className="viewerVscodeCount">
                                        (0)
                                    </span>
                                </button>
                            </span>
                        </Tooltip>
                    ) : (
                        mediaModes.map((m) => {
                            const isActive =
                                !showModeChooser && activeMode === m.id
                            const isSaved = savedPreferredMode === m.id
                            return (
                                <Tooltip
                                    key={m.id}
                                    placement="bottom"
                                    content={`${m.label} (${m.count})${
                                        isSaved ? ' — saved default' : ''
                                    }`}
                                >
                                    <span className="viewerVscodeTabWrap">
                                        <button
                                            type="button"
                                            role="tab"
                                            data-mode-id={m.id}
                                            aria-selected={isActive}
                                            tabIndex={isActive ? 0 : -1}
                                            className={`viewerVscodeTab${
                                                isActive ? ' active' : ''
                                            }`}
                                            onClick={() => onSelectMode?.(m.id)}
                                            onKeyDown={(e) =>
                                                handleTabKeyDown(e, m.id)
                                            }
                                        >
                                            <i
                                                className={`mdi ${m.icon} mdi-14px`}
                                            />
                                            <span>{m.label}</span>
                                            <span className="viewerVscodeCount">
                                                ({m.count})
                                            </span>
                                        </button>
                                    </span>
                                </Tooltip>
                            )
                        })
                    )}
                </div>
                {canScrollRight && (
                    <IconButton
                        size="sm"
                        aria-label="Scroll tabs right"
                        className="viewerModeStripScrollBtn"
                        onClick={() => scrollTabs(1)}
                    >
                        <i className="mdi mdi-chevron-right mdi-16px" />
                    </IconButton>
                )}
            </div>

            {/* Band 2 (Graph Mode): LayersTool-inspired tinted Layer Hero */}
            {showGraphHero && (
                <div
                    className="viewerGraphHero"
                    style={{
                        '--viewer-layer-color':
                            graphHeroMeta.layerColor ||
                            'var(--color-vector, #245980)',
                    }}
                >
                    <div className="viewerGraphTitleBlock">
                        <div className="viewerGraphCrumbRow">
                            {onBack && (
                                <Tooltip content="Back to Graphs">
                                    <IconButton
                                        size="sm"
                                        aria-label="Back to Graphs"
                                        className="viewerGraphBackBtn"
                                        onClick={onBack}
                                    >
                                        <i className="mdi mdi-arrow-left mdi-16px" />
                                    </IconButton>
                                </Tooltip>
                            )}
                            <nav
                                className="viewerGraphCrumbNav"
                                aria-label="Graph navigation"
                            >
                                <button
                                    type="button"
                                    className="viewerGraphCrumbLink"
                                    onClick={graphHeroMeta.onClickGraphs}
                                >
                                    Graphs
                                </button>
                                <span
                                    className="viewerGraphCrumbSep"
                                    aria-hidden="true"
                                >
                                    ›
                                </span>
                                <span
                                    className="viewerGraphTypeBadge"
                                    title={`${graphHeroMeta.layerTypeLabel} Layer`}
                                    aria-hidden="true"
                                >
                                    <i
                                        className={`mdi ${graphHeroMeta.layerIcon} mdi-12px`}
                                    />
                                </span>
                                <span className="viewerGraphCrumbLayerPrefix">
                                    Layer:
                                </span>
                                {graphHeroMeta.onClickLayer ? (
                                    <button
                                        type="button"
                                        className="viewerGraphCrumbLayerName viewerGraphCrumbLayerBtn"
                                        title={graphHeroMeta.layerDisplayName}
                                        onClick={graphHeroMeta.onClickLayer}
                                    >
                                        {graphHeroMeta.layerDisplayName}
                                    </button>
                                ) : (
                                    <span
                                        className="viewerGraphCrumbLayerName"
                                        title={graphHeroMeta.layerDisplayName}
                                    >
                                        {graphHeroMeta.layerDisplayName}
                                    </span>
                                )}
                            </nav>
                            <div className="viewerGraphHeroTopRight">
                                {!graphHeroMeta.isActiveGraph &&
                                    graphHeroMeta.layerName && (
                                        <span
                                            className={`viewerLtStatusChip ${
                                                graphHeroMeta.isLayerOn
                                                    ? 'on'
                                                    : 'off'
                                            }`}
                                        >
                                            <span
                                                className="viewerLtStatusDot"
                                                aria-hidden="true"
                                            />
                                            {graphHeroMeta.isLayerOn
                                                ? 'ON'
                                                : 'OFF'}
                                        </span>
                                    )}
                                {graphHeroMeta.layerName && (
                                    <Tooltip
                                        content="Layer information"
                                        placement="bottom"
                                    >
                                        <IconButton
                                            size="sm"
                                            aria-label="Layer information"
                                            className="viewerGraphInfoBtn"
                                            onClick={() =>
                                                LayerInfoModal.open(
                                                    graphHeroMeta.layerName
                                                )
                                            }
                                        >
                                            <i className="mdi mdi-information-outline mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                )}
                            </div>
                        </div>

                        {graphHeroMeta.isActiveGraph && (
                            <div className="viewerGraphDropdownRow">
                                {graphHeroActions?.canEdit && (
                                    <GraphHeroEditButton
                                        isEditorOpen={
                                            graphHeroActions.isEditorOpen
                                        }
                                        onOpenEdit={graphHeroActions.onOpenEdit}
                                    />
                                )}
                                {graphDropdownOptions.length > 0 ? (
                                    <Select
                                        value={String(activeIndex)}
                                        onValueChange={(val) => {
                                            if (val === '__custom_graph__') {
                                                graphHeroMeta.onOpenCustomGraph?.()
                                            } else if (val != null) {
                                                onSelectItem(Number(val))
                                            }
                                        }}
                                        options={graphDropdownOptions}
                                        aria-label="Select graph preset"
                                        className="viewerGraphPresetSelect"
                                    />
                                ) : (
                                    <div
                                        className="viewerGraphStaticTitle"
                                        title={
                                            graphHeroMeta.isCustomGraph
                                                ? 'Custom Graph'
                                                : graphHeroMeta.activeTitle ||
                                                  'Graph'
                                        }
                                    >
                                        {graphHeroMeta.isCustomGraph
                                            ? 'Custom Graph'
                                            : graphHeroMeta.activeTitle ||
                                              'Graph'}
                                    </div>
                                )}
                                {graphHeroActions && (
                                    <GraphHeroDataSourceSwitcher
                                        currentScope={
                                            graphHeroActions.currentScope
                                        }
                                        hasFeature={graphHeroActions.hasFeature}
                                        canUseFeatureScope={
                                            graphHeroActions.canUseFeatureScope
                                        }
                                        featureScopeDisabledReason={
                                            graphHeroActions.featureScopeDisabledReason
                                        }
                                        onChangeScope={
                                            graphHeroActions.onChangeScope
                                        }
                                    />
                                )}
                                {graphHeroActions && (
                                    <GraphHeroDownloadButton
                                        canExportCsv={
                                            graphHeroActions.canExportCsv
                                        }
                                        onExportCsv={
                                            graphHeroActions.onExportCsv
                                        }
                                        canExportPng={
                                            graphHeroActions.canExportPng
                                        }
                                        onExportPng={
                                            graphHeroActions.onExportPng
                                        }
                                    />
                                )}
                                {graphHeroActions?.onRefresh && (
                                    <GraphHeroRefreshButton
                                        onRefresh={graphHeroActions.onRefresh}
                                    />
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Band 2 (Media Modes): Unified LayersTool-inspired Feature Media Hero */}
            {showMediaHero && (
                <div
                    className="viewerGraphHero viewerMediaHero"
                    style={{
                        '--viewer-layer-color':
                            mediaHeroMeta.layerColor ||
                            'var(--color-vector, #245980)',
                    }}
                >
                    <div className="viewerGraphTitleBlock">
                        <div className="viewerGraphCrumbRow">
                            <nav
                                className="viewerGraphCrumbNav"
                                aria-label="Feature media context"
                            >
                                <span
                                    className="viewerGraphTypeBadge"
                                    title={`${mediaHeroMeta.layerTypeLabel} Layer`}
                                    aria-hidden="true"
                                >
                                    <i
                                        className={`mdi ${mediaHeroMeta.layerIcon} mdi-12px`}
                                    />
                                </span>
                                <span className="viewerGraphCrumbLayerPrefix">
                                    Layer:
                                </span>
                                <span
                                    className="viewerGraphCrumbLayerName"
                                    title={mediaHeroMeta.layerDisplayName}
                                >
                                    {mediaHeroMeta.layerDisplayName}
                                </span>
                                <span
                                    className="viewerGraphCrumbSep"
                                    aria-hidden="true"
                                >
                                    ›
                                </span>
                                <span className="viewerGraphCrumbLayerPrefix">
                                    Feature:
                                </span>
                                <span
                                    className="viewerGraphCrumbLayerName"
                                    title={mediaHeroMeta.featureName}
                                >
                                    {mediaHeroMeta.featureName}
                                </span>
                            </nav>
                            <div className="viewerGraphHeroTopRight">
                                {mediaHeroMeta.layerName && (
                                    <Tooltip
                                        content="Layer information"
                                        placement="bottom"
                                    >
                                        <IconButton
                                            size="sm"
                                            aria-label="Layer information"
                                            className="viewerGraphInfoBtn"
                                            onClick={() =>
                                                LayerInfoModal.open(
                                                    mediaHeroMeta.layerName
                                                )
                                            }
                                        >
                                            <i className="mdi mdi-information-outline mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                )}
                            </div>
                        </div>

                        <div className="viewerGraphDropdownRow viewerMediaDropdownRow">
                            <Select
                                value={String(activeIndex)}
                                onValueChange={(val) => {
                                    if (val != null) onSelectItem(Number(val))
                                }}
                                options={itemOptions}
                                aria-label="Select media item"
                                className="viewerGraphPresetSelect"
                            />

                            {mediaHeroMeta.mode === 'image' &&
                                mediaHeroMeta.imageHudVisible && (
                                    <ImageFloatingControls
                                        visible
                                        variant="hero"
                                        resetToken={
                                            mediaHeroMeta.imageHudResetToken
                                        }
                                        {...mediaHeroMeta.imageCallbacks}
                                    />
                                )}

                            {mediaHeroActions?.kind === 'reset' && (
                                <div className="viewerMediaActionBar">
                                    <Tooltip
                                        content={
                                            mediaHeroActions.label ||
                                            'Reset view'
                                        }
                                        placement="bottom"
                                    >
                                        <IconButton
                                            size="sm"
                                            aria-label={
                                                mediaHeroActions.label ||
                                                'Reset view'
                                            }
                                            className="viewerMediaActionBtn"
                                            onClick={mediaHeroActions.onReset}
                                        >
                                            <i className="mdi mdi-home-variant-outline mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                </div>
                            )}

                            {mediaHeroActions?.kind === 'pdf' &&
                                activeMode === 'pdf' && (
                                <div className="viewerMediaActionBar viewerPdfActionBar">
                                    <Tooltip
                                        content="Previous page"
                                        placement="bottom"
                                    >
                                        <span>
                                            <IconButton
                                                id="pdfViewer-previous"
                                                className="viewerMediaActionBtn pdfViewer-toolbarButton pdfViewer-pageUp"
                                                size="sm"
                                                aria-label="Previous page"
                                                disabled={
                                                    mediaHeroActions.isPrevDisabled
                                                }
                                                onClick={
                                                    mediaHeroActions.onPrev
                                                }
                                            >
                                                <i className="mdi mdi-arrow-left mdi-16px" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <div className="viewerPdfPageBox">
                                        <input
                                            type="text"
                                            inputMode="numeric"
                                            aria-label="Page number"
                                            id="pdfViewer-pageNumber"
                                            className="pdfViewer-toolbarField pdfViewer-pageNumber viewerPdfPageInput"
                                            value={mediaHeroActions.pageDraft}
                                            onChange={(e) =>
                                                mediaHeroActions.onPageDraftChange?.(
                                                    e.target.value
                                                )
                                            }
                                            onBlur={() =>
                                                mediaHeroActions.onCommitPageDraft?.(
                                                    mediaHeroActions.pageDraft
                                                )
                                            }
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    mediaHeroActions.onCommitPageDraft?.(
                                                        mediaHeroActions.pageDraft
                                                    )
                                                    e.currentTarget.blur()
                                                } else if (e.key === 'Escape') {
                                                    mediaHeroActions.onCancelPageDraft?.()
                                                    e.currentTarget.blur()
                                                }
                                            }}
                                        />
                                        <span className="viewerPdfPageTotal">
                                            {`/ ${mediaHeroActions.numPages || '--'}`}
                                        </span>
                                    </div>
                                    <Tooltip
                                        content="Next page"
                                        placement="bottom"
                                    >
                                        <span>
                                            <IconButton
                                                id="pdfViewer-next"
                                                className="viewerMediaActionBtn pdfViewer-toolbarButton pdfViewer-pageDown"
                                                size="sm"
                                                aria-label="Next page"
                                                disabled={
                                                    mediaHeroActions.isNextDisabled
                                                }
                                                onClick={
                                                    mediaHeroActions.onNext
                                                }
                                            >
                                                <i className="mdi mdi-arrow-right mdi-16px" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <span className="viewerMediaActionSep" />
                                    <Tooltip
                                        content="Zoom out"
                                        placement="bottom"
                                    >
                                        <span>
                                            <IconButton
                                                id="pdfViewer-zoomOut"
                                                className="viewerMediaActionBtn pdfViewer-toolbarButton pdfViewer-zoomOut"
                                                size="sm"
                                                aria-label="Zoom out"
                                                disabled={
                                                    mediaHeroActions.isZoomOutDisabled
                                                }
                                                onClick={
                                                    mediaHeroActions.onZoomOut
                                                }
                                            >
                                                <i className="mdi mdi-minus mdi-16px" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                    <span className="viewerPdfZoomVal">
                                        {`${mediaHeroActions.zoomPercent}%`}
                                    </span>
                                    <Tooltip
                                        content="Zoom in"
                                        placement="bottom"
                                    >
                                        <span>
                                            <IconButton
                                                id="pdfViewer-zoomIn"
                                                className="viewerMediaActionBtn pdfViewer-toolbarButton pdfViewer-zoomIn"
                                                size="sm"
                                                aria-label="Zoom in"
                                                disabled={
                                                    mediaHeroActions.isZoomInDisabled
                                                }
                                                onClick={
                                                    mediaHeroActions.onZoomIn
                                                }
                                            >
                                                <i className="mdi mdi-plus mdi-16px" />
                                            </IconButton>
                                        </span>
                                    </Tooltip>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* Band 2 (Fallback Sub-Bar) */}
            {showSubBar && (
                <div className="viewerTopBarInner">
                    <div className="viewerTopBarLeft">
                        {hasBreadcrumbs && (
                            <nav
                                className="viewerBreadcrumbNav"
                                aria-label="Graph navigation"
                            >
                                {onBack && (
                                    <Tooltip content="Go back">
                                        <IconButton
                                            size="sm"
                                            aria-label="Go back"
                                            onClick={onBack}
                                        >
                                            <i className="mdi mdi-arrow-left mdi-16px" />
                                        </IconButton>
                                    </Tooltip>
                                )}
                                {breadcrumbs.map((crumb, idx) => {
                                    const isLast =
                                        idx === breadcrumbs.length - 1
                                    return (
                                        <React.Fragment
                                            key={`${crumb.label}-${idx}`}
                                        >
                                            {idx > 0 && (
                                                <span className="viewerBreadcrumbSep">
                                                    /
                                                </span>
                                            )}
                                            {crumb.onClick ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="viewerBreadcrumbBtn"
                                                    onClick={crumb.onClick}
                                                >
                                                    {crumb.label}
                                                </Button>
                                            ) : (
                                                <span
                                                    className={
                                                        isLast
                                                            ? 'viewerBreadcrumbCurrent'
                                                            : 'viewerBreadcrumbText'
                                                    }
                                                    title={crumb.label}
                                                >
                                                    {crumb.label}
                                                </span>
                                            )}
                                        </React.Fragment>
                                    )
                                })}
                                {singleGraphTitle && (
                                    <>
                                        <span className="viewerBreadcrumbSep">
                                            /
                                        </span>
                                        <span
                                            className="viewerBreadcrumbCurrent"
                                            title={singleGraphTitle}
                                        >
                                            {singleGraphTitle}
                                        </span>
                                    </>
                                )}
                                {showItemPicker && (
                                    <span className="viewerBreadcrumbSep">/</span>
                                )}
                            </nav>
                        )}

                        {!hasBreadcrumbs && modeItems.length > 1 && (
                            <Chip size="sm" variant="default">
                                {(activePosInMode >= 0 ? activePosInMode : 0) +
                                    1}{' '}
                                / {modeItems.length}
                            </Chip>
                        )}

                        {showItemPicker && (
                            <div className="viewerItemSelectWrap">
                                <Select
                                    value={String(activeIndex)}
                                    onValueChange={(val) => {
                                        if (val != null)
                                            onSelectItem(Number(val))
                                    }}
                                    options={itemOptions}
                                    aria-label="Select viewer item"
                                />
                            </div>
                        )}

                        {modeFallbackInfo && (
                            <Tooltip
                                content={`This feature has no ${modeFallbackInfo.preferredLabel}. Your ${modeFallbackInfo.preferredLabel} preference is kept for the next matching feature.`}
                            >
                                <span>
                                    <Chip size="sm" variant="warning">
                                        No {modeFallbackInfo.preferredLabel} ·
                                        showing {modeFallbackInfo.fallbackLabel}
                                    </Chip>
                                </span>
                            </Tooltip>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
