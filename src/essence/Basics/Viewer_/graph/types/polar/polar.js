import meta from './polar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    toFiniteNumber,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
    getGraphThemeColors,
} from '../../GraphHelpers.js'

const COMPASS_16 = [
    'N', 'NNE', 'NE', 'ENE',
    'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW',
    'W', 'WNW', 'NW', 'NNW',
]

function resolveStackBand(val, stackBins) {
    if (val == null) return null
    for (let i = 0; i < stackBins.length; i++) {
        const edge = stackBins[i]
        const next = stackBins[i + 1]
        if (next === undefined) {
            if (val >= edge) return `${edge}+`
        } else if (val >= edge && val < next) {
            return `${edge}–${next}`
        }
    }
    return null
}

export function buildPolarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const angleField = config.angleField || config.xField
    const valField = config.valueField || config.yField || null
    const stackField = config.stackField || config.seriesField || null
    const stackBins = Array.isArray(config.stackBins) && config.stackBins.length >= 2
        ? config.stackBins.map(Number).filter(Number.isFinite)
        : null
    const parsedSectors = toFiniteNumber(config.sectors)
    const sectorCount =
        parsedSectors != null && parsedSectors >= 4
            ? Math.min(36, Math.round(parsedSectors))
            : 16
    const activeIds = getActiveFeatureIdSet(selection, config)

    const sectorSize = 360 / sectorCount
    const labels =
        sectorCount === 16
            ? COMPASS_16
            : Array.from({ length: sectorCount }, (_, i) => `${Math.round(i * sectorSize)}°`)

    // Center sector 0 ('N' / '0°') due north at 12 o'clock
    const startAngle = 90 + sectorSize / 2
    const aggMode = config.aggregate || 'sum'
    const barGap = config.touchingPetals ? 0 : undefined
    const radiusMax = toFiniteNumber(config.radiusMax)

    const finalizeCell = (cell, grandTotal) => {
        if (aggMode === 'mean') {
            return cell.count > 0 ? cell.value / cell.count : 0
        }
        if (aggMode === 'max') {
            return Number.isFinite(cell.max) ? cell.max : 0
        }
        if (aggMode === 'percent') {
            return grandTotal > 0 ? (cell.value / grandTotal) * 100 : 0
        }
        return cell.value
    }

    let series
    if (stackField) {
        const bandMap = new Map()
        const ensureBand = (bandName) => {
            if (!bandMap.has(bandName)) {
                bandMap.set(
                    bandName,
                    labels.map(() => ({
                        value: 0,
                        count: 0,
                        max: -Infinity,
                        featureIds: [],
                        hasActive: false,
                    }))
                )
            }
            return bandMap.get(bandName)
        }
        if (stackBins) {
            for (let i = 0; i < stackBins.length; i++) {
                const name =
                    stackBins[i + 1] !== undefined
                        ? `${stackBins[i]}–${stackBins[i + 1]}`
                        : `${stackBins[i]}+`
                ensureBand(name)
            }
        }

        let grandTotal = 0
        for (const row of rows) {
            const rawAngle = toFiniteNumber(getProp(row.values, angleField))
            if (rawAngle == null) continue
            const norm = ((rawAngle % 360) + 360) % 360
            const idx = Math.floor(((norm + sectorSize / 2) % 360) / sectorSize) % sectorCount
            const rawStack = getProp(row.values, stackField)
            let bandName = null
            if (stackBins) {
                bandName = resolveStackBand(toFiniteNumber(rawStack), stackBins)
            } else if (rawStack != null && String(rawStack).trim() !== '') {
                bandName = String(rawStack)
            }
            if (!bandName) continue
            const rawVal = valField ? toFiniteNumber(getProp(row.values, valField)) : 1
            if (valField && rawVal == null) continue
            const weight = rawVal != null ? rawVal : 1
            const cell = ensureBand(bandName)[idx]
            cell.value += weight
            cell.count += 1
            if (weight > cell.max) cell.max = weight
            grandTotal += weight
            cell.featureIds.push(row.featureId)
            if (activeIds.has(row.featureId)) cell.hasActive = true
        }

        series = Array.from(bandMap.entries()).map(([bandName, cells]) => ({
            name: bandName,
            type: 'bar',
            stack: 'polar-stack',
            barCategoryGap: barGap,
            coordinateSystem: 'polar',
            data: cells.map((b) => ({
                value: Number(finalizeCell(b, grandTotal).toFixed(4)),
                featureIds: b.featureIds,
                itemStyle: b.hasActive
                    ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                    : undefined,
            })),
        }))
    } else {
        const buckets = labels.map((label) => ({
            label,
            value: 0,
            count: 0,
            max: -Infinity,
            featureIds: [],
            hasActive: false,
        }))

        let grandTotal = 0
        for (const row of rows) {
            const rawAngle = toFiniteNumber(getProp(row.values, angleField))
            if (rawAngle == null) continue
            const norm = ((rawAngle % 360) + 360) % 360
            const idx = Math.floor(((norm + sectorSize / 2) % 360) / sectorSize) % sectorCount
            const rawVal = valField ? toFiniteNumber(getProp(row.values, valField)) : 1
            if (valField && rawVal == null) continue
            const weight = rawVal != null ? rawVal : 1
            buckets[idx].value += weight
            buckets[idx].count += 1
            if (weight > buckets[idx].max) buckets[idx].max = weight
            grandTotal += weight
            buckets[idx].featureIds.push(row.featureId)
            if (activeIds.has(row.featureId)) buckets[idx].hasActive = true
        }

        series = [
            {
                name: valField ? `${valField} (${aggMode})` : aggMode === 'percent' ? '%' : 'Count',
                type: 'bar',
                barCategoryGap: barGap,
                coordinateSystem: 'polar',
                data: buckets.map((b) => ({
                    value: Number(finalizeCell(b, grandTotal).toFixed(4)),
                    featureIds: b.featureIds,
                    itemStyle: b.hasActive
                        ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                        : undefined,
                })),
            },
        ]
    }

    const theme = getGraphThemeColors()
    return {
        ...baseThemeOption(config),
        legend:
            series.length > 1
                ? {
                      bottom: 6,
                      textStyle: { color: theme.text, fontSize: 10 },
                  }
                : undefined,
        polar: {
            radius: series.length > 1 ? '62%' : '68%',
        },
        angleAxis: {
            type: 'category',
            data: labels,
            startAngle,
            clockwise: true,
            axisLine: { lineStyle: { color: theme.axisLine } },
            axisLabel: { color: theme.axisLabel, fontSize: 10 },
        },
        radiusAxis: {
            max: radiusMax != null && radiusMax > 0 ? radiusMax : undefined,
            axisLine: { lineStyle: { color: theme.axisLine } },
            axisLabel: { color: theme.mutedText, fontSize: 10 },
            splitLine: { lineStyle: { color: theme.splitLine } },
        },
        series,
    }
}

const graphType = {
    ...meta,
    buildOption: buildPolarOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
