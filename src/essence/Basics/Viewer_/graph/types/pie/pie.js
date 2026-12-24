import meta from './pie.json'
import { getProp } from '../../GraphDataAdapters.js'
import {
    HIGHLIGHT_COLOR,
    baseThemeOption,
    getActiveFeatureIdSet,
    defaultResolveMatchIds,
} from '../../GraphHelpers.js'

export function buildPieOption(data, selection = {}, config = {}) {
    const rows = data?.rows || []
    const catField = config.categoryField || config.xField || config.seriesField
    const valField = config.valueField || config.yField || null
    const activeIds = getActiveFeatureIdSet(selection, config)

    const buckets = new Map()
    for (const row of rows) {
        const key = String(getProp(row.values, catField) ?? 'Other')
        const raw = valField ? Number(getProp(row.values, valField)) : 1
        const weight = Number.isFinite(raw) ? raw : 1
        if (!buckets.has(key)) {
            buckets.set(key, { name: key, value: 0, featureIds: [], hasActive: false })
        }
        const b = buckets.get(key)
        b.value += weight
        b.featureIds.push(row.featureId)
        if (activeIds.has(row.featureId)) b.hasActive = true
    }

    const slices = Array.from(buckets.values()).map((b) => ({
        name: b.name,
        value: Number(b.value.toFixed(4)),
        featureIds: b.featureIds,
        selected: b.hasActive,
        itemStyle: b.hasActive
            ? { borderColor: HIGHLIGHT_COLOR, borderWidth: 2.5 }
            : undefined,
    }))

    return {
        ...baseThemeOption(config),
        tooltip: {
            ...baseThemeOption(config).tooltip,
            trigger: 'item',
            formatter: '{b}: {c} ({d}%)',
        },
        legend: {
            type: 'scroll',
            bottom: 6,
            textStyle: { color: '#ccc', fontSize: 11 },
        },
        series: [
            {
                name: catField || 'Categories',
                type: 'pie',
                radius: config.donut === false ? '65%' : ['38%', '68%'],
                center: ['50%', '48%'],
                selectedMode: 'single',
                label: { color: '#ddd', fontSize: 11 },
                data: slices,
            },
        ],
    }
}

const graphType = {
    ...meta,
    buildOption: buildPieOption,
    resolveMatchIds: defaultResolveMatchIds,
}

export default graphType
