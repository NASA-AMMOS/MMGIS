import { test, expect } from '@playwright/test'
import {
    createViewerHost,
    getUrlExtension,
} from '../../src/essence/Basics/Viewer_/ViewerHost.js'

function makeSpyRenderer(id, opts = {}) {
    const calls = []
    return {
        id,
        priority: opts.priority ?? 0,
        calls,
        matches: opts.matches || ((item) => item?.type === id),
        mount: (...args) => calls.push(['mount', ...args]),
        show: (item, ctx) => calls.push(['show', item, ctx]),
        hide: () => calls.push(['hide']),
        canReuse: opts.canReuse,
        updateSelection: opts.updateSelection
            ? (item, ctx) => {
                  calls.push(['updateSelection', item, ctx])
                  opts.updateSelection(item, ctx)
              }
            : undefined,
        highlight: (layer) => calls.push(['highlight', layer]),
        resize: () => calls.push(['resize']),
        getLocation: opts.getLocation || (() => `${id}:loc`),
        dispose: () => calls.push(['dispose']),
    }
}

test.describe('ViewerHost', () => {
    test('getUrlExtension extracts lowercase extension ignoring query and hash', () => {
        expect(getUrlExtension('https://example.com/a/b/File.PDF?token=1#p2')).toBe('pdf')
        expect(getUrlExtension('/Missions/Test/clip.MP4')).toBe('mp4')
        expect(getUrlExtension('/Missions/Test/noext')).toBe('')
        expect(getUrlExtension('/Missions/v1.0/noext')).toBe('')
        expect(getUrlExtension(null)).toBe('')
        expect(getUrlExtension('')).toBe('')
    })

    test('matches renderers by priority descending and registration order for ties', () => {
        const host = createViewerHost()
        const fallback = makeSpyRenderer('image', {
            priority: -100,
            matches: (item) => Boolean(item?.url),
        })
        const pdf = makeSpyRenderer('pdf', {
            priority: 10,
            matches: (item) => getUrlExtension(item?.url) === 'pdf',
        })
        const model = makeSpyRenderer('model', {
            priority: 30,
            matches: (item) => Boolean(item?.isModel),
        })

        host.registerRenderer(fallback)
        host.registerRenderer(pdf)
        host.registerRenderer(model)

        expect(host.matchRenderer({ url: 'doc.pdf' }).id).toBe('pdf')
        expect(host.matchRenderer({ url: 'mesh.glb', isModel: true }).id).toBe('model')
        expect(host.matchRenderer({ url: 'photo.jpg' }).id).toBe('image')
        expect(host.matchRenderer({ name: 'no url' })).toBeNull()
    })

    test('mounts lazily once, hides previous renderer on switch, and delegates highlight/resize/getLocation', () => {
        let emptyCount = 0
        const host = createViewerHost({
            onEmpty: () => {
                emptyCount += 1
            },
        })

        const img = makeSpyRenderer('image', {
            priority: -100,
            matches: (item) => item.type === 'image',
        })
        const pano = makeSpyRenderer('photosphere', {
            priority: 20,
            matches: (item) => item.type === 'photosphere',
        })

        host.registerRenderer(img)
        host.registerRenderer(pano)

        host.setItems([
            { type: 'image', name: 'A' },
            { type: 'photosphere', name: 'B' },
        ])

        expect(img.calls.map((c) => c[0])).toEqual(['mount', 'show'])
        expect(pano.calls).toEqual([])
        expect(host.getLastItemIndex()).toBe(0)
        expect(host.getLocation()).toBe('image:loc')

        host.resize()
        host.highlight({ id: 'feat-1' })
        expect(img.calls.map((c) => c[0])).toEqual([
            'mount',
            'show',
            'resize',
            'highlight',
        ])

        // Switch to photosphere
        host.activateIndex(1)
        expect(img.calls.at(-1)).toEqual(['hide'])
        expect(pano.calls.map((c) => c[0])).toEqual(['mount', 'show'])
        expect(host.getLastItemIndex()).toBe(1)
        expect(host.getLocation()).toBe('photosphere:loc')

        // Switch back to image -> must NOT remount
        host.activateIndex(0)
        expect(img.calls.filter((c) => c[0] === 'mount')).toHaveLength(1)
        expect(pano.calls.at(-1)).toEqual(['hide'])

        // Clear
        host.clear()
        expect(emptyCount).toBe(1)
        expect(host.getLastItemIndex()).toBe(false)
        expect(host.getLocation()).toBe(false)
    })

    test('canReuse keeps persistent renderer mounted and calls updateSelection instead of hide+show', () => {
        const host = createViewerHost()
        const graph = makeSpyRenderer('graph', {
            priority: 50,
            matches: (item) => item.type === 'graph',
            canReuse: (curr, next) => curr?.graphId === next?.graphId,
            updateSelection: () => {},
        })
        host.registerRenderer(graph)

        host.setItems([{ type: 'graph', graphId: 'phylo-1', name: 'Tree' }], {
            feature: { id: 'f1' },
        })
        expect(graph.calls.map((c) => c[0])).toEqual(['mount', 'show'])

        // Same graphId on a different feature click -> reuse!
        host.setItems([{ type: 'graph', graphId: 'phylo-1', name: 'Tree' }], {
            feature: { id: 'f2' },
        })
        expect(graph.calls.map((c) => c[0])).toEqual([
            'mount',
            'show',
            'updateSelection',
        ])
        expect(graph.calls[2][2].feature).toEqual({ id: 'f2' })

        // Different graphId -> full show
        host.setItems([{ type: 'graph', graphId: 'scatter-2', name: 'Scatter' }], {
            feature: { id: 'f2' },
        })
        expect(graph.calls.map((c) => c[0])).toEqual([
            'mount',
            'show',
            'updateSelection',
            'show',
        ])
    })

    test('mountRenderer eagerly mounts without double-mounting on first show', () => {
        const host = createViewerHost()
        const img = makeSpyRenderer('image')
        host.registerRenderer(img)

        expect(host.mountRenderer('image')).toBe(true)
        expect(host.mountRenderer('missing')).toBe(false)
        host.setItems([{ type: 'image', name: 'A' }])

        expect(img.calls.filter((c) => c[0] === 'mount')).toHaveLength(1)
        expect(img.calls.map((c) => c[0])).toEqual(['mount', 'show'])
    })

    test('unregisterRenderer hides active renderer and calls dispose', () => {
        const host = createViewerHost()
        const r = makeSpyRenderer('custom')
        host.registerRenderer(r)
        host.setItems([{ type: 'custom' }])

        expect(host.unregisterRenderer('custom')).toBe(true)
        expect(r.calls.map((c) => c[0])).toEqual([
            'mount',
            'show',
            'hide',
            'dispose',
        ])
        expect(host.getRenderer('custom')).toBeNull()
    })

    test('re-registering an id hides and disposes the previous renderer', () => {
        const host = createViewerHost()
        const first = makeSpyRenderer('custom')
        const second = makeSpyRenderer('custom')
        host.registerRenderer(first)
        host.setItems([{ type: 'custom' }])

        host.registerRenderer(second)
        expect(first.calls.map((c) => c[0])).toEqual([
            'mount',
            'show',
            'hide',
            'dispose',
        ])
        expect(host.getRenderer('custom')).toBe(second)

        host.activateIndex(0)
        expect(second.calls.map((c) => c[0])).toEqual(['mount', 'show'])
    })

    test('validates renderer contract on registerRenderer', () => {
        const host = createViewerHost()
        expect(() => host.registerRenderer(null)).toThrow()
        expect(() => host.registerRenderer({ id: '' })).toThrow()
        expect(() => host.registerRenderer({ id: 'x' })).toThrow()
        expect(() =>
            host.registerRenderer({ id: 'x', matches: () => true })
        ).toThrow()
    })
})

test('hoverFeature is forwarded to the active renderer only', () => {
    const host = createViewerHost()
    const seen = []
    const renderer = {
        ...makeSpyRenderer('custom'),
        hoverFeature: (layer) => seen.push(layer),
    }
    host.hoverFeature({ id: 'ignored' })
    host.registerRenderer(renderer)
    host.setItems([{ type: 'custom' }])
    const layer = { feature: { id: 1 } }
    host.hoverFeature(layer)
    host.hoverFeature(null)
    expect(seen).toEqual([layer, null])
})
