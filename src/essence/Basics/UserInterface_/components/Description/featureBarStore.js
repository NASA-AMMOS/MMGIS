import { create } from 'zustand'

export const NAV_DEFAULT_FIELD = '(Default) Feature Order'

const useFeatureBarStore = create(() => ({
    // { activeLayer, layerName, layerLabel, color, geometryType, timeEnabled, key, name, links }
    feature: null,
    open: false,
    field: NAV_DEFAULT_FIELD,
    fieldLayerName: null,
    restrictToExtent: false,
    restrictToTime: false,
    restrictToGeometryType: false,
    panTo: false,
}))

export default useFeatureBarStore
