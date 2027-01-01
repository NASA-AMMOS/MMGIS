import { featureLabelKey } from '@basics/Layers_/inspect/featureLabel'
import L_ from '@basics/Layers_/Layers_'
import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'

const CursorShow = {
    use(ctx) {
        const properties = ctx.feature?.properties
        const key = featureLabelKey(properties, ctx.layerVar?.useKeyAsDisplay)
        const pv = key
            ? { [key]: properties[key] }
            : L_.getLayersChosenNamePropVal(ctx.feature, ctx.layer)
        CursorInfo.update(pv, null, false)
    },
}

export default CursorShow
