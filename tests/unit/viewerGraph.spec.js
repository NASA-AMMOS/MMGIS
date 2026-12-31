import { test, expect } from '@playwright/test'
import {
    getProp,
    getMapViewportBounds,
    geometryIntersectsBounds,
    selectScopedFeatures,
    applyTemporalFilter,
    featuresToRows,
    buildGeodatasetUrl,
    acquireGraphData,
} from '../../src/essence/Basics/Viewer_/graph/GraphDataAdapters.js'
import defaultGraphRegistry, {
    createGraphRegistry,
} from '../../src/essence/Basics/Viewer_/graph/GraphRegistry.js'
import {
    normalizeGraphSpec,
    layerGraphsToItems,
    isLayerCustomGraphsEnabled,
    isLayerGraphable,
} from '../../src/essence/Basics/Viewer_/graph/GraphConfig.js'
import {
    inspectLayerFields,
    evaluateChartCompatibility,
    buildDefaultConfigForType,
} from '../../src/essence/Basics/Viewer_/graph/GraphBuilder.js'
import {
    escapeCsvCell,
    findDatumIndicesByIds,
    getHoveredFeatureIdSet,
    groupAndAggregateRows,
} from '../../src/essence/Basics/Viewer_/graph/GraphHelpers.js'

const SAMPLE_FEATURES = [
    {
        type: 'Feature',
        id: 's1',
        geometry: { type: 'Point', coordinates: [-118.2, 34.1] },
        properties: {
            site_id: 'S1',
            taxon_id: 'bac_a',
            sol: 100,
            temp: 12.5,
            humidity: 40,
            time: '2026-01-01T00:00:00Z',
            end_time: '2026-01-02T00:00:00Z',
            metrics: { ph: 7.2 },
            spectra: [
                { wavelength: 400, reflectance: 0.1 },
                { wavelength: 500, reflectance: 0.4 },
            ],
        },
    },
    {
        type: 'Feature',
        id: 's2',
        geometry: { type: 'Point', coordinates: [-117.0, 35.0] },
        properties: {
            site_id: 'S2',
            taxon_id: 'arch_b',
            sol: 105,
            temp: 18.0,
            humidity: 25,
            time: '2026-01-05T00:00:00Z',
            end_time: '2026-01-06T00:00:00Z',
            metrics: { ph: 6.1 },
        },
    },
    {
        type: 'Feature',
        id: 's3',
        geometry: {
            type: 'LineString',
            coordinates: [
                [-120.0, 36.0],
                [-119.5, 36.5],
            ],
        },
        properties: {
            site_id: 'S3',
            taxon_id: 'bac_b',
            sol: 110,
            temp: 9.0,
            humidity: 60,
            time: '2026-01-10T00:00:00Z',
            end_time: '2026-01-11T00:00:00Z',
            metrics: { ph: 8.0 },
        },
    },
]

const SAMPLE_TREE = {
    id: 'root',
    name: 'LUCA',
    children: [
        {
            id: 'bacteria',
            name: 'Bacteria',
            children: [
                { id: 'bac_a', name: 'Bacillus A' },
                { id: 'bac_b', name: 'Bacillus B' },
            ],
        },
        {
            id: 'archaea',
            name: 'Archaea',
            children: [{ id: 'arch_b', name: 'Halobacterium B' }],
        },
    ],
}

test.describe('Viewer GraphDataAdapters', () => {
    test('getProp supports direct and nested dotted paths', () => {
        expect(getProp(SAMPLE_FEATURES[0].properties, 'temp')).toBe(12.5)
        expect(getProp(SAMPLE_FEATURES[0].properties, 'metrics.ph')).toBe(7.2)
        expect(getProp(SAMPLE_FEATURES[0].properties, 'missing.path')).toBeUndefined()
    })

    test('selectScopedFeatures handles feature, layer, and viewport scopes', () => {
        expect(
            selectScopedFeatures({
                scope: 'feature',
                activeFeature: SAMPLE_FEATURES[1],
                layerFeatures: SAMPLE_FEATURES,
            })
        ).toEqual([SAMPLE_FEATURES[1]])

        expect(
            selectScopedFeatures({
                scope: 'layer',
                activeFeature: SAMPLE_FEATURES[1],
                layerFeatures: SAMPLE_FEATURES,
            })
        ).toHaveLength(3)

        const bounds = { south: 33.5, west: -119.0, north: 34.5, east: -117.5 }
        const inView = selectScopedFeatures({
            scope: 'viewport',
            layerFeatures: SAMPLE_FEATURES,
            bounds,
        })
        expect(inView.map((f) => f.id)).toEqual(['s1'])
        expect(geometryIntersectsBounds(SAMPLE_FEATURES[2].geometry, {
            south: 35.8,
            west: -120.2,
            north: 36.2,
            east: -119.8,
        })).toBe(true)
    })

    test('applyTemporalFilter supports snapshot, range, and over-time modes', () => {
        const rows = featuresToRows(SAMPLE_FEATURES, { idField: 'site_id' })

        const snap = applyTemporalFilter(
            rows,
            { temporalMode: 'snapshot', timeField: 'time', endTimeField: 'end_time' },
            { currentTime: '2026-01-05T12:00:00Z' }
        )
        expect(snap.map((r) => r.featureId)).toEqual(['S2'])

        const range = applyTemporalFilter(
            rows,
            { temporalMode: 'range', timeField: 'time' },
            { startTime: '2026-01-01T00:00:00Z', endTime: '2026-01-06T00:00:00Z' }
        )
        expect(range.map((r) => r.featureId)).toEqual(['S1', 'S2'])

        const reversed = [...rows].reverse()
        const overTime = applyTemporalFilter(
            reversed,
            { temporalMode: 'over-time', timeField: 'time' },
            null
        )
        expect(overTime.map((r) => r.featureId)).toEqual(['S1', 'S2', 'S3'])
    })

    test('featuresToRows expands arrayProperty for per-feature spectra/profiles', () => {
        const rows = featuresToRows([SAMPLE_FEATURES[0]], {
            idField: 'site_id',
            arrayProperty: 'spectra',
        })
        expect(rows).toHaveLength(2)
        expect(rows[0].values.wavelength).toBe(400)
        expect(rows[1].values.reflectance).toBe(0.4)
        expect(rows[0].featureId).toBe('S1')
    })

    test('buildGeodatasetUrl encodes viewport, time range, and entity filter', () => {
        const url = buildGeodatasetUrl(
            {
                geodataset: 'rover_obs',
                scope: 'viewport',
                temporalMode: 'range',
                timeField: 'acq_time',
                limit: 500,
            },
            {
                rootPath: '/mmgis',
                bounds: { south: 1, west: 2, north: 3, east: 4 },
                timeState: {
                    startTime: '2026-01-01T00:00:00Z',
                    endTime: '2026-01-10T00:00:00Z',
                },
            }
        )
        expect(url).toContain('/mmgis/api/geodatasets/get?')
        expect(url).toContain('layer=rover_obs')
        expect(url).toContain('minx=2')
        expect(url).toContain('maxy=3')
        expect(url).toContain('starttime=2026-01-01T00%3A00%3A00Z')
        expect(url).toContain('startProp=acq_time')
        expect(url).toContain('limit=500')
    })

    test('acquireGraphData queries dataset search and geodataset', async () => {
        const calls = []
        const mockFetch = async (url, init) => {
            calls.push({ url, init })
            if (url.includes('/api/datasets/search')) {
                return {
                    ok: true,
                    json: async () => ({
                        status: 'success',
                        body: [{ properties: { site_id: 'S1', sol: 100, val: 42 } }],
                    }),
                }
            }
            if (url.includes('/api/geodatasets/get')) {
                return {
                    ok: true,
                    json: async () => ({
                        type: 'FeatureCollection',
                        features: SAMPLE_FEATURES,
                    }),
                }
            }
            if (url.includes('phylo.json')) {
                return {
                    ok: true,
                    json: async () => SAMPLE_TREE,
                }
            }
            return { ok: false, status: 404 }
        }

        const dsResult = await acquireGraphData(
            {
                source: 'dataset',
                sourceLayer: 'chem_table',
                scope: 'feature',
                joinKey: 'site_id',
                idField: 'site_id',
            },
            { activeFeature: SAMPLE_FEATURES[0], fetchFn: mockFetch }
        )
        expect(dsResult.kind).toBe('table')
        expect(dsResult.rows).toHaveLength(1)
        expect(dsResult.rows[0].values.val).toBe(42)

        const geoResult = await acquireGraphData(
            { source: 'geodataset', geodataset: 'stations', scope: 'layer' },
            { fetchFn: mockFetch }
        )
        expect(geoResult.rows).toHaveLength(3)
    })
})

