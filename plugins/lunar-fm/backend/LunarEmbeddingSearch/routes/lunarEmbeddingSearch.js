const express = require('express')
const path = require('node:path')
const { Worker } = require('node:worker_threads')

const MISSION = 'Reference-Mission-LunarFM'

module.exports = function makeRouter(s) {
    const router = express.Router()
    let ready = false
    let pending
    let worker
    const indexPath = process.env.LUNARFM_SEARCH_DIR
    if (indexPath) {
        worker = new Worker(path.join(__dirname, '../searchWorker.js'), {
            workerData: { indexPath },
        })
        worker.on('message', (message) => {
            if (message.ready) ready = true
            else if (pending) {
                pending(message)
                pending = null
            }
        })
        const unavailable = () => {
            ready = false
            if (pending) pending(null)
            pending = null
        }
        worker.on('error', (error) => {
            unavailable()
            console.error('LunarFM index failed to load:', error.message)
        })
        worker.on('exit', unavailable)
        worker.unref()

    }

    router.get('/similar', s.authorize('mission.view', s.resolvers.mission(() => MISSION)), async (req, res) => {
        res.set('Cache-Control', 'no-store')
        const { chip_id: chipId, lng, lat, k = '10' } = req.query
        const finite = (value) => typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))
        const coordinates = finite(lng) && finite(lat) && Math.abs(Number(lat)) <= 90
        const byId = typeof chipId === 'string' && /^[a-f0-9]{13}$/i.test(chipId)
        const limit = Number(k)
        if (!(chipId === undefined ? coordinates : byId && lng === undefined && lat === undefined) ||
            typeof k !== 'string' || !Number.isInteger(limit) || limit < 1 || limit > 50) {
            return res.status(400).json({ error: 'Provide a chip ID or lunar longitude and latitude, and K from 1 to 50.' })
        }
        if (!ready) return res.status(503).json({ error: 'LunarFM search index is not ready.' })
        if (pending) return res.status(429).json({ error: 'Another search is running. Try again.' })

        const result = await new Promise((resolve) => {
            pending = resolve
            worker.postMessage({ chipId, lng: Number(lng), lat: Number(lat), limit })
        })
        if (!result) return res.status(503).json({ error: 'LunarFM search index is not ready.' })
        if (!result.features) return res.status(404).json({ error: 'No LunarFM embedding for this chip.' })
        return res.json(result)
    })

    return router
}
