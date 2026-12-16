/**
 * "Show all versions" for a newest-only geodataset layer
 * (src/essence/Basics/Layers_/capture/versions.js).
 *
 * The failure to guard: the switch flips and the request still asks for one
 * feature per group, so the map never changes.
 */

import { test, expect } from '@playwright/test'
import {
    isShowingAllVersions,
    newestOnly,
    offersVersionToggle,
    setShowAllVersions,
} from '../../src/essence/Basics/Layers_/capture/versions.js'

const layer = (vars, url = 'geodatasets:field_collects') => ({
    name: 'Field collects',
    url,
    variables: vars,
})

test.describe('show all versions', () => {
    test('offered only on a geodataset layer that keeps the newest', () => {
        expect(offersVersionToggle(layer({ noDuplicates: true }))).toBe(true)
        expect(offersVersionToggle(layer({}))).toBe(false)
        expect(offersVersionToggle(layer({ noDuplicates: true }, 'Layers/a.json'))).toBe(false)
        expect(offersVersionToggle(null)).toBe(false)
    })

    test('the switch changes what the request asks for, and back', () => {
        const l = layer({ noDuplicates: true })
        expect(newestOnly(l)).toBe(true)
        setShowAllVersions(l.name, true)
        expect(isShowingAllVersions(l.name)).toBe(true)
        expect(newestOnly(l)).toBe(false)
        setShowAllVersions(l.name, false)
        expect(newestOnly(l)).toBe(true)
    })

    test('a layer without noDuplicates is unaffected by the switch', () => {
        const l = layer({})
        setShowAllVersions(l.name, true)
        expect(newestOnly(l)).toBe(false)
        setShowAllVersions(l.name, false)
    })
})
