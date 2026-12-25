import React from 'react'
import { createRoot } from 'react-dom/client'
import L_ from '@basics/Layers_/Layers_'
import ToolController_ from '@basics/ToolController_/ToolController_'
import useUIStore from '@basics/UserInterface_/store/uiStore'
import ToursToolApp from './components/ToursTool'
import { decodeToolState, encodeToolState, normalizeSites } from './helpers'

let root = null
let mountNode = null
let vars = {}
let currentSelection = null
let activeCleanup = null

const ToursTool = {
    height: 0,
    width: 350,
    initialize() {
        vars = L_.getToolVars('tours') || {}
        this.width = Number(vars.width) || 350
        this.height = 0

        if (L_.UserInterface_.isMobile === true) {
            this.width = 'full'
            this.heightDetents = [0.4, 0.7, 0.9]
            const map = document.getElementById('map')
            this.height = map
                ? Math.round(
                      map.getBoundingClientRect().height * this.heightDetents[1]
                  )
                : 0
        }
    },
    finalize() {
        const urlTools = L_.FUTURES?.tools || []
        const entry = urlTools
            .map((value) => String(value).split('$'))
            .find(([name]) => name === 'ToursTool')

        if (entry?.[1]) {
            const sites = normalizeSites(vars.sites, L_.configData?.msv?.view)
            const decoded = decodeToolState(entry[1], sites)
            if (decoded) {
                currentSelection = decoded
                const openTool = () => {
                    const idx =
                        ToolController_.toolModuleNames.indexOf('ToursTool')
                    if (idx >= 0 && ToolController_.UserInterface) {
                        ToolController_.makeTool('ToursTool', idx)
                        useUIStore
                            .getState()
                            .setActiveToolName(ToolController_.activeToolName)
                    }
                }
                if (ToolController_.UserInterface) {
                    openTool()
                } else {
                    setTimeout(openTool, 0)
                }
            }
        }
    },
    make(targetId) {
        void targetId
        if (root) return

        const container = document.getElementById(
            L_.UserInterface_.isMobile === true ? 'tools' : 'toolPanel'
        )
        if (!container) return

        container.innerHTML = ''
        mountNode = document.createElement('div')
        mountNode.id = 'toursTool'
        mountNode.style.width = '100%'
        mountNode.style.height = '100%'
        mountNode.style.display = 'flex'
        mountNode.style.flexDirection = 'column'
        mountNode.style.overflow = 'hidden'
        container.appendChild(mountNode)

        root = createRoot(mountNode)
        root.render(
            <ToursToolApp
                vars={vars}
                initialSelection={currentSelection}
                onSelectionChange={(sel) => {
                    currentSelection = sel
                }}
                onRegisterCleanup={(fn) => {
                    activeCleanup = fn
                }}
            />
        )
    },
    destroy() {
        if (typeof activeCleanup === 'function') {
            activeCleanup()
            activeCleanup = null
        }
        if (root) root.unmount()
        if (mountNode?.parentNode) mountNode.parentNode.removeChild(mountNode)
        root = null
        mountNode = null
    },
    getUrlString() {
        if (!currentSelection?.siteCode) return ''
        return encodeToolState(
            currentSelection.siteCode,
            currentSelection.stopCode
        )
    },
}

export default ToursTool
