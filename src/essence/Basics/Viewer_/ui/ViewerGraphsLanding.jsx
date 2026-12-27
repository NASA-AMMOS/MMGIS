import React, { useState } from 'react'
import { Button, Chip } from '../../../../design-system/components'
import { CHART_ICONS } from '../graph/GraphBuilder'

function MultiLayerGraphCard({ entry, onClick }) {
    const chartType =
        entry.graph?.config?.chartType || entry.graph?.config?.type || 'scatter'
    const iconSvg = CHART_ICONS[chartType] || CHART_ICONS.scatter
    const layerNames = (entry.layerDisplayNames || []).join(' + ')

    return (
        <Button
            variant="ghost"
            size="md"
            className="viewerLandingRowBtn viewerLandingMultiCard"
            onClick={() => onClick(entry)}
        >
            <span className="viewerLandingRowLeft">
                <span
                    className="viewerLandingChartIcon viewerLandingMultiIcon"
                    dangerouslySetInnerHTML={{ __html: iconSvg }}
                />
                <span className="viewerLandingRowMeta">
                    <span className="viewerLandingRowTitle">
                        {entry.graph?.name ||
                            entry.graph?.config?.title ||
                            `${chartType} Graph`}
                    </span>
                    <span className="viewerLandingRowSub">
                        {layerNames} · {chartType}
                    </span>
                </span>
            </span>
            <span className="viewerLandingRowRight">
                <Chip size="sm" variant="warning">
                    Multi-Layer
                </Chip>
                <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
            </span>
        </Button>
    )
}

/**
 * Two-step drill-down landing screen for the Viewer Graph workflow:
 *   Step 1 (selectedLayer == null): Pick Layer (ON layers + layers with prebuilt graphs)
 *                                   + clearly badged Multi-Layer Graph cards
 *   Step 2 (selectedLayer != null): Layer's prebuilt graphs (including any multi-layer graphs
 *                                   it participates in) + styled Ad-Hoc Graph card at the bottom
 */