test.describe('Viewer GraphRegistry', () => {
    test('builds valid ECharts options for line, scatter, bar, and custom registered types', () => {
        const registry = createGraphRegistry()
        const rows = featuresToRows(SAMPLE_FEATURES, { idField: 'site_id' })

        const lineOpt = registry.buildOption(
            'line',
            { kind: 'table', rows },
            { activeFeature: SAMPLE_FEATURES[0] },
            { xField: 'sol', yField: 'temp', idField: 'site_id', title: 'Temperature' }
        )
        expect(lineOpt.series[0].type).toBe('line')
        expect(lineOpt.series[0].data[0].symbolSize).toBe(11)
        expect(lineOpt.series[0].data[1].symbolSize).toBe(5)

        const scatterOpt = registry.buildOption(
            'scatter',
            { kind: 'table', rows },
            { activeFeature: SAMPLE_FEATURES[1] },
            { xField: 'temp', yField: 'humidity', idField: 'site_id' }
        )
        expect(scatterOpt.series[0].type).toBe('scatter')
        expect(scatterOpt.series[0].data[1].symbolSize).toBeGreaterThanOrEqual(14)

        const barOpt = registry.buildOption(
            'bar',
            { kind: 'table', rows },
            {},
            { xField: 'site_id', yFields: ['temp', 'humidity'], echartsOverrides: { animationDuration: 0 } }
        )
        expect(barOpt.series).toHaveLength(2)
        expect(barOpt.animationDuration).toBe(0)

        // Custom type registration
        registry.registerGraphType({
            id: 'radar-custom',
            buildOption: () => ({ series: [{ type: 'radar', data: [] }] }),
        })
        expect(registry.buildOption('radar-custom', {}, {}, {}).series[0].type).toBe(
            'radar'
        )
    })
})

test.describe('Viewer GraphConfig', () => {
    test('layerGraphsToItems normalizes variables.graphs entries', () => {
        const layerData = {
            variables: {
                graphs: [
                    { title: 'Temp Trend', chartType: 'line', xField: 'sol', yField: 'temp' },
                    { title: 'Depth Scatter', chartType: 'scatter', xField: 'sol', yField: 'humidity', scope: 'viewport' },
                ],
            },
        }
        const items = layerGraphsToItems(layerData, 'Samples')
        expect(items).toHaveLength(2)
        expect(items[0].type).toBe('graph')
        expect(items[0].name).toBe('Temp Trend')
        expect(items[0].config.scope).toBe('layer')
        expect(items[1].name).toBe('Depth Scatter')
        expect(items[1].config.source).toBe('geojson')
        expect(items[1].config.scope).toBe('viewport')

        expect(normalizeGraphSpec(null, 0, 'Samples')).toBeNull()
    })

    test('layerGraphsToItems auto-inherits time-enabled layer properties for line charts', () => {
        const layerData = {
            time: {
                enabled: true,
                startProp: 'timestamp',
                endProp: 'end_timestamp',
            },
            variables: {
                graphs: [{ title: 'Sensor Trend', chartType: 'line', yField: 'temp' }],
            },
        }
        const items = layerGraphsToItems(layerData, 'Weather')
        expect(items).toHaveLength(1)
        expect(items[0].config.timeField).toBe('timestamp')
        expect(items[0].config.endTimeField).toBe('end_timestamp')
        expect(items[0].config.xField).toBe('timestamp')
        expect(items[0].config.temporalMode).toBe('over-time')
        expect(items[0].config.layerTimeEnabled).toBe(true)
    })
})

