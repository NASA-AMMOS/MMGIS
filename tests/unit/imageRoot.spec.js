/**
 * A layer's Image Root (src/essence/Basics/Layers_/inspect/imageRoot.js).
 *
 * Features name images relatively; the layer says where those files are. The
 * failure this guards is silent: a wrong prefix is a broken image and nothing
 * else.
 */

import { test, expect } from '@playwright/test'
import {
    imageRootFor,
    resolveImageUrl,
} from '../../src/essence/Basics/Layers_/inspect/imageRoot.js'

const isAbs = (u) => /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(u)
const MISSION = 'Missions/Field/'

test.describe('imageRootFor', () => {
    test('is the layer Image Root, with a trailing slash', () => {
        expect(imageRootFor({ variables: { imageRoot: 'Data/field' } })).toBe('Data/field/')
        expect(imageRootFor({ variables: { imageRoot: ' https://b.s3.aws.com/p/ ' } })).toBe(
            'https://b.s3.aws.com/p/'
        )
    })

    test('wins over the data base_url, which is still used without one', () => {
        const meta = { base_url: 'https://old/' }
        expect(imageRootFor({ variables: { imageRoot: 'Data/' } }, meta)).toBe('Data/')
        expect(imageRootFor({ variables: {} }, meta)).toBe('https://old/')
        expect(imageRootFor({ variables: { imageRoot: '   ' } }, meta)).toBe('https://old/')
    })

    test('is empty with neither, or no layer at all', () => {
        expect(imageRootFor(undefined, undefined)).toBe('')
        expect(imageRootFor({}, {})).toBe('')
    })
})

test.describe('resolveImageUrl', () => {
    test('puts a relative path under a relative root inside the mission', () => {
        expect(resolveImageUrl('field-photos/a.jpg', 'Data/', MISSION, isAbs)).toBe(
            'Missions/Field/Data/field-photos/a.jpg'
        )
    })

    test('puts a relative path under an absolute root as written', () => {
        expect(resolveImageUrl('field-photos/a.jpg', 'https://b.s3.aws.com/p/', MISSION, isAbs)).toBe(
            'https://b.s3.aws.com/p/field-photos/a.jpg'
        )
    })

    test('leaves an absolute url alone, root or not', () => {
        expect(resolveImageUrl('https://x/a.jpg', 'Data/', MISSION, isAbs)).toBe('https://x/a.jpg')
    })

    test('with no root, is the mission path, as before', () => {
        expect(resolveImageUrl('a.jpg', '', MISSION, isAbs)).toBe('Missions/Field/a.jpg')
    })
})
