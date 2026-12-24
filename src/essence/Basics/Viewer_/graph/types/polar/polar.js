import meta from './polar.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

const COMPASS_16 = [
    'N', 'NNE', 'NE', 'ENE',
    'E', 'ESE', 'SE', 'SSE',
    'S', 'SSW', 'SW', 'WSW',
    'W', 'WNW', 'NW', 'NNW',
]

export function buildPolarOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const angleField = config.angleField || config.xField
    const valField = config.valueField || config.yField || null
    const sectorCount =
        Number.isFinite(Number(config.sectors)) && Number(config.sectors) >= 4
            ? Math.min(36, Math.round(Number(config.sectors)))
            : 16
    const activeIds = getActiveFeatureIdSet(selection, config)

    const sectorSize = 360 / sectorCount
    const labels =
        sectorCount === 16
            ? COMPASS_16
            : Array.from({ length: sectorCount }, (_, i) => `${Math.round(i * sectorSize)}°`)

    const buckets = labels.map((label) => ({
        label,
        value: 0,
        featureIds: [],
        hasActive: false,
    }))

    for (const row of rows) {
        const rawAngle = Number(getProp(row.values, angleField))
        if (!Number.isFinite(rawAngle)) continue
        const norm = ((rawAngle % 360) + 360) % 360
        const idx = Math.floor(((norm + sectorSize / 2) % 360) / sectorSize) % sectorCount
        const rawVal = valField ? Number(getProp(row.values, valField)) : 1
        const weight = Number.isFinite(rawVal) ? rawVal : 1
        buckets[idx].value += weight
        buckets[idx].featureIds.push(row.featureId)
        if (activeIds.has(row.featureId)) buckets[idx].hasActive = true
    }

    return {
        ...baseThemeOption(config),
        polar: {
            radius: '68%',
        },
        angleAxis: {
            type: 'category',
            data: labels,
            startAngle: 90,
            clockwise: true,
            axisLine: { lineStyle: { color: '#555' } },
            axisLabel: { color: '#bbb', fontSize: 10 },
        },
        radiusAxis: {
            axisLine: { lineStyle: { color: '#555' } },
            axisLabel: { color: '#999', fontSize: 10 },
            splitLine: { lineStyle: { color: '#2c2c2c' } },
        },
        series: [
            {
                name: valField || 'Count',
                type: 'bar',
                coordinateSystem: 'polar',
                data: buckets.map((b) => ({
                    value: Number(b.value.toFixed(4)),
                    featureIds: b.featureIds,
                    itemStyle: b.hasActive
                        ? { color: HIGHLIGHT_COLOR, borderColor: '#fff', borderWidth: 1.5 }
                        : undefined,
                })),
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildPolarOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
