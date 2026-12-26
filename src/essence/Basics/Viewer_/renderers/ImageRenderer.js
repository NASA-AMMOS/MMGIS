import $ from 'jquery'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'

export function createImageRenderer() {
    let container = null
    let osdMap = null
    let hostApi = null

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imageViewerMap')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
                cursor: 'crosshair',
            })
        viewerEl.append(container)

        osdMap = window.OpenSeadragon({
            id: 'imageViewerMap',
            showFullPageControl: false,
            zoomInButton: 'osd-zoomin',
            zoomOutButton: 'osd-zoomout',
            homeButton: 'osd-home',
            showNavigator: true,
            navigatorPosition: 'ABSOLUTE',
            navigatorTop: 'calc( 100% - 135px )',
            navigatorLeft: '12px',
            navigatorHeight: '128px',
            navigatorWidth: '128px',
            minZoomLevel: 0.5,
            maxZoomLevel: 12,
            ajaxWithCredentials: true,
            imageSmoothingEnabled: false,
        })

        // Preserve aliases read directly by MeasureTool and legacy callers.
        host.setImageViewerRefs(container, osdMap)
    }

    function show(item, ctx) {
        if (!container || !osdMap) return

        container.css('display', 'inherit')
        hostApi.resetImageAdjustments?.()
        hostApi.setBaseToolbarVisible(true)
        hostApi.setIntroVisible(false)

        if (hostApi.getOverlay() != null) {
            osdMap.removeLayer(hostApi.getOverlay())
        }

        hostApi.setLoading('Loading', true)

        const url = item.url
        const isDzi = item.isDZI || F_.getExtension(url).toLowerCase() === 'xml'

        clearWorldItems()
        if (isDzi) {
            osdMap.open(url)
        } else {
            osdMap.addSimpleImage({ url })
        }

        hostApi.setLoading('Loading', false)

        if (ctx.setLocAfter) {
            setTimeout(() => {
                // OpenSeadragon's simple image open event is unreliable
                const l = L_.FUTURES.viewerLoc
                if (l) {
                    osdMap.viewport.fitBounds(
                        new window.OpenSeadragon.Rect(l[0], l[1], l[2], l[3])
                    )
                }
                L_.FUTURES.viewerLoc = null
            }, 2000)
        }
    }

    function clearWorldItems() {
        const numImgs = osdMap.world._items.length
        for (let i = 0; i < numImgs; i++) {
            const oldImg = osdMap.world.getItemAt(i)
            if (oldImg) {
                osdMap.world.removeItem(oldImg)
            }
        }
    }

    function hide() {
        if (container) container.css('display', 'none')
        if (hostApi) {
            hostApi.resetImageAdjustments?.()
            hostApi.setBaseToolbarVisible(false)
        }
    }

    function resize() {
        if (!container || !osdMap) return
        if (hostApi && hostApi.getOverlay() != null) {
            osdMap.invalidateSize()
            hostApi.calculateBounds()
            osdMap.setMaxBounds(hostApi.getBounds())
        }
        setTimeout(() => {
            if (osdMap && osdMap.viewport) {
                osdMap.viewport.applyConstraints(true)
            }
        }, 10)
    }

    function getLocation() {
        if (!osdMap || !osdMap.viewport) return false
        const b = osdMap.viewport.getBounds()
        return b.x + ',' + b.y + ',' + b.width + ',' + b.height
    }

    return {
        id: 'image',
        // Lowest priority fallback for standard images and DZI XML
        priority: -100,
        matches(item) {
            return Boolean(item && typeof item.url === 'string' && item.url)
        },
        mount,
        show,
        hide,
        resize,
        getLocation,
        getMap() {
            return osdMap
        },
        getContainer() {
            return container
        },
    }
}
