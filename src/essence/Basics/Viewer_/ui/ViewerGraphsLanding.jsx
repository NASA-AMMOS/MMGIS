import React from 'react'
import { Button, Chip } from '../../../../design-system/components'
import { CHART_ICONS } from '../graph/GraphBuilder'

/**
 * Two-step drill-down landing screen for the Viewer Graph workflow:
 *   Step 1 (selectedLayer == null): Pick Layer
 *   Step 2 (selectedLayer != null): Available graphs for that layer + Ad-Hoc Graph at the bottom
 */
export default function ViewerGraphsLanding({
    layers = [],
    selectedLayer = null,
    onSelectLayer,
    onSelectGraph,
    onOpenAdhoc,
}) {
    // Step 2: Layer's available graphs + Ad-Hoc at the bottom
    if (selectedLayer) {
        const graphs = selectedLayer.graphs || []
        return (
            <div className="viewerGraphsLanding">
                <div className="viewerLandingHeader">
                    <div className="viewerLandingTitle">
                        {selectedLayer.displayName}
                    </div>
                    <div className="viewerLandingSubtitle">
                        {graphs.length > 0
                            ? 'Choose a configured graph or build an ad-hoc graph below.'
                            : 'No pre-configured graphs on this layer yet. Build an ad-hoc graph below.'}
                    </div>
                </div>

                {graphs.length > 0 && (
                    <div className="viewerLandingList">
                        {graphs.map((g, idx) => {
                            const chartType =
                                g.config?.chartType || g.config?.type || 'scatter'
                            const iconSvg =
                                CHART_ICONS[chartType] || CHART_ICONS.scatter
                            const scope = g.config?.scope || 'layer'
                            return (
                                <Button
                                    key={g.graphId || `${selectedLayer.layerName}-${idx}`}
                                    variant="ghost"
                                    size="md"
                                    className="viewerLandingRowBtn"
                                    onClick={() => onSelectGraph(selectedLayer, idx)}
                                >
                                    <div className="viewerLandingRowLeft">
                                        <span
                                            className="viewerLandingChartIcon"
                                            dangerouslySetInnerHTML={{
                                                __html: iconSvg,
                                            }}
                                        />
                                        <div className="viewerLandingRowMeta">
                                            <div className="viewerLandingRowTitle">
                                                {g.name ||
                                                    g.config?.title ||
                                                    `${chartType} Graph`}
                                            </div>
                                            <div className="viewerLandingRowSub">
                                                {chartType} · {scope} scope
                                            </div>
                                        </div>
                                    </div>
                                    <span className="viewerLandingChevron">→</span>
                                </Button>
                            )
                        })}
                    </div>
                )}

                <div className="viewerLandingDivider" />

                <div className="viewerLandingFooter">
                    <Button
                        variant="primary"
                        size="md"
                        className="viewerLandingAdhocBtn"
                        onClick={() => onOpenAdhoc(selectedLayer.layerName)}
                    >
                        + Build Ad-Hoc Graph
                    </Button>
                </div>
            </div>
        )
    }

    // Step 1: Pick Layer
    return (
        <div className="viewerGraphsLanding">
            <div className="viewerLandingHeader">
                <div className="viewerLandingTitle">Pick a Layer to Graph</div>
                <div className="viewerLandingSubtitle">
                    Select any vector layer to view its graphs or create an ad-hoc chart.
                </div>
            </div>

            {layers.length > 0 ? (
                <div className="viewerLandingList">
                    {layers.map((entry) => {
                        const graphCount = entry.graphs?.length || 0
                        return (
                            <Button
                                key={entry.layerName}
                                variant="ghost"
                                size="md"
                                className="viewerLandingRowBtn"
                                onClick={() => onSelectLayer(entry)}
                            >
                                <div className="viewerLandingRowMeta">
                                    <div className="viewerLandingRowTitle">
                                        {entry.displayName}
                                    </div>
                                    <div className="viewerLandingRowSub">
                                        {graphCount > 0
                                            ? `${graphCount} ${
                                                  graphCount === 1
                                                      ? 'graph'
                                                      : 'graphs'
                                              }`
                                            : entry.isOn
                                            ? `${entry.featureCount} features · ad-hoc`
                                            : 'off · ad-hoc'}
                                    </div>
                                </div>
                                <div className="viewerLandingRowRight">
                                    <Chip
                                        size="sm"
                                        variant={entry.isOn ? 'success' : 'default'}
                                    >
                                        {entry.isOn ? 'ON' : 'OFF'}
                                    </Chip>
                                    <span className="viewerLandingChevron">→</span>
                                </div>
                            </Button>
                        )
                    })}
                </div>
            ) : (
                <div className="viewerLandingEmpty">
                    No vector layers are available in this mission.
                </div>
            )}
        </div>
    )
}
