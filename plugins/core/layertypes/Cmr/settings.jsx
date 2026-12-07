import React, { useState } from 'react'
import { Button, Checkbox } from '@design/components'
import L_ from '@basics/Layers_/Layers_'
import Map_ from '@basics/Map_/Map_'

function readSettings(layer) {
    const variables = layer.variables || {}
    return {
        panning:
            layer._cmrPanSearch != null
                ? layer._cmrPanSearch !== false
                : variables.cmrSearchOnPan !== false,
        clicking:
            (layer._cmrSearchMode ?? variables.cmrSearchMode) === 'click',
        keeping:
            layer._cmrKeepFootprints != null
                ? layer._cmrKeepFootprints === true
                : variables.cmrKeepFootprints === true,
        hidden:
            layer._cmrHideFootprints != null
                ? layer._cmrHideFootprints === true
                : variables.cmrHideFootprints === true,
    }
}

function Row({ label, title, children }) {
    return (
        <div className="lt-typeSettingsCompositeLine" title={title}>
            <span>{label}</span>
            {children}
        </div>
    )
}

function CmrSearchSettings({ layer }) {
    const [settings, setSettings] = useState(() => readSettings(layer))
    const update = (patch) => setSettings((current) => ({ ...current, ...patch }))

    return (
        <div className="lt-typeSettingsList">
            <Row
                label="Search by click"
                title="When on, a click on the map searches the point you clicked and moving the map does not search. A click on a footprint opens that scene instead."
            >
                <Checkbox
                    checked={settings.clicking}
                    aria-label="Search by click"
                    showCheck
                    onCheckedChange={(on) => {
                        layer._cmrSearchMode = on ? 'click' : 'pan'
                        update({ clicking: on })
                        // Back to panning: search the centre of the map now, so it is not left stale.
                        if (!on) {
                            layer._cmrSearchOnce = true
                            Map_.refreshLayer(layer)
                        }
                    }}
                />
            </Row>
            {!settings.clicking && (
                <Row
                    label="Search while panning"
                    title="When off, the footprints on the map stay put as you pan. Use Search here to search the centre of the map."
                >
                    <Checkbox
                        checked={settings.panning}
                        aria-label="Search while panning"
                        showCheck
                        onCheckedChange={(on) => {
                            layer._cmrPanSearch = on
                            update({ panning: on })
                            // Catch up: the map may have moved while it was paused.
                            if (on) Map_.refreshLayer(layer)
                        }}
                    />
                </Row>
            )}
            <Row
                label="Keep footprints"
                title="When on, each search adds its scenes to the footprints already on the map instead of replacing them (up to 500)."
            >
                <Checkbox
                    checked={settings.keeping}
                    aria-label="Keep footprints"
                    showCheck
                    onCheckedChange={(on) => {
                        layer._cmrKeepFootprints = on
                        update({ keeping: on })
                        // Turning it off drops what was kept right away, rather than at the next pan.
                        if (!on) {
                            layer._cmrSearchOnce = true
                            Map_.refreshLayer(layer)
                        }
                    }}
                />
            </Row>
            <Row
                label="Show footprints"
                title="Draw the scene footprints. Hidden footprints cannot be hovered or clicked."
            >
                <Checkbox
                    checked={!settings.hidden}
                    aria-label="Show footprints"
                    showCheck
                    onCheckedChange={(show) => {
                        layer._cmrHideFootprints = !show
                        update({ hidden: !show })
                        // The cmr layer type restyles its footprints whenever opacity is applied.
                        L_.setLayerOpacity(layer.name, L_.layers.opacity[layer.name])
                    }}
                />
            </Row>
            <Row
                label="Clear footprints"
                title="Remove all the footprints from the map. The next search fills it again."
            >
                <Button
                    className="lt-iconTextButton lt-secondaryButton"
                    size="sm"
                    variant="secondary"
                    aria-label="Clear footprints"
                    onClick={() => {
                        // Empty the map and forget what was kept. Nothing is searched here:
                        // the next pan (or, in click mode, the next click) fills it again.
                        layer._cmrClearKept = true
                        layer._cmrSearchOnce = false
                        layer._cmrClickPoint = null
                        L_.clearVectorLayer(layer.name)
                    }}
                >
                    <i className="mdi mdi-eraser mdi-18px" />
                </Button>
            </Row>
            {!settings.clicking && (
                <Row
                    label="Search here"
                    title="Search for the scenes under the centre of the map now"
                >
                    <Button
                        className="lt-iconTextButton lt-secondaryButton"
                        size="sm"
                        variant="secondary"
                        aria-label="Search here"
                        onClick={() => {
                            layer._cmrSearchOnce = true
                            Map_.refreshLayer(layer)
                        }}
                    >
                        <i className="mdi mdi-magnify mdi-18px" />
                    </Button>
                </Row>
            )}
        </div>
    )
}

export default {
    sections(layer, ctx, inherited) {
        return [
            ...(inherited?.() || []),
            {
                id: 'cmr-search',
                label: 'Scene search',
                icon: 'travel-explore',
                order: 5,
                resettable: false,
                Component: CmrSearchSettings,
            },
        ]
    },
}
