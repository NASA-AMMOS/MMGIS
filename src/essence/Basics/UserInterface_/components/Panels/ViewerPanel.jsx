import React, { useEffect, useRef } from 'react'
import useUIStore from '../../store/uiStore'
import splitStyles from '../SplitScreens/SplitScreens.module.css'

function ViewerPanel() {
    const pxIsViewer = useUIStore((s) => s.pxIsViewer)
    const mainHeight = useUIStore((s) => s.mainHeight)
    const pxIsTools = useUIStore((s) => s.pxIsTools)
    const timeUIActive = useUIStore((s) => s.timeUIActive)
    const timeUIExpanded = useUIStore((s) => s.timeUIExpanded)
    const viewerRef = useRef(null)

    // Clear the floating bottom bar (TimeUI collapsed/expanded + horizontal bottom tools)
    const toolsH = pxIsTools || 0
    const timeUIDockH = timeUIActive ? (timeUIExpanded ? 177 : 40) : 0
    const barBorderH = toolsH > 0 || timeUIDockH > 0 ? 2 : 0
    const barBottom = 12
    const timeUIExtraClearance = timeUIActive ? 5 : 0
    const isBottomBarVisible = timeUIActive || toolsH > 0
    const bottomInset = isBottomBarVisible
        ? toolsH + timeUIDockH + barBorderH + barBottom + timeUIExtraClearance
        : 0
    const viewerHeight = Math.max(0, mainHeight - bottomInset)

    // Clear active graph brush/dimming when the Viewer panel is closed
    useEffect(() => {
        if (pxIsViewer === 0) {
            const v = useUIStore.getState()._Viewer
            if (v && typeof v.clearGraphSelection === 'function') {
                v.clearGraphSelection()
            }
        }
    }, [pxIsViewer])

    // ResizeObserver calls invalidateSize before paint — no visible jerk
    useEffect(() => {
        const el = viewerRef.current
        if (!el) return
        const observer = new ResizeObserver(() => {
            const v = useUIStore.getState()._Viewer
            if (v && v.invalidateSize) v.invalidateSize({ animate: false })
        })
        observer.observe(el)
        return () => observer.disconnect()
    }, [])

    return (
        <div
            id="viewerScreen"
            className={splitStyles.viewerScreen}
            style={{
                position: 'absolute',
                width: pxIsViewer + 'px',
                height: mainHeight + 'px',
                top: '0px',
                overflow: 'hidden',
                left: '0px',
                borderRight: '1px solid var(--color-a1)',
                backgroundColor: 'var(--color-a-5)',
            }}
        >
            <div
                id="viewer"
                ref={viewerRef}
                style={{
                    position: 'absolute',
                    backgroundColor: 'var(--color-a-5)',
                    width: '100%',
                    height: viewerHeight + 'px',
                    top: '0px',
                    transition: 'height 0.15s ease',
                }}
            ></div>
            <div
                id="viewerToolBar"
                style={{
                    position: 'absolute',
                    top: '0px',
                    right: '0px',
                    pointerEvents: 'none',
                    zIndex: 5,
                }}
            ></div>
        </div>
    )
}

export default ViewerPanel
