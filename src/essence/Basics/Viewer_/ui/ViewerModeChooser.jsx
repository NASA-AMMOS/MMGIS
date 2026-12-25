import React from 'react'
import { Button, Chip } from '../../../../design-system/components'

/**
 * One-time multi-renderer chooser shown when the user clicks a feature that
 * has 2+ available viewer modes and no saved preference yet.
 * Picking a mode saves it as the sticky preference for subsequent feature clicks.
 */
export default function ViewerModeChooser({
    featureName,
    layerDisplayName,
    modes = [],
    onSelectMode,
}) {
    const titleName = featureName || layerDisplayName || 'this feature'

    return (
        <div className="viewerModeChooser">
            <div className="viewerModeChooserHeader">
                <div>
                    <div className="viewerModeChooserTitle">
                        Choose how to view {titleName}
                    </div>
                    <div className="viewerModeChooserSub">
                        This feature has {modes.length} viewer modes. Your choice
                        is remembered for the next feature you click.
                    </div>
                </div>
                <Chip size="sm" variant="accent">
                    One-time chooser
                </Chip>
            </div>

            <div className="viewerModeChooserGrid">
                {modes.map((m) => (
                    <Button
                        key={m.id}
                        variant="ghost"
                        size="md"
                        className="viewerModeChooserCard"
                        onClick={() => onSelectMode(m.id)}
                    >
                        <div className="viewerModeChooserCardLeft">
                            <span className="viewerModeChooserIcon">
                                <i className={`mdi ${m.icon} mdi-18px`} />
                            </span>
                            <div className="viewerModeChooserMeta">
                                <div className="viewerModeChooserCardTitle">
                                    {m.label}
                                </div>
                                <div className="viewerModeChooserCardDesc">
                                    {m.desc}
                                </div>
                            </div>
                        </div>
                        <Chip
                            size="sm"
                            variant={m.count > 0 ? 'default' : 'accent'}
                        >
                            {m.count > 0 ? m.count : 'Ad-Hoc'}
                        </Chip>
                    </Button>
                ))}
            </div>
        </div>
    )
}
