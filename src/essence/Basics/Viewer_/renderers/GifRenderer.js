import $ from 'jquery'
import { getUrlExtension } from '../ViewerHost'

export function createGifRenderer() {
    let container = null
    let imgElement = null
    let hostApi = null

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imageGif')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
                'align-items': 'center',
                'justify-content': 'center',
                background: 'var(--color-a)',
            })
        viewerEl.append(container)

        const gifImage = $('<img>')
            .attr('id', 'gifImage')
            .css({
                'max-width': '100%',
                'max-height': '100%',
                'object-fit': 'contain',
            })
        container.append(gifImage)
        imgElement = gifImage[0]
    }

    function show(item) {
        if (!container || !imgElement) return
        container.css('display', 'flex')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)

        imgElement.src = item.url
        hostApi.setLoading('Loading', true)

        imgElement.onload = function () {
            hostApi.setLoading('Loading', false)
        }
        imgElement.onerror = function () {
            hostApi.setLoading('Error loading GIF', true)
            setTimeout(() => {
                hostApi.setLoading('Loading', false)
            }, 2000)
        }
    }

    function hide() {
        if (container) container.css('display', 'none')
        if (hostApi) hostApi.setBaseToolbarVisible(false)
    }

    return {
        id: 'gif',
        priority: 10,
        matches(item) {
            if (!item) return false
            if (item.isGif) return true
            return getUrlExtension(item.url) === 'gif'
        },
        mount,
        show,
        hide,
    }
}
