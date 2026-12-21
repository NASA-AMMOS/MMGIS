/**
 * Image resolvers (src/essence/Basics/Layers_/inspect/imageResolvers.js).
 *
 * A plugin says where the relatively named images it produced live. The
 * failure this guards is silent: a wrong url is a broken image and nothing
 * else, and an unclaimed url must resolve exactly as it did before resolvers
 * existed.
 */

import { test, expect } from '@playwright/test'
import {
    registerImageResolver,
    claimedImageUrl,
    resolveImageUrl,
    claimedOrAsWritten,
    _clearImageResolvers,
} from '../../src/essence/Basics/Layers_/inspect/imageResolvers.js'

const isAbs = (u) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u)
const MISSION = 'Missions/Field/'
const field = (root) => (url) =>
    url.startsWith('field-photos/') ? root + url : null

test.beforeEach(() => _clearImageResolvers())

test.describe('with no resolver', () => {
    test('resolveImageUrl is base_url then the mission folder, as before', () => {
        expect(resolveImageUrl('a.jpg', '', MISSION, isAbs)).toBe('Missions/Field/a.jpg')
        expect(resolveImageUrl('a.jpg', 'https://old/', MISSION, isAbs)).toBe('https://old/a.jpg')
        expect(resolveImageUrl('https://x/a.jpg', 'Data/', MISSION, isAbs)).toBe('https://x/a.jpg')
    })

    test('claimedOrAsWritten leaves the value as written', () => {
        expect(claimedOrAsWritten('field-photos/a.jpg', MISSION, isAbs)).toBe('field-photos/a.jpg')
    })
})

test.describe('with a resolver', () => {
    test('an absolute root is used as written', () => {
        registerImageResolver(field('https://b.s3.aws.com/p/'))
        expect(resolveImageUrl('field-photos/a.jpg', 'https://old/', MISSION, isAbs)).toBe(
            'https://b.s3.aws.com/p/field-photos/a.jpg'
        )
        expect(claimedOrAsWritten('field-photos/a.jpg', MISSION, isAbs)).toBe(
            'https://b.s3.aws.com/p/field-photos/a.jpg'
        )
    })

    test('a relative root goes inside the mission folder', () => {
        registerImageResolver(field('Data/'))
        expect(resolveImageUrl('field-photos/a.jpg', '', MISSION, isAbs)).toBe(
            'Missions/Field/Data/field-photos/a.jpg'
        )
        expect(claimedOrAsWritten('field-photos/a.jpg', MISSION, isAbs)).toBe(
            'Missions/Field/Data/field-photos/a.jpg'
        )
    })

    test('urls it does not claim resolve as before', () => {
        registerImageResolver(field('https://b/'))
        expect(resolveImageUrl('other/a.jpg', '', MISSION, isAbs)).toBe('Missions/Field/other/a.jpg')
        expect(claimedOrAsWritten('other/a.jpg', MISSION, isAbs)).toBe('other/a.jpg')
    })

    test('never rewrites an absolute url', () => {
        registerImageResolver(() => 'https://hijack/')
        expect(resolveImageUrl('https://x/a.jpg', '', MISSION, isAbs)).toBe('https://x/a.jpg')
        expect(claimedOrAsWritten('https://x/a.jpg', MISSION, isAbs)).toBe('https://x/a.jpg')
    })

    test('the first to claim wins; one that throws is skipped', () => {
        registerImageResolver(() => {
            throw new Error('boom')
        })
        registerImageResolver(field('https://first/'))
        registerImageResolver(field('https://second/'))
        expect(claimedImageUrl('field-photos/a.jpg')).toBe('https://first/field-photos/a.jpg')
    })

    test('can be removed again', () => {
        const off = registerImageResolver(field('https://b/'))
        off()
        expect(claimedImageUrl('field-photos/a.jpg')).toBe(null)
    })
})
