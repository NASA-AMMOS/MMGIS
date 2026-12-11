const assert = require('node:assert/strict')
const test = require('node:test')

test('mineral expressions combine only active thresholds and exclude nodata', async () => {
    const { mineralExpression } = await import('../../../tools/LunarSimilarity/mineralQuery.mjs')
    const filters = [
        { band: 1, operator: '>', threshold: 50, enabled: false },
        { band: 2, operator: '>', threshold: 20, enabled: true },
        { band: 3, operator: '<', threshold: 5, enabled: true },
    ]
    const ranges = [[0, 100], [2, 22], [3, 13], [5, 25]]
    const and = mineralExpression(filters, ranges, 'AND').split(';')
    assert.equal(and.length, 4)
    assert.match(and[0], /\(b2-2\)\/20/)
    assert.match(and[3], /\(b1!=-9999\).*\(b2>20\)&\(b3<5\)/)
    assert.doesNotMatch(and[3], /b1>50/)
    assert.match(mineralExpression(filters, ranges, 'OR'), /\(b2>20\)\|\(b3<5\)/)
})

test('mask count uses alpha and chip areas vary by latitude', async () => {
    const { summarizeMask } = await import('../../../tools/LunarSimilarity/mineralQuery.mjs')
    const pixels = new Uint8Array(4 * 720 * 280)
    pixels[3] = 255
    const polar = summarizeMask(pixels, 720, 280)
    pixels[3] = 0
    pixels[4 * 720 * 140 + 3] = 255
    const equatorial = summarizeMask(pixels, 720, 280)
    assert.equal(polar.count, 1)
    assert.equal(equatorial.count, 1)
    assert.ok(equatorial.area > polar.area * 2)
})
