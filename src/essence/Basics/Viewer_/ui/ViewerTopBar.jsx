import React, { useRef, useState, useEffect, useCallback } from 'react'
import {
    Button,
    Chip,
    IconButton,
    IconTextButton,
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

    const handleTabKeyDown = (e, idx) => {
        if (
            e.key !== 'ArrowRight' &&
            e.key !== 'ArrowLeft' &&
            e.key !== 'Home' &&
            e.key !== 'End'
        )
            return
        e.preventDefault()
        e.stopPropagation()
        if (typeof e.nativeEvent?.stopImmediatePropagation === 'function') {
            e.nativeEvent.stopImmediatePropagation()
        }
        let nextIdx = idx
        if (e.key === 'ArrowRight') {
            nextIdx = (idx + 1) % visibleModes.length
        } else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + visibleModes.length) % visibleModes.length
        } else if (e.key === 'Home') {
            nextIdx = 0
        } else if (e.key === 'End') {
            nextIdx = visibleModes.length - 1
        }
        const nextMode = visibleModes[nextIdx]
        if (nextMode) {
            onSelectMode?.(nextMode.id)
            const btns = tabsRef.current?.querySelectorAll('[role="tab"]')
            if (btns?.[nextIdx]) {
                btns[nextIdx].focus()
                btns[nextIdx].scrollIntoView?.({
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
    const showModeStrip =
        visibleModes.length > 1 ||
        (visibleModes.length === 1 && visibleModes[0].id !== 'graph')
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
            {/* Band 1: Fixed Top Mode Tabs — hidden when Graphs is the only visible mode */}
            {showModeStrip && (
                <div
                    className={`viewerModeStrip${
                        canScrollLeft ? ' hasScrollLeft' : ''
                    }${canScrollRight ? ' hasScrollRight' : ''}`}
                >
                    {canScrollLeft && (
                        <IconButton
                            size="sm"
                            aria-label="Scroll modes left"
                            className="viewerModeStripScrollBtn"
                            onClick={() => scrollTabs(-1)}
                        >
                            <i className="mdi mdi-chevron-left mdi-16px" />
                        </IconButton>
                    )}
                    <div
                        className="viewerModeStripTabs"
                        role="tablist"
                        aria-label="Viewer render modes"
                        ref={tabsRef}
                        onScroll={updateTabOverflow}
                    >
                        {visibleModes.map((m, idx) => {
                            const isActive =
                                !showModeChooser && activeMode === m.id
                            const isSaved = savedPreferredMode === m.id
                            const tip =
                                m.id === 'graph' && m.count === 0
                                    ? `Graphs — build a custom graph${
                                          isSaved ? ' (saved default)' : ''
                                      }`
                                    : `${m.label} (${m.count})${
                                          isSaved ? ' — saved default' : ''
                                      }`
                            return (
                                <Tooltip key={m.id} content={tip}>
                                    <Button
                                        size="sm"
                                        variant={isActive ? 'primary' : 'ghost'}
                                        role="tab"
                                        aria-selected={isActive}
                                        tabIndex={
                                            isActive ||
                                            (showModeChooser && idx === 0)
                                                ? 0
                                                : -1
                                        }
                                        className={`viewerModeTab${
                                            isActive ? ' active' : ''
                                        }`}
                                        onClick={() => onSelectMode?.(m.id)}
                                        onKeyDown={(e) =>
                                            handleTabKeyDown(e, idx)
                                        }
                                    >
                                        <i className={`mdi ${m.icon} mdi-14px`} />
                                        <span>{m.label}</span>
                                        {m.count > 0 && (
                                            <Chip
                                                size="sm"
                                                variant={
                                                    isActive
                                                        ? 'accent'
                                                        : 'default'
                                                }
                                                className="viewerModeTabCount"
                                            >
                                                {m.count}
                                            </Chip>
                                        )}
                                    </Button>
                                </Tooltip>
                            )
                        })}
                    </div>
                    {canScrollRight && (
                        <IconButton
                            size="sm"
                            aria-label="Scroll modes right"
                            className="viewerModeStripScrollBtn"
                            onClick={() => scrollTabs(1)}
                        >
                            <i className="mdi mdi-chevron-right mdi-16px" />
                        </IconButton>
                    )}

                    {visibleModes.length >= 2 && onShowModeChooser && (
                        <Tooltip content="Show all available modes for this feature">
                            <Button
                                size="sm"
                                variant={showModeChooser ? 'primary' : 'ghost'}
                                className="viewerModeAllBtn"
                                onClick={onShowModeChooser}
                            >
                                All {visibleModes.length}
                            </Button>
                        </Tooltip>
                    )}
                </div>
            )}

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
