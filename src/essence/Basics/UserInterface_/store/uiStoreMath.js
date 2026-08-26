/**
 * Pure computation functions for the UI store.
 * Extracted from uiStore.js so they can be tested independently
 * without requiring zustand imports.
 */

/**
 * Compute panel percents from pixel sizes
 */
export function computePanelPercents(state) {
    if (state.mainWidth === 0) return { viewer: 0, map: 100, globe: 0 }
    const adjustedPxIsViewer = state.pxIsViewer + state.splitterSize / 2
    const vp = (adjustedPxIsViewer / state.mainWidth) * 100
    const gp = (state.pxIsGlobe / state.mainWidth) * 100
    const mp = 100 - vp - gp
    return { viewer: vp, map: mp, globe: gp }
}

/**
 * Compute pixel sizes from panel percents. Returns null if invalid.
 */
export function computePanelPixelsFromPercents(state, viewerPercent, mapPercent, globePercent) {
    viewerPercent = parseFloat(viewerPercent)
    mapPercent = parseFloat(mapPercent)
    globePercent = parseFloat(globePercent)

    if (!state.hasViewer && viewerPercent !== 0) return null
    if (!state.hasGlobe && globePercent !== 0) return null
    if (Math.abs(viewerPercent + mapPercent + globePercent - 100) > 0.001) return null

    // Stacked (mobile) puts the viewer under the map instead of beside it, so
    // the panel sizes are heights and divide mainHeight rather than mainWidth.
    const total = isStacked(state) ? state.mainHeight : state.mainWidth
    const pxIsViewer = total * (viewerPercent / 100) - state.splitterSize / 2
    const pxIsGlobe = total * (globePercent / 100)
    const pxIsMap = total - pxIsViewer - pxIsGlobe

    return { pxIsViewer, pxIsMap, pxIsGlobe }
}

/**
 * Whether the viewer stacks under the map rather than sitting beside it.
 *
 * A side-by-side split is unusable on a phone: the viewer takes most of the
 * width and leaves the map a strip. Stacking is mobile-only, and only when
 * there is no globe — a three-way stack has the same problem vertically.
 */
export function isStacked(state) {
    return state.isMobile === true && state.hasViewer === true && state.hasGlobe !== true
}

/**
 * Drag math for the stacked splitter, which runs horizontally along the top
 * edge of the viewer. Dragging up grows the viewer.
 */
/** The mobile toolbar's height, matching `#toolbar` in Toolbar.jsx. */
export const MOBILE_TOOLBAR_HEIGHT = 40

/**
 * The y the stacked arrangement is anchored to — the bottom of #splitscreens,
 * less whatever is floating over the bottom of it.
 *
 * Two separate things land there on a phone, and neither is subtracted from
 * `mainHeight`:
 *
 *   - **The mobile toolbar.** `#toolbar` is a *sibling* of `#splitscreens`,
 *     absolutely positioned at `bottom: pxIsTools` and 40px tall, so it covers
 *     the bottom `pxIsTools + 40` of the panel area. On desktop the same
 *     toolbar is a left column and `SplitScreens` does subtract its width —
 *     the vertical case was simply never the same shape.
 *   - **The bottom floating bar.** A *child* of `#splitscreens`, so it cannot
 *     be subtracted from the container's height without chasing its own tail;
 *     the panels stop above it instead. `pxBottomBar` is measured from the bar
 *     rather than derived from `pxIsTools`, because a live time bar shows it
 *     with no horizontal tool open, and it carries padding and a 12px margin
 *     that `pxIsTools` knows nothing about.
 *
 * `max`, not a sum: the toolbar's `bottom: pxIsTools` offset and the bar's
 * `#toolsWrapper` describe the same strip of screen, so adding them would
 * reserve it twice and leave a gap.
 *
 * Floating over a *map* is fine and deliberate — occluding a corner of a map
 * costs nothing. Floating over the viewer is not: its controls live on its
 * edges, and its image is the thing being looked at.
 *
 * Every stacked anchor goes through here — ViewerPanel, Splitter, MapPanel and
 * the drag math below. They are only consistent while they share one
 * definition; two of them disagreeing shows up as a splitter that jumps out
 * from under the finger.
 */
export function stackedBottom(state) {
    const floatingBar = state.pxBottomBar || 0
    const toolbar =
        state.isMobile === true && state.toolbarVisible !== false
            ? (state.pxIsTools || 0) + MOBILE_TOOLBAR_HEIGHT
            : 0
    return state.mainHeight - Math.max(floatingBar, toolbar)
}

