import $ from 'jquery'
import L_ from '../../Layers_/Layers_'
import Photosphere from '../Photosphere'

export function createPhotosphereRenderer() {
    let container = null
    let photosphere = null
    let hostApi = null
    let ocButton = null

    function mountActions() {
        hostApi?.setMediaHeroActions?.({
            kind: 'reset',
            label: 'Reset panorama view',
            onReset: () => photosphere?.resetView?.(),
        })
    }

    function unmountActions() {
        hostApi?.setMediaHeroActions?.(null)
    }

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imagePanoramaWebGL')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
            })
        viewerEl.append(container)

        const oc = $('<button>')
            .attr('id', 'viewerDeviceOrientationButton')
            .css('display', 'none')
        container.append(oc)

        oc.append(
            $('<i>')
                .css('transition', 'all 0.2s ease-in')
                .attr('class', 'mdi mdi-screen-rotation mdi-24px')
                .css('cursor', 'pointer')
        )
        oc.append($('<div>').css('line-height', '27px'))

        ocButton = oc[0]
        ocButton.onmouseleave = function () {
            ocButton.style.opacity = '0.4'
            ocButton.style.width = '45px'
            ocButton.getElementsByTagName('div')[0].textContent = ''
        }
        ocButton.onmouseenter = function () {
            ocButton.style.opacity = '1'
            ocButton.style.width = '136px'
            ocButton.getElementsByTagName('div')[0].textContent = 'TILT CONTROL'
            setTimeout(() => {
                ocButton.onmouseleave()
            }, 3000)
        }
        ocButton.onclick = function () {
            if (photosphere) {
                photosphere.toggleControls()
            }
            setTimeout(() => {
                ocButton.onmouseleave()
            }, 3000)
        }

        host.setPhotosphereContainer(container)
    }

    function show(item, ctx) {
        if (!container) return
        container.css('display', 'inherit')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)
        mountActions()

        if (photosphere == null) {
            photosphere = Photosphere(
                document.getElementById('imagePanoramaWebGL'),
                hostApi.getLookupPath(),
                null,
                hostApi.getMap()
            )
            hostApi.setPhotosphereInstance(photosphere)
        } else {
            photosphere.resume?.()
        }

        if (ocButton) {
            const syncTiltButton = () => {
                if (!ocButton || !photosphere) return
                ocButton.style.display = photosphere.hasOrientationSupport?.()
                    ? 'flex'
                    : 'none'
            }
            syncTiltButton()
            photosphere.onOrientationSupport?.(syncTiltButton)
        }

        photosphere.resize()
        requestAnimationFrame(() => photosphere?.resize())

        hostApi.setLoading('Loading', true)
        photosphere.changeImage(item, ctx.feature, ctx.layer, (err) => {
            if (err) {
                console.log(err)
                hostApi.setLoading(err, true)
            } else {
                hostApi.setLoading('Loading', false)
                if (ctx.setLocAfter) {
                    const l = L_.FUTURES.viewerLoc
                    if (l) {
                        photosphere.setTarget(l[0], l[1], l[2], l[3])
                    }
                    L_.FUTURES.viewerLoc = null
                }
                photosphere.resize()
            }
        })
    }

    function hide() {
        photosphere?.pause?.()
        unmountActions()
        if (container) container.css('display', 'none')
        const map = hostApi?.getMap()
        if (map) {
            map.rmNotNull(map.tempPhotosphereWedge)
        }
    }

    function highlight(layer) {
        if (photosphere != null) {
            photosphere.highlight(layer)
        }
    }

    function resize() {
        if (photosphere != null) {
            photosphere.resize()
        }
    }

    function getLocation() {
        if (photosphere == null) return false
        const tar = photosphere.getTarget()
        return (
            tar[0].toFixed(5) +
            ',' +
            tar[1].toFixed(5) +
            ',' +
            tar[2].toFixed(5) +
            ',' +
            tar[3]
        )
    }

    return {
        id: 'photosphere',
        priority: 20,
        matches(item) {
            return Boolean(item && item.isPanoramic)
        },
        mount,
        show,
        hide,
        highlight,
        resize,
        getLocation,
    }
}
