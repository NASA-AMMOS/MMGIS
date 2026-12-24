import $ from 'jquery'
import PDFViewer from '../PDFViewer'
import { getUrlExtension } from '../ViewerHost'

export function createPDFRenderer() {
    let container = null
    let pdfviewer = null
    let hostApi = null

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
                'overflow-y': 'auto',
                width: '100%',
                top: '35px',
                padding: '60px 0px',
                height: 'calc(100% - 35px)',
            })
        pdfInnerDiv.append(pdfViewerWrapper)
    }

    function show(item) {
        if (!container) return
        container.css('display', 'inherit')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)

        if (pdfviewer == null) {
            pdfviewer = PDFViewer()
        }

        pdfviewer.changePDF(item.url, 'pdfViewerContainer', (err) => {
            if (err) {
                console.log(err)
            }
        })
    }

    function hide() {
        if (container) container.css('display', 'none')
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