export function computeStackedSplitMove(state, y) {
    const bottom = stackedBottom(state)
    let pxIsViewer = bottom - y - state.splitterSize / 2
    if (pxIsViewer < 0) pxIsViewer = 0
    const max = bottom - state.splitterSize * 2
    if (pxIsViewer > max) pxIsViewer = max
    return {
        pxIsViewer,
        pxIsMap: state.mainHeight - pxIsViewer,
        pxIsGlobe: 0,
    }
}

/**
 * Compute tool height from a height descriptor or numeric value.
 * Returns the clamped pxIsTools value.
 */
export function computeToolHeight(state, pxHeight) {
    let newPxIsTools
    const reserve = state.toolHeightReserve != null ? state.toolHeightReserve : state.topSize

    if (pxHeight === 'full') {
        newPxIsTools = state.mainHeight - state.splitterSize - reserve
    } else if (pxHeight === 'threefourths') {
        newPxIsTools = parseInt(
            0.75 * (state.mainHeight - state.splitterSize - reserve)
        )
    } else if (pxHeight === 'half') {
        newPxIsTools = parseInt(
            0.5 * (state.mainHeight - state.splitterSize - reserve)
        )
    } else {
        newPxIsTools = pxHeight
    }

    if (newPxIsTools < state.splitterSize / 4) {
        newPxIsTools = state.splitterSize / 4
    }
    if (newPxIsTools > state.mainHeight - state.splitterSize) {
        newPxIsTools = state.mainHeight - state.splitterSize
    }
    if (pxHeight === 0) {
        newPxIsTools = 0
    }

    return newPxIsTools
}

/**
 * Map mobile detent fractions to clamped pixel heights (from small to large).
 * Uses the same available-height basis as computeToolHeight.
 */
export function computeDetentPx(state) {
    const fractions = state.toolDetentFractions
    if (!Array.isArray(fractions) || fractions.length === 0) return []
    const reserve =
        state.toolHeightReserve != null ? state.toolHeightReserve : state.topSize
    const available = state.mainHeight - state.splitterSize - reserve
    const maxPx = state.mainHeight - state.splitterSize
    const minPx = state.splitterSize / 4
    return fractions.map((f) => {
        let px = Math.round(f * available)
        if (px < minPx) px = minPx
        if (px > maxPx) px = maxPx
        return px
    })
}

/**
 * Given the current pxIsTools, find the index of the nearest detent.
 * Returns -1 when no detents are defined.
 */
export function nearestDetentIndex(state, pxIsTools) {
    const detentPx = computeDetentPx(state)
    if (detentPx.length === 0) return -1
    let bestIdx = 0
    let bestDist = Infinity
    for (let i = 0; i < detentPx.length; i++) {
        const dist = Math.abs(detentPx[i] - pxIsTools)
        if (dist < bestDist) {
            bestDist = dist
            bestIdx = i
        }
    }
    return bestIdx
}

/**
 * Compute map splitter move. Returns new panel pixel sizes.
 */
export function computeMapSplitMoveResult(state, clientX) {
    // Guard: if viewer is disabled, don't allow dragging the map splitter
    if (!state.hasViewer) return { pxIsViewer: state.pxIsViewer, pxIsMap: state.pxIsMap, pxIsGlobe: state.pxIsGlobe }

    // Mobile: toolbar is at bottom, no left offset; Desktop: 40px left toolbar
    const toolbarLeftOffset = state.isMobile ? 0 : 40
    let x = clientX - state.splitterSize - toolbarLeftOffset

    if (x >= state.mainWidth - 5) x = state.mainWidth
    else if (x <= 5) x = 0

    let pxIsViewer = x - state.splitterSize / 2
    let pxIsMap =
        state.mainWidth - x + state.splitterSize / 2 - state.pxIsGlobe
    let pxIsGlobe = state.mainWidth - pxIsViewer - pxIsMap

    if (pxIsViewer < 0) {
        pxIsViewer = 0
        pxIsMap = state.mainWidth - state.pxIsGlobe
    }
    if (pxIsViewer > state.mainWidth - state.splitterSize * 2) {
        pxIsViewer = state.mainWidth - state.splitterSize * 2
    }
    if (pxIsGlobe <= 0) pxIsGlobe = 0
    if (pxIsMap < state.splitterSize * 2) {
        pxIsMap = state.splitterSize * 2
        pxIsGlobe = state.mainWidth - pxIsViewer - pxIsMap
    }
    if (pxIsMap > state.mainWidth) pxIsMap = state.mainWidth

    return { pxIsViewer, pxIsMap, pxIsGlobe }
}

