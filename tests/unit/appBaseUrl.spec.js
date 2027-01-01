import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'

// Exercise the same bootstrap that runs before the app bundle loads.
const html = readFileSync(resolve(__dirname, '../../public/index.html'), 'utf8')
const end = 'window.mmgisglobal = mmgisglobal;'
const bootstrap = html.slice(
    html.indexOf('const NODE_ENV = "%NODE_ENV%"'),
    html.indexOf(end) + end.length
).replace('%HOSTS%', '[]')

for (const [path, expected] of [
    ['/', '/'],
    ['/mmgis', '/mmgis/'],
    ['/mmgis/', '/mmgis/'],
    ['/apps/map%20view/?mission=Demo#layer', '/apps/map%20view/'],
]) {
    test('MMGIS base URL for ' + path, () => {
        const origin = 'https://example.org:8443'
        const window = { location: new URL(path, origin) }
        runInNewContext(bootstrap, { window })
        expect(window.mmgisglobal.BASE_URL).toBe(origin + expected)
    })
}
