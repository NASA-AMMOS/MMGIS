import L_ from '@basics/Layers_/Layers_'
import Viewer_ from '@basics/Viewer_/Viewer_'

const ViewerGraph = {
    use(ctx) {
        if (!ctx?.feature || !ctx?.layer) return
        const cfg = ctx.config || {}

        if (ctx.eventType === 'hover') {
            if (cfg.highlightOnHover !== false) {
                Viewer_.highlight(ctx.layer)
            }
            return
        }

        if (ctx.eventType === 'mouseout') {
            if (cfg.highlightOnHover !== false) {
                Viewer_.highlight(null)
            }
            return
        }

        if (cfg.openPanel !== false) {
            const pp = L_.UserInterface_?.getPanelPercents?.()
            if (pp && pp.viewer === 0 && L_.hasViewer) {
                L_.UserInterface_.openViewerPanel()
            }
        }

        Viewer_.changeImages(ctx.feature, ctx.layer)
    },
}

export default ViewerGraph
