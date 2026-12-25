import React, { useState } from 'react'
import {
    Button,
    IconTextButton,
    Toggle,
    Menu,
    Tooltip,
    Chip,
} from '../../../../design-system/components'

export function GraphActionBar({
    currentScope,
    hasFeature,
    onChangeScope,
    canCompare,
    overlayChips = [],
    pinChips = [],
    availableOverlayLayers = [],
    onPinSnapshot,
    onAddOverlay,
    onRemoveOverlay,
    onRemovePin,
    onClearAllComparisons,
    canEdit,
    onOpenEdit,
    canExportCsv,
    onExportCsv,
    canExportPng,
    onExportPng,
}) {
    const [csvSaved, setCsvSaved] = useState(false)
    const [pngSaved, setPngSaved] = useState(false)

    const totalComparisons = overlayChips.length + pinChips.length

    return (
        <div className="viewerGraphActionBar">
            <div className="viewerGraphActionGroup">
                <Toggle.Group>
                    <Tooltip
                        content="Plot all features in this layer"
                        placement="bottom"
                    >
                        <Toggle
                            pressed={currentScope === 'layer'}
                            onPressedChange={() => onChangeScope('layer')}
                        >
                            Layer
                        </Toggle>
                    </Tooltip>
                    <Tooltip
                        content="Plot only features inside the current map view"
                        placement="bottom"
                    >
                        <Toggle
                            pressed={currentScope === 'viewport'}
                            onPressedChange={() => onChangeScope('viewport')}
                        >
                            Viewport
                        </Toggle>
                    </Tooltip>
                    <Tooltip
                        content={
                            hasFeature
                                ? 'Plot only the currently selected feature'
                                : 'Click a feature on the map to enable Feature scope'
                        }
                        placement="bottom"
                    >
                        <Toggle
                            pressed={currentScope === 'feature'}
                            disabled={!hasFeature}
                            onPressedChange={() => {
                                if (hasFeature) onChangeScope('feature')
                            }}
                        >
                            Feature
                        </Toggle>
                    </Tooltip>
                </Toggle.Group>

                {canCompare && (
                    <Menu
                        align="start"
                        trigger={
                            <IconTextButton
                                size="sm"
                                active={totalComparisons > 0}
                                icon={
                                    <i className="mdi mdi-compare mdi-14px" />
                                }
                            >
                                {totalComparisons > 0
                                    ? `Compare (${totalComparisons})`
                                    : 'Compare'}
                            </IconTextButton>
                        }
                    >
                        <Menu.Item onClick={onPinSnapshot}>
                            <i className="mdi mdi-pin-outline mdi-14px" />
                            <span>Pin Snapshot of Current View</span>
                        </Menu.Item>
                        {availableOverlayLayers.map((ov) => (
                            <Menu.Item
                                key={ov.name}
                                onClick={() => onAddOverlay(ov.name)}
                            >
                                <i className="mdi mdi-layers-plus mdi-14px" />
                                <span>Overlay: {ov.displayName}</span>
                            </Menu.Item>
                        ))}
                        {totalComparisons > 0 && (
                            <Menu.Item danger onClick={onClearAllComparisons}>
                                <i className="mdi mdi-close-circle-outline mdi-14px" />
                                <span>Clear All Comparisons</span>
                            </Menu.Item>
                        )}
                    </Menu>
                )}

                {overlayChips.map((ov) => (
                    <Chip
                        key={ov.name}
                        size="sm"
                        color={ov.color}
                        onRemove={() => onRemoveOverlay(ov.name)}
                        removeLabel={`Remove ${ov.label} overlay`}
                    >
                        {ov.label}
                        {ov.inViewCount === 0 ? ' (0 in view)' : ` (${ov.inViewCount})`}
                    </Chip>
                ))}

                {pinChips.map((pin) => (
                    <Chip
                        key={pin.id}
                        size="sm"
                        color={pin.color}
                        onRemove={() => onRemovePin(pin.id)}
                        removeLabel={`Remove ${pin.label}`}
                    >
                        {pin.label}
                    </Chip>
                ))}
            </div>

            <div className="viewerGraphActionGroup">
                {canEdit && (
                    <Tooltip
                        content="Edit chart type, scope, or X/Y fields live"
                        placement="bottom"
                    >
                        <IconTextButton
                            size="sm"
                            icon={<i className="mdi mdi-tune mdi-14px" />}
                            onClick={onOpenEdit}
                        >
                            Edit
                        </IconTextButton>
                    </Tooltip>
                )}
                {canExportCsv && (
                    <Tooltip
                        content="Download plotted data as a CSV file"
                        placement="bottom"
                    >
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                onExportCsv()
                                setCsvSaved(true)
                                setTimeout(() => setCsvSaved(false), 1200)
                            }}
                        >
                            {csvSaved ? '✓ CSV' : '↓ CSV'}
                        </Button>
                    </Tooltip>
                )}
                {canExportPng && (
                    <Tooltip
                        content="Download chart as a PNG image"
                        placement="bottom"
                    >
                        <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                                onExportPng()
                                setPngSaved(true)
                                setTimeout(() => setPngSaved(false), 1200)
                            }}
                        >
                            {pngSaved ? '✓ PNG' : '↓ PNG'}
                        </Button>
                    </Tooltip>
                )}
            </div>
        </div>
    )
}

export function GraphStatusActions({ onZoom, onClear }) {
    return (
        <div className="viewerStatusActions">
            <Button size="sm" variant="primary" onClick={onZoom}>
                Zoom Map
            </Button>
            <Button size="sm" variant="secondary" onClick={onClear}>
                Clear
            </Button>
        </div>
    )
}

export function GraphEmptyState({ message, canEdit, onEdit }) {
    return (
        <div className="viewerGraphEmptyState">
            <div>{message}</div>
            {canEdit && (
                <Button size="sm" variant="primary" onClick={onEdit}>
                    Edit Graph
                </Button>
            )}
        </div>
    )
}
