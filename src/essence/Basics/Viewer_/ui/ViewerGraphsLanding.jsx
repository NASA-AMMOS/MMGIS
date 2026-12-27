import React, { useMemo, useState } from 'react'
import {
    Button,
    IconButton,
    Toggle,
    Tooltip,
} from '../../../../design-system/components'
import { CHART_ICONS } from '../graph/GraphBuilder'

function SoloLayerButton({ onClick, label }) {
    if (!onClick) return null
    return (
        <Tooltip
            content={
                label ||
                'Open graph & solo layer (turn off all other vector layers)'
            }
            placement="left"
        >
            <IconButton
                size="sm"
                aria-label={
                    label ||
                    'Open graph and turn off all other vector layers'
                }
                className="viewerLandingSoloBtn"
                onClick={(e) => {
                    e.stopPropagation()
                    onClick()
                }}
            >
                <i className="mdi mdi-target mdi-14px" />
            </IconButton>
        </Tooltip>
    )
}

function MultiLayerGraphRow({ entry, onClick, onSoloClick }) {
    const chartType =
        entry.graph?.config?.chartType || entry.graph?.config?.type || 'scatter'
    const iconSvg = CHART_ICONS[chartType] || CHART_ICONS.scatter
    const layerNames = (entry.layerDisplayNames || []).join(' + ')

    return (
        <div className="viewerLtCardRowWrap">
            <Button
                variant="ghost"
                size="md"
                className="viewerLandingRowBtn viewerLtCardRow"
                onClick={() => onClick(entry)}
            >
                <span className="viewerLtCardRowLeft">
                    <span
                        className="viewerLtChartIconBox gold"
                        dangerouslySetInnerHTML={{ __html: iconSvg }}
                    />
                    <span className="viewerLtCardRowMeta">
                        <span className="viewerLtCardRowName">
                            {entry.graph?.name ||
                                entry.graph?.config?.title ||
                                `${chartType} Graph`}
                        </span>
                        <span className="viewerLtCardRowSub">{layerNames}</span>
                    </span>
                </span>
                <span className="viewerLtCardRowRight">
                    <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                </span>
            </Button>
            {onSoloClick && (
                <SoloLayerButton
                    onClick={() => onSoloClick(entry)}
                    label="Open multi-layer graph & turn off all other vector layers"
                />
            )}
        </div>
    )
}

/**
 * Two-step drill-down landing screen for the Viewer Graph workflow
 * styled with LayersTool Section Cards (.viewerLtSectionCard):
 *   Step 1 (selectedLayer == null): Neutral hero with search + All|ON filter
 *                                   + Graphable Layers card + Multi-Layer Graphs card
 *   Step 2 (selectedLayer != null): Preset Graphs card + Multi-Layer card + Custom Graph card
 *                                   (header is rendered by ViewerTopBar's tinted .viewerGraphHero)
 */
