import { createRoot } from 'react-dom/client'
import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { useResizeDetector } from 'react-resize-detector'
import { IconButton, Tooltip } from '../../../design-system/components'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

// Setting worker path to worker bundle.
pdfjs.GlobalWorkerOptions.workerSrc = '/public/workers/pdf.worker.min.mjs'

const ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5]

const ReactPDF = (props) => {
    const { pdfPath, onControlsChange } = props
    const [numPages, setNumPages] = useState()
    const [pageNumber, setPageNumber] = useState(1)
    const [pageDraft, setPageDraft] = useState('1')
    const [zoom, setZoom] = useState(3)
    const scrollRef = useRef(null)

    const { width, ref } = useResizeDetector({
        handleHeight: false,
        refreshMode: 'debounce',
        refreshRate: 250,
    })

    useEffect(() => {
        setZoom(3)
        setPageNumber(1)
        setPageDraft('1')
        setNumPages(undefined)
    }, [pdfPath])

    useEffect(() => {
        setPageDraft(String(pageNumber))
    }, [pageNumber])

    function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
        setNumPages(numPages)
    }

    const commitPageDraft = useCallback(
        (raw) => {
            const parsed = parseInt(raw, 10)
            if (!Number.isFinite(parsed)) {
                setPageDraft(String(pageNumber))
                return
            }
            const maxPage =
                typeof numPages === 'number' && numPages > 0 ? numPages : 1
            const clamped = Math.max(1, Math.min(maxPage, parsed))
            setPageNumber(clamped)
            setPageDraft(String(clamped))
        },
        [pageNumber, numPages]
    )

    const bcr = document
        .getElementById('pdfViewerWrapper')
        ?.getBoundingClientRect()
    const measuredWidth = width || (bcr ? bcr.width : null)
    const pageWidth = measuredWidth ? Math.max(120, measuredWidth - 40) : null
    const isPrevDisabled = pageNumber <= 1
    const isNextDisabled = !numPages || pageNumber >= numPages
    const isZoomOutDisabled = zoom <= 0
    const isZoomInDisabled = zoom >= ZOOM_LEVELS.length - 1

    useEffect(() => {
        if (typeof onControlsChange !== 'function') return
        onControlsChange({
            kind: 'pdf',
            pageNumber,
            numPages,
            pageDraft,
            zoomPercent: Math.round(ZOOM_LEVELS[zoom] * 100),
            isPrevDisabled,
            isNextDisabled,
            isZoomOutDisabled,
            isZoomInDisabled,
            onPrev: () => {
                if (isPrevDisabled) return
                setPageNumber((p) => Math.max(1, p - 1))
            },
            onNext: () => {
                if (isNextDisabled) return
                setPageNumber((p) => Math.min(numPages, p + 1))
            },
            onPageDraftChange: (val) => {
                const clean = String(val).replace(/[^0-9]/g, '')
                setPageDraft(clean)
                const parsed = parseInt(clean, 10)
                if (
                    Number.isFinite(parsed) &&
                    typeof numPages === 'number' &&
                    numPages > 0 &&
                    parsed >= 1 &&
                    parsed <= numPages
                ) {
                    setPageNumber(parsed)
                }
            },
            onCommitPageDraft: (raw) => commitPageDraft(raw),
            onCancelPageDraft: () => setPageDraft(String(pageNumber)),
            onZoomOut: () => setZoom((z) => Math.max(0, z - 1)),
            onZoomIn: () =>
                setZoom((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1)),
        })
    }, [
        onControlsChange,
        commitPageDraft,
        pageNumber,
        numPages,
        pageDraft,
        zoom,
        isPrevDisabled,
        isNextDisabled,
        isZoomOutDisabled,
        isZoomInDisabled,
    ])

    return (
        <div
            ref={ref}
            style={{
                display: 'flex',
                flexDirection: 'column',
                height: '100%',
                width: '100%',
                position: 'relative',
            }}
        >
            {typeof onControlsChange !== 'function' && (
            <div
                style={{
                    flex: '0 0 auto',
                    display: 'flex',
                    height: '36px',
                    padding: '3px 8px',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    gap: '4px',
                    background: 'var(--color-a, #1d1f20)',
                    borderBottom: '1px solid var(--color-a1-5, #2a2d2f)',
                    color: 'var(--color-f)',
                    zIndex: 10,
                }}
            >
                <Tooltip content="Previous page" placement="bottom">
                    <span>
                        <IconButton
                            id="pdfViewer-previous"
                            className="pdfViewer-toolbarButton pdfViewer-pageUp"
                            size="sm"
                            aria-label="Previous page"
                            disabled={isPrevDisabled}
                            onClick={() => {
                                if (isPrevDisabled) return
                                setPageNumber(Math.max(1, pageNumber - 1))
                            }}
                        >
                            <i className="mdi mdi-arrow-left mdi-16px" />
                        </IconButton>
                    </span>
                </Tooltip>
                <div
                    style={{
                        height: '26px',
                        background: 'var(--color-a1)',
                        border: '1px solid var(--color-a1-5)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        borderRadius: '4px',
                        paddingRight: '6px',
                    }}
                >
                    <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Page number"
                        id="pdfViewer-pageNumber"
                        className="pdfViewer-toolbarField pdfViewer-pageNumber"
                        value={pageDraft}
                        onChange={(e) => {
                            const val = e.target.value.replace(/[^0-9]/g, '')
                            setPageDraft(val)
                            const parsed = parseInt(val, 10)
                            if (
                                Number.isFinite(parsed) &&
                                typeof numPages === 'number' &&
                                numPages > 0 &&
                                parsed >= 1 &&
                                parsed <= numPages
                            ) {
                                setPageNumber(parsed)
                            }
                        }}
                        onBlur={() => commitPageDraft(pageDraft)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                commitPageDraft(pageDraft)
                                e.currentTarget.blur()
                            } else if (e.key === 'Escape') {
                                setPageDraft(String(pageNumber))
                                e.currentTarget.blur()
                            }
                        }}
                        style={{
                            width: '36px',
                            height: '24px',
                            borderRadius: '4px 0 0 4px',
                            padding: '0px 4px',
                            lineHeight: '24px',
                            color: 'var(--color-f)',
                            background: 'transparent',
                            textAlign: 'right',
                            outline: 'none',
                            border: 'none',
                            fontSize: '12px',
                        }}
                    />
                    <span
                        style={{
                            lineHeight: '24px',
                            color: 'var(--color-a5)',
                            fontSize: '12px',
                            paddingLeft: '2px',
                            userSelect: 'none',
                        }}
                    >{`/ ${numPages || '--'}`}</span>
                </div>
                <Tooltip content="Next page" placement="bottom">
                    <span>
                        <IconButton
                            id="pdfViewer-next"
                            className="pdfViewer-toolbarButton pdfViewer-pageDown"
                            size="sm"
                            aria-label="Next page"
                            disabled={isNextDisabled}
                            onClick={() => {
                                if (isNextDisabled) return
                                setPageNumber(Math.min(numPages, pageNumber + 1))
                            }}
                        >
                            <i className="mdi mdi-arrow-right mdi-16px" />
                        </IconButton>
                    </span>
                </Tooltip>
                <div
                    style={{
                        width: '1px',
                        height: '16px',
                        background: 'var(--color-a1-5)',
                        margin: '0 2px',
                    }}
                />
                <Tooltip content="Zoom out" placement="bottom">
                    <span>
                        <IconButton
                            id="pdfViewer-zoomOut"
                            className="pdfViewer-toolbarButton pdfViewer-zoomOut"
                            size="sm"
                            aria-label="Zoom out"
                            disabled={isZoomOutDisabled}
                            onClick={() => setZoom(Math.max(0, zoom - 1))}
                        >
                            <i className="mdi mdi-magnify-minus-outline mdi-16px" />
                        </IconButton>
                    </span>
                </Tooltip>
                <span
                    style={{
                        fontSize: '11px',
                        color: 'var(--color-a5)',
                        minWidth: '36px',
                        textAlign: 'center',
                        userSelect: 'none',
                    }}
                >
                    {`${Math.round(ZOOM_LEVELS[zoom] * 100)}%`}
                </span>
                <Tooltip content="Zoom in" placement="bottom">
                    <span>
                        <IconButton
                            id="pdfViewer-zoomIn"
                            className="pdfViewer-toolbarButton pdfViewer-zoomIn"
                            size="sm"
                            aria-label="Zoom in"
                            disabled={isZoomInDisabled}
                            onClick={() =>
                                setZoom(
                                    Math.min(ZOOM_LEVELS.length - 1, zoom + 1)
                                )
                            }
                        >
                            <i className="mdi mdi-magnify-plus-outline mdi-16px" />
                        </IconButton>
                    </span>
                </Tooltip>
            </div>
            )}
            <div
                ref={scrollRef}
                style={{ flex: '1 1 auto', overflow: 'auto', padding: '8px' }}
            >
                <Document file={pdfPath} onLoadSuccess={onDocumentLoadSuccess}>
                    <Page
                        pageNumber={pageNumber}
                        scale={ZOOM_LEVELS[zoom]}
                        width={pageWidth}
                        onRenderSuccess={() => {
                            const container =
                                scrollRef.current ||
                                document.getElementById('pdfViewerWrapper')
                            if (!container) return
                            const isOverflowing =
                                container.scrollWidth > container.clientWidth
                            const doc = container.querySelector(
                                '.react-pdf__Document'
                            )
                            if (doc)
                                doc.style.justifyContent = isOverflowing
                                    ? 'start'
                                    : 'center'
                        }}
                    />
                </Document>
            </div>
        </div>
    )
}

export default function (options) {
    options = options || {}

    async function changePDF(pdfPath, canvasId, onControlsChange) {
        const container = document.getElementById('pdfViewerWrapper')
        if (!container._reactRoot) {
            container._reactRoot = createRoot(container)
        }
        container._reactRoot.render(
            <ReactPDF pdfPath={pdfPath} onControlsChange={onControlsChange} />
        )
    }

    return {
        changePDF: changePDF,
    }
}