test.describe('Extended Graph Types, Time-Series, and Comparison Groups', () => {
    test('registers all 9 standalone graph types with metadata and builds valid options', () => {
        const types = defaultGraphRegistry.listGraphTypes()
        const ids = types.map((t) => t.id)
        expect(ids).toEqual(
            expect.arrayContaining([
                'line',
                'scatter',
                'bar',
                'histogram',
                'boxplot',
                'heatmap',
                'parallel',
                'sunburst',
                'sankey',
            ])
        )
        expect(ids).not.toContain('pie')
        expect(ids).not.toContain('polar')
        expect(ids).not.toContain('radar')
        expect(ids).not.toContain('tree')
        expect(ids).not.toContain('image-overlay')
        for (const t of types) {
            expect(typeof t.label).toBe('string')
            expect(Array.isArray(t.supportedSources)).toBe(true)
            expect(Array.isArray(t.fields)).toBe(true)
        }

        const richRows = [
            {
                featureId: 'S1',
                values: {
                    site_id: 'S1',
                    cat: 'Basalt',
                    sub: 'Dark',
                    sol: 100,
                    temp: -40,
                    pressure: 720,
                    angle: 15,
                    x: 0.2,
                    y: 0.8,
                },
            },
            {
                featureId: 'S2',
                values: {
                    site_id: 'S2',
                    cat: 'Basalt',
                    sub: 'Light',
                    sol: 105,
                    temp: -25,
                    pressure: 735,
                    angle: 90,
                    x: 0.5,
                    y: 0.4,
                },
            },
            {
                featureId: 'S3',
                values: {
                    site_id: 'S3',
                    cat: 'Sandstone',
                    sub: 'Fine',
                    sol: 110,
                    temp: -10,
                    pressure: 750,
                    angle: 270,
                    x: 0.8,
                    y: 0.6,
                },
            },
        ]
        const data = { kind: 'table', rows: richRows }
        const sel = { activeFeature: SAMPLE_FEATURES[0] }

        const hist = defaultGraphRegistry.buildOption('histogram', data, sel, {
            valueField: 'temp',
            idField: 'site_id',
            bins: 3,
        })
        expect(hist.series[0].type).toBe('bar')
        expect(hist.xAxis.data).toHaveLength(3)
        expect(
            defaultGraphRegistry.resolveMatchIds(
                'histogram',
                { data: hist.series[0].data[0] },
                data,
                {}
            ).size
        ).toBeGreaterThan(0)

        const box = defaultGraphRegistry.buildOption('boxplot', data, sel, {
            categoryField: 'cat',
            valueField: 'temp',
            idField: 'site_id',
        })
        expect(box.series[0].type).toBe('boxplot')
        expect(box.xAxis.data).toEqual(['Basalt', 'Sandstone'])

        const heat = defaultGraphRegistry.buildOption('heatmap', data, sel, {
            xField: 'cat',
            yField: 'sub',
            valueField: 'temp',
        })
        expect(heat.series[0].type).toBe('heatmap')
        expect(heat.series[0].data).toHaveLength(3)

        const parallel = defaultGraphRegistry.buildOption('parallel', data, sel, {
            dimensions: ['sol', 'temp', 'pressure'],
            idField: 'site_id',
        })
        expect(parallel.series[0].type).toBe('parallel')
        expect(parallel.parallelAxis).toHaveLength(3)
    })

    test('line chart builds continuous time axis, sorts chronologically, and renders TimeControl markLine/markArea', () => {
        const unsortedRows = [
            { featureId: 'S3', values: { timestamp: '2026-01-03T00:00:00Z', temp: -15 } },
            { featureId: 'S1', values: { timestamp: '2026-01-01T00:00:00Z', temp: -40 } },
            { featureId: 'S2', values: { timestamp: '2026-01-02T00:00:00Z', temp: -28 } },
        ]
        const opt = defaultGraphRegistry.buildOption(
            'line',
            { kind: 'table', rows: unsortedRows },
            {
                timeState: {
                    startTime: '2026-01-01T12:00:00Z',
                    endTime: '2026-01-02T12:00:00Z',
                    currentTime: '2026-01-02T00:00:00Z',
                },
            },
            {
                xField: 'timestamp',
                timeField: 'timestamp',
                yField: 'temp',
                temporalMode: 'over-time',
            }
        )
        expect(opt.xAxis.type).toBe('time')
        const xs = opt.series[0].data.map((pt) => pt.value[0])
        expect(xs[0]).toBeLessThan(xs[1])
        expect(xs[1]).toBeLessThan(xs[2])
        expect(opt.series[0].markLine.data[0].xAxis).toBe(Date.parse('2026-01-02T00:00:00Z'))
        expect(opt.series[0].markArea.data[0][0].xAxis).toBe(Date.parse('2026-01-01T12:00:00Z'))
    })

    test('null/missing values are never coerced to 0 across scatter, parallel, and histogram', () => {
        const rows = [
            { featureId: 'B1', values: { wdir: null, wspd: '', wvht: null, pres: 1012 } },
            { featureId: 'B2', values: { wdir: 90, wspd: 12, wvht: 2.5, pres: 1018 } },
            { featureId: 'B3', values: { wdir: 0, wspd: 5, wvht: 0.4, pres: null } },
        ]
        const data = { kind: 'table', rows }

        const scatter = defaultGraphRegistry.buildOption('scatter', data, {}, {
            xField: 'wspd',
            yField: 'wvht',
        })
        expect(scatter.series[0].data).toHaveLength(2)

        const parallel = defaultGraphRegistry.buildOption('parallel', data, {}, {
            dimensions: ['wspd', 'wvht', 'pres'],
        })
        expect(parallel.series[0].data[0].value).toEqual([null, null, 1012])

        const hist = defaultGraphRegistry.buildOption('histogram', data, {}, {
            valueField: 'wvht',
            binWidth: 1,
        })
        const histTotal = hist.series[0].data.reduce((a, b) => a + b.value, 0)
        expect(histTotal).toBe(2)
    })

    test('featuresToRows injects $lon/$lat/$depth/$id virtual fields and buildHierarchyFromRows skips null ranks', async () => {
        const { featuresToRows, buildHierarchyFromRows } = await import(
            '../../src/essence/Basics/Viewer_/graph/GraphDataAdapters.js'
        )
        const features = [
            {
                type: 'Feature',
                id: 'eq-1',
                geometry: { type: 'Point', coordinates: [137.2, 37.5, 16.4] },
                properties: { mag: 7.5, kingdom: 'Animalia', class: null, species: 'Sp A' },
            },
            {
                type: 'Feature',
                id: 'eq-2',
                geometry: { type: 'Point', coordinates: [131.6, 31.8, 25.0] },
                properties: { mag: 7.1, kingdom: 'Animalia', class: 'Reptilia', species: 'Sp B' },
            },
        ]
        const rows = featuresToRows(features, { idField: '$id' })
        expect(rows[0].featureId).toBe('eq-1')
        expect(rows[0].values.$lon).toBe(137.2)
        expect(rows[0].values.$lat).toBe(37.5)
        expect(rows[0].values.$depth).toBe(16.4)
        expect(rows[0].values.$id).toBe('eq-1')

        const root = buildHierarchyFromRows(rows, {
            hierarchyFields: ['kingdom', 'class', 'species'],
            skipNullRanks: true,
        })
        expect(root.count).toBe(2)
        const animalia = root.children[0]
        // Sp A attaches directly under Animalia because class is null
        expect(animalia.children.map((c) => c.name).sort()).toEqual(['Reptilia', 'Sp A'])
    })

    test('bar groupBy aggregation, continuous visualMap centerAt: 0, sunburst, and sankey', () => {
        const rows = [
            { featureId: 'f1', values: { cat: 'CR', site: 'Isabela', val: 10, delta: -2.0, x: 1, y: 2 } },
            { featureId: 'f2', values: { cat: 'CR', site: 'Santa Cruz', val: 20, delta: 4.0, x: 2, y: 3 } },
            { featureId: 'f3', values: { cat: 'VU', site: 'Isabela', val: 5, delta: 0.5, x: 3, y: 4 } },
        ]
        const data = { kind: 'table', rows }

        const bar = defaultGraphRegistry.buildOption('bar', data, {}, {
            groupBy: 'cat',
            valueField: 'val',
            aggregate: 'mean',
        })
        expect(bar.xAxis.data).toEqual(['CR', 'VU'])
        expect(bar.series[0].data[0].value).toBe(15)
        expect(bar.series[0].data[0].featureIds).toEqual(['f1', 'f2'])

        const scatter = defaultGraphRegistry.buildOption('scatter', data, {}, {
            xField: 'x',
            yField: 'y',
            colorField: 'delta',
            centerAt: 0,
            units: { x: 'm/s', y: 'm', delta: '°C' },
        })
        expect(scatter.visualMap.min).toBe(-4)
        expect(scatter.visualMap.max).toBe(4)
        expect(scatter.xAxis.name).toBe('x (m/s)')

        const sunburst = defaultGraphRegistry.buildOption('sunburst', data, {}, {
            hierarchyFields: ['cat', 'site'],
        })
        expect(sunburst.series[0].type).toBe('sunburst')
        expect(sunburst.series[0].data).toHaveLength(2)

        const sankey = defaultGraphRegistry.buildOption('sankey', data, {}, {
            stageFields: ['cat', 'site'],
        })
        expect(sankey.series[0].type).toBe('sankey')
        expect(sankey.series[0].links).toHaveLength(3)

        // sunburst resolveMatchIds on tree data resolves descendant IDs
        const treeData = {
            kind: 'tree',
            root: {
                id: 'root',
                name: 'All',
                children: [{ id: 'cladeA', name: 'Clade A', children: [{ id: 'leaf1', name: 'L1', value: 1 }] }],
            },
        }
        const matched = defaultGraphRegistry.resolveMatchIds(
            'sunburst',
            { data: { id: 'cladeA', name: 'Clade A' } },
            treeData,
            {}
        )
        expect(matched.has('leaf1')).toBe(true)
    })

    test('GraphBuilder inspects fields, evaluates compatibility, and generates default configs', async () => {
        const fields = inspectLayerFields(SAMPLE_FEATURES)
        expect(fields.numeric).toEqual(expect.arrayContaining(['sol', 'temp', 'humidity']))
        expect(fields.categorical).toEqual(expect.arrayContaining(['site_id', 'taxon_id']))
        expect(fields.temporal).toEqual(expect.arrayContaining(['time', 'end_time']))

        const layerCompat = evaluateChartCompatibility({
            fields,
            scope: 'layer',
            hasFeature: false,
            isTemporal: true,
        })
        const scatterLayer = layerCompat.find((c) => c.id === 'scatter')
        const lineLayer = layerCompat.find((c) => c.id === 'line')
        expect(scatterLayer.status).toBe('ideal')
        expect(lineLayer.status).toBe('ideal')

        const fieldsNoArray = { ...fields, array: [], rowSources: [] }
        const featureCompat = evaluateChartCompatibility({
            fields: fieldsNoArray,
            scope: 'feature',
            hasFeature: true,
            isTemporal: false,
        })
        expect(featureCompat.find((c) => c.id === 'scatter').status).toBe('disabled')
        expect(featureCompat.find((c) => c.id === 'histogram').status).toBe('disabled')
        expect(featureCompat.find((c) => c.id === 'parallel').status).toBe('disabled')

        // When a feature has an arrayProperty (spectra), scatter/line remain valid on feature scope
        const featureWithArrayCompat = evaluateChartCompatibility({
            fields,
            scope: 'feature',
            hasFeature: true,
            isTemporal: false,
        })
        expect(featureWithArrayCompat.find((c) => c.id === 'scatter').status).not.toBe('disabled')

        const scatterCfg = buildDefaultConfigForType('scatter', fields, { scope: 'layer' })
        expect(scatterCfg.type).toBe('scatter')
        expect(scatterCfg.chartType).toBe('scatter')
        expect(scatterCfg.source).toBe('geojson')
        expect(scatterCfg.xField).toBeTruthy()
        expect(scatterCfg.yField).toBeTruthy()

        const acquired = await acquireGraphData(scatterCfg, {
            activeFeature: null,
            layerFeatures: SAMPLE_FEATURES,
        })
        expect(acquired.kind).toBe('table')
        expect(acquired.rows.length).toBe(SAMPLE_FEATURES.length)

        const lineCfg = buildDefaultConfigForType('line', fields, { scope: 'layer' })
        expect(lineCfg.chartType).toBe('line')
        expect(lineCfg.source).toBe('geojson')
        expect(lineCfg.temporalMode).toBe('over-time')
        expect(lineCfg.xField).toBe('time')
    })

    test('expands $coord_properties, _dataset.results, and detects rowSources in inspectLayerFields', () => {
        const traverseFeature = {
            type: 'Feature',
            properties: { id: 'line-1', name: 'Traverse Alpha' },
            _coord_properties: ['longitude', 'latitude', 'elevation', 'index', 'heading'],
            geometry: {
                type: 'LineString',
                coordinates: [
                    [-122.4, 37.87, 125, 0, 45],
                    [-122.39, 37.865, 130, 1, 90],
                    [-122.38, 37.86, 98, 2, 135],
                ],
            },
        }

        const coordRows = featuresToRows([traverseFeature], {
            arrayProperty: '$coord_properties',
        })
        expect(coordRows).toHaveLength(3)
        expect(coordRows[0].values.elevation).toBe(125)
        expect(coordRows[1].values.heading).toBe(90)
        expect(coordRows[2].values.$vertexIndex).toBe(2)

        const coordFields = inspectLayerFields([traverseFeature], null, {
            arrayProperty: '$coord_properties',
        })
        expect(coordFields.rowSources.some((r) => r.id === '$coord_properties')).toBe(true)
        expect(coordFields.numeric).toContain('elevation')
        expect(coordFields.numeric).toContain('heading')

        const datasetFeature = {
            type: 'Feature',
            properties: {
                name: 'Borehole A',
                _dataset: {
                    prop: 'Borehole Assay Logs',
                    results: [
                        { sample_depth_m: '2', porosity_pct: '18.4' },
                        { sample_depth_m: '5', porosity_pct: '21.0' },
                    ],
                },
            },
            geometry: { type: 'Point', coordinates: [-122.47, 37.82] },
        }

        const dsRows = featuresToRows([datasetFeature], {
            arrayProperty: '_dataset.results',
        })
        expect(dsRows).toHaveLength(2)
        expect(dsRows[1].values.porosity_pct).toBe('21.0')

        const dsFields = inspectLayerFields([datasetFeature], null, {
            arrayProperty: '_dataset.results',
        })
        expect(dsFields.rowSources.some((r) => r.id === '_dataset.results' && r.populated)).toBe(true)
        expect(dsFields.numeric).toContain('sample_depth_m')
        expect(dsFields.numeric).toContain('porosity_pct')
    })

    test('numeric string X values infer value axis and includeZero only affects Y axis', () => {
        const rows = [
            { featureId: '1', values: { depth: '2', porosity: '18.4' } },
            { featureId: '2', values: { depth: '12.5', porosity: '21.0' } },
            { featureId: '3', values: { depth: '35', porosity: '14.2' } },
        ]
        const optScaled = defaultGraphRegistry.buildOption(
            'line',
            { kind: 'table', rows },
            {},
            { xField: 'depth', yField: 'porosity' }
        )
        expect(optScaled.xAxis.type).toBe('value')
        expect(optScaled.xAxis.scale).toBe(true)
        expect(optScaled.yAxis.scale).toBe(true)

        const optIncludeZero = defaultGraphRegistry.buildOption(
            'scatter',
            { kind: 'table', rows },
            {},
            { xField: 'depth', yField: 'porosity', includeZero: true }
        )
        expect(optIncludeZero.xAxis.scale).toBe(true)
        expect(optIncludeZero.yAxis.scale).toBeUndefined()
    })

    test('GraphBuilder defaults produce valid options for bar, boxplot, parallel, and heatmap', () => {
        const features = [
            {
                type: 'Feature',
                properties: {
                    id: 1,
                    rock: 'Basalt',
                    grade: 'High',
                    fe: 12.4,
                    si: 48.2,
                    al: 14.1,
                    mg: 6.8,
                },
                geometry: { type: 'Point', coordinates: [-122.4, 37.8] },
            },
            {
                type: 'Feature',
                properties: {
                    id: 2,
                    rock: 'Granite',
                    grade: 'Low',
                    fe: 3.1,
                    si: 71.0,
                    al: 13.5,
                    mg: 1.2,
                },
                geometry: { type: 'Point', coordinates: [-122.5, 37.9] },
            },
            {
                type: 'Feature',
                properties: {
                    id: 3,
                    rock: 'Basalt',
                    grade: 'Medium',
                    fe: 10.2,
                    si: 49.5,
                    al: 14.9,
                    mg: 7.1,
                },
                geometry: { type: 'Point', coordinates: [-122.3, 37.7] },
            },
        ]
        const fields = inspectLayerFields(features)
        const rows = featuresToRows(features, {})
        const data = { kind: 'table', rows }

        const barCfg = buildDefaultConfigForType('bar', fields)
        expect(barCfg.aggregate).toBe('sum')
        expect(barCfg.yField).not.toBe('id')
        const barOpt = defaultGraphRegistry.buildOption('bar', data, {}, barCfg)
        expect(barOpt.series[0].data.some((d) => d.value > 3)).toBe(true)

        const boxOpt = defaultGraphRegistry.buildOption(
            'boxplot',
            data,
            {},
            { groupBy: 'rock', valueField: 'fe' }
        )
        expect(boxOpt.xAxis.data).toEqual(['Basalt', 'Granite'])

        const parCfg = buildDefaultConfigForType('parallel', fields)
        const parOpt = defaultGraphRegistry.buildOption('parallel', data, {}, parCfg)
        expect(parOpt.parallelAxis.length).toBeGreaterThanOrEqual(3)

        const heatOpt = defaultGraphRegistry.buildOption(
            'heatmap',
            data,
            {},
            { xField: 'rock', yField: 'grade', valueField: '' }
        )
        expect(heatOpt.series[0].data.length).toBe(3)
    })

    test('getMapViewportBounds uses live container rect so right-edge features are included, and handles ±360 wrapping', () => {
        // Simulate a Leaflet map whose cached getBounds() is narrower than the
        // live DOM container width (e.g. right after panel/splitter resize)
        const mockMap = {
            getContainer: () => ({
                getBoundingClientRect: () => ({ width: 1000, height: 600 }),
            }),
            containerPointToLatLng: ([x, y]) => ({
                lat: y === 0 ? 38.0 : 37.0,
                lng: -123.0 + (x / 1000) * 2.0, // live east = -121.0
            }),
            getBounds: () => ({
                getSouth: () => 37.0,
                getNorth: () => 38.0,
                getWest: () => -123.0,
                getEast: () => -121.5, // stale east would drop feature at -121.2
            }),
        }
        const bounds = getMapViewportBounds(mockMap)
        expect(bounds).toEqual({
            south: 37.0,
            north: 38.0,
            west: -123.0,
            east: -121.0,
        })

        const rightEdgeFeature = {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-121.2, 37.5] },
            properties: { name: 'Right Edge' },
        }
        expect(geometryIntersectsBounds(rightEdgeFeature.geometry, bounds)).toBe(true)

        // Wrapped world copy (+360° east)
        const wrappedBounds = { south: 37.0, north: 38.0, west: 237.0, east: 239.0 }
        expect(
            geometryIntersectsBounds(rightEdgeFeature.geometry, wrappedBounds)
        ).toBe(true)
    })

    test('layerGraphsToItems omits graphs with enabled: false and keeps default/true graphs', () => {
        const items = layerGraphsToItems(
            {
                variables: {
                    graphs: [
                        { id: 'g1', title: 'Visible Default', chartType: 'line' },
                        { id: 'g2', title: 'Disabled Graph', chartType: 'scatter', enabled: false },
                        { id: 'g3', title: 'Enabled Graph', chartType: 'bar', enabled: true },
                    ],
                },
            },
            'TestLayer'
        )
        expect(items.map((i) => i.graphId)).toEqual(['g1', 'g3'])
    })

    test('isLayerCustomGraphsEnabled and isLayerGraphable gate custom graphs and preset-only layers', () => {
        const plainLayer = { name: 'Plain', type: 'vector', variables: {} }
        expect(isLayerCustomGraphsEnabled(plainLayer)).toBe(false)
        expect(isLayerGraphable(plainLayer, 'Plain')).toBe(false)

        const customOnlyLayer = {
            name: 'CustomOnly',
            type: 'vector',
            variables: { customGraphsEnabled: true },
        }
        expect(isLayerCustomGraphsEnabled(customOnlyLayer)).toBe(true)
        expect(isLayerGraphable(customOnlyLayer, 'CustomOnly')).toBe(true)

        const presetOnlyLayer = {
            name: 'PresetOnly',
            type: 'vector',
            variables: {
                graphs: [{ id: 'p1', title: 'Preset', chartType: 'line' }],
            },
        }
        expect(isLayerCustomGraphsEnabled(presetOnlyLayer)).toBe(false)
        expect(isLayerGraphable(presetOnlyLayer, 'PresetOnly')).toBe(true)

        const disabledPresetOnly = {
            name: 'DisabledPreset',
            type: 'vector',
            variables: {
                graphs: [
                    {
                        id: 'p2',
                        title: 'Disabled',
                        chartType: 'line',
                        enabled: false,
                    },
                ],
            },
        }
        expect(isLayerGraphable(disabledPresetOnly, 'DisabledPreset')).toBe(
            false
        )
    })

    test('buildDefaultConfigForType preserves saved options and object dimensions on same type', () => {
        const fields = inspectLayerFields(SAMPLE_FEATURES)
        const scatterBase = {
            chartType: 'scatter',
            xField: 'temp',
            yField: 'pressure',
            invertX: true,
            sizeField: 'elev',
            yType: 'log',
            referenceY: 50,
            enableBrush: true,
        }
        const rebuiltScatter = buildDefaultConfigForType('scatter', fields, scatterBase)
        expect(rebuiltScatter.invertX).toBe(true)
        expect(rebuiltScatter.sizeField).toBe('elev')
        expect(rebuiltScatter.yType).toBe('log')
        expect(rebuiltScatter.referenceY).toBe(50)
        expect(rebuiltScatter.enableBrush).toBe(true)

        const histBase = { chartType: 'histogram', valueField: 'temp', bins: 15, statLine: 'both' }
        const rebuiltHist = buildDefaultConfigForType('histogram', fields, histBase)
        expect(rebuiltHist.bins).toBe(15)
        expect(rebuiltHist.statLine).toBe('both')

        const parallelBase = {
            chartType: 'parallel',
            dimensions: [
                { field: 'temp', inverse: true, min: 0, max: 30 },
                { field: 'pressure', type: 'log' },
            ],
            lineOpacity: 0.4,
        }
        const rebuiltParallel = buildDefaultConfigForType('parallel', fields, parallelBase)
        expect(rebuiltParallel.dimensions[0]).toMatchObject({ field: 'temp', inverse: true })
        expect(rebuiltParallel.dimensions[1]).toMatchObject({ field: 'pressure', type: 'log' })
        expect(rebuiltParallel.lineOpacity).toBe(0.4)
    })

    test('fixes Heatmap Count aggregation, Boxplot Split By + Tukey outliers, and Parallel labelField', () => {
        const rows = [
            { featureId: '1', values: { cat: 'A', grp: 'G1', x: 1, y: 10, lbl: 'Alpha' } },
            { featureId: '2', values: { cat: 'A', grp: 'G1', x: 1, y: 12, lbl: 'Beta' } },
            { featureId: '3', values: { cat: 'A', grp: 'G1', x: 1, y: 14, lbl: 'Gamma' } },
            { featureId: '4', values: { cat: 'A', grp: 'G1', x: 1, y: 15, lbl: 'Delta' } },
            { featureId: '5', values: { cat: 'A', grp: 'G1', x: 1, y: 100, lbl: 'Outlier' } },
            { featureId: '6', values: { cat: 'A', grp: 'G2', x: 2, y: 20, lbl: 'Zeta' } },
            { featureId: '7', values: { cat: 'B', grp: 'G2', x: 2, y: 25, lbl: 'Eta' } },
        ]
        const data = { kind: 'tabular', rows }

        // Heatmap Count aggregates duplicate (cat, grp) pairs into a single cell with count=5
        const hmOpt = defaultGraphRegistry.buildOption('heatmap', data, {}, {
            xField: 'cat',
            yField: 'grp',
            showLabels: true,
        })
        const cellAG1 = hmOpt.series[0].data.find((d) => d.featureIds.length === 5)
        expect(cellAG1).toBeTruthy()
        expect(cellAG1.value[2]).toBe(5)
        expect(hmOpt.series[0].label.show).toBe(true)

        // Boxplot Split By creates 2 boxplot series + Tukey outlier scatter series
        const bpOpt = defaultGraphRegistry.buildOption('boxplot', data, {}, {
            groupBy: 'cat',
            valueField: 'y',
            seriesField: 'grp',
            showOutliers: true,
            showCounts: true,
            horizontal: true,
        })
        const bpSeries = bpOpt.series.filter((s) => s.type === 'boxplot')
        expect(bpSeries.length).toBe(2)
        const outlierSeries = bpOpt.series.find((s) => s.name === 'Outliers')
        expect(outlierSeries).toBeTruthy()
        expect(outlierSeries.data.length).toBeGreaterThanOrEqual(1)
        expect(bpOpt.yAxis.type).toBe('category')
        expect(bpOpt.yAxis.axisLabel.formatter('A')).toContain('(n=')

        // Parallel wires labelField, per-axis log, and lineOpacity
        const parOpt = defaultGraphRegistry.buildOption('parallel', data, {}, {
            dimensions: [
                { field: 'x', type: 'log' },
                { field: 'y', inverse: true },
            ],
            labelField: 'lbl',
            lineOpacity: 0.45,
            inactiveOpacity: 0.1,
        })
        expect(parOpt.parallelAxis[0].type).toBe('log')
        expect(parOpt.parallelAxis[1].inverse).toBe(true)
        expect(parOpt.series[0].inactiveOpacity).toBe(0.1)
        expect(parOpt.series[0].data[0].name).toBe('Alpha')
    })

    test('supports recommended ECharts options across Line, Bar, Histogram, Sunburst, and Sankey', () => {
        const rows = [
            { featureId: '1', values: { x: 1, y1: 10, y2: 100, c1: 'A', c2: 'X', c3: 'P', ang: 10, mag: 5 } },
            { featureId: '2', values: { x: 2, y1: 20, y2: 200, c1: 'B', c2: 'Y', c3: 'Q', ang: 90, mag: 15 } },
            { featureId: '3', values: { x: 3, y1: 30, y2: 300, c1: 'C', c2: 'X', c3: 'P', ang: 180, mag: 25 } },
            { featureId: '4', values: { x: 4, y1: 40, y2: 400, c1: 'D', c2: 'Z', c3: 'R', ang: 270, mag: 10 } },
        ]
        const data = { kind: 'tabular', rows }

        const lineOpt = defaultGraphRegistry.buildOption('line', data, {}, {
            xField: 'x',
            yField: 'y1',
            yFields: ['y1', 'y2'],
            dualYAxis: true,
            connectNulls: true,
            step: 'middle',
            sampling: 'lttb',
            referenceY: 25,
        })
        expect(Array.isArray(lineOpt.yAxis)).toBe(true)
        expect(lineOpt.yAxis.length).toBe(2)
        expect(lineOpt.series[1].yAxisIndex).toBe(1)
        expect(lineOpt.series[0].connectNulls).toBe(true)
        expect(lineOpt.series[0].step).toBe('middle')
        expect(lineOpt.series[0].sampling).toBe('lttb')

        const barOpt = defaultGraphRegistry.buildOption('bar', data, {}, {
            groupBy: 'c1',
            yField: 'y1',
            sortBy: 'valueDesc',
            topN: 2,
            horizontal: true,
            showLabels: true,
            enableBrush: true,
        })
        expect(barOpt.yAxis.data).toEqual(['D', 'C'])
        expect(barOpt.series[0].label.show).toBe(true)
        expect(barOpt.brush).toBeTruthy()

        const histOpt = defaultGraphRegistry.buildOption('histogram', data, {}, {
            valueField: 'y1',
            statLine: 'both',
            enableBrush: true,
        })
        expect(histOpt.series[0].markLine.data.length).toBe(2)
        expect(histOpt.brush).toBeTruthy()

        const skOpt = defaultGraphRegistry.buildOption('sankey', data, {}, {
            stageFields: ['c1', 'c2', 'c3'],
            orient: 'vertical',
            linkColor: 'source',
            maxNodesPerStage: 10,
        })
        expect(skOpt.series[0].orient).toBe('vertical')
        expect(skOpt.series[0].lineStyle.color).toBe('source')
        expect(typeof skOpt.tooltip.formatter).toBe('function')
        const edgeTip = skOpt.tooltip.formatter({
            dataType: 'edge',
            value: 1,
            data: { source: '0:A', target: '1:X' },
        })
        expect(edgeTip).toContain('A → X')
        expect(edgeTip).not.toContain('0:A')
    })

    test('horizontal bar/boxplot maps Ref Y to xAxis and invertX/Y to visual axes', () => {
        const data = {
            kind: 'table',
            rows: [
                { featureId: '1', values: { g: 'Low', v: 10 } },
                { featureId: '2', values: { g: 'High', v: 50 } },
                { featureId: '3', values: { g: 'Mid', v: 25 } },
            ],
        }
        const barOpt = defaultGraphRegistry.buildOption('bar', data, {}, {
            groupBy: 'g',
            yField: 'v',
            aggregate: 'sum',
            horizontal: true,
            referenceY: 20,
            invertX: true,
            invertY: false,
        })
        expect(barOpt.xAxis.inverse).toBe(true)
        expect(barOpt.yAxis.inverse).toBe(false)
        expect(barOpt.series[0].markLine.data[0].xAxis).toBe(20)
        expect(barOpt.series[0].markLine.data[0].yAxis).toBeUndefined()
    })

    test('$coord_properties uses per-vertex IDs and filters viewport by vertex coordinates', async () => {
        const transect = {
            type: 'Feature',
            id: 't1',
            geometry: {
                type: 'LineString',
                coordinates: [
                    [-122.5, 37.8, -10],
                    [-122.9, 37.6, -50],
                ],
            },
            properties: {
                zone: 'Shallow',
                coord_properties: {
                    depth_m: [10, 50],
                    sst_c: [14.2, 11.8],
                },
            },
        }
        const rows = featuresToRows([transect], {
            arrayProperty: '$coord_properties',
            idField: 'zone',
        })
        expect(rows.length).toBe(2)
        expect(rows[0].featureId).toBe('Shallow::0')
        expect(rows[0].parentFeatureId).toBe('Shallow')
        expect(rows[0].vertexIndex).toBe(0)
        expect(rows[1].featureId).toBe('Shallow::1')

        const acquired = await acquireGraphData(
            {
                source: 'geojson',
                scope: 'viewport',
                arrayProperty: '$coord_properties',
                idField: 'zone',
            },
            {
                layerFeatures: [transect],
                bounds: {
                    west: -122.6,
                    east: -122.4,
                    south: 37.7,
                    north: 37.9,
                },
            }
        )
        expect(acquired.rows.length).toBe(1)
        expect(acquired.rows[0].featureId).toBe('Shallow::0')
        expect(acquired.totalCount).toBe(2)
    })

    test('dataset adapter caches download, skips empty viewport, maps featureJoinKey, and inspects dataset columns', async () => {
        let fetchCount = 0
        const mockFetch = async (url) => {
            fetchCount++
            if (url.includes('/api/datasets/download')) {
                return {
                    ok: true,
                    json: async () => ({
                        status: 'success',
                        body: [
                            { phylum_col: 'Mollusca', depth_m: 12, sst_c: 13.5 },
                            { phylum_col: 'Arthropoda', depth_m: 45, sst_c: 11.2 },
                        ],
                    }),
                }
            }
            return { ok: true, json: async () => ({ status: 'success', body: [] }) }
        }
        const datasetCache = new Map()
        const features = [
            {
                type: 'Feature',
                geometry: { type: 'Point', coordinates: [-122.5, 37.8] },
                properties: { station_phylum: 'Mollusca' },
            },
        ]
        const config = {
            source: 'dataset',
            scope: 'viewport',
            dataset: 'cas_ds',
            joinKey: 'phylum_col',
            featureJoinKey: 'station_phylum',
        }

        // Empty viewport -> 0 fetches
        const emptyRes = await acquireGraphData(config, {
            layerFeatures: features,
            bounds: { west: 0, east: 1, south: 0, north: 1 },
            fetchFn: mockFetch,
            datasetCache,
        })
        expect(fetchCount).toBe(0)
        expect(emptyRes.rows.length).toBe(0)

        // Matching viewport -> 1 fetch, cached on second call
        const vp = { west: -123, east: -122, south: 37, north: 38 }
        const res1 = await acquireGraphData(config, {
            layerFeatures: features,
            bounds: vp,
            fetchFn: mockFetch,
            datasetCache,
        })
        expect(fetchCount).toBe(1)
        expect(res1.rows.length).toBe(1)
        expect(res1.rows[0].featureId).toBe('Mollusca')
        expect(res1.totalCount).toBe(2)
        expect(res1.allRows.length).toBe(2)

        const res2 = await acquireGraphData(config, {
            layerFeatures: features,
            bounds: vp,
            fetchFn: mockFetch,
            datasetCache,
        })
        expect(fetchCount).toBe(1)
        expect(res2.rows.length).toBe(1)

        // inspectLayerFields uses datasetRows when source === 'dataset'
        const inspected = inspectLayerFields(features, null, {
            source: 'dataset',
            datasetRows: res1.allRows,
        })
        expect(inspected.numeric).toContain('depth_m')
        expect(inspected.numeric).toContain('sst_c')
        expect(inspected.numeric).not.toContain('$lon')

        // buildDefaultConfigForType preserves join keys across chart-type switches
        const switched = buildDefaultConfigForType('bar', inspected, {
            chartType: 'scatter',
            source: 'dataset',
            dataset: 'cas_ds',
            joinKey: 'phylum_col',
            featureJoinKey: 'station_phylum',
            idField: 'phylum_col',
        })
        expect(switched.joinKey).toBe('phylum_col')
        expect(switched.featureJoinKey).toBe('station_phylum')
        expect(switched.idField).toBe('phylum_col')
    })
})

