import React, { useEffect, useMemo, useRef } from 'react'
import flat from 'flat'
import { safeLinkUrl } from '../../../../services/Sanitize'
import {
    Checkbox,
    IconButton,
    Menu,
    Popover,
    Select,
    Tooltip,
} from '@design/components'
import useFeatureBarStore, { NAV_DEFAULT_FIELD } from './featureBarStore'
import { getFieldValue } from './featureStepping'
import styles from './FeatureBar.module.css'

const TAB_INDEX = 300
const GEOMETRY_ICONS = {
    Point: 'map-marker',
    MultiPoint: 'map-marker-multiple',
    LineString: 'vector-polyline',
    MultiLineString: 'vector-polyline',
    Polygon: 'vector-polygon',
    MultiPolygon: 'vector-polygon',
}

const set = (key) => (value) => useFeatureBarStore.setState({ [key]: value })

function openLink(link) {
    const url = safeLinkUrl(link.href)
    if (url) window.open(url, link.target || '_blank')
}

function sortFields(features) {
    const fields = new Set()
    features.forEach((feature) => {
        Object.keys(flat.flatten(feature.properties || {})).forEach((p) => {
            if (!p.startsWith('images') && !p.startsWith('style') && p[0] !== '_')
                fields.add(p)
        })
    })
    return [NAV_DEFAULT_FIELD, ...[...fields].sort()]
}

function BarButton({ label, icon, ...props }) {
    return (
        <Tooltip content={label} placement="bottom">
            <IconButton aria-label={label} {...props}>
                <i className={`mdi mdi-${icon}`} />
            </IconButton>
        </Tooltip>
    )
}

function Badge({ feature }) {
    return (
        <span className={styles.badge} style={{ background: feature.color }}>
            <i
                className={`mdi mdi-${GEOMETRY_ICONS[feature.geometryType] || 'vector-polyline'}`}
            />
        </span>
    )
}

function Option({ name, children }) {
    const checked = useFeatureBarStore((s) => s[name])
    return (
        <Checkbox
            className={styles.option}
            showCheck
            checked={checked}
            onCheckedChange={set(name)}
        >
            {children}
        </Checkbox>
    )
}

function FeatureCard({ feature, getLayers, onNavigate, onPan }) {
    const field = useFeatureBarStore((s) => s.field)
    const fieldLayerName = useFeatureBarStore((s) => s.fieldLayerName)
    const loadedFields = useMemo(
        () => sortFields(getLayers(feature.layerName).map((l) => l.feature)),
        [feature, getLayers]
    )
    // The layer's loaded features may all be missing the property ordered by
    const isFieldLoaded = loadedFields.includes(field)
    const isLayersField = fieldLayerName === feature.layerName
    const fields =
        isFieldLoaded || !isLayersField ? loadedFields : [...loadedFields, field]

    return (
        <>
            <div
                className={styles.hero}
                style={{ '--feature-color': feature.color }}
            >
                <Badge feature={feature} />
                <span className={styles.names}>
                    <span title={feature.layerLabel}>{feature.layerLabel}</span>
                    <strong title={feature.name}>{feature.name}</strong>
                </span>
                <BarButton
                    label="Pan to feature"
                    icon="crosshairs-gps"
                    onClick={onPan}
                />
            </div>
            {feature.links.length > 0 && (
                <div className={styles.chips}>
                    {feature.links.map((link, i) => (
                        <button
                            key={i}
                            type="button"
                            onClick={() => openLink(link)}
                        >
                            <span>{link.name}</span>
                            <i className="mdi mdi-open-in-new" />
                        </button>
                    ))}
                </div>
            )}
            <div className={styles.field}>
                <span>Order by</span>
                <Select
                    aria-label="Order by"
                    className={styles.select}
                    value={field}
                    options={fields.map((value) => ({
                        value,
                        label:
                            value === NAV_DEFAULT_FIELD
                                ? 'Feature order'
                                : value,
                    }))}
                    onValueChange={set('field')}
                />
            </div>
            {field !== NAV_DEFAULT_FIELD && (
                <div className={styles.field}>
                    <span>Value</span>
                    <code>
                        {String(
                            getFieldValue(feature.activeLayer.feature, field) ??
                                '--'
                        )}
                    </code>
                </div>
            )}
            <div className={styles.section}>
                <h5>Only step through features</h5>
                <Option name="restrictToExtent">In the map extent</Option>
                {feature.timeEnabled && (
                    <Option name="restrictToTime">In the time range</Option>
                )}
                <Option name="restrictToGeometryType">
                    Of the same geometry type
                </Option>
            </div>
            <div className={styles.section}>
                <h5>When stepping</h5>
                <Option name="panTo">Pan to the feature</Option>
            </div>
            <div className={styles.transport}>
                <BarButton
                    label="First Feature"
                    icon="page-first"
                    onClick={() => onNavigate('first')}
                />
                <BarButton
                    label="Previous Feature (Arrow-Left)"
                    icon="chevron-left"
                    onClick={() => onNavigate('previous')}
                />
                <BarButton
                    label="Next Feature (Arrow-Right)"
                    icon="chevron-right"
                    onClick={() => onNavigate('next')}
                />
                <BarButton
                    label="Last Feature"
                    icon="page-last"
                    onClick={() => onNavigate('last')}
                />
            </div>
        </>
    )
}

