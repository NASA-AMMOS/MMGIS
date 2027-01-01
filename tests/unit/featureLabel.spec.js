import { test, expect } from '@playwright/test'
import { featureLabelKey } from '../../src/essence/Basics/Layers_/inspect/featureLabel'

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
