import React, { useRef, useState, useEffect, useCallback } from 'react'
import {
    Button,
    Chip,
    IconButton,
    Select,
    Tooltip,
} from '../../../../design-system/components'

/**
 * Option 1 Fixed Multi-Renderer Viewer Top Chrome:
 *   Row 1 (Fixed Mode Strip): Always anchored in the same position at the top.
 *          Shows only media renderers present on the feature (hides empty media tabs),
 *          and ALWAYS shows GRAPH (since ad-hoc graphs are always an option).
 *   Row 2 (Per-Renderer Sub-Bar): Breadcrumbs / item Select (scoped to activeMode) / 2-Pane split.
 */
export default function ViewerTopBar({
    visibleModes = [],
    graphableLayerCount = 0,
    activeMode = 'graph',
    savedPreferredMode = null,
    showModeChooser = false,
    modeFallbackInfo = null,
    onSelectMode,
    onShowModeChooser,
    breadcrumbs = [],
    onBack,
    modeItems = [],
    activeIndex = 0,
    onSelectItem,
    canSplit = false,
    splitMode = false,
    onToggleSplit,
    splitGraphIndex = -1,
    onChangeSplitIndex,
    graphOptions = [],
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

    // Keep the active mode tab scrolled into view when switching modes
    useEffect(() => {
        const el = tabsRef.current
        if (!el) return
        const activeBtn = el.querySelector('[role="tab"][aria-selected="true"]')
        if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
            activeBtn.scrollIntoView({ inline: 'nearest', block: 'nearest' })
            updateTabOverflow()
        }
    }, [activeMode, visibleModes.length, showModeChooser, updateTabOverflow])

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

    const hasModeItems = modeItems.length > 0
    const showItemPicker =
        modeItems.length > 1 || (activeMode === 'graph' && modeItems.length > 0)
    const hasBreadcrumbs = breadcrumbs.length > 0
    const showSubBar =
        !showModeChooser &&
        (hasBreadcrumbs ||
            showItemPicker ||
            canSplit ||
            Boolean(modeFallbackInfo))

    const itemOptions = modeItems.map(({ item, idx }, pos) => ({
        value: String(idx),
        label: item?.name || `Item ${pos + 1}`,
    }))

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
                        <button
                            type="button"
                            role="tab"
                            data-mode-id="graph"
                            disabled={!hasGraphableLayers}
                            aria-selected={isGraphActive}
                            tabIndex={isGraphActive || !isMediaActive ? 0 : -1}
                            className={`viewerVscodeTab${
                                isGraphActive && hasGraphableLayers
                                    ? ' active'
                                    : ''
                            }${!hasGraphableLayers ? ' disabled' : ''}`}
                            onClick={() => {
                                if (hasGraphableLayers) onSelectMode?.('graph')
                            }}
                            onKeyDown={(e) => handleTabKeyDown(e, 'graph')}
                        >
                            <i className="mdi mdi-chart-line mdi-14px" />
                            <span>Layer Graphs</span>
                            <span className="viewerVscodeCount">
                                ({graphableLayerCount})
                            </span>
                        </button>
                    </Tooltip>

                    {totalMediaCount === 0 ? (
                        <Tooltip content="Select a feature with attached media to view">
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
                                <span className="viewerVscodeCount">(0)</span>
                            </button>
                        </Tooltip>
                    ) : (
                        <>
                            <Tooltip
                                content={
                                    mediaModes.length > 1
                                        ? `Feature Media (${totalMediaCount}) — click to view all media types`
                                        : `Feature Media (${totalMediaCount})`
                                }
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={showModeChooser}
                                    tabIndex={-1}
                                    className={`viewerVscodeTab viewerVscodeMediaGroupTab${
                                        isMediaActive || showModeChooser
                                            ? ' groupActive'
                                            : ''
                                    }`}
                                    onClick={() => {
                                        if (
                                            mediaModes.length > 1 &&
                                            onShowModeChooser
                                        ) {
                                            onShowModeChooser()
                                        } else if (mediaModes[0]) {
                                            onSelectMode?.(mediaModes[0].id)
                                        }
                                    }}
                                >
                                    <i className="mdi mdi-image-multiple-outline mdi-14px" />
                                    <span>Feature Media</span>
                                    <span className="viewerVscodeCount">
                                        ({totalMediaCount})
                                    </span>
                                </button>
                            </Tooltip>
                            {mediaModes.map((m) => {
                                const isActive =
                                    !showModeChooser && activeMode === m.id
                                const isSaved = savedPreferredMode === m.id
                                return (
                                    <Tooltip
                                        key={m.id}
                                        content={`${m.label} (${m.count})${
                                            isSaved ? ' — saved default' : ''
                                        }`}
                                    >
                                        <button
                                            type="button"
                                            role="tab"
                                            data-mode-id={m.id}
                                            aria-selected={isActive}
                                            tabIndex={isActive ? 0 : -1}
                                            className={`viewerVscodeSubTab${
                                                isActive ? ' active' : ''
                                            }`}
                                            onClick={() => onSelectMode?.(m.id)}
                                            onKeyDown={(e) =>
                                                handleTabKeyDown(e, m.id)
                                            }
                                        >
                                            <i
                                                className={`mdi ${m.icon} mdi-13px`}
                                            />
                                            <span>{m.label}</span>
                                            <span className="viewerVscodeCount">
                                                ({m.count})
                                            </span>
                                        </button>
                                    </Tooltip>
                                )
                            })}
                        </>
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

            {/* Band 2: Per-Renderer Sub-Bar */}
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
                                {hasModeItems && (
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
                                {splitMode && (
                                    <span className="viewerPaneBadge">P1</span>
                                )}
                                <Select
                                    value={String(activeIndex)}
                                    onValueChange={(val) => {
                                        if (val != null)
                                            onSelectItem(Number(val))
                                    }}
                                    options={itemOptions}
                                    aria-label={
                                        splitMode
                                            ? 'Select Pane 1 graph'
                                            : 'Select viewer item'
                                    }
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

                    <div className="viewerTopBarRight">
                        {canSplit && splitMode && graphOptions.length > 1 && (
                            <div className="viewerSplitSelectWrap">
                                <span className="viewerPaneBadge">P2</span>
                                <Select
                                    value={String(splitGraphIndex)}
                                    onValueChange={(val) => {
                                        if (val != null)
                                            onChangeSplitIndex(Number(val))
                                    }}
                                    options={graphOptions}
                                    placeholder="Pane 2"
                                    aria-label="Select Pane 2 graph"
                                />
                            </div>
                        )}

                        {canSplit && (
                            <Tooltip content="Toggle 2-pane split view">
                                <IconButton
                                    size="sm"
                                    aria-label="Toggle 2-pane split view"
                                    className={`viewerActionIconBtn${
                                        splitMode ? ' active' : ''
                                    }`}
                                    onClick={onToggleSplit}
                                >
                                    <i className="mdi mdi-view-split-vertical mdi-16px" />
                                </IconButton>
                            </Tooltip>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}
