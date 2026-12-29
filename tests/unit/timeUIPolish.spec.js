import { test, expect } from '@playwright/test'
import fs from 'fs'
import path from 'path'

const ROOT = path.resolve(__dirname, '../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

const TIMEUI_JS = read('src/essence/Basics/TimeControl_/TimeUI.js')
const TRACKS_JS = read('src/essence/Basics/TimeControl_/TimeUITracks.js')
const GEODATASETS_JS = read(
    'plugins/core/backend/Geodatasets/routes/geodatasets.js'
)
const CALLS_JS = read('src/pre/calls.js')

test.describe('GeoDatasets /api/geodatasets/times endpoint', () => {
    test('registers /times and /times/:layer with data.geodatasets.read authorization', () => {
        expect(GEODATASETS_JS).toMatch(
            /router\.get\(\s*["']\/times\/:layer["']\s*,\s*authorize\(["']data\.geodatasets\.read["']\)/
        )
        expect(GEODATASETS_JS).toMatch(
            /router\.get\(\s*["']\/times["']\s*,\s*authorize\(["']data\.geodatasets\.read["']\)/
        )
        expect(CALLS_JS).toContain("url: 'api/geodatasets/times'")
    })

    test('skips ST_AsGeoJSON geometry serialization and returns bins or lightweight features', () => {
        const fnStart = GEODATASETS_JS.indexOf('async function getTimes(')
        expect(fnStart).toBeGreaterThan(-1)
        const fnBody = GEODATASETS_JS.slice(fnStart)
        expect(fnBody).not.toContain('ST_AsGeoJSON')
        expect(fnBody).toContain('mode: "bins"')
        expect(fnBody).toContain('mode: "features"')
        expect(fnBody).toContain('ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326)')
        // A feature counts in every bin it overlaps; nameProp falls back to the default names
        expect(fnBody).toContain('binning: "overlap"')
        expect(fnBody).toContain('COALESCE(${nameAcc.text}, ${nameExpr})')
    })
})

test.describe('Polished TimeUI feature parity and layout structure', () => {
    test('preserves all existing TimeUI element IDs and uses mdi-tune + Play left of Start', () => {
        const requiredIds = [
            'mmgisTimeUITopBar',
            'mmgisTimeUITuneTrigger',
            'mmgisTimeUIPlay',
            'mmgisTimeUIStartWrapper',
            'mmgisTimeUIStart',
            'mmgisTimeUIStartWrapperFake',
            'mmgisTimeUIEndWrapper',
            'mmgisTimeUIEnd',
            'mmgisTimeUIEndWrapperFake',
            'mmgisTimeUITimeline',
            'mmgisTimeUITimelineInner',
            'mmgisTimeUITimelineExtent',
            'mmgisTimeUITimelinePlayExtent',
            'mmgisTimeUITimelineHisto',
            'mmgisTimeUITimelineSlider',
            'mmgisTimeUIModeDropdown',
            'mmgisTimeUIQuickSelectDropdown',
            'mmgisTimeUIStepWithinBeyondDropdown',
            'mmgisTimeUIRateInput',
            'mmgisTimeUIStepDropdown',
            'mmgisTimeUIRateDropdown',
            'mmgisTimeUIBottomPrevious',
            'mmgisTimeUIBottomNext',
            'mmgisTimeUIFitTime',
            'mmgisTimeUIFitWindow',
            'mmgisTimeUIFollowFeature',
            'mmgisTimeUIPresent',
            'mmgisTimeUIPresentProgress',
            'mmgisTimeUIExpand',
            'mmgisTimeUIExpandedContent',
            'mmgisTimeUIYearsRow',
            'mmgisTimeUIMonthsRow',
            'mmgisTimeUIDaysRow',
            'mmgisTimeUIHoursRow',
        ]
        for (const id of requiredIds) {
            expect(TIMEUI_JS, `missing #${id}`).toContain(id)
        }
        expect(TIMEUI_JS).toContain('mdi-tune')
        expect(TIMEUI_JS.indexOf('id="mmgisTimeUIPlay"')).toBeLessThan(
            TIMEUI_JS.indexOf('id="mmgisTimeUIStartWrapper"')
        )
        // Expand-UP: expanded drawer markup appears before the bottom bar
        expect(
            TIMEUI_JS.indexOf('id="mmgisTimeUIExpandedContent" class="mmgisTimeUIDrawerUp"')
        ).toBeLessThan(TIMEUI_JS.indexOf('<div id="mmgisTimeUITopBar">'))
    })

    test('uses width-aware tick thinning in _drawTimeLine', () => {
        expect(TIMEUI_JS).toContain('minLabelGap')
        expect(TIMEUI_JS).toContain('mmgisTimeUITickMinor')
        expect(TIMEUI_JS).toContain('mmgisTimeUITimelineUnit')
    })

    test('Tracks strictly mirrors active time-enabled layers with Pin (no eye toggle) and 3-tier LOD', () => {
        expect(TRACKS_JS).toContain('layerObj.time?.enabled === true')
        expect(TRACKS_JS).toContain('on[name] === true')
        expect(TRACKS_JS).toContain('TIER1_THRESHOLD = 200')
        expect(TRACKS_JS).toContain('TIER2_THRESHOLD = 25')
        expect(TRACKS_JS).toContain('geodatasets_times')
        expect(TRACKS_JS).toContain('mmgisTrackPin')
        expect(TRACKS_JS).not.toContain('toggleLayer')
    })

    test('Tracks hardens remote caching, scroll/viewport sync, unfiltered local vectors, and keyboard access', () => {
        // Debounced remote queue + bounded LRU cache + transient error cooldown (never permanent)
        expect(TRACKS_JS).toContain('_scheduleRemoteQueue')
        expect(TRACKS_JS).toContain('MAX_REMOTE_CACHE')
        expect(TRACKS_JS).toContain('REMOTE_ERROR_COOLDOWN_MS')
        expect(TRACKS_JS).toContain('_recordRemoteError')
        // Bbox intersection for out-of-selection local vector geometries
        expect(TRACKS_JS).toContain('maxLon >= bounds.getWest()')
        // Delegated listeners + scrollTop preservation
        expect(TRACKS_JS).toContain('_bindRootDelegatedEvents')
        expect(TRACKS_JS).toContain('prevScrollTop')
        // Unfiltered local vector source + numeric epoch seconds + viewport moveend sync
        expect(TRACKS_JS).toContain('_localTimeFilterCache')
        expect(TRACKS_JS).toContain('val > 1e8 && val < 1e11')
        expect(TRACKS_JS).toContain("Map_.map.on('moveend zoomend'")
        // Contrast guard + Point mode min rail
        expect(TRACKS_JS).toContain('_contrastTextColor')
        expect(TRACKS_JS).toContain('MIN_LEFT_RAIL_WIDTH')
        // Keyboard accessibility + Escape closes Tune + Point mode badge on bar
        expect(TIMEUI_JS).toContain('role="button" tabindex="0"')
        expect(TIMEUI_JS).toContain("ev.key === 'Escape'")
        expect(TIMEUI_JS).toContain('mmgisTimeUIModeBadge')
    })

    test('typed dates parse in the displayed format', () => {
        expect(TIMEUI_JS).toContain("const FORMAT = 'YYYY-MM-DD HH:mm:ss'")
        expect(TIMEUI_JS).toMatch(
            /localization:\s*{\s*format: 'yyyy-MM-dd HH:mm:ss',\s*hourCycle: 'h23'/
        )
    })

    test('Tracks selects by Leaflet layer, shows request errors, and has no double-click action', () => {
        expect(TRACKS_JS).toContain(
            'L_.setActiveFeature(entry.item.leafletLayer)'
        )
        expect(TRACKS_JS).not.toContain('dblclick')
        expect(TRACKS_JS).toContain('mmgisTrackError')
        expect(TRACKS_JS).toContain('REMOTE_MAX_TRIES')
        expect(TRACKS_JS).not.toContain('isExpanded')
        expect(TRACKS_JS).toContain('data-tstack')
        // Layer colors and availability come from TimeUI's coverage lanes
        expect(TRACKS_JS).toContain('ui._coverageRowsFor(winStart, winEnd)')
        expect(TRACKS_JS).toContain('--coverage-')
        expect(TRACKS_JS).not.toContain('LAYER_PALETTE')
        expect(TRACKS_JS).not.toContain("'availability'")
        expect(TIMEUI_JS).not.toContain('mmgisTimeUIExpandedViews')
    })
})
