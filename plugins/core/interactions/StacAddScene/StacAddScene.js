import { addScene } from '../../layertypes/Stac/sceneTiles'
import { sceneFromFeature } from './logic'

const StacAddScene = {
    // Clicking a scene polygon opens that scene's tiles (stacking on any
    // already open); it is the stac layer type's default click action.
    use(ctx) {
        const properties = sceneFromFeature(ctx.feature)
        if (properties == null || ctx.layerData == null) return
        addScene(ctx.Map_, ctx.layerData, properties, ctx.feature.geometry)
    },
}

export default StacAddScene