export default function ViewerGraphsLanding({
    layers = [],
    multiLayerGraphs = [],
    selectedLayer = null,
    onSelectLayer,
    onSelectGraph,
    onSelectGraphSolo,
    onSelectMultiLayerGraph,
    onSelectMultiLayerGraphSolo,
    onOpenAdhoc,
    onOpenAdhocSolo,
}) {
    const [loadingLayerName, setLoadingLayerName] = useState(null)
    const [searchQuery, setSearchQuery] = useState('')
    const [visibilityFilter, setVisibilityFilter] = useState('all')

    const handleLayerClick = async (entry) => {
        if (!entry.isOn) {
            setLoadingLayerName(entry.layerName)
        }
        try {
            await onSelectLayer?.(entry)
        } finally {
            setLoadingLayerName(null)
        }
    }

    const normalizedQuery = searchQuery.trim().toLowerCase()

    const filteredLayers = useMemo(() => {
        return layers.filter((entry) => {
            if (visibilityFilter === 'on' && !entry.isOn) return false
            if (!normalizedQuery) return true
            const hay = `${entry.displayName || ''} ${entry.layerName || ''} ${
                entry.layerTypeLabel || ''
            }`.toLowerCase()
            return hay.includes(normalizedQuery)
        })
    }, [layers, visibilityFilter, normalizedQuery])

    const filteredMultiLayerGraphs = useMemo(() => {
        if (!normalizedQuery) return multiLayerGraphs
        return multiLayerGraphs.filter((mg) => {
            const hay = `${mg.graph?.name || ''} ${
                mg.graph?.config?.title || ''
            } ${(mg.layerDisplayNames || []).join(' ')}`.toLowerCase()
            return hay.includes(normalizedQuery)
        })
    }, [multiLayerGraphs, normalizedQuery])

    // Step 2: Layer's available graphs + optional Custom Graph card
    if (selectedLayer) {
        const singleGraphs = (selectedLayer.graphs || []).filter(
            (g) => !(g.config?.overlayLayers?.length > 0)
        )
        const layerMultiGraphs = multiLayerGraphs.filter((mg) =>
            mg.layerNames.includes(selectedLayer.layerName)
        )
        const customEnabled = Boolean(selectedLayer.customGraphsEnabled)

        return (
            <div className="viewerGraphsLanding viewerLandingStep2">
                <div className="viewerLandingCards">
                    {singleGraphs.length > 0 && (
                        <div className="viewerLtSectionCard">
                            <div className="viewerLtSectionHead">
                                <h4 className="viewerLtSectionTitle">
                                    <i className="mdi mdi-chart-scatter-plot mdi-14px viewerLtSectionIcon" />
                                    <span>Preset Graphs</span>
                                </h4>
                                <span className="viewerLtCountPill">
                                    {singleGraphs.length}
                                </span>
                            </div>
                            <div className="viewerLtCardList">
                                {singleGraphs.map((g, idx) => {
                                    const chartType =
                                        g.config?.chartType ||
                                        g.config?.type ||
                                        'scatter'
                                    const iconSvg =
                                        CHART_ICONS[chartType] ||
                                        CHART_ICONS.scatter
                                    const scope = g.config?.scope || 'layer'
                                    const realIdx = (
                                        selectedLayer.graphs || []
                                    ).indexOf(g)
                                    return (
                                        <div
                                            key={
                                                g.graphId ||
                                                `${selectedLayer.layerName}-${idx}`
                                            }
                                            className="viewerLtCardRowWrap"
                                        >
                                            <Button
                                                variant="ghost"
                                                size="md"
                                                className="viewerLandingRowBtn viewerLtCardRow"
                                                onClick={() =>
                                                    onSelectGraph(
                                                        selectedLayer,
                                                        realIdx >= 0
                                                            ? realIdx
                                                            : idx
                                                    )
                                                }
                                            >
                                                <span className="viewerLtCardRowLeft">
                                                    <span
                                                        className="viewerLtChartIconBox"
                                                        dangerouslySetInnerHTML={{
                                                            __html: iconSvg,
                                                        }}
                                                    />
                                                    <span className="viewerLtCardRowMeta">
                                                        <span className="viewerLtCardRowName">
                                                            {g.name ||
                                                                g.config
                                                                    ?.title ||
                                                                `${chartType} Graph`}
                                                        </span>
                                                        <span className="viewerLtCardRowSub">
                                                            {chartType} ·{' '}
                                                            {scope === 'feature'
                                                                ? 'per-feature'
                                                                : `${scope} scope`}
                                                        </span>
                                                    </span>
                                                </span>
                                                <span className="viewerLtCardRowRight">
                                                    <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                                                </span>
                                            </Button>
                                            {onSelectGraphSolo && (
                                                <SoloLayerButton
                                                    onClick={() =>
                                                        onSelectGraphSolo(
                                                            selectedLayer,
                                                            realIdx >= 0
                                                                ? realIdx
                                                                : idx
                                                        )
                                                    }
                                                />
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        </div>
                    )}

                    {layerMultiGraphs.length > 0 && (
                        <div className="viewerLtSectionCard">
                            <div className="viewerLtSectionHead">
                                <h4 className="viewerLtSectionTitle">
                                    <i className="mdi mdi-chart-multiple mdi-14px viewerLtSectionIcon" />
                                    <span>Multi-Layer</span>
                                </h4>
                                <span className="viewerLtCountPill">
                                    {layerMultiGraphs.length}
                                </span>
                            </div>
                            <div className="viewerLtCardList">
                                {layerMultiGraphs.map((mg) => (
                                    <MultiLayerGraphRow
                                        key={mg.id}
                                        entry={mg}
                                        onClick={onSelectMultiLayerGraph}
                                        onSoloClick={
                                            onSelectMultiLayerGraphSolo
                                        }
                                    />
                                ))}
                            </div>
                        </div>
                    )}

                    {customEnabled && (
                        <div className="viewerLtSectionCard">
                            <div className="viewerLtSectionHead">
                                <h4 className="viewerLtSectionTitle">
                                    <i className="mdi mdi-plus-box-outline mdi-14px viewerLtSectionIcon" />
                                    <span>Custom Graph</span>
                                </h4>
                            </div>
                            <div className="viewerLtCardList">
                                <div className="viewerLtCardRowWrap">
                                    <Button
                                        variant="ghost"
                                        size="md"
                                        className="viewerLandingRowBtn viewerLtCardRow"
                                        onClick={() =>
                                            onOpenAdhoc(selectedLayer.layerName)
                                        }
                                    >
                                        <span className="viewerLtCardRowLeft">
                                            <span className="viewerLtChartIconBox">
                                                <i className="mdi mdi-plus mdi-16px" />
                                            </span>
                                            <span className="viewerLtCardRowMeta">
                                                <span className="viewerLtCardRowName">
                                                    Build Custom Graph
                                                </span>
                                                <span className="viewerLtCardRowSub">
                                                    Pick chart type and axes
                                                    from{' '}
                                                    {selectedLayer.displayName}
                                                </span>
                                            </span>
                                        </span>
                                        <span className="viewerLtCardRowRight">
                                            <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                                        </span>
                                    </Button>
                                    {onOpenAdhocSolo && (
                                        <SoloLayerButton
                                            onClick={() =>
                                                onOpenAdhocSolo(
                                                    selectedLayer.layerName
                                                )
                                            }
                                            label="Build custom graph & turn off all other vector layers"
                                        />
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        )
    }

    // Step 1: Pick Layer (neutral hero + LayersTool Section Cards)
    return (
        <div className="viewerGraphsLanding viewerLandingStep1">
            <div className="viewerGraphHero viewerGraphHeroNeutral">
                <div className="viewerGraphHeroStep1Top">
                    <span className="viewerGraphHeroStep1Title">Graphs</span>
                    <span className="viewerLtCountPill">
                        {filteredLayers.length}{' '}
                        {filteredLayers.length === 1 ? 'layer' : 'layers'}
                    </span>
                </div>
                <div className="viewerGraphHeroStep1FilterRow">
                    <label className="viewerLtSearch">
                        <i
                            className="mdi mdi-magnify mdi-14px viewerLtSearchIcon"
                            aria-hidden="true"
                        />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Filter layers…"
                            aria-label="Filter graphable layers"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                className="viewerLtSearchClear"
                                aria-label="Clear filter"
                                onClick={() => setSearchQuery('')}
                            >
                                <i className="mdi mdi-close mdi-12px" />
                            </button>
                        )}
                    </label>
                    <Toggle.Group className="viewerGraphViewPill viewerLandingFilterPill">
                        <Toggle
                            pressed={visibilityFilter === 'all'}
                            onPressedChange={() => setVisibilityFilter('all')}
                        >
                            All
                        </Toggle>
                        <Toggle
                            pressed={visibilityFilter === 'on'}
                            onPressedChange={() => setVisibilityFilter('on')}
                        >
                            ON
                        </Toggle>
                    </Toggle.Group>
                </div>
            </div>

            <div className="viewerLandingCards">
                {layers.length > 0 ? (
                    <div className="viewerLtSectionCard">
                        <div className="viewerLtSectionHead">
                            <h4 className="viewerLtSectionTitle">
                                <i className="mdi mdi-layers-outline mdi-14px viewerLtSectionIcon" />
                                <span>Graphable Layers</span>
                            </h4>
                            <span className="viewerLtCountPill">
                                {filteredLayers.length}
                            </span>
                        </div>
                        {filteredLayers.length > 0 ? (
                            <div className="viewerLtCardList">
                                {filteredLayers.map((entry) => {
                                    const ownCount = entry.graphs?.length || 0
                                    const multiCount = multiLayerGraphs.filter(
                                        (mg) =>
                                            mg.primaryLayerName !==
                                                entry.layerName &&
                                            mg.layerNames.includes(
                                                entry.layerName
                                            )
                                    ).length
                                    const graphCount = ownCount + multiCount
                                    const isLoading =
                                        loadingLayerName === entry.layerName
                                    const presetPart =
                                        graphCount > 0
                                            ? `${graphCount} ${
                                                  graphCount === 1
                                                      ? 'preset'
                                                      : 'presets'
                                              }`
                                            : null
                                    const customPart = entry.customGraphsEnabled
                                        ? 'Custom'
                                        : null
                                    const featPart =
                                        entry.isOn &&
                                        !presetPart &&
                                        entry.featureCount > 0
                                            ? `${entry.featureCount} ${
                                                  entry.featureCount === 1
                                                      ? 'feature'
                                                      : 'features'
                                              }`
                                            : null
                                    const offHint = !entry.isOn
                                        ? 'turns layer on'
                                        : null
                                    const subtitle = isLoading
                                        ? 'Turning layer on…'
                                        : [
                                              presetPart,
                                              featPart,
                                              customPart,
                                              offHint,
                                          ]
                                              .filter(Boolean)
                                              .join(' · ') || 'Custom Graphs'

                                    return (
                                        <Button
                                            key={entry.layerName}
                                            variant="ghost"
                                            size="md"
                                            disabled={isLoading}
                                            className="viewerLandingRowBtn viewerLtCardRow"
                                            onClick={() =>
                                                handleLayerClick(entry)
                                            }
                                        >
                                            <span className="viewerLtCardRowLeft">
                                                <span
                                                    className="viewerGraphTypeBadge lg"
                                                    style={{
                                                        '--viewer-layer-color':
                                                            entry.layerColor ||
                                                            'var(--color-vector, #245980)',
                                                    }}
                                                    title={`${
                                                        entry.layerTypeLabel ||
                                                        'Vector'
                                                    } Layer`}
                                                    aria-hidden="true"
                                                >
                                                    <i
                                                        className={`mdi ${
                                                            entry.layerIcon ||
                                                            'mdi-vector-polygon'
                                                        } mdi-14px`}
                                                    />
                                                </span>
                                                <span className="viewerLtCardRowMeta">
                                                    <span className="viewerLtCardRowName">
                                                        {entry.displayName}
                                                    </span>
                                                    <span className="viewerLtCardRowSub">
                                                        {subtitle}
                                                    </span>
                                                </span>
                                            </span>
                                            <span className="viewerLtCardRowRight">
                                                <span
                                                    className={`viewerLtStatusChip ${
                                                        isLoading
                                                            ? 'loading'
                                                            : entry.isOn
                                                            ? 'on'
                                                            : 'off'
                                                    }`}
                                                >
                                                    <span
                                                        className="viewerLtStatusDot"
                                                        aria-hidden="true"
                                                    />
                                                    {isLoading
                                                        ? 'Loading'
                                                        : entry.isOn
                                                        ? 'ON'
                                                        : 'OFF'}
                                                </span>
                                                <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                                            </span>
                                        </Button>
                                    )
                                })}
                            </div>
                        ) : (
                            <div className="viewerLandingEmptyInline">
                                No matching layers.
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="viewerLandingEmpty">
                        No layers with preset graphs or Custom Graphs enabled.
                        Enable them in Configure → Layer → Graphs.
                    </div>
                )}

                {filteredMultiLayerGraphs.length > 0 && (
                    <div className="viewerLtSectionCard">
                        <div className="viewerLtSectionHead">
                            <h4 className="viewerLtSectionTitle">
                                <i className="mdi mdi-chart-multiple mdi-14px viewerLtSectionIcon" />
                                <span>Multi-Layer Graphs</span>
                            </h4>
                            <span className="viewerLtCountPill">
                                {filteredMultiLayerGraphs.length}
                            </span>
                        </div>
                        <div className="viewerLtCardList">
                            {filteredMultiLayerGraphs.map((mg) => (
                                <MultiLayerGraphRow
                                    key={mg.id}
                                    entry={mg}
                                    onClick={onSelectMultiLayerGraph}
                                    onSoloClick={onSelectMultiLayerGraphSolo}
                                />
                            ))}
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
