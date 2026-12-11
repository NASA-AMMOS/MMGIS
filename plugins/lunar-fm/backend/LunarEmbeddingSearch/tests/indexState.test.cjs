const assert = require('node:assert/strict')
const { once } = require('node:events')
const test = require('node:test')
const express = require('express')
const makeRouter = require('../routes/lunarEmbeddingSearch')

test('LunarFM search explains how to configure a missing index', async (t) => {
    const original = process.env.LUNARFM_SEARCH_DIR
    delete process.env.LUNARFM_SEARCH_DIR
    t.after(() => {
        if (original === undefined) delete process.env.LUNARFM_SEARCH_DIR
        else process.env.LUNARFM_SEARCH_DIR = original
    })
    const app = express()
    app.use(makeRouter({
        authorize: () => (_req, _res, next) => next(),
        resolvers: { mission: () => null },
    }))
    const server = app.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const response = await fetch(`http://127.0.0.1:${server.address().port}/similar?lng=0&lat=0`)
    assert.equal(response.status, 503)
    assert.match((await response.json()).error, /not configured.*LUNARFM_SEARCH_DIR/)
})