test.describe('Viewer graph defaults', () => {
    test('bar without an aggregate averages the value field, as Configure shows', () => {
        const rows = [
            { featureId: 'a', values: { g: 'x', v: 2 } },
            { featureId: 'b', values: { g: 'x', v: 4 } },
            { featureId: 'c', values: { g: 'y', v: 10 } },
        ]
        const byName = Object.fromEntries(
            groupAndAggregateRows(rows, 'g', 'v', null).map((b) => [b.name, b.value])
        )
        expect(byName).toEqual({ x: 3, y: 10 })
        const counts = Object.fromEntries(
            groupAndAggregateRows(rows, 'g', null, null).map((b) => [b.name, b.value])
        )
        expect(counts).toEqual({ x: 2, y: 1 })
    })
})

test.describe('Viewer graph tooltips', () => {
    const PAYLOAD = '<img src=x onerror="alert(1)">'
    const rows = [
        { featureId: 'f1', values: { cat: PAYLOAD, site: `${PAYLOAD}A`, name: PAYLOAD, x: 1, y: 2, t: '2024-01-01T00:00:00Z' } },
        { featureId: 'f2', values: { cat: `${PAYLOAD}B`, site: `${PAYLOAD}C`, name: PAYLOAD, x: 2, y: 3, t: '2024-01-02T00:00:00Z' } },
    ]
    const data = { kind: 'table', rows }
    const paramSets = [
        { name: PAYLOAD, seriesName: PAYLOAD, marker: '', value: [PAYLOAD, PAYLOAD, PAYLOAD], data: { name: PAYLOAD, value: [PAYLOAD, PAYLOAD, PAYLOAD] }, axisValueLabel: PAYLOAD },
        { name: PAYLOAD, dataType: 'edge', value: 1, data: { source: `0:${PAYLOAD}`, target: `1:${PAYLOAD}`, name: PAYLOAD, value: PAYLOAD } },
    ]
    const cases = {
        scatter: { xField: 'x', yField: 'y', labelField: 'name', seriesField: 'cat', xLabel: PAYLOAD, yLabel: PAYLOAD },
        line: { xField: 'x', yField: 'y', seriesField: 'cat', xLabel: PAYLOAD, yLabel: PAYLOAD },
        parallel: { dimensions: [{ field: 'x', label: PAYLOAD }, 'y'], labelField: 'name' },
        sunburst: { hierarchyFields: ['cat', 'site'], sizeLabel: PAYLOAD, colorLabel: PAYLOAD },
        sankey: { stageFields: ['cat', 'site'], valueField: PAYLOAD },
    }

    for (const [chartType, config] of Object.entries(cases)) {
        test(`${chartType} tooltip escapes data and config values`, () => {
            const option = defaultGraphRegistry.buildOption(chartType, data, {}, config)
            const formatter = option.tooltip?.formatter
            expect(typeof formatter).toBe('function')
            for (const params of paramSets) {
                for (const input of [params, [params]]) {
                    const html = String(formatter(input))
                    expect(html).not.toContain('<img')
                    expect(html).not.toContain('onerror="')
                }
            }
        })
    }
})

