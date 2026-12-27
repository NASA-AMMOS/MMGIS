import React, { useState } from 'react'
import {
    Button,
    IconButton,
    Toggle,
    Menu,
    Tooltip,
} from '../../../../design-system/components'

export function GraphActionBar({
    currentScope,
    hasFeature,
    onChangeScope,
    canEdit,
    isEditorOpen = false,
    isModified = false,
    onOpenEdit,
    canExportCsv,
    onExportCsv,
    canExportPng,
    onExportPng,
}) {
    const [exportSaved, setExportSaved] = useState(null)
    const canExportAny = Boolean(canExportCsv || canExportPng)

    return (
        <div className="viewerGraphActionBar">
            <div className="viewerGraphSourceGroup">
                <span className="viewerGraphSourceLabel">Data Source:</span>
                <Toggle.Group
                    className="viewerGraphViewPill"
                    aria-label="Data Source"
                >
                    <Tooltip
                        content="Plot all features in this layer"
                        placement="bottom"
                    >
                        <Toggle
                            pressed={currentScope === 'layer'}
                            onPressedChange={() => onChangeScope('layer')}
                        >
                            <span className="viewerScopeFull">Entire layer</span>
                            <span className="viewerScopeShort">Layer</span>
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
                            <span className="viewerScopeFull">Map Viewport</span>
                            <span className="viewerScopeShort">Viewport</span>
                        </Toggle>
                    </Tooltip>
                    <Tooltip
                        content={
                            hasFeature
                                ? 'Plot only the currently selected feature'
                                : 'Click a feature on the map to enable Selected Feature scope'
                        }
                        placement="bottom"
                    >
                        <span className="viewerToggleTipWrap">
                            <Toggle
                                pressed={
                                    hasFeature && currentScope === 'feature'
                                }
                                disabled={!hasFeature}
                                onPressedChange={() => {
                                    if (hasFeature) onChangeScope('feature')
                                }}
                            >
                                <span className="viewerScopeFull">
                                    Selected Feature
                                </span>
                                <span className="viewerScopeShort">
                                    Feature
                                </span>
                            </Toggle>
                        </span>
                    </Tooltip>
                </Toggle.Group>
            </div>

            <div className="viewerGraphActionsRight">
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
                                    className="viewerGraphExportBtn"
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
                            className={`viewerGraphEditBtn${
                                isEditorOpen ? ' active' : ''
                            }`}
                            onClick={onOpenEdit}
                        >
                            <i className="mdi mdi-tune mdi-15px" />
                            <span>Edit</span>
                            {isModified && (
                                <span
                                    className="viewerGraphChangedDot"
                                    aria-hidden="true"
                                />
                            )}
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