function FeatureBar({ getLayers, onNavigate, onPan }) {
    const feature = useFeatureBarStore((s) => s.feature)
    const open = useFeatureBarStore((s) => s.open)
    const stepperRef = useRef(null)
    const layerName = feature?.layerName

    // Another layer may not have the property ordered by
    useEffect(() => {
        const { field, fieldLayerName } = useFeatureBarStore.getState()
        if (layerName == null || layerName === fieldLayerName) return
        const hasField =
            field === NAV_DEFAULT_FIELD ||
            sortFields(getLayers(layerName).map((l) => l.feature)).includes(
                field
            )
        useFeatureBarStore.setState({
            fieldLayerName: layerName,
            field: hasField ? field : NAV_DEFAULT_FIELD,
        })
    }, [layerName, getLayers])

    if (!feature) return null

    // Stepping with the bar's own buttons keeps the card open
    const handleOpenChange = (next, details) => {
        const { target, relatedTarget } = details?.event || {}
        const isStepper = (el) =>
            el instanceof Node && stepperRef.current?.contains(el)
        if (
            !next &&
            details?.reason !== 'escape-key' &&
            (isStepper(target) || isStepper(relatedTarget))
        )
            return
        set('open')(next)
    }

    return (
        <div className={styles.bar}>
            <div className={styles.stepper} ref={stepperRef}>
                <BarButton
                    label="Previous Feature (Arrow-Left)"
                    icon="chevron-left"
                    tabIndex={TAB_INDEX}
                    onClick={() => onNavigate('previous')}
                />
                <BarButton
                    label="Next Feature (Arrow-Right)"
                    icon="chevron-right"
                    tabIndex={TAB_INDEX}
                    onClick={() => onNavigate('next')}
                />
            </div>
            <Popover
                open={open}
                onOpenChange={handleOpenChange}
                className={styles.card}
                aria-label="Feature navigation"
                trigger={
                    <button
                        type="button"
                        id="mainDescFeature"
                        className={styles.title}
                        tabIndex={TAB_INDEX}
                        title={`${feature.layerLabel}\n${feature.key}: ${feature.name}`}
                    >
                        <span
                            className={styles.strip}
                            style={{ '--feature-color': feature.color }}
                        />
                        <span className={styles.names}>
                            <span>{feature.layerLabel}</span>
                            <span className={styles.property}>
                                <strong>{feature.name}</strong>
                                <span>{feature.key}</span>
                            </span>
                        </span>
                        <i className="mdi mdi-chevron-down" />
                    </button>
                }
            >
                <FeatureCard
                    feature={feature}
                    getLayers={getLayers}
                    onNavigate={onNavigate}
                    onPan={onPan}
                />
            </Popover>
            {feature.links.length > 0 && (
                <Menu
                    align="start"
                    trigger={
                        <button
                            type="button"
                            className={styles.links}
                            tabIndex={TAB_INDEX}
                            aria-label={`Links (${feature.links.length})`}
                            title="Links"
                        >
                            <i className="mdi mdi-link-variant" />
                            <em>{feature.links.length}</em>
                        </button>
                    }
                >
                    {feature.links.map((link, i) => (
                        <Menu.Item key={i} onClick={() => openLink(link)}>
                            <span className={styles.linkName}>{link.name}</span>
                            <i className="mdi mdi-open-in-new" />
                        </Menu.Item>
                    ))}
                </Menu>
            )}
        </div>
    )
}

export default FeatureBar
