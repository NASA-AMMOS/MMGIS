import React, { useState } from 'react'
import {
    Button,
    IconButton,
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
    canPin = true,
    canBrush = false,
    brushActive = false,
    onToggleBrush,
    overlayChips = [],
    pinChips = [],
    availableOverlayLayers = [],
    onPinSnapshot,
    onAddOverlay,
    onRemoveOverlay,
    onRemovePin,
    onClearAllComparisons,
    canEdit,
    isEditorOpen = false,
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
                            pressed={hasFeature && currentScope === 'feature'}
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
                                    ? `${totalComparisons}`
                                    : 'Compare'}
                            </IconTextButton>
                        }
                    >
                        {canPin && (
                            <Menu.Item onClick={onPinSnapshot}>
                                <i className="mdi mdi-pin-outline mdi-14px" />
                                <span>Pin Snapshot of Current View</span>
                            </Menu.Item>
                        )}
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
                        {ov.inViewCount === 0
                            ? ' (0 in view)'
                            : ` (${ov.inViewCount})`}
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
                {canBrush && (
                    <Tooltip
                        content={
                            brushActive
                                ? 'Disable box-select brushing'
                                : 'Enable box-select brushing to highlight features on map'
                        }
                        placement="bottom"
                    >
                        <IconButton
                            size="sm"
                            aria-label="Toggle scatter brushing"
                            className={`viewerActionIconBtn${
                                brushActive ? ' active' : ''
                            }`}
                            onClick={onToggleBrush}
                        >
                            <i className="mdi mdi-select-drag mdi-16px" />
                        </IconButton>
                    </Tooltip>
                )}
                {canEdit && (
                    <Tooltip
                        content={
                            isEditorOpen
                                ? 'Collapse graph editor'
                                : 'Edit chart type and fields live'
                        }
                        placement="bottom"
                    >
                        <IconTextButton
                            size="sm"
                            active={isEditorOpen}
                            icon={<i className="mdi mdi-tune mdi-14px" />}
                            onClick={onOpenEdit}
                        >
                            Edit
                        </IconTextButton>
                    </Tooltip>
                )}
                {canExportCsv && (
                    <Tooltip
                        content={
                            csvSaved
                                ? 'CSV downloaded'
                                : 'Export plotted data as CSV'
                        }
                        placement="bottom"
                    >
                        <IconButton
                            size="sm"
                            aria-label="Export CSV"
                            className="viewerActionIconBtn"
                            onClick={() => {
                                onExportCsv()
                                setCsvSaved(true)
                                setTimeout(() => setCsvSaved(false), 1200)
                            }}
                        >
                            <i
                                className={`mdi ${
                                    csvSaved
                                        ? 'mdi-check'
                                        : 'mdi-file-delimited-outline'
                                } mdi-16px`}
                            />
                        </IconButton>
                    </Tooltip>
                )}
                {canExportPng && (
                    <Tooltip
                        content={
                            pngSaved
                                ? 'PNG downloaded'
                                : 'Export chart as PNG image'
                        }
                        placement="bottom"
                    >
                        <IconButton
                            size="sm"
                            aria-label="Export PNG"
                            className="viewerActionIconBtn"
                            onClick={() => {
                                onExportPng()
                                setPngSaved(true)
                                setTimeout(() => setPngSaved(false), 1200)
                            }}
                        >
                            <i
                                className={`mdi ${
                                    pngSaved
                                        ? 'mdi-check'
                                        : 'mdi-image-outline'
                                } mdi-16px`}
                            />
                        </IconButton>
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

export function GraphEmptyState({
    message,
    canEdit,
    onEdit,
    canZoomToLayer,
    onZoomToLayer,
    canSwitchToLayer,
    onSwitchToLayer,
}) {
    return (
        <div className="viewerGraphEmptyState">
            <i className="mdi mdi-chart-line-variant mdi-24px viewerGraphEmptyIcon" />
            <div className="viewerGraphEmptyMsg">{message}</div>
            <div className="viewerGraphEmptyActions">
                {canZoomToLayer && (
                    <Button size="sm" variant="secondary" onClick={onZoomToLayer}>
                        Zoom to Layer
                    </Button>
                )}
                {canSwitchToLayer && (
                    <Button
                        size="sm"
                        variant="secondary"
                        onClick={onSwitchToLayer}
                    >
                        Show Layer
                    </Button>
                )}
                {canEdit && (
                    <Button size="sm" variant="primary" onClick={onEdit}>
                        Edit Graph
                    </Button>
                )}
            </div>
        </div>
    )
}
