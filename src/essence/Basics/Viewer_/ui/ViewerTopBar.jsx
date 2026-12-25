import React from 'react'
import {
    Button,
    IconButton,
    IconTextButton,
    Select,
    Tooltip,
} from '../../../../design-system/components'

/**
 * Band 1 of the Viewer Panel chrome.
 * Supports breadcrumb drill-down navigation with back arrows for the Graph flow:
 *   Layers  →  <Layer Name>  →  <Active Graph / Ad-Hoc Builder>
 * And uses the MMGIS design-system Select dropdown for switching between items
 * (images, 3D, graphs, etc.) plus 2-Pane split controls when 2+ graphs exist.
 */
export default function ViewerTopBar({
    breadcrumbs = [],
    onBack,
    items = [],
    activeIndex = 0,
    onSelectItem,
    canSplit = false,
    splitMode = false,
    onToggleSplit,
    splitGraphIndex = -1,
    onChangeSplitIndex,
    getItemTag,
}) {
    const hasItems = items.length > 0
    const hasBreadcrumbs = breadcrumbs.length > 0

    const itemOptions = items.map((item, idx) => {
        const tag = getItemTag ? getItemTag(item) : ''
        const label = item?.name || `Item ${idx + 1}`
        return {
            value: String(idx),
            label: tag ? `[${tag}] ${label}` : label,
        }
    })

    const graphOptions = items
        .map((item, idx) => ({ item, idx }))
        .filter(({ item }) => item && item.type === 'graph')
        .map(({ item, idx }) => ({
            value: String(idx),
            label: item.name || `Graph ${idx + 1}`,
        }))

    return (
        <div className="viewerTopBarInner">
            <div className="viewerTopBarLeft">
                {hasBreadcrumbs && (
                    <nav className="viewerBreadcrumbNav" aria-label="Graph navigation">
                        {onBack && (
                            <Tooltip content="Go back">
                                <IconButton
                                    icon="mdi-arrow-left"
                                    size="sm"
                                    variant="ghost"
                                    aria-label="Go back"
                                    onClick={onBack}
                                />
                            </Tooltip>
                        )}
                        {breadcrumbs.map((crumb, idx) => {
                            const isLast = idx === breadcrumbs.length - 1
                            return (
                                <React.Fragment key={`${crumb.label}-${idx}`}>
                                    {idx > 0 && (
                                        <span className="viewerBreadcrumbSep">/</span>
                                    )}
                                    {crumb.onClick && !isLast ? (
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            className="viewerBreadcrumbBtn"
                                            onClick={crumb.onClick}
                                        >
                                            {crumb.label}
                                        </Button>
                                    ) : (
                                        <span
                                            className={
                                                isLast
                                                    ? 'viewerBreadcrumbCurrent'
                                                    : 'viewerBreadcrumbText'
                                            }
                                            title={crumb.label}
                                        >
                                            {crumb.label}
                                        </span>
                                    )}
                                </React.Fragment>
                            )
                        })}
                    </nav>
                )}

                {hasItems && (
                    <div className="viewerItemSelectWrap">
                        <Select
                            value={String(activeIndex)}
                            onChange={(val) => onSelectItem(Number(val))}
                            options={itemOptions}
                            size="sm"
                            aria-label="Select viewer item"
                        />
                    </div>
                )}
            </div>

            <div className="viewerTopBarRight">
                {canSplit && splitMode && graphOptions.length > 1 && (
                    <div className="viewerSplitSelectWrap">
                        <Select
                            value={String(splitGraphIndex)}
                            onChange={(val) => onChangeSplitIndex(Number(val))}
                            options={graphOptions}
                            size="sm"
                            placeholder="Pane 2"
                            aria-label="Select second pane graph"
                        />
                    </div>
                )}

                {canSplit && (
                    <Tooltip content="Toggle 2-pane split view to display two graphs side by side">
                        <IconTextButton
                            icon="mdi-view-split-vertical"
                            size="sm"
                            variant={splitMode ? 'primary' : 'secondary'}
                            onClick={onToggleSplit}
                        >
                            2-Pane
                        </IconTextButton>
                    </Tooltip>
                )}
            </div>
        </div>
    )
}
