const assert = require('node:assert/strict')
const test = require('node:test')
const { cellAt, search } = require('../searchWorker')

test('lunar coordinates respect half-degree cells, longitude wrap and coverage', () => {
    assert.equal(cellAt(-179.75, 69.75), 0)
    assert.equal(cellAt(180.25, 69.75), 0)
    assert.equal(cellAt(179.75, 69.75), 719)
    assert.equal(cellAt(180.25, -69.75), 279 * 720)
    assert.equal(cellAt(0, -70), -1)
    assert.equal(cellAt(0, 70.1), -1)
})

test('search matches normalized vectors, skips the query and preserves ranked footprints', () => {
    const matrix = new Float32Array(4 * 768)
    matrix[0] = 1
    matrix[768] = 0.6
    matrix[769] = 0.8
    matrix[2 * 768] = -1
    matrix[3 * 768] = 0.8
    matrix[3 * 768 + 1] = 0.6
    const index = {
        chipIds: ['a', 'b', 'c', 'd'],
        cells: [0, 1, 2, 3],
        rowByCell: [0, 1, 2, 3, -1],
        rowById: new Map([['a', 0], ['b', 1], ['c', 2], ['d', 3]]),
        matrix,
        norms: [1, 1, 1, 1],
    }
    const { features } = search(index, { chipId: 'a', limit: 2 })
    assert.deepEqual(features.map(({ id }) => id), ['a', 'd', 'b'])
    assert.deepEqual(features.map(({ properties }) => properties.rank), [0, 1, 2])
    assert.equal(features[0].properties.role, 'source')
    assert.ok(Math.abs(features[1].properties.score - 0.8) < 1e-6)
    assert.deepEqual(features[0].properties.centroid, [-179.75, 69.75])
    assert.deepEqual(search(index, { lng: -177.75, lat: 69.75, limit: 2 }), {})
})

test('L2 uses standardized magnitudes and ROI averages covered rows and excludes them', () => {
    const matrix = new Float32Array(5 * 768)
    for (const [row, value] of [2, 6, 9, 3, 4].entries()) matrix[row * 768] = value
    matrix[3 * 768 + 1] = 1
    const index = {
        chipIds: ['a', 'b', 'c', 'd', 'e'],
        cells: [0, 719, 2, 3, 4],
        rowById: new Map([['a', 0]]),
        matrix,
        norms: [2, 6, 9, Math.sqrt(10), 4],
    }
    assert.deepEqual(search(index, { chipId: 'a', limit: 2, metric: 'l2' }).features
        .map(({ id }) => id), ['a', 'd', 'e'])

    const roi = { west: 179, span: 1.5, south: 69, north: 70 }
    const result = search(index, { roi, limit: 3, metric: 'l2' })
    assert.equal(result.region_size, 2)
    assert.deepEqual(result.features.map(({ id }) => id), ['e', 'd', 'c'])
    assert.deepEqual(result.features.map(({ properties }) => properties.distance), [0, Math.sqrt(2), 5])
    assert.deepEqual(result.features.map(({ properties }) => properties.rank), [1, 2, 3])
    assert.deepEqual(search(index, { roi: { ...roi, south: 0, north: 1 }, limit: 2 }), {})
})
