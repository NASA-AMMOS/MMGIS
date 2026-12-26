import React from 'react'
import { Popover as BasePopover } from '@base-ui/react/popover'
import styles from './Popover.module.css'

function Popover({
    trigger,
    open,
    onOpenChange,
    align = 'start',
    className,
    children,
    ...props
}) {
    return (
        <BasePopover.Root open={open} onOpenChange={onOpenChange}>
            <BasePopover.Trigger render={trigger} />
            <BasePopover.Portal>
                <BasePopover.Positioner
                    className={styles.positioner}
                    side="bottom"
                    align={align}
                    sideOffset={8}
                    collisionPadding={8}
                >
                    <BasePopover.Popup
                        className={`${styles.popup} ${className || ''}`}
                        initialFocus={(openedBy) => openedBy === 'keyboard'}
                        {...props}
                    >
                        {children}
                    </BasePopover.Popup>
                </BasePopover.Positioner>
            </BasePopover.Portal>
        </BasePopover.Root>
    )
}

export default Popover
