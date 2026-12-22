/**
 * Animates a vector layer's features through one shared element per layer and
 * animation. Browsers composite every animated element separately, so putting
 * the CSS animation on each feature makes large layers very slow to pan/zoom.
 *
 * A feature opts in with the option `animationGroup: { layer, className }`.
 */

const L = window.L

export const getAnimationGroup = (layerName, animation) =>
    animation && animation !== 'none'
        ? { layer: layerName, className: `mmgis-vector-${animation}` }
        : null

const keyOf = ({ layer, className }) => `${className}:${layer}`

const {
    _addPath: baseAddPath,
    _removePath: baseRemovePath,
    _bringToFront: baseBringToFront,
    _bringToBack: baseBringToBack,
    _update: baseUpdate,
    _updateTransform: baseUpdateTransform,
    _destroyContainer: baseDestroyContainer,
} = L.SVG.prototype

const STATIC = 'static'

const rootOf = (el) => el?.parentNode?.parentNode

const matchContainer = (renderer, svg) => {
    const container = renderer._container
    for (const name of ['width', 'height', 'viewBox']) {
        const value = container.getAttribute(name)
        if (value != null) svg.setAttribute(name, value)
    }
    svg.style.transform = container.style.transform
}

// The animation has to sit on an <svg> root: browsers can't animate a group
// inside one without restyling and repainting everything in it each frame. So
// the renderer stacks extra roots over its own: one per animated group, and one
// for unanimated paths wherever those are drawn above an animated group.
const createRoot = (renderer, key, className) => {
    const svg = L.SVG.create('svg')
    svg.setAttribute('pointer-events', 'none')
    svg.setAttribute(
        'class',
        `${renderer._container.getAttribute('class') || ''} ${className}`.trim()
    )
    svg.appendChild(L.SVG.create('g'))
    svg._animationKey = key
    matchContainer(renderer, svg)
    renderer._container.parentNode.appendChild(svg)
    renderer._extraRoots.push(svg)
    return svg
}

const topRoot = (renderer) =>
    [renderer._container, ...renderer._extraRoots].reduce((top, svg) =>
        top.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING
            ? svg
            : top
    )

const dropIfEmpty = (renderer, svg) => {
    if (!svg?._animationKey || svg.firstChild.firstChild) return
    svg.remove()
    renderer._extraRoots = renderer._extraRoots.filter((s) => s !== svg)
}

/** Draw a path above everything the renderer has already drawn. */
const placeOnTop = (renderer, layer) => {
    const previous = rootOf(layer._path)
    const { animationGroup } = layer.options
    let svg
    if (animationGroup) {
        const key = keyOf(animationGroup)
        svg =
            renderer._extraRoots.find((s) => s._animationKey === key) ||
            createRoot(renderer, key, animationGroup.className)
    } else {
        svg = topRoot(renderer)
        if (svg !== renderer._container && svg._animationKey !== STATIC)
            svg = createRoot(renderer, STATIC, '')
    }
    const group =
        svg === renderer._container ? renderer._rootGroup : svg.firstChild
    group.appendChild(layer._path)
    if (previous !== svg) dropIfEmpty(renderer, previous)
    return svg
}

L.SVG.include({
    _addPath: function (layer) {
        baseAddPath.call(this, layer)
        if (!this._extraRoots) this._extraRoots = []
        if (layer.options.animationGroup || this._extraRoots.length > 0)
            placeOnTop(this, layer)
    },
    _removePath: function (layer) {
        const svg = rootOf(layer._path)
        baseRemovePath.call(this, layer)
        dropIfEmpty(this, svg)
    },
    _bringToFront: function (layer) {
        if (!this._extraRoots?.length) return baseBringToFront.call(this, layer)
        const svg = placeOnTop(this, layer)
        if (layer.options.animationGroup) L.DomUtil.toFront(svg)
    },
    _bringToBack: function (layer) {
        const svg = rootOf(layer._path)
        if (layer.options.animationGroup) L.DomUtil.toBack(svg)
        else if (svg?._animationKey) {
            this._rootGroup.appendChild(layer._path)
            dropIfEmpty(this, svg)
        }
        baseBringToBack.call(this, layer)
    },
    _update: function () {
        baseUpdate.call(this)
        this._extraRoots?.forEach((svg) => matchContainer(this, svg))
    },
    _updateTransform: function (center, zoom) {
        baseUpdateTransform.call(this, center, zoom)
        this._extraRoots?.forEach((svg) => matchContainer(this, svg))
    },
    _destroyContainer: function () {
        this._extraRoots?.forEach((svg) => svg.remove())
        this._extraRoots = []
        baseDestroyContainer.call(this)
    },
})

const markerProto = L.Marker.prototype

/**
 * A marker drawn inside its layer's animated pane, itself inside the regular
 * marker pane.
 */
export const AnimatedMarker = L.Marker.extend({
    getPane: function (name) {
        const { animationGroup } = this.options
        if (name || !animationGroup) return markerProto.getPane.call(this, name)

        const key = keyOf(animationGroup)
        let pane = this._map.getPane(key)
        if (!pane) {
            pane = this._map.createPane(key, this._map.getPane('markerPane'))
            pane.setAttribute(
                'class',
                `leaflet-pane ${animationGroup.className}`
            )
            // An animated pane is its own stacking context: keep it below the
            // unanimated markers so search pins and tool handles stay on top.
            pane.style.zIndex = -1
            pane._animationKey = key
        }
        return pane
    },
    // An emptied pane is dropped, so re-adding a layer to reorder it puts its
    // pane back on top as well.
    _removeIcon: function () {
        const pane = this._icon.parentNode
        markerProto._removeIcon.call(this)
        if (pane?._animationKey && !pane.firstChild) {
            pane.remove()
            delete this._map.getPanes()[pane._animationKey]
        }
    },
})
