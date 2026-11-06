import $ from 'jquery'
import { addScene } from '../../layertypes/Stac/sceneTiles'
import { opensScene, sceneFromFeature } from './logic'

const StacAddScene = {
    // Clicking a scene polygon opens that scene's tiles (stacking on any
    // already open); it is the stac layer type's default click action. With the
    // Spectral tool open the click only reads spectra, from the scenes already
    // open, so it does not open one (the same check the map listeners use).
    use(ctx) {
        const properties = sceneFromFeature(ctx.feature)
        if (properties == null || ctx.layerData == null) return
        if (!opensScene($('#toolButtonSpectral').hasClass('toolButtonActive'))) return
        addScene(ctx.Map_, ctx.layerData, properties, ctx.feature.geometry)
    },
}

export default StacAddScene
