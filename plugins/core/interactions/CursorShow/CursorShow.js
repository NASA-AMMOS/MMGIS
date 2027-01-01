import { featureLabelValue } from '@basics/Layers_/inspect/featureLabel'
import L_ from '@basics/Layers_/Layers_'
import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'

const CursorShow = {
    use(ctx) {
        const properties = ctx.feature?.properties
        const key = ctx.layerVar?.useKeyAsDisplay
        const value = featureLabelValue(properties, key)
        const pv = value != null
            ? { [key]: value }
            : L_.getLayersChosenNamePropVal(ctx.feature, ctx.layer)
        CursorInfo.update(pv, null, false)
    },
}

export default CursorShow
