const fs = require('node:fs')
const path = require('node:path')
const { parentPort, workerData } = require('node:worker_threads')

const WIDTH = 720
const HEIGHT = 280
const DIMENSIONS = 768

function loadIndex(indexPath) {
    const { chipIds, cells } = JSON.parse(fs.readFileSync(path.join(indexPath, 'index.json'), 'utf8'))
    const data = fs.readFileSync(path.join(indexPath, 'embeddings.f32'))
    const offsets = fs.readFileSync(path.join(indexPath, 'cells.i32'))
    if (data.byteLength !== chipIds.length * DIMENSIONS * 4 || cells.length !== chipIds.length ||
        offsets.byteLength !== WIDTH * HEIGHT * 4) {
        throw new Error('Search index files do not agree on the embedding or grid dimensions.')
    }
    return {
        chipIds,
        cells,
        matrix: new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4),
        rowByCell: new Int32Array(offsets.buffer, offsets.byteOffset, offsets.byteLength / 4),
        rowById: new Map(chipIds.map((chipId, row) => [chipId, row])),
    }
}

function cellAt(lng, lat) {
    if (lat <= -70 || lat > 70) return -1
    const longitude = ((lng + 180) % 360 + 360) % 360 - 180
    return Math.floor((70 - lat) * 2) * WIDTH + Math.floor((longitude + 180) * 2)
}

function feature(index, row, rank, score) {
    const cell = index.cells[row]
    const west = cell % WIDTH / 2 - 180
    const north = 70 - Math.floor(cell / WIDTH) / 2
    const east = west + 0.5
    const south = north - 0.5
    return {
        type: 'Feature',
        id: index.chipIds[row],
        geometry: {
            type: 'Polygon',
            coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
        },
        properties: {
            chip_id: index.chipIds[row],
            centroid: [west + 0.25, north - 0.25],
            rank,
            score,
            role: rank === 0 ? 'source' : 'match',
            color: rank === 0 ? '#ffce55' : '#51e5ff',
        },
    }
}

function search(index, { chipId, lng, lat, limit }) {
    const row = chipId ? index.rowById.get(chipId) : index.rowByCell[cellAt(lng, lat)]
    if (row == null || row < 0) return {}
    const start = performance.now()
    const query = row * DIMENSIONS
    const matrix = index.matrix
    const best = []
    for (let candidate = 0; candidate < index.chipIds.length; candidate++) {
        if (candidate === row) continue
        const offset = candidate * DIMENSIONS
        let score = 0
        for (let i = 0; i < DIMENSIONS; i++) score += matrix[offset + i] * matrix[query + i]
        if (best.length >= limit && score <= best.at(-1).score) continue
        let position = best.length
        while (position > 0 && score > best[position - 1].score) position--
        best.splice(position, 0, { candidate, score })
        if (best.length > limit) best.pop()
    }
    return {
        type: 'FeatureCollection',
        features: [
            feature(index, row, 0, 1),
            ...best.map(({ candidate, score }, position) =>
                feature(index, candidate, position + 1, Math.max(-1, Math.min(1, score)))
            ),
        ],
        search_ms: Math.round(performance.now() - start),
    }
}

if (parentPort) {
    const index = loadIndex(workerData.indexPath)
    parentPort.on('message', (query) => parentPort.postMessage(search(index, query)))
    parentPort.postMessage({ ready: true })
}

module.exports = { cellAt, search }
