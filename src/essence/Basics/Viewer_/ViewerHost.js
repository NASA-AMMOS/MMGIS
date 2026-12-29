/**
 * Pure Viewer panel host & renderer registry.
 *
 * Keeps renderer registration, item matching, reuse/reload decisions,
 * highlight routing, resize forwarding, and deep-link location delegation
 * free of DOM/jQuery globals so it can be unit-tested directly in Node.
 */

export function getUrlExtension(url) {
    if (typeof url !== 'string' || url.length === 0) return ''
    const clean = url.split(/[?#]/)[0]
    const lastDot = clean.lastIndexOf('.')
    const lastSlash = clean.lastIndexOf('/')
    if (lastDot === -1 || lastDot < lastSlash) return ''
    return clean.slice(lastDot + 1).toLowerCase()
}

export function createViewerHost(callbacks = {}) {
    const {
        onEmpty = () => {},
        onBeforeShow = () => {},
        onMountRenderer = null,
    } = callbacks

    // Preserve registration order within equal priority buckets.
    const renderers = []
    const mountedIds = new Set()

    let items = []
    let activeRenderer = null
    let activeItem = null
    let activeIndex = null
    let activeContext = null

    function registerRenderer(renderer) {
        if (!renderer || typeof renderer.id !== 'string' || !renderer.id) {
            throw new Error('Viewer renderer must have a non-empty string id')
        }
        if (typeof renderer.matches !== 'function') {
            throw new Error(
                `Viewer renderer "${renderer.id}" must implement matches(item)`
            )
        }
        if (typeof renderer.show !== 'function') {
            throw new Error(
                `Viewer renderer "${renderer.id}" must implement show(item, ctx)`
            )
        }

        const existingIdx = renderers.findIndex(
            (r) => r.renderer.id === renderer.id
        )
        const entry = {
            priority: typeof renderer.priority === 'number' ? renderer.priority : 0,
            order: existingIdx >= 0 ? renderers[existingIdx].order : renderers.length,
            renderer,
        }

        if (existingIdx >= 0) {
            const prev = renderers[existingIdx].renderer
            if (activeRenderer === prev) {
                prev.hide?.()
                activeRenderer = null
                activeItem = null
            }
            if (mountedIds.has(renderer.id)) {
                prev.dispose?.()
                mountedIds.delete(renderer.id)
            }
            renderers[existingIdx] = entry
        } else {
            renderers.push(entry)
        }

        return renderer
    }

    function unregisterRenderer(id) {
        const idx = renderers.findIndex((r) => r.renderer.id === id)
        if (idx === -1) return false
        const [removed] = renderers.splice(idx, 1)
        if (activeRenderer === removed.renderer) {
            activeRenderer.hide?.()
            activeRenderer = null
            activeItem = null
        }
        if (mountedIds.has(id)) {
            removed.renderer.dispose?.()
            mountedIds.delete(id)
        }
        return true
    }

    function getRenderer(id) {
        const found = renderers.find((r) => r.renderer.id === id)
        return found ? found.renderer : null
    }

    function listRenderers() {
        return [...renderers]
            .sort((a, b) => b.priority - a.priority || a.order - b.order)
            .map((e) => e.renderer)
    }

    function matchRenderer(item) {
        if (item == null) return null
        const ordered = listRenderers()
        for (const renderer of ordered) {
            if (renderer.matches(item)) {
                return renderer
            }
        }
        return null
    }

    function ensureMounted(renderer) {
        if (mountedIds.has(renderer.id)) return
        if (typeof onMountRenderer === 'function') {
            onMountRenderer(renderer)
        } else {
            renderer.mount?.()
        }
        mountedIds.add(renderer.id)
    }

    function mountRenderer(id) {
        const renderer = getRenderer(id)
        if (!renderer) return false
        ensureMounted(renderer)
        return true
    }

    function setItems(nextItems, ctx = {}) {
        items = Array.isArray(nextItems) ? nextItems : []
        activeContext = ctx
        const initialIndex =
            typeof ctx.initialIndex === 'number' ? ctx.initialIndex : 0
        return activateIndex(initialIndex, ctx)
    }

    function activateIndex(index, ctx = {}) {
        const mergedCtx = { ...(activeContext || {}), ...ctx }
        activeContext = mergedCtx
        activeIndex = index

        const item =
            typeof index === 'number' && index >= 0 && index < items.length
                ? items[index]
                : null

        if (item == null) {
            if (activeRenderer) {
                activeRenderer.hide?.()
                activeRenderer = null
            }
            activeItem = null
            onEmpty()
            return null
        }

        const nextRenderer = matchRenderer(item)
        if (!nextRenderer) {
            if (activeRenderer) {
                activeRenderer.hide?.()
                activeRenderer = null
            }
            activeItem = null
            onEmpty()
            return null
        }

        const canReuse =
            activeRenderer === nextRenderer &&
            typeof nextRenderer.canReuse === 'function' &&
            nextRenderer.canReuse(activeItem, item, mergedCtx)

        if (canReuse) {
            activeItem = item
            if (typeof nextRenderer.updateSelection === 'function') {
                nextRenderer.updateSelection(item, mergedCtx)
            } else if (mergedCtx.layer) {
                nextRenderer.highlight?.(mergedCtx.layer)
            }
            return nextRenderer
        }

        if (activeRenderer && activeRenderer !== nextRenderer) {
            activeRenderer.hide?.()
        }

        ensureMounted(nextRenderer)
        onBeforeShow(item, nextRenderer, mergedCtx)
        activeRenderer = nextRenderer
        activeItem = item
        nextRenderer.show(item, mergedCtx)
        return nextRenderer
    }

    function hideActive() {
        if (activeRenderer) {
            activeRenderer.hide?.()
            activeRenderer = null
        }
        activeItem = null
    }

    function clear() {
        if (activeRenderer) {
            activeRenderer.hide?.()
            activeRenderer = null
        }
        items = []
        activeItem = null
        activeIndex = null
        activeContext = null
        onEmpty()
    }

    function highlight(layer) {
        if (!activeRenderer) return
        activeRenderer.highlight?.(layer)
    }

    function hoverFeature(layer) {
        activeRenderer?.hoverFeature?.(layer)
    }

    function resize() {
        if (!activeRenderer) return
        activeRenderer.resize?.()
    }

    function getLocation() {
        if (!activeRenderer || activeItem == null) return false
        if (typeof activeRenderer.getLocation !== 'function') return false
        return activeRenderer.getLocation(activeItem)
    }

    function updateSelection(item, ctx = {}) {
        if (!activeRenderer) return
        activeContext = ctx
        if (typeof activeRenderer.updateSelection === 'function') {
            activeRenderer.updateSelection(item || activeItem, ctx)
        } else if (activeIndex != null) {
            activateIndex(activeIndex, ctx)
        }
    }

    function getLastItemIndex() {
        return activeIndex == null ? false : activeIndex
    }

    function getState() {
        return {
            items,
            activeRenderer,
            activeItem,
            activeIndex,
            activeContext,
        }
    }

    return {
        registerRenderer,
        unregisterRenderer,
        getRenderer,
        listRenderers,
        matchRenderer,
        mountRenderer,
        setItems,
        activateIndex,
        updateSelection,
        hideActive,
        clear,
        highlight,
        hoverFeature,
        resize,
        getLocation,
        getLastItemIndex,
        getState,
    }
}
