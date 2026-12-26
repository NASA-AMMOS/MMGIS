import { createRoot } from 'react-dom/client'
import React, { useState, useEffect, useRef } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { useResizeDetector } from 'react-resize-detector'

import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'

// Setting worker path to worker bundle.
pdfjs.GlobalWorkerOptions.workerSrc = '/public/workers/pdf.worker.min.mjs'

const ReactPDF = (props) => {
    const { pdfPath } = props
    const [numPages, setNumPages] = useState()
    const [pageNumber, setPageNumber] = useState(1)
    const zoomLevels = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5]
    const [zoom, setZoom] = useState(3)
    const scrollRef = useRef(null)

    const { width, height, ref } = useResizeDetector({
        handleHeight: false,
        refreshMode: 'debounce',
        refreshRate: 1000,
    })

    useEffect(() => {
        setZoom(3)
        setPageNumber(1)
        setNumPages(undefined)
    }, [pdfPath])

    function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
        setNumPages(numPages)
    }
    const bcr = document
        .getElementById('pdfViewerWrapper')
        .getBoundingClientRect()
    const pageWidth = bcr ? bcr.width - 40 : null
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
            <div
                style={{
                    flex: '0 0 auto',
                    display: 'flex',
                    height: '36px',
                    padding: '3px 6px',
                    alignItems: 'center',
                    justifyContent: 'flex-start',
                    background: 'var(--color-a1, #1e1e1e)',
                    borderBottom: '1px solid var(--color-a2, #333)',
                    zIndex: 10,
                }}
            >
                <div
                    style={{
                        display: 'flex',
                    }}
                >
                    <div
                        className='pdfViewer-toolbarButton pdfViewer-pageUp'
                        title='Previous Page'
                        id='pdfViewer-previous'
                        aria-disabled={pageNumber <= 1}
                        onClick={() => {
                            if (pageNumber <= 1) return
                            setPageNumber(Math.max(1, pageNumber - 1))
                        }}
                        style={{
                            width: '28px',
                            height: '28px',
                            background: 'var(--color-a)',
                            marginRight: '4px',
                            borderRadius: '4px',
                            cursor: pageNumber <= 1 ? 'default' : 'pointer',
                            opacity: pageNumber <= 1 ? 0.4 : 1,
                            textAlign: 'center',
                            userSelect: 'none',
                            lineHeight: '28px',
                            fontSize: '18px',
                        }}
                    >
                        <span className='mdi mdi-arrow-left'></span>
                    </div>
                    <div
                        style={{
                            height: '28px',
                            background: 'var(--color-a)',
                            display: 'flex',
                            marginRight: '4px',
                            borderRadius: '4px',
                        }}
                    >
                        <input
                            type='number'
                            id='pdfViewer-pageNumber'
                            className='pdfViewer-toolbarField pdfViewer-pageNumber'
                            value={pageNumber}
                            onChange={(e) => {
                                const parsed = parseInt(e.target.value, 10)
                                if (!Number.isFinite(parsed)) return
                                const maxPage =
                                    typeof numPages === 'number' && numPages > 0
                                        ? numPages
                                        : 1
                                setPageNumber(
                                    Math.max(1, Math.min(maxPage, parsed))
                                )
                            }}
                            step={1}
                            min={1}
                            max={numPages || 1}
                            style={{
                                width: '38px',
                                height: '28px',
                                borderRadius: '4px',
                                padding: '0px 4px',
                                lineHeight: '28px',
                                color: 'var(--color-a7)',
                                background: 'var(--color-a1)',
                                textAlign: 'right',
                                outline: 'none',
                                border: 'none',
                                fontSize: '13px',
                                userSelect: 'none',
                            }}
                        />
                        <div
                            style={{
                                height: '28px',
                                lineHeight: '28px',
                                color: 'var(--color-a7)',
                                fontSize: '13px',
                                padding: '0px 6px 0px 4px',
                                userSelect: 'none',
                            }}
                        >{`/ ${numPages || '--'}`}</div>
                    </div>
                    <div
                        className='pdfViewer-toolbarButton pdfViewer-pageDown'
                        title='Next Page'
                        id='pdfViewer-next'
                        aria-disabled={!numPages || pageNumber >= numPages}
                        onClick={() => {
                            if (!numPages || pageNumber >= numPages) return
                            setPageNumber(Math.min(numPages, pageNumber + 1))
                        }}
                        style={{
                            width: '28px',
                            height: '28px',
                            background: 'var(--color-a)',
                            marginRight: '4px',
                            borderRadius: '4px',
                            cursor:
                                !numPages || pageNumber >= numPages
                                    ? 'default'
                                    : 'pointer',
                            opacity:
                                !numPages || pageNumber >= numPages ? 0.4 : 1,
                            textAlign: 'center',
                            userSelect: 'none',
                            lineHeight: '28px',
                            fontSize: '18px',
                        }}
                    >
                        <span className='mdi mdi-arrow-right'></span>
                    </div>
                    <div
                        className='pdfViewer-toolbarButton pdfViewer-zoomOut'
                        title='Zoom Out'
                        id='pdfViewer-zoomOut'
                        onClick={() => {
                            setZoom(Math.max(0, zoom - 1))
                        }}
                        style={{
                            width: '30px',
                            height: '30px',
                            background: 'var(--color-a)',
                            marginRight: '5px',
                            borderRadius: '3px',
                            cursor: 'pointer',
                            textAlign: 'center',
                            userSelect: 'none',
                            lineHeight: '30px',
                            fontSize: '22px',
                        }}
                    >
                        <span className='mdi mdi-magnify-minus-outline'></span>
                    </div>
                    <div
                        className='pdfViewer-toolbarButton pdfViewer-zoomIn'
                        title='Zoom In'
                        id='pdfViewer-zoomIn'
                        onClick={() => {
                            setZoom(Math.min(zoomLevels.length - 1, zoom + 1))
                        }}
                        style={{
                            width: '30px',
                            height: '30px',
                            background: 'var(--color-a)',
                            marginRight: '5px',
                            borderRadius: '3px',
                            cursor: 'pointer',
                            textAlign: 'center',
                            userSelect: 'none',
                            lineHeight: '30px',
                            fontSize: '22px',
                        }}
                    >
                        <span className='mdi mdi-magnify-plus-outline'></span>
                    </div>
                </div>
            </div>
            <div
                ref={scrollRef}
                style={{ flex: '1 1 auto', overflow: 'auto', padding: '8px' }}
            >
                <Document file={pdfPath} onLoadSuccess={onDocumentLoadSuccess}>
                    <Page
                        pageNumber={pageNumber}
                        scale={zoomLevels[zoom]}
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

    async function changePDF(pdfPath, canvasId) {
        const container = document.getElementById('pdfViewerWrapper')
        if (!container._reactRoot) {
            container._reactRoot = createRoot(container)
        }
        container._reactRoot.render(<ReactPDF pdfPath={pdfPath} />)
    }

    return {
        changePDF: changePDF,
    }
}
