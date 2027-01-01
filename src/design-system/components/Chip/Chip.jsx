import React, { forwardRef } from 'react'
import { Button as BaseButton } from '@base-ui/react/button'
import styles from './Chip.module.css'

const Chip = forwardRef(function Chip(
    {
        children,
        color,
        variant = 'default',
        size = 'sm',
        onClick,
        onRemove,
        removeLabel = 'Remove',
        className,
        style,
        ...props
    },
    ref
) {
    const chipStyle = color
        ? { '--chip-dot-color': color, ...style }
        : style

    const content = (
        <>
            {color && <span className={styles.dot} style={{ background: color }} />}
            <span className={styles.label}>{children}</span>
        </>
    )

    if (onClick && !onRemove) {
        return (
            <BaseButton
                ref={ref}
                type="button"
                onClick={onClick}
                className={`${styles.chip} ${styles.interactive} ${styles[variant] || ''} ${styles[size] || ''} ${className || ''}`}
                style={chipStyle}
                {...props}
            >
                {content}
            </BaseButton>
        )
    }

    return (
        <span
            ref={ref}
            className={`${styles.chip} ${styles[variant] || ''} ${styles[size] || ''} ${className || ''}`}
            style={chipStyle}
            {...props}
        >
            {onClick ? (
                <BaseButton
                    type="button"
                    onClick={onClick}
                    className={styles.bodyBtn}
                >
                    {content}
                </BaseButton>
            ) : (
                content
            )}
            {onRemove && (
                <BaseButton
                    type="button"
                    className={styles.removeBtn}
                    onClick={(e) => {
                        e.stopPropagation()
                        onRemove(e)
                    }}
                    aria-label={removeLabel}
                    title={removeLabel}
                >
                    <i className="mdi mdi-close mdi-12px" />
                </BaseButton>
            )}
        </span>
    )
})

export default Chip
