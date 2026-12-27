import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
    Button,
    IconButton,
    Slider,
    Tooltip,
} from '../../../../design-system/components'

const DEFAULTS = {
    rotation: 0,
    brightness: 1,
    contrast: 1,
    saturation: 1,
}

const QUICK_ROTATIONS = [0, 90, 180, 270]

export default function ImageFloatingControls({
    visible = false,
    variant = 'floating',
    resetToken = 0,
    onZoomIn,
    onZoomOut,
    onHome,
    onRotationChange,
    onFilterChange,
}) {
    const [open, setOpen] = useState(false)
    const [rotation, setRotation] = useState(DEFAULTS.rotation)
    const [brightness, setBrightness] = useState(DEFAULTS.brightness)
    const [contrast, setContrast] = useState(DEFAULTS.contrast)
    const [saturation, setSaturation] = useState(DEFAULTS.saturation)
    const rootRef = useRef(null)

    const isModified =
        rotation !== DEFAULTS.rotation ||
        brightness !== DEFAULTS.brightness ||
        contrast !== DEFAULTS.contrast ||
        saturation !== DEFAULTS.saturation

    const applyFilters = useCallback(
        (b, c, s) => {
            if (typeof onFilterChange === 'function') {
                onFilterChange({ brightness: b, contrast: c, saturation: s })
            }
        },
        [onFilterChange]
    )

    const handleReset = useCallback(() => {
        setRotation(DEFAULTS.rotation)
        setBrightness(DEFAULTS.brightness)
        setContrast(DEFAULTS.contrast)
        setSaturation(DEFAULTS.saturation)
        if (typeof onRotationChange === 'function') {
            onRotationChange(DEFAULTS.rotation)
        }
        applyFilters(
            DEFAULTS.brightness,
            DEFAULTS.contrast,
            DEFAULTS.saturation
        )
    }, [onRotationChange, applyFilters])

    useEffect(() => {
        if (resetToken === 0) return
        setOpen(false)
        handleReset()
    }, [resetToken, handleReset])

    useEffect(() => {
        if (!visible) setOpen(false)
    }, [visible])

    useEffect(() => {
        if (!open) return
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setOpen(false)
            }
        }
        const onPointerDown = (e) => {
            if (rootRef.current && !rootRef.current.contains(e.target)) {
                setOpen(false)
            }
        }
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('mousedown', onPointerDown)
        return () => {
            document.removeEventListener('keydown', onKeyDown)
            document.removeEventListener('mousedown', onPointerDown)
        }
    }, [open])

    if (!visible) return null

    const handleRotation = (val) => {
        const next = Array.isArray(val) ? val[0] : Number(val)
        setRotation(next)
        if (typeof onRotationChange === 'function') onRotationChange(next)
    }

    const handleBrightness = (val) => {
        const next = Array.isArray(val) ? val[0] : Number(val)
        setBrightness(next)
        applyFilters(next, contrast, saturation)
    }

    const handleContrast = (val) => {
        const next = Array.isArray(val) ? val[0] : Number(val)
        setContrast(next)
        applyFilters(brightness, next, saturation)
    }

    const handleSaturation = (val) => {
        const next = Array.isArray(val) ? val[0] : Number(val)
        setSaturation(next)
        applyFilters(brightness, contrast, next)
    }

    const isHero = variant === 'hero'
    const tooltipPlacement = isHero ? 'bottom' : 'left'

    return (
        <div
            ref={rootRef}
            className={
                isHero ? 'viewerImageHudRoot viewerImageHudHero' : 'viewerImageHudRoot'
            }
            role="region"
            aria-label="Image controls"
        >
            <div
                className={
                    isHero
                        ? 'viewerMediaActionBar'
                        : 'viewerImageHudRail'
                }
            >
                <Tooltip content="Reset view (fit image)" placement={tooltipPlacement}>
                    <IconButton
                        id="osd-home"
                        size="sm"
                        aria-label="Reset image view"
                        className={isHero ? 'viewerMediaActionBtn' : 'viewerImageHudBtn'}
                        onClick={onHome}
                    >
                        <i className="mdi mdi-home-variant-outline mdi-16px" />
                    </IconButton>
                </Tooltip>

                <Tooltip content="Image adjustments" placement={tooltipPlacement}>
                    <span className="viewerImageHudBtnWrap">
                        <IconButton
                            id="osd-settings"
                            size="sm"
                            aria-label="Image adjustments"
                            aria-expanded={open}
                            className={`${isHero ? 'viewerMediaActionBtn' : 'viewerImageHudBtn'}${open ? ' active' : ''}${isModified ? ' modified' : ''}`}
                            onClick={() => setOpen((prev) => !prev)}
                        >
                            <i className="mdi mdi-tune mdi-16px" />
                        </IconButton>
                        {isModified && (
                            <span
                                className="viewerImageHudModDot"
                                aria-hidden="true"
                            />
                        )}
                    </span>
                </Tooltip>

                <Tooltip content="Zoom in" placement={tooltipPlacement}>
                    <IconButton
                        id="osd-zoomin"
                        size="sm"
                        aria-label="Zoom in"
                        className={isHero ? 'viewerMediaActionBtn' : 'viewerImageHudBtn'}
                        onClick={onZoomIn}
                    >
                        <i className="mdi mdi-plus mdi-16px" />
                    </IconButton>
                </Tooltip>

                <Tooltip content="Zoom out" placement={tooltipPlacement}>
                    <IconButton
                        id="osd-zoomout"
                        size="sm"
                        aria-label="Zoom out"
                        className={isHero ? 'viewerMediaActionBtn' : 'viewerImageHudBtn'}
                        onClick={onZoomOut}
                    >
                        <i className="mdi mdi-minus mdi-16px" />
                    </IconButton>
                </Tooltip>
            </div>

            {open && (
                <div
                    id="Viewer_SettingsSettingsPanel"
                    className={
                        isHero
                            ? 'viewerImageAdjustPopover viewerImageAdjustPopoverHero'
                            : 'viewerImageAdjustPopover'
                    }
                    role="dialog"
                    aria-label="Image adjustments"
                >
                    <div className="viewerImageAdjustHeader">
                        <span className="viewerImageAdjustTitle">
                            Image Adjustments
                        </span>
                        <Button
                            id="Viewer_SettingsReset"
                            size="sm"
                            variant="secondary"
                            disabled={!isModified}
                            onClick={handleReset}
                            className="viewerImageAdjustReset"
                        >
                            <i className="mdi mdi-refresh mdi-14px" />
                            Reset
                        </Button>
                    </div>

                    <div className="viewerImageAdjustRow">
                        <div className="viewerImageAdjustMeta">
                            <span className="viewerImageAdjustLabel">
                                Rotation
                            </span>
                            <span
                                className={`viewerImageAdjustVal${rotation !== DEFAULTS.rotation ? ' changed' : ''}`}
                            >
                                {Math.round(rotation)}°
                            </span>
                        </div>
                        <Slider
                            aria-label="Rotation"
                            min={0}
                            max={360}
                            step={1}
                            value={rotation}
                            onValueChange={handleRotation}
                        />
                        <div className="viewerImageQuickRot">
                            {QUICK_ROTATIONS.map((deg) => (
                                <button
                                    key={deg}
                                    type="button"
                                    className={`viewerImageQuickRotBtn${Math.round(rotation) === deg ? ' active' : ''}`}
                                    onClick={() => handleRotation(deg)}
                                >
                                    {deg}°
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="viewerImageAdjustRow">
                        <div className="viewerImageAdjustMeta">
                            <span className="viewerImageAdjustLabel">
                                Brightness
                            </span>
                            <span
                                className={`viewerImageAdjustVal${brightness !== DEFAULTS.brightness ? ' changed' : ''}`}
                            >
                                {Math.round(brightness * 100)}%
                            </span>
                        </div>
                        <Slider
                            aria-label="Brightness"
                            min={0.25}
                            max={2}
                            step={0.05}
                            value={brightness}
                            onValueChange={handleBrightness}
                        />
                    </div>

                    <div className="viewerImageAdjustRow">
                        <div className="viewerImageAdjustMeta">
                            <span className="viewerImageAdjustLabel">
                                Contrast
                            </span>
                            <span
                                className={`viewerImageAdjustVal${contrast !== DEFAULTS.contrast ? ' changed' : ''}`}
                            >
                                {Math.round(contrast * 100)}%
                            </span>
                        </div>
                        <Slider
                            aria-label="Contrast"
                            min={0.25}
                            max={6}
                            step={0.05}
                            value={contrast}
                            onValueChange={handleContrast}
                        />
                    </div>

                    <div className="viewerImageAdjustRow">
                        <div className="viewerImageAdjustMeta">
                            <span className="viewerImageAdjustLabel">
                                Saturation
                            </span>
                            <span
                                className={`viewerImageAdjustVal${saturation !== DEFAULTS.saturation ? ' changed' : ''}`}
                            >
                                {Math.round(saturation * 100)}%
                            </span>
                        </div>
                        <Slider
                            aria-label="Saturation"
                            min={0}
                            max={2}
                            step={0.05}
                            value={saturation}
                            onValueChange={handleSaturation}
                        />
                    </div>
                </div>
            )}
        </div>
    )
}