test.describe('Viewer graph map-hover lookup', () => {
    const series = [
        {
            data: [
                { value: [1, 2], featureId: 'a' },
                { value: [3, 4], featureId: 'b::2' },
                [5, 6],
            ],
        },
        { data: [{ value: 3, featureIds: ['a', 'c'] }, { value: 1 }] },
        { type: 'custom' },
    ]

    test('finds single-feature and aggregated data items', () => {
        expect(findDatumIndicesByIds(series, new Set(['a']))).toEqual([
            { seriesIndex: 0, dataIndex: [0] },
            { seriesIndex: 1, dataIndex: [0] },
        ])
    })

    test('matches vertex ids and numeric ids', () => {
        const ids = getHoveredFeatureIdSet({
            hoveredFeature: { id: 'b', properties: { _vertexIndex: 2 } },
        })
        expect(findDatumIndicesByIds(series, ids)).toEqual([
            { seriesIndex: 0, dataIndex: [1] },
        ])
        expect(
            findDatumIndicesByIds(
                [{ data: [{ featureId: 7 }] }],
                new Set(['7'])
            )
        ).toEqual([{ seriesIndex: 0, dataIndex: [0] }])
    })

    test('returns nothing for empty or unknown ids', () => {
        expect(findDatumIndicesByIds(series, new Set())).toEqual([])
        expect(findDatumIndicesByIds(series, new Set(['zzz']))).toEqual([])
        expect(findDatumIndicesByIds(undefined, new Set(['a']))).toEqual([])
    })
})

