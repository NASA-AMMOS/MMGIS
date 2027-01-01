import $ from 'jquery'
import { getUrlExtension } from '../ViewerHost'

export function createVideoRenderer() {
    let container = null
    let videoElement = null
    let hostApi = null

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imageVideo')
            .css({
                position: 'absolute',
                width: '100%',
                top: '0',
                height: '100%',
                display: 'none',
                background: 'var(--color-a, #000)',
            })
        viewerEl.append(container)

        const videoPlayer = $('<video>')
            .attr({
                id: 'videoPlayer',
                controls: true,
            })
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                'object-fit': 'contain',
            })
        container.append(videoPlayer)
        videoElement = videoPlayer[0]
    }

    function show(item) {
        if (!container || !videoElement) return
        container.css('display', 'inherit')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)

        videoElement.src = item.url
        hostApi.setLoading('Loading', true)

        videoElement.onloadeddata = function () {
            hostApi.setLoading('Loading', false)
        }
        videoElement.onerror = function () {
            hostApi.setLoading('Error loading video', true)
            setTimeout(() => {
                hostApi.setLoading('Loading', false)
            }, 2000)
        }
    }

    function hide() {
        if (videoElement && !videoElement.paused) {
            try {
                videoElement.pause()
            } catch (e) {}
        }
        if (container) container.css('display', 'none')
    }

    return {
        id: 'video',
        priority: 10,
        matches(item) {
            if (!item) return false
            if (item.isVideo) return true
            const ext = getUrlExtension(item.url)
            return ['webm', 'mp4', 'ogg', 'mov'].includes(ext)
        },
        mount,
        show,
        hide,
    }
}
