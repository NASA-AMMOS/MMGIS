const express = require('express')
const { execFile } = require('node:child_process')
const path = require('node:path')
const { promisify } = require('node:util')
const { Worker } = require('node:worker_threads')
const { rateLimit } = require('express-rate-limit')
const { describePythonFailure, stderrTail } = require('../pythonFailure')

const MISSION = 'Reference-Mission-LunarFM'
const indexErrors = {
    unconfigured: 'LunarFM search is not configured. Set LUNARFM_SEARCH_DIR to the private index directory and restart MMGIS.',
    loading: 'LunarFM search index is still loading. Try again shortly.',
    failed: 'LunarFM search index failed to load. Check the server log, rerun scripts/lunarfm/prepare.py to rebuild the private index, and restart MMGIS.',
}
const finite = (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
const validChipId = (id) => typeof id === 'string' && /^[a-f0-9]{13}$/i.test(id)
const validCoordinates = (lng, lat) => finite(lng) && finite(lat) && Math.abs(Number(lat)) <= 90
const runPython = promisify(execFile)
const trainingLimiter = rateLimit({
    windowMs: 60_000,
    max: 10,
    message: { error: 'Too many training requests. Try again in a minute.' },
})

module.exports = function makeRouter(s) {
    const router = express.Router()
    let pending
    let training = false
    let worker
    const indexPath = process.env.LUNARFM_SEARCH_DIR?.trim()
    const python = process.env.LUNARFM_PYTHON?.trim() || 'python'
    let indexState = indexPath ? 'loading' : 'unconfigured'
    if (indexPath) {
        worker = new Worker(path.join(__dirname, '../searchWorker.js'), {
            workerData: { indexPath },
        })
        worker.on('message', (message) => {
            if (message.ready) indexState = 'ready'
            else if (pending) {
                pending(message)
                pending = null
            }
        })
        const unavailable = () => {
            indexState = 'failed'
            if (pending) pending(null)
            pending = null
        }
        worker.on('error', (error) => {
            unavailable()
            console.error('LunarFM index failed to load:', error.message)
        })
        worker.on('exit', (code) => {
            if (indexState !== 'failed') console.error('LunarFM search worker exited:', code)
            unavailable()
        })
        worker.unref()
    }

    const missionView = s.authorize('mission.view', s.resolvers.mission(() => MISSION))
    const indexUnavailable = (res) => res.status(503).json({ error: indexErrors[indexState] })
    async function runSearch(res, query, resultKey, missing) {
        res.set('Cache-Control', 'no-store')
        if (indexState !== 'ready') return indexUnavailable(res)
        if (pending) return res.status(429).json({ error: 'Another search is running. Try again.' })

        const result = await new Promise((resolve) => {
            pending = resolve
            worker.postMessage(query)
        })
        if (!result) return indexUnavailable(res)
        if (!result[resultKey]) return res.status(404).json({ error: missing })
        return res.json(result)
    }

    router.get('/similar', missionView, async (req, res) => {
        const { chip_id: chipId, lng, lat, k = '10', metric = 'cosine', west, south, span, north } = req.query
        const bounds = [west, south, span, north]
        const hasBounds = bounds.some((value) => value !== undefined)
        const hasPoint = [chipId, lng, lat].some((value) => value !== undefined)
        const limit = Number(k)
        let roi
        if (hasBounds) {
            if (hasPoint || !bounds.every(finite) || Math.abs(Number(west)) > 180 ||
                Number(span) <= 0 || Number(span) > 360 || Number(south) < -90 ||
                Number(north) > 90 || Number(south) >= Number(north)) {
                return res.status(400).json({ error: 'Provide a valid lunar region with west, south, eastward span, and north.' })
            }
            roi = { west: Number(west), south: Number(south), span: Number(span), north: Number(north) }
        } else if (!(chipId === undefined ? validCoordinates(lng, lat)
            : validChipId(chipId) && lng === undefined && lat === undefined)) {
            return res.status(400).json({ error: 'Provide a chip ID or lunar longitude and latitude.' })
        }
        if (!['cosine', 'l2'].includes(metric) || typeof k !== 'string' ||
            !Number.isInteger(limit) || limit < 1 || limit > 50) {
            return res.status(400).json({ error: 'Choose cosine or L2 and K from 1 to 50.' })
        }
        return runSearch(res, { chipId, lng: Number(lng), lat: Number(lat), limit, metric, roi }, 'features',
            roi ? 'No usable LunarFM embeddings in this region.' : 'No LunarFM embedding for this chip.')
    })

    router.get('/chip', missionView, async (req, res) => {
        const { lng, lat } = req.query
        if (!validCoordinates(lng, lat)) return res.status(400).json({ error: 'Provide lunar longitude and latitude.' })
        return runSearch(res, { lng: Number(lng), lat: Number(lat), lookup: true }, 'chip',
            'No LunarFM embedding with a WAC TiO₂ reference at this chip.')
    })

    router.post('/few-shot', missionView, trainingLimiter, async (req, res) => {
        res.set('Cache-Control', 'no-store')
        const { high, low } = req.body || {}
        if (![high, low].every((group) =>
            Array.isArray(group) && group.length === 5 && group.every(validChipId)
        )) {
            return res.status(400).json({ error: 'Select five high and five low TiO₂ chips.' })
        }
        const ids = [...high, ...low].map((id) => id.toLowerCase())
        if (new Set(ids).size !== 10) return res.status(400).json({ error: 'Training chips must be distinct.' })
        if (indexState !== 'ready') return indexUnavailable(res)
        if (training) return res.status(429).json({ error: 'Another model is training. Try again.' })

        training = true
        try {
            const { stdout } = await runPython(python, [
                path.join(__dirname, '../fewShot.py'), indexPath, JSON.stringify(ids),
            ], { timeout: 30000, maxBuffer: 2 * 1024 * 1024 })
            const result = JSON.parse(stdout)
            return result.error ? res.status(400).json(result) : res.json(result)
        } catch (error) {
            console.error('LunarFM few-shot training failed:', error.code ?? error.name, stderrTail(error.stderr))
            return res.status(503).json({ error: describePythonFailure(error) })
        } finally {
            training = false
        }
    })

    return router
}