test.describe('Viewer graph CSV export sanitization', () => {
    test('neutralizes spreadsheet formula prefixes while preserving numeric values', () => {
        expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)")
        expect(escapeCsvCell('+CMD|calc!A0')).toBe("'+CMD|calc!A0")
        expect(escapeCsvCell('-2+3')).toBe("'-2+3")
        expect(escapeCsvCell('@HYPERLINK("http://x")')).toBe(
            `"'@HYPERLINK(""http://x"")"`
        )
        expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1")
        expect(escapeCsvCell(-118.24)).toBe('-118.24')
        expect(escapeCsvCell('-118.24')).toBe('-118.24')
        expect(escapeCsvCell('-.25')).toBe('-.25')
        expect(escapeCsvCell('+4.')).toBe('+4.')
        expect(escapeCsvCell('+3.5e2')).toBe('+3.5e2')
        expect(escapeCsvCell('plain, text')).toBe('"plain, text"')
    })
})

test.describe('Viewer geodataset feature scope guard', () => {
    test('does not fetch full geodataset when feature scope lacks an idField value', async () => {
        let fetchCalls = 0
        const mockFetch = async () => {
            fetchCalls++
            return { ok: true, json: async () => ({ features: SAMPLE_FEATURES }) }
        }

        const missingIdRes = await acquireGraphData(
            {
                source: 'geodataset',
                geodataset: 'rover_obs',
                scope: 'feature',
                idField: 'missing_key',
            },
            { activeFeature: SAMPLE_FEATURES[0], fetchFn: mockFetch }
        )
        expect(fetchCalls).toBe(0)
        expect(missingIdRes.rows).toEqual([])

        const noIdFieldRes = await acquireGraphData(
            {
                source: 'geodataset',
                geodataset: 'rover_obs',
                scope: 'feature',
            },
            { activeFeature: SAMPLE_FEATURES[0], fetchFn: mockFetch }
        )
        expect(fetchCalls).toBe(0)
        expect(noIdFieldRes.rows).toHaveLength(1)
        expect(noIdFieldRes.rows[0].values.site_id).toBe('S1')
    })

    test('reads deferred _geodataset.results properties and idField in feature scope', async () => {
        const requestedUrls = []
        const mockFetch = async (url) => {
            requestedUrls.push(url)
            return { ok: true, json: async () => ({ features: [SAMPLE_FEATURES[0]] }) }
        }
        const deferredFeature = {
            type: 'Feature',
            id: 's1',
            geometry: { type: 'Point', coordinates: [-118.2, 34.1] },
            properties: {
                _: { idx: 2 },
                _geodataset: {
                    prop: '_.idx',
                    results: [
                        { _: { idx: 1 }, site_id: 'S0', temp: 9.0, sol: 99 },
                        { _: { idx: 2 }, site_id: 'S1', temp: 12.5, sol: 100 },
                    ],
                },
            },
        }

        const localRes = await acquireGraphData(
            { source: 'geodataset', geodataset: 'rover_obs', scope: 'feature' },
            { activeFeature: deferredFeature, fetchFn: mockFetch }
        )
        expect(requestedUrls).toHaveLength(0)
        expect(localRes.rows).toHaveLength(2)
        expect(localRes.rows[1].values.temp).toBe(12.5)

        const filteredRes = await acquireGraphData(
            {
                source: 'geodataset',
                geodataset: 'rover_obs',
                scope: 'feature',
                idField: 'site_id',
            },
            { activeFeature: deferredFeature, fetchFn: mockFetch }
        )
        expect(requestedUrls).toHaveLength(1)
        expect(requestedUrls[0]).toContain('filters=site_id%2Beq%2Bstring%2BS1')
        expect(filteredRes.rows).toHaveLength(1)

        const arrayPropRes = await acquireGraphData(
            {
                source: 'geodataset',
                geodataset: 'rover_obs',
                scope: 'feature',
                arrayProperty: '_geodataset.results',
            },
            { activeFeature: deferredFeature, fetchFn: mockFetch }
        )
        expect(requestedUrls).toHaveLength(1)
        expect(arrayPropRes.rows).toHaveLength(2)
    })
})
