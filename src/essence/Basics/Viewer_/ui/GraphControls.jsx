import React, { useState } from 'react'
import {
    Button,
    IconButton,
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
    const [exportSaved, setExportSaved] = useState(null)

    const totalComparisons = overlayChips.length + pinChips.length
    const canExportAny = Boolean(canExportCsv || canExportPng)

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
                        <span className="viewerToggleTipWrap">
                            <Toggle
                                pressed={hasFeature && currentScope === 'feature'}
                                disabled={!hasFeature}
                                onPressedChange={() => {
                                    if (hasFeature) onChangeScope('feature')
                                }}
                            >
                                Feature
                            </Toggle>
                        </span>
                    </Tooltip>
                </Toggle.Group>

                {canCompare && (
                    <Menu
                        align="start"
                        trigger={
                            <Button
                                variant="ghost"
                                size="sm"
                                className={`viewerActionPillBtn${
                                    totalComparisons > 0 ? ' active' : ''
                                }`}
                            >
                                <i className="mdi mdi-compare mdi-14px" />
                                <span>
                                    {totalComparisons > 0
                                        ? `Compare (${totalComparisons})`
                                        : 'Compare'}
                                </span>
                            </Button>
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
                                ? 'Disable drag-to-select brushing'
                                : 'Drag on chart to select points & highlight on map'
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
                                ? 'Close graph editor'
                                : 'Edit chart type and fields live'
                        }
                        placement="bottom"
                    >
                        <Button
                            variant="ghost"
                            size="sm"
                            className={`viewerActionPillBtn${
                                isEditorOpen ? ' active' : ''
                            }`}
                            onClick={onOpenEdit}
                        >
                            <i className="mdi mdi-tune mdi-14px" />
                            <span>Edit</span>
                        </Button>
                    </Tooltip>
                )}
                {canExportAny && (
                    <Menu
                        align="end"
                        trigger={
                            <Tooltip
                                content={
                                    exportSaved
                                        ? `${exportSaved} downloaded`
                                        : 'Export chart or data'
                                }
                                placement="bottom"
                            >
                                <IconButton
                                    size="sm"
                                    aria-label="Export graph"
                                    className="viewerActionIconBtn"
                                >
                                    <i
                                        className={`mdi ${
                                            exportSaved
                                                ? 'mdi-check'
                                                : 'mdi-download-outline'
                                        } mdi-16px`}
                                    />
                                </IconButton>
                            </Tooltip>
                        }
                    >
                        {canExportCsv && (
                            <Menu.Item
                                onClick={() => {
                                    onExportCsv()
                                    setExportSaved('CSV')
                                    setTimeout(() => setExportSaved(null), 1200)
                                }}
                            >
                                <i className="mdi mdi-file-delimited-outline mdi-14px" />
                                <span>Export Data (CSV)</span>
                            </Menu.Item>
                        )}
                        {canExportPng && (
                            <Menu.Item
                                onClick={() => {
                                    onExportPng()
                                    setExportSaved('PNG')
                                    setTimeout(() => setExportSaved(null), 1200)
                                }}
                            >
                                <i className="mdi mdi-image-outline mdi-14px" />
                                <span>Export Image (PNG)</span>
                            </Menu.Item>
                        )}
                    </Menu>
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
    const isViewportPrimary = Boolean(canZoomToLayer && !canSwitchToLayer)
    return (
        <div className="viewerGraphEmptyState">
            <i className="mdi mdi-chart-scatter-plot mdi-24px viewerGraphEmptyIcon" />
            <div className="viewerGraphEmptyMsg">{message}</div>
            <div className="viewerGraphEmptyActions">
                {canSwitchToLayer && (
                    <Button
                        size="sm"
                        variant="primary"
                        onClick={onSwitchToLayer}
                    >
                        Plot All Features
                    </Button>
                )}
                {canZoomToLayer && (
                    <Button
                        size="sm"
                        variant={isViewportPrimary ? 'primary' : 'secondary'}
                        onClick={onZoomToLayer}
                    >
                        Zoom to Layer
                    </Button>
                )}
                {canEdit && (
                    <Button
                        size="sm"
                        variant={
                            !canSwitchToLayer && !canZoomToLayer
                                ? 'primary'
                                : 'secondary'
                        }
                        onClick={onEdit}
                    >
                        Edit Graph
                    </Button>
                )}
            </div>
        </div>
    )
}
