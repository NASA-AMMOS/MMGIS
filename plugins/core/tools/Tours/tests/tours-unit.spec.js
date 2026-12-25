import { test, expect } from '@playwright/test'
import {
    decodeToolState,
    encodeToolState,
    filterSites,
    formatCoordinates,
    normalizeSites,
    resolveAssetUrl,
    splitHighlightParts,
} from '../helpers'

test.describe('ToursTool helpers', { tag: '@unit' }, () => {
    test('normalizeSites fills fallbacks, deduplicates codes, and handles optional subsites', () => {
        const sites = normalizeSites(
            [
                {
                    name: 'Jezero Delta',
                    code: 'jezero',
                    subtitle: 'Mars 2020',
                    lat: 18.4386,
                    lng: 77.4508,
                    zoom: 15,
                    layers: ['HiRISE', '  '],
                    subsites: [
                        { name: 'Hawksbill Gap', lat: 18.4295, lng: 77.4412, zoom: 16 },
                        { name: 'Hawksbill Gap' },
                    ],
                },
                {
                    name: 'Jezero Delta',
                    code: 'jezero',
                    description: 'Single site without subsites',
                },
            ],
            [10, 20, 12]
        )

        expect(sites).toHaveLength(2)
        expect(sites[0].code).toBe('jezero')
        expect(sites[0].layers).toEqual(['HiRISE'])
        expect(sites[0].subsites).toHaveLength(2)
        expect(sites[0].subsites[0].code).toBe('hawksbill-gap')
        expect(sites[0].subsites[1].code).toBe('hawksbill-gap-2')
        // Subsite inherits parent lat/lng/zoom when omitted
        expect(sites[0].subsites[1].lat).toBe(18.4386)
        expect(sites[0].subsites[1].lng).toBe(77.4508)
        expect(sites[0].subsites[1].zoom).toBe(15)

        // Duplicate site code deduplicated; falls back to mission view
        expect(sites[1].code).toBe('jezero-2')
        expect(sites[1].lat).toBe(10)
        expect(sites[1].lng).toBe(20)
        expect(sites[1].zoom).toBe(12)
        expect(sites[1].subsites).toEqual([])
    })

    test('filterSites filters by type pill and matches site or subsite text', () => {
        const sites = normalizeSites([
            {
                name: 'Jezero Delta',
                code: 'jezero',
                subtitle: 'Western Fan',
                subsites: [
                    { name: 'Belva Crater', description: 'Dipping foreset beds' },
                ],
            },
            {
                name: 'Butler Landing',
                code: 'butler',
                description: 'Touchdown location',
            },
        ])

        expect(filterSites(sites, '', 'all')).toHaveLength(2)
        expect(filterSites(sites, '', 'multi').map((r) => r.site.code)).toEqual(['jezero'])
        expect(filterSites(sites, '', 'single').map((r) => r.site.code)).toEqual(['butler'])

        // Matches subsite name and reports matchedSubsiteName
        const subMatch = filterSites(sites, 'belva', 'all')
        expect(subMatch).toHaveLength(1)
        expect(subMatch[0].site.code).toBe('jezero')
        expect(subMatch[0].matchedSubsiteName).toBe('Belva Crater')

        // Direct match does not set matchedSubsiteName
        const directMatch = filterSites(sites, 'butler', 'all')
        expect(directMatch).toHaveLength(1)
        expect(directMatch[0].matchedSubsiteName).toBeNull()
    })

    test('resolveAssetUrl resolves mission paths and blocks unsafe protocols', () => {
        expect(resolveAssetUrl('Images/stop1.jpg', 'Missions/Mars/')).toBe(
            'Missions/Mars/Images/stop1.jpg'
        )
        expect(resolveAssetUrl('Missions/Mars/Images/stop1.jpg', 'Missions/Mars/')).toBe(
            'Missions/Mars/Images/stop1.jpg'
        )
        expect(resolveAssetUrl('https://example.org/img.png', 'Missions/Mars/')).toBe(
            'https://example.org/img.png'
        )
        expect(resolveAssetUrl('/public/img.png', 'Missions/Mars/')).toBe('/public/img.png')
        // eslint-disable-next-line no-script-url
        expect(resolveAssetUrl('javascript:alert(1)', 'Missions/Mars/')).toBeNull()
        expect(resolveAssetUrl('data:text/html,<script>', 'Missions/Mars/')).toBeNull()
        expect(resolveAssetUrl('//evil.example/x.png', 'Missions/Mars/')).toBeNull()
        expect(resolveAssetUrl('', 'Missions/Mars/')).toBeNull()
    })

    test('encodeToolState and decodeToolState round-trip site and subsite deep links', () => {
        const sites = normalizeSites([
            {
                name: 'Bay Tour',
                code: 'sf-bay',
                subsites: [
                    { name: 'Golden Gate', code: 'ggb' },
                    { name: 'Alcatraz', code: 'alca' },
                ],
            },
        ])

        const token = encodeToolState('sf-bay', 'alca')
        expect(token).toBe('sf-bay~alca')
        expect(decodeToolState(token, sites)).toEqual({
            siteCode: 'sf-bay',
            stopIndex: 1,
        })

        // Also accepts numeric stop index
        expect(decodeToolState('sf-bay~0', sites)).toEqual({
            siteCode: 'sf-bay',
            stopIndex: 0,
        })

        // Unknown site returns null
        expect(decodeToolState('missing-site~0', sites)).toBeNull()
    })

    test('formatCoordinates and splitHighlightParts format cleanly', () => {
        expect(formatCoordinates(37.8199, -122.4783, 15)).toBe(
            '37.8199° N, 122.4783° W · z15'
        )
        expect(formatCoordinates(-89.45, 222.69, 13)).toBe(
            '89.4500° S, 222.6900° E · z13'
        )

        expect(splitHighlightParts('Golden Gate Bridge', 'gate')).toEqual([
            { text: 'Golden ', match: false },
            { text: 'Gate', match: true },
            { text: ' Bridge', match: false },
        ])
    })
})