/**
 * Compute globe splitter move. Returns new panel pixel sizes.
 */
export function computeGlobeSplitMoveResult(state, clientX) {
    // Guard: if globe is disabled, don't allow dragging the globe splitter
    if (!state.hasGlobe) return { pxIsViewer: state.pxIsViewer, pxIsMap: state.pxIsMap, pxIsGlobe: state.pxIsGlobe }

    // Mobile: toolbar is at bottom, no left offset; Desktop: 40px left toolbar
    const toolbarLeftOffset = state.isMobile ? 0 : 40
    let x = clientX - toolbarLeftOffset

    if (state.hasViewer !== false) {
        x -= state.splitterSize
    }

    if (x >= state.mainWidth - 5) x = state.mainWidth
    else if (x <= 5) x = 0

    let pxIsGlobe = state.mainWidth - x - state.splitterSize / 2
    let pxIsMap = x - state.pxIsViewer + state.splitterSize / 2
    let pxIsViewer = state.mainWidth - pxIsGlobe - pxIsMap

    if (pxIsGlobe <= 0) {
        pxIsGlobe = 0
        pxIsMap = state.mainWidth - state.pxIsViewer
    }
    if (pxIsMap < state.splitterSize * 2) {
        pxIsMap = state.splitterSize * 2
        pxIsViewer = state.mainWidth - pxIsGlobe - pxIsMap
    }
    if (pxIsGlobe > state.mainWidth - state.splitterSize * 2) {
        pxIsGlobe = state.mainWidth - state.splitterSize * 2
        pxIsViewer = 0
        pxIsMap = state.splitterSize * 2
    }

    return { pxIsViewer, pxIsMap, pxIsGlobe }
}

/**
 * Clamp a proposed tool-panel height to the allowed range.
 * With mobile detents, allows shrinking down to the smallest detent;
 * otherwise floors at the tool's native height (desktop behavior).
 */
export function clampToolsPx(state, pxIsTools) {
    const reserve = state.toolHeightReserve != null ? state.toolHeightReserve : state.topSize
    const detentPx = computeDetentPx(state)
    const minHeight =
        detentPx.length > 0
            ? Math.max(detentPx[0], state.splitterSize / 4)
            : Math.max(state.toolNativeHeight || 0, state.splitterSize / 4)

    if (pxIsTools < minHeight) {
        pxIsTools = minHeight
    }
    if (pxIsTools > state.mainHeight - (state.splitterSize + reserve)) {
        pxIsTools = state.mainHeight - (state.splitterSize + reserve)
    }

    return pxIsTools
}

/**
 * Compute tools splitter move from an absolute pointer Y. Returns clamped pxIsTools.
 */
export function computeToolsSplitMoveResult(state, clientY) {
    const pxIsTools = state.mainHeight - clientY + state.splitterSize / 4
    return clampToolsPx(state, pxIsTools)
}

/**
 * Compute window resize panel scaling. Returns new panel sizes.
 */
export function computeWindowResize(state, newWidth, newHeight) {
    const oldWidth = state.mainWidth

    let pxIsViewer = state.pxIsViewer
    let pxIsMap = state.pxIsMap
    let pxIsGlobe = state.pxIsGlobe

    if (oldWidth > 0) {
        if (pxIsViewer !== state.splitterSize)
            pxIsViewer = (pxIsViewer / oldWidth) * newWidth
        if (pxIsMap !== state.splitterSize)
            pxIsMap = (pxIsMap / oldWidth) * newWidth
        if (pxIsGlobe !== state.splitterSize)
            pxIsGlobe = (pxIsGlobe / oldWidth) * newWidth
    }

    // Resize widest panel so sum equals screen width
    const widest = Math.max(pxIsViewer, pxIsMap, pxIsGlobe)
    if (pxIsMap === widest)
        pxIsMap = newWidth - pxIsViewer - pxIsGlobe
    else if (pxIsViewer === widest)
        pxIsViewer = newWidth - pxIsMap - pxIsGlobe
    else if (pxIsGlobe === widest)
        pxIsGlobe = newWidth - pxIsViewer - pxIsMap

    return { pxIsViewer, pxIsMap, pxIsGlobe }
}
