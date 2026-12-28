import $ from 'jquery'
import PDFViewer from '../PDFViewer'
import { getUrlExtension } from '../ViewerHost'

export function createPDFRenderer() {
    let container = null
    let pdfviewer = null
    let hostApi = null
    let isActive = false

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imagePDF')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
            })
        viewerEl.append(container)

        const pdfInnerDiv = $('<div>').css({
            position: 'absolute',
            width: '100%',
            height: '100%',
            'overflow-y': 'auto',
            display: 'flex',
            'justify-content': 'center',
        })
        container.append(pdfInnerDiv)

        const pdfViewerWrapper = $('<div>')
            .attr('id', 'pdfViewerWrapper')
            .css({
                position: 'absolute',
                overflow: 'hidden',
                width: '100%',
                top: '0',
                padding: '0',
                height: '100%',
            })
        pdfInnerDiv.append(pdfViewerWrapper)
    }

    function show(item) {
        if (!container) return
        isActive = true
        container.css('display', 'inherit')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)

        if (pdfviewer == null) {
            pdfviewer = PDFViewer()
        }

        pdfviewer.changePDF(item.url, 'pdfViewerContainer', (controls) => {
            if (!isActive) return
            hostApi?.setMediaHeroActions?.(controls)
        })
    }

    function hide() {
        isActive = false
        if (container) container.css('display', 'none')
        hostApi?.setMediaHeroActions?.(null)
    }

    return {
        id: 'pdf',
        priority: 10,
        matches(item) {
            return Boolean(
                item && item.url && getUrlExtension(item.url) === 'pdf'
            )
        },
        mount,
        show,
        hide,
    }
}
