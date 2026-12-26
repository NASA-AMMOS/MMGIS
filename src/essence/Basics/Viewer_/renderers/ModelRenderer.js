import $ from 'jquery'
import React from 'react'
import { createRoot } from 'react-dom/client'
import F_ from '../../Formulae_/Formulae_'
import L_ from '../../Layers_/Layers_'
import ModelViewer from '../ModelViewer'
import { IconButton, Tooltip } from '../../../../design-system/components'

function ModelActionControls({ onReset }) {
    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
            }}
        >
            <Tooltip content="Reset 3D camera view" placement="bottom">
                <IconButton
                    size="sm"
                    aria-label="Reset 3D camera view"
                    onClick={onReset}
                >
                    <i className="mdi mdi-home-variant-outline mdi-16px" />
                </IconButton>
            </Tooltip>
            <Tooltip
                content="Drag to orbit · Right-drag to pan · Scroll to zoom"
                placement="bottom"
            >
                <IconButton
                    size="sm"
                    aria-label="3D model controls help"
                >
                    <i className="mdi mdi-help-circle-outline mdi-16px" />
                </IconButton>
            </Tooltip>
        </div>
    )
}

export function createModelRenderer() {
    let container = null
    let modelviewer = null
    let hostApi = null
    let actionRoot = null
    let actionMountEl = null

    function mountActions() {
        const slot = hostApi?.getActionSlot?.()
        if (!slot || !slot.length) return
        slot.empty()
        actionMountEl = document.createElement('div')
        slot[0].appendChild(actionMountEl)
        actionRoot = createRoot(actionMountEl)
        actionRoot.render(
            React.createElement(ModelActionControls, {
                onReset: () => modelviewer?.resetView?.(),
            })
        )
        hostApi.setActionStripVisible?.(true)
    }

    function unmountActions() {
        if (actionRoot) {
            actionRoot.unmount()
            actionRoot = null
        }
        if (actionMountEl && actionMountEl.parentNode) {
            actionMountEl.parentNode.removeChild(actionMountEl)
        }
        actionMountEl = null
    }

    function mount(viewerEl, host) {
        hostApi = host
        container = $('<div>')
            .attr('id', 'imageModelWebGL')
            .css({
                position: 'absolute',
                width: '100%',
                height: '100%',
                display: 'none',
            })
        viewerEl.append(container)
        host.setModelContainer(container)
    }

    function show(item, ctx) {
        if (!container) return
        container.css('display', 'inherit')
        hostApi.setBaseToolbarVisible(false)
        hostApi.setIntroVisible(false)
        mountActions()

        if (modelviewer == null) {
            modelviewer = ModelViewer(
                document.getElementById('imageModelWebGL'),
                hostApi.getLookupPath()
            )
            hostApi.setModelInstance(modelviewer)
        } else {
            modelviewer.resume?.()
        }

        // Always sync canvas dimensions immediately after unhiding (e.g. resized on another tab)
        modelviewer.resize()
        requestAnimationFrame(() => modelviewer?.resize())

        let textureURL = item.texture
        if (textureURL && !F_.isUrlAbsolute(textureURL)) {
            textureURL = '../../../../' + L_.missionPath + textureURL
        }

        hostApi.setLoading('Loading', true)
        modelviewer.changeModel(
            item.url,
            textureURL,
            (err) => {
                if (err) {
                    console.log(err)
                    hostApi.setLoading(err, true)
                } else {
                    hostApi.setLoading('Loading', true)
                    modelviewer.resize()
                }
            },
            (progress) => {
                hostApi.setLoading('Loading ' + progress + '%', progress !== 100)
                if (progress === 100 && ctx.setLocAfter) {
                    const l = L_.FUTURES.viewerLoc
                    if (l) {
                        modelviewer.setTarget(
                            l[0],
                            l[1],
                            l[2],
                            l[3],
                            l[4],
                            l[5]
                        )
                    }
                    L_.FUTURES.viewerLoc = null
                }
            }
        )
    }

    function hide() {
        modelviewer?.pause?.()
        unmountActions()
        if (container) container.css('display', 'none')
    }

    function resize() {
        if (modelviewer != null) {
            modelviewer.resize()
        }
    }

    function getLocation() {
        if (modelviewer == null) return false
        const pos = modelviewer.camera.position
        const tar = modelviewer.controls.target
        return (
            pos.x +
            ',' +
            pos.y +
            ',' +
            pos.z +
            ',' +
            tar.x +
            ',' +
            tar.y +
            ',' +
            tar.z
        )
    }

    return {
        id: 'model',
        priority: 30,
        matches(item) {
            return Boolean(item && item.isModel)
        },
        mount,
        show,
        hide,
        resize,
        getLocation,
    }
}
