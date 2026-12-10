const fs = require('node:fs')
const path = require('node:path')
const { parentPort, workerData } = require('node:worker_threads')

const WIDTH = 720
const HEIGHT = 280
const DIMENSIONS = 768

function loadIndex(indexPath) {
    const { chipIds, cells } = JSON.parse(fs.readFileSync(path.join(indexPath, 'index.json'), 'utf8'))
    const data = fs.readFileSync(path.join(indexPath, 'standardized.f32'))
    const labels = fs.readFileSync(path.join(indexPath, 'tio2.f32'))
    const offsets = fs.readFileSync(path.join(indexPath, 'cells.i32'))
    if (data.byteLength !== chipIds.length * DIMENSIONS * 4 || cells.length !== chipIds.length ||
        offsets.byteLength !== WIDTH * HEIGHT * 4 || labels.byteLength !== chipIds.length * 4) {
        throw new Error('Search index files do not agree on the embedding or grid dimensions.')
    }
    const matrix = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    const norms = new Float64Array(chipIds.length)
    for (let row = 0; row < chipIds.length; row++) {
        const offset = row * DIMENSIONS
        let squared = 0
        for (let i = 0; i < DIMENSIONS; i++) squared += matrix[offset + i] ** 2
        norms[row] = Math.sqrt(squared)
    }
    return {
        chipIds,
        cells,
        matrix,
        norms,
        tio2: new Float32Array(labels.buffer, labels.byteOffset, labels.byteLength / 4),
        rowByCell: new Int32Array(offsets.buffer, offsets.byteOffset, offsets.byteLength / 4),
        rowById: new Map(chipIds.map((chipId, row) => [chipId, row])),
    }
}

function normalizeLng(lng) {
    return ((lng + 180) % 360 + 360) % 360 - 180
}

function cellAt(lng, lat) {
    if (lat <= -70 || lat > 70) return -1
    const longitude = normalizeLng(lng)
    return Math.floor((70 - lat) * 2) * WIDTH + Math.floor((longitude + 180) * 2)
}

function feature(index, row, rank, similarity) {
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
            ...similarity,
            role: rank === 0 ? 'source' : 'match',
            color: rank === 0 ? '#ffce55' : '#51e5ff',
        },
    }
}

function chipRow(index, { chipId, lng, lat }) {
    return chipId ? index.rowById.get(chipId.toLowerCase()) : index.rowByCell[cellAt(lng, lat)]
}

function lookup(index, coordinates) {
    const row = chipRow(index, coordinates)
    if (row == null || row < 0 || !Number.isFinite(index.tio2[row])) return {}
    return { chip: feature(index, row, 0, {}), tio2: index.tio2[row] }
}

function regionQuery(index, { west, south, span, north }) {
    const covered = new Uint8Array(index.chipIds.length)
    const vector = new Float64Array(DIMENSIONS)
    let count = 0
    for (let row = 0; row < covered.length; row++) {
        const cell = index.cells[row]
        const lat = 69.75 - Math.floor(cell / WIDTH) / 2
        const lng = -179.75 + (cell % WIDTH) / 2
        const eastward = ((lng - west) % 360 + 360) % 360
        if (lat < south || lat > north || eastward > span) continue
        covered[row] = 1
        count++
        const offset = row * DIMENSIONS
        for (let i = 0; i < DIMENSIONS; i++) vector[i] += index.matrix[offset + i]
    }
    if (count) for (let i = 0; i < DIMENSIONS; i++) vector[i] /= count
    return { covered, count, vector }
}

function search(index, { chipId, lng, lat, limit, metric = 'cosine', roi }) {
    const start = performance.now()
    const { matrix, norms } = index
    const row = roi ? null : chipRow(index, { chipId, lng, lat })
    if (!roi && (row == null || row < 0)) return {}
    const region = roi ? regionQuery(index, roi) : null
    if (region && !region.count) return {}
    const vector = region ? region.vector : matrix.subarray(row * DIMENSIONS, (row + 1) * DIMENSIONS)
    const l2 = metric === 'l2'
    const queryNorm = region ? Math.hypot(...vector) : norms[row]
    if (!l2 && !queryNorm) return {}
    const best = []
    for (let candidate = 0; candidate < index.chipIds.length; candidate++) {
        if (candidate === row || region?.covered[candidate]) continue
        const offset = candidate * DIMENSIONS
        let score = 0
        if (l2) {
            let squared = 0
            for (let i = 0; i < DIMENSIONS; i++) squared += (matrix[offset + i] - vector[i]) ** 2
            score = -squared
        } else {
            for (let i = 0; i < DIMENSIONS; i++) score += matrix[offset + i] * vector[i]
            score /= norms[candidate] * queryNorm
        }
        if (best.length >= limit && score <= best.at(-1).score) continue
        let position = best.length
        while (position > 0 && score > best[position - 1].score) position--
        best.splice(position, 0, { candidate, score })
        if (best.length > limit) best.pop()
    }
    return {
        type: 'FeatureCollection',
        metric,
        region_size: region?.count,
        features: [
            ...(region ? [] : [feature(index, row, 0, l2 ? { distance: 0 } : { score: 1 })]),
            ...best.map(({ candidate, score }, position) =>
                feature(index, candidate, position + 1, l2
                    ? { distance: Math.sqrt(-score) }
                    : { score: Math.max(-1, Math.min(1, score)) })
            ),
        ],
        search_ms: Math.round(performance.now() - start),
    }
}

if (parentPort) {
    const index = loadIndex(workerData.indexPath)
    parentPort.on('message', (query) =>
        parentPort.postMessage(query.lookup ? lookup(index, query) : search(index, query))
    )
    parentPort.postMessage({ ready: true })
}

module.exports = { cellAt, search }
