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
    }
    const { features } = search(index, { chipId: 'a', limit: 2 })
    assert.deepEqual(features.map(({ id }) => id), ['a', 'd', 'b'])
    assert.deepEqual(features.map(({ properties }) => properties.rank), [0, 1, 2])
    assert.equal(features[0].properties.role, 'source')
    assert.ok(Math.abs(features[1].properties.score - 0.8) < 1e-6)
    assert.deepEqual(features[0].properties.centroid, [-179.75, 69.75])
    assert.deepEqual(search(index, { lng: -177.75, lat: 69.75, limit: 2 }), {})
})