export default function ViewerGraphsLanding({
    layers = [],
    multiLayerGraphs = [],
    selectedLayer = null,
    onSelectLayer,
    onSelectGraph,
    onSelectMultiLayerGraph,
    onOpenAdhoc,
}) {
    const [loadingLayerName, setLoadingLayerName] = useState(null)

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
    // Step 2: Layer's available graphs + optional Custom Graph card at the bottom
    if (selectedLayer) {
        const singleGraphs = (selectedLayer.graphs || []).filter(
            (g) => !(g.config?.overlayLayers?.length > 0)
        )
        const layerMultiGraphs = multiLayerGraphs.filter((mg) =>
            mg.layerNames.includes(selectedLayer.layerName)
        )
        const totalGraphs = singleGraphs.length + layerMultiGraphs.length
        const customEnabled = Boolean(selectedLayer.customGraphsEnabled)

        return (
            <div className="viewerGraphsLanding">
                <div className="viewerLandingHeader">
                    <div className="viewerLandingTitle">
                        {selectedLayer.displayName}
                    </div>
                    <div className="viewerLandingSubtitle">
                        {totalGraphs > 0 && customEnabled
                            ? 'Choose a preset graph or build a custom graph below.'
                            : totalGraphs > 0
                            ? 'Choose a preset graph below.'
                            : 'Build a custom graph from this layer below.'}
                    </div>
                </div>

                {totalGraphs > 0 && (
                    <div className="viewerLandingList">
                        {singleGraphs.map((g, idx) => {
                            const chartType =
                                g.config?.chartType || g.config?.type || 'scatter'
                            const iconSvg =
                                CHART_ICONS[chartType] || CHART_ICONS.scatter
                            const scope = g.config?.scope || 'layer'
                            const realIdx = (selectedLayer.graphs || []).indexOf(g)
                            return (
                                <Button
                                    key={g.graphId || `${selectedLayer.layerName}-${idx}`}
                                    variant="ghost"
                                    size="md"
                                    className="viewerLandingRowBtn"
                                    onClick={() =>
                                        onSelectGraph(
                                            selectedLayer,
                                            realIdx >= 0 ? realIdx : idx
                                        )
                                    }
                                >
                                    <span className="viewerLandingRowLeft">
                                        <span
                                            className="viewerLandingChartIcon"
                                            dangerouslySetInnerHTML={{
                                                __html: iconSvg,
                                            }}
                                        />
                                        <span className="viewerLandingRowMeta">
                                            <span className="viewerLandingRowTitle">
                                                {g.name ||
                                                    g.config?.title ||
                                                    `${chartType} Graph`}
                                            </span>
                                            <span className="viewerLandingRowSub">
                                                {chartType} ·{' '}
                                                {scope === 'feature'
                                                    ? 'per-feature'
                                                    : `${scope} scope`}
                                            </span>
                                        </span>
                                    </span>
                                    <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                                </Button>
                            )
                        })}

                        {layerMultiGraphs.map((mg) => (
                            <MultiLayerGraphCard
                                key={mg.id}
                                entry={mg}
                                onClick={onSelectMultiLayerGraph}
                            />
                        ))}
                    </div>
                )}

                {customEnabled && (
                    <>
                        {totalGraphs > 0 && (
                            <div className="viewerLandingDivider" />
                        )}

                        <Button
                            variant="ghost"
                            size="md"
                            className="viewerLandingRowBtn viewerLandingAdhocCard"
                            onClick={() => onOpenAdhoc(selectedLayer.layerName)}
                        >
                            <span className="viewerLandingRowLeft">
                                <span className="viewerLandingAdhocIcon">
                                    <i className="mdi mdi-brush mdi-18px" />
                                </span>
                                <span className="viewerLandingRowMeta">
                                    <span className="viewerLandingRowTitle">
                                        Build Custom Graph
                                    </span>
                                    <span className="viewerLandingRowSub">
                                        Pick chart type and axes from{' '}
                                        {selectedLayer.displayName}
                                    </span>
                                </span>
                            </span>
                            <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                        </Button>
                    </>
                )}
            </div>
        )
    }

    // Step 1: Pick Layer (layers with preset graphs or Custom Graphs enabled)
    return (
        <div className="viewerGraphsLanding">
            <div className="viewerLandingHeader">
                <div className="viewerLandingTitle">Pick a Layer to Graph</div>
                <div className="viewerLandingSubtitle">
                    Showing layers with preset graphs or Custom Graphs enabled.
                </div>
            </div>

            {layers.length > 0 ? (
                <div className="viewerLandingList">
                    {layers.map((entry) => {
                        const ownCount = entry.graphs?.length || 0
                        const multiCount = multiLayerGraphs.filter(
                            (mg) =>
                                mg.primaryLayerName !== entry.layerName &&
                                mg.layerNames.includes(entry.layerName)
                        ).length
                        const graphCount = ownCount + multiCount
                        const isLoading = loadingLayerName === entry.layerName
                        const presetPart =
                            graphCount > 0
                                ? `${graphCount} ${
                                      graphCount === 1 ? 'preset' : 'presets'
                                  }`
                                : null
                        const customPart = entry.customGraphsEnabled
                            ? 'Custom'
                            : null
                        const featPart =
                            entry.isOn && !presetPart && entry.featureCount > 0
                                ? `${entry.featureCount} ${
                                      entry.featureCount === 1
                                          ? 'feature'
                                          : 'features'
                                  }`
                                : null
                        const offHint = !entry.isOn ? 'turns layer on' : null
                        const subtitle = isLoading
                            ? 'Turning layer on…'
                            : [presetPart, featPart, customPart, offHint]
                                  .filter(Boolean)
                                  .join(' · ') || 'Custom Graphs'
                        return (
                            <Button
                                key={entry.layerName}
                                variant="ghost"
                                size="md"
                                disabled={isLoading}
                                className="viewerLandingRowBtn"
                                onClick={() => handleLayerClick(entry)}
                            >
                                <span className="viewerLandingRowMeta">
                                    <span className="viewerLandingRowTitle">
                                        {entry.displayName}
                                    </span>
                                    <span className="viewerLandingRowSub">
                                        {subtitle}
                                    </span>
                                </span>
                                <span className="viewerLandingRowRight">
                                    <Chip
                                        size="sm"
                                        variant={
                                            isLoading
                                                ? 'accent'
                                                : entry.isOn
                                                ? 'success'
                                                : 'default'
                                        }
                                    >
                                        {isLoading
                                            ? 'Loading'
                                            : entry.isOn
                                            ? 'ON'
                                            : 'OFF'}
                                    </Chip>
                                    <i className="mdi mdi-chevron-right mdi-16px viewerLandingChevron" />
                                </span>
                            </Button>
                        )
                    })}
                </div>
            ) : (
                <div className="viewerLandingEmpty">
                    No layers with preset graphs or Custom Graphs enabled. Enable them in Configure → Layer → Graphs.
                </div>
            )}

            {multiLayerGraphs.length > 0 && (
                <>
                    <div className="viewerLandingSectionLabel">
                        Multi-Layer Graphs
                    </div>
                    <div className="viewerLandingList">
                        {multiLayerGraphs.map((mg) => (
                            <MultiLayerGraphCard
                                key={mg.id}
                                entry={mg}
                                onClick={onSelectMultiLayerGraph}
                            />
                        ))}
                    </div>
                </>
            )}
        </div>
    )
}
