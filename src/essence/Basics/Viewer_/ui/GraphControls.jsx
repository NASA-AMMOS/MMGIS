import React, { useState } from 'react'
import {
    Button,
    IconButton,
    Toggle,
    Menu,
    Tooltip,
} from '../../../../design-system/components'

export function GraphHeroDownloadButton({
    canExportCsv,
    onExportCsv,
    canExportPng,
    onExportPng,
}) {
    const [exportSaved, setExportSaved] = useState(null)
    const canExportAny = Boolean(canExportCsv || canExportPng)
    if (!canExportAny) return null

    return (
        <Menu
            align="end"
            trigger={
                <IconButton
                    size="sm"
                    aria-label="Download graph"
                    title={
                        exportSaved
                            ? `${exportSaved} downloaded`
                            : 'Download chart or data'
                    }
                    className="viewerGraphExportBtn"
                >
                    <i
                        className={`mdi ${
                            exportSaved ? 'mdi-check' : 'mdi-download-outline'
                        } mdi-16px`}
                    />
                </IconButton>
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
    )
}

export function GraphHeroRefreshButton({ onRefresh }) {
    if (!onRefresh) return null
    return (
        <Tooltip content="Reset graph to default & reload" placement="bottom">
            <IconButton
                size="sm"
                aria-label="Reset graph to default"
                className="viewerGraphRefreshBtn"
                onClick={onRefresh}
            >
                <i className="mdi mdi-refresh mdi-16px" />
            </IconButton>
        </Tooltip>
    )
}

export function GraphHeroDataSourceSwitcher({
    currentScope,
    hasFeature,
    canUseFeatureScope = true,
    featureScopeDisabledReason = null,
    onChangeScope,
}) {
    const featureEnabled = Boolean(hasFeature && canUseFeatureScope)
    const featureTooltip = featureEnabled
        ? 'Selected Feature — plot only the currently selected feature'
        : featureScopeDisabledReason ||
          'Click a feature on the map to enable Selected Feature scope'
    return (
        <div className="viewerGraphScopeBar" role="group" aria-label="Data Source">
            <Toggle.Group
                className="viewerGraphScopeBarGroup"
                aria-label="Data Source"
            >
                <Tooltip
                    content="Entire layer — plot all features in this layer"
                    placement="bottom"
                >
                    <Toggle
                        pressed={currentScope === 'layer'}
                        aria-label="Entire layer"
                        onPressedChange={() => onChangeScope('layer')}
                    >
                        <i
                            className="mdi mdi-layers-outline mdi-16px"
                            aria-hidden="true"
                        />
                    </Toggle>
                </Tooltip>
                <Tooltip
                    content="Map Viewport — plot only features inside the current map view"
                    placement="bottom"
                >
                    <Toggle
                        pressed={currentScope === 'viewport'}
                        aria-label="Map Viewport"
                        onPressedChange={() => onChangeScope('viewport')}
                    >
                        <i
                            className="mdi mdi-crop-free mdi-16px"
                            aria-hidden="true"
                        />
                    </Toggle>
                </Tooltip>
                <Tooltip content={featureTooltip} placement="bottom">
                    <span className="viewerToggleTipWrap">
                        <Toggle
                            pressed={
                                featureEnabled && currentScope === 'feature'
                            }
                            disabled={!featureEnabled}
                            aria-label="Selected Feature"
                            onPressedChange={() => {
                                if (featureEnabled) onChangeScope('feature')
                            }}
                        >
                            <i
                                className="mdi mdi-map-marker-outline mdi-16px"
                                aria-hidden="true"
                            />
                        </Toggle>
                    </span>
                </Tooltip>
            </Toggle.Group>
        </div>
    )
}

export function GraphHeroEditButton({ isEditorOpen = false, onOpenEdit }) {
    return (
        <Tooltip
            content={
                isEditorOpen
                    ? 'Close graph editor'
                    : 'Edit chart type and fields'
            }
            placement="bottom"
        >
            <IconButton
                size="sm"
                aria-label={
                    isEditorOpen ? 'Close graph editor' : 'Edit graph'
                }
                aria-pressed={isEditorOpen}
                className={`viewerGraphTuneBtn${isEditorOpen ? ' active' : ''}`}
                onClick={onOpenEdit}
            >
                <i className="mdi mdi-tune mdi-16px" />
            </IconButton>
        </Tooltip>
    )
}

export function GraphStatusActions({
    selectedCount = 0,
    totalCount = 0,
    onZoom,
    onClear,
}) {
    const zoomLabel =
        selectedCount > 0
            ? `Zoom map to ${selectedCount}${totalCount > 0 ? ` / ${totalCount}` : ''} selected`
            : 'Zoom map to selection'
    return (
        <div
            className="viewerStatusActions viewerFloatingSelectionPill"
            role="toolbar"
            aria-label="Selection actions"
        >
            {selectedCount > 0 && (
                <span className="viewerFloatingSelectionCount">
                    {selectedCount}
                    {totalCount > 0 ? ` / ${totalCount}` : ''}
                </span>
            )}
            <Tooltip content={zoomLabel} placement="top">
                <IconButton
                    size="sm"
                    aria-label={zoomLabel}
                    className="viewerFloatingSelectionBtn viewerFloatingSelectionZoom"
                    onClick={onZoom}
                >
                    <i className="mdi mdi-magnify mdi-16px" />
                </IconButton>
            </Tooltip>
            <Tooltip content="Clear selection" placement="top">
                <IconButton
                    size="sm"
                    aria-label="Clear selection"
                    className="viewerFloatingSelectionBtn viewerFloatingSelectionClear"
                    onClick={onClear}
                >
                    <i className="mdi mdi-close mdi-16px" />
                </IconButton>
            </Tooltip>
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
