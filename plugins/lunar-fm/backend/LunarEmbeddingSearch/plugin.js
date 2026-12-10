const makeRouter = require('./routes/lunarEmbeddingSearch')

module.exports = {
    onceInit: (s) => {
        s.app.use(s.ROOT_PATH + '/api/lunarfm', s.registerRouter('/api/lunarfm', makeRouter(s)))
    },
}
