import { test, expect } from '@playwright/test'
import { featureLabelKey, featureLabelValue, infoId, requestLabelKeys } from '../../src/essence/Basics/Layers_/inspect/featureLabel'

test('a tooltip and an Info ID can refer to different properties', () => {
    const properties = { name: 'Site', summary: 'Crater', site_id: 0 }
    expect(featureLabelKey(properties, 'summary')).toBe('summary')
    expect(featureLabelKey(properties, 'site_id')).toBe('site_id')
})

test('absent or unusable overrides defer to the existing name selection', () => {
    const properties = { empty: null, nested: { id: 1 }, list: ['a'] }
    for (const key of [undefined, null, '', 'missing', 'empty', 'nested', 'list', ['list']]) {
        expect(featureLabelKey(properties, key)).toBeNull()
    }
    expect(featureLabelKey(null, 'name')).toBeNull()
})

test('only own properties can supply a label', () => {
    const properties = Object.create({ inherited: 'ignored' })
    properties.label = 'visible'
    expect(featureLabelKey(properties, 'inherited')).toBeNull()
    expect(featureLabelKey(properties, 'label')).toBe('label')
})

const { labelProjection, sourceFromQuery, projectionRoots, setRowMetadata } = require('../../plugins/core/backend/Geodatasets/lib/labelProjection')

test('overlapping features use the ID of their own layer', () => {
    const data = {
        site: { variables: { useKeyAsID: 'site_id' } },
        survey: { variables: { useKeyAsID: 'survey_id' } },
    }
    const props = { site_id: 0, survey_id: 45 }
    expect(infoId(props, { options: { layerName: 'survey' } }, 'site', data)).toBe(45)
    expect(infoId(props, undefined, 'site', data)).toBe(0)
    expect(infoId(props, { options: { layerName: 'unknown' } }, 'site', data)).toBeNull()
})

test('click-loaded labels preserve spaces and literal dots in both roles', () => {
    for (const [id, display] of [['Site ID', 'site.id'], ['site.id', 'Site ID']]) {
        const variables = { useKeyAsID: id, useKeyAsDisplay: display }
        const body = { _source: ['feature_id', 'site.id'] }
        requestLabelKeys(body, variables)
        const projection = labelProjection(body._source, body)
        expect(Object.values(projection.replacements)).toEqual([id, display])
        expect(projection.text).not.toContain(id)
        expect(projection.text).not.toContain(display)
        const props = { site: { id: 27 }, feature_id: 1, _: { labelValues: { [id]: 0, [display]: 'A' } } }
        expect(infoId(props, null, 'site', { site: { variables } })).toBe(0)
        expect(featureLabelValue(props, display)).toBe('A')
    }
})

test('ID-only fields stay out of the default hover candidates', () => {
    const body = { _source: ['group_id', 'feature_id'] }
    requestLabelKeys(body, { useKeyAsID: 'site_id' })
    expect(body._source).toEqual(['group_id', 'feature_id'])
    expect(labelProjection(body._source, body).replacements).toEqual({ labelKey0: 'site_id' })
    expect(labelProjection([...body._source, 'site_id'], body).text).toBe('')
    expect(labelProjection(null, body).text).toBe('')
})

test('map GET requests project labels for single and repeated jQuery fields', () => {
    const { parse } = require('node:querystring')
    for (const query of [
        '_source%5B%5D=feature_id',
        '_source%5B%5D=feature_id&_source%5B%5D=group_id',
        '_source=feature_id,group_id',
        '_source=feature_id&_source=group_id',
    ]) {
        const options = parse(query + '&useKeyAsID=Site%20ID')
        const source = sourceFromQuery(options)
        expect(source).toEqual(query.includes('group_id') ? ['feature_id', 'group_id'] : ['feature_id'])
        expect(labelProjection(source, options).replacements).toEqual({ labelKey0: 'Site ID' })
    }
    expect(sourceFromQuery({})).toBeNull()
})

test('feature links and CSV joins keep their ordinary lookup properties', () => {
    const body = { _source: ['feature_id', 'group_id'] }
    requestLabelKeys(body, {
        useKeyAsId: 'record',
        datasetLinks: [{ prop: 'station' }, { prop: 'record' }, null],
        useKeyAsID: 'label',
    })
    expect(body._source).toEqual(['feature_id', 'group_id', 'record', 'station'])
    expect(body.useKeyAsID).toBe('label')
})

test('literal label values take precedence over database IDs for display only', () => {
    for (const key of ['feature_id', 'group_id']) {
        const projection = labelProjection([key], { useKeyAsDisplay: key })
        expect(projection.replacements).toEqual({ labelKey0: key })
        const props = { [key]: 12, _: { labelValues: { [key]: 'Site A' } } }
        expect(featureLabelValue(props, key)).toBe('Site A')
        expect(props[key]).toBe(12)
    }
})

test('generated row IDs survive click-loaded feature and dataset links', () => {
    const body = { _source: ['feature_id'] }
    requestLabelKeys(body, { useKeyAsId: '_.idx', datasetLinks: [{ prop: '_.idx' }] })
    expect(body._source).toEqual(['feature_id'])
    const props = { _: { idx: null, other: 1 } }
    setRowMetadata(props, { id: 42 })
    expect(props._).toEqual({ idx: 42, other: 1 })
})

test('selecting a join parent preserves null and object values in either order', () => {
    for (const paths of [['site', 'site.id'], ['site.id', 'site']]) {
        expect(projectionRoots(paths)).toEqual(['site'])
        for (const site of [null, { id: 4 }]) {
            const props = { site }
            setRowMetadata(props, { id: 1 })
            expect(props.site).toBe(site)
        }
    }
    expect(projectionRoots(['a.b.c', 'a.b', 'a.bc'])).toEqual(['a.b', 'a.bc'])
})
