//Modal is a just a simple modal with a fullscreen backdrop

/*use like:
  Modal.set( html[string], onAdd[callback] );
  Modal.remove() programmatically removes it.
*/
import $ from 'jquery'
import * as moment from 'moment'
import F_ from '../Formulae_/Formulae_'
import Map_ from '../Map_/Map_'
import L_ from '../Layers_/Layers_'
import LayerTypeRegistry from '../Layers_/registry/LayerTypeRegistry'
import LayerInterface from '../Layers_/interface/LayerInterface'
import {
    DAY_MS,
    availabilityKeys,
    availabilityYears,
    mergeDays,
    createAvailabilityCache,
    parseUtc,
    clipSpans,
    mergeSpans,
    assignColorSlots,
    coverageTip,
    rowsAt,
} from './TimeCoverage'
import tippy from 'tippy.js'
import Dropy from '../../../external/Dropy/dropy'

import { TempusDominus, Namespace } from '@eonasdan/tempus-dominus'
import '@eonasdan/tempus-dominus/dist/css/tempus-dominus.css'

import './TimeUI.css'
import Toast from '../../../design-system/components/Toast/Toast'
import TimeUITracks from './TimeUITracks'

// Lazy accessor to avoid circular import (uiStore → ... → TimeUI)
function _getUIStore() {
    return require('../UserInterface_/store/uiStore').default
}

const FORMAT = 'YYYY-MM-DD HH:mm:ss'

const MS = {
    second: 1000,
    minute: 60000,
    hour: 3600000,
    day: 86400000,
    week: 604800000,
    month: 2629800000,
    year: 31557600000,
    decade: 315576000000,
}

// The years the timeline can show, [from, to), which are also the years the
// coarse "which years have data" coverage question covers. Years outside it
// (in the date pickers) are asked about one by one.
const COVERAGE_YEARS_FROM = 1970
const COVERAGE_YEARS_TO = 2070
const TIMELINE_MIN_MS = Date.UTC(COVERAGE_YEARS_FROM, 0, 1)
const TIMELINE_MAX_MS = Date.UTC(COVERAGE_YEARS_TO, 0, 1)

// Coverage lanes. Their colors are the --coverage-1.. tokens in TimeUI.css
// (CVD-safe, with a light-theme set); --coverage-more is the shared lane.
const COVERAGE = {
    paletteSize: 6,
    // The lanes along the bottom of the timeline: at most this tall in all,
    // so they stay out of the tick labels, at most laneMax px each, and at
    // most `rows` of them, the last shared by the layers left over
    // The strip of the timeline under the range bar
    timelineHeight: 11,
    timelineLaneMax: 4,
    timelineRows: 4,
    // The same on the Year/Month/Day/Hour buttons
    buttonHeight: 6,
    buttonLaneMax: 3,
    buttonRows: 3,
    // A bar is at least this wide (% of its track), so one day still shows
    // when zoomed out to decades
    minTimelineBarPct: 0.15,
    minButtonBarPct: 6,
    // Lanes thinner than this draw approximate bars without the hatching
    hatchMinPx: 3,
    // Availability is per day: in a window shorter than this, data days are
    // drawn as approximate, since which hours hold data is unknown
    dayLevelBelowMs: 3 * DAY_MS,
    viewStorageKey: 'mmgisTimeUIExpandedView',
}

// Indicator lines that tools can add/remove on the timeline
// Map<string, {id, groupId, color, time (ms timestamp)}>
const _indicators = new Map()

const TimeUI = {
    height: 0,
    width: 0,
    vars: {},
    MMGISInterface: null,
    initialize: function () {
        if (_getUIStore().getState().isMobile === true) {
            this.width = 'full'
            this.height = 217
        }
    },
    make: function () {
        this.MMWebGISInterface = new interfaceWithMMWebGIS()
    },
    destroy: function () {
        this.MMWebGISInterface.separateFromMMWebGIS()
    },
    startTempus: null,
    endTempus: null,
    timeSlider: null,
    _startTimestamp: null,
    _endTimestamp: null,
    _timeSliderTimestamp: null,
    _timelineStartTimestamp: null,
    _timelineEndTimestamp: null,
    now: false,
    expanded: false,
    // 'tracks' or 'calendar'; the last choice is remembered (see
    // _setExpandedTab)
    _expandedTab: 'tracks',
    numFrames: 24,
    durationIndex: 0,
    stepWithinBeyondIndex: 0,
    intervalIndex: 6,
    intervalValues: [
        100, 250, 500, 1000, 2000, 4000, 6000, 8000, 10000, 15000, 20000,
    ],
    intervalNames: [
        '.1 seconds',
        '.25 seconds',
        '0.5 seconds',
        '1 second',
        '2 seconds',
        '4 seconds',
        '6 seconds',
        '8 seconds',
        '10 seconds',
        '15 seconds',
    ],
    stepIndex: 3,
    modes: ['Range', 'Point'],
    modeIndex: 0,
    _initialStart: null,
    _initialEnd: null,
    // Follow Feature properties
    followEnabled: false,
    followedFeature: null, // {layerName, featureId, properties}
    init: function (timeChange, enabled) {
        TimeUI.timeChange = timeChange
        TimeUI.enabled = enabled

        const isMobile = _getUIStore().getState().isMobile === true

        // prettier-ignore
        let markup = [
            `<div id="mmgisTimeUI">`,
            isMobile ?
                ["<div id='timeUIHeader'>",
                    "<div class='left'>",
                        "<div id='timeUITitle'>Time</div>",
                    "</div>",
                "</div>"].join('\n') : '',
        ].join('\n')

        // Desktop: Expand-UP drawer sits ABOVE the pinned 50px bottom bar
        if (!isMobile) {
            // prettier-ignore
            markup += [
                `<div id="mmgisTimeUIExpandedContent" class="mmgisTimeUIDrawerUp">`,
                    `<div id="mmgisTimeUIResizeBar" title="Drag to resize drawer"></div>`,
                    `<div id="mmgisTimeUIExpandedViews" role="group" aria-label="Expanded time view">`,
                        `<button type="button" data-tab="tracks" title="Tracks: layers and their features" aria-label="Tracks: layers and their features" aria-pressed="false"><i class='mdi mdi-layers-outline mdi-18px' aria-hidden="true"></i></button>`,
                        `<button type="button" data-tab="calendar" title="Years, months, days and hours" aria-label="Years, months, days and hours" aria-pressed="false"><i class='mdi mdi-calendar-month-outline mdi-18px' aria-hidden="true"></i></button>`,
                    `</div>`,
                    `<div id="mmgisTimeUIDrawerTools" role="toolbar" aria-label="Tracks filters">`,
                        `<button type="button" id="mmgisTracksHasDataBtn" class="mmgisTimeUIDrawerChip" title="Has Data: only show layers with data in the current window" aria-label="Has Data: only show layers with data in the current window" aria-pressed="false"><i class='mdi mdi-filter-outline mdi-14px' aria-hidden="true"></i></button>`,
                        `<button type="button" id="mmgisTracksInViewBtn" class="mmgisTimeUIDrawerChip" title="Map Viewport: only show features intersecting the current map viewport" aria-label="Map Viewport: only show features intersecting the current map viewport" aria-pressed="false"><i class='mdi mdi-map-search-outline mdi-14px' aria-hidden="true"></i></button>`,
                        `<button type="button" id="mmgisTracksExpandAllBtn" class="mmgisTimeUIDrawerChip" title="Expand All layers" aria-label="Expand All layers" aria-pressed="false"><i class='mdi mdi-unfold-more-horizontal mdi-14px' aria-hidden="true"></i></button>`,
                        `<div id="mmgisTracksSearchWrap" class="mmgisTracksSearchWrap" style="display:none;">`,
                            `<i class="mdi mdi-magnify mdi-14px"></i>`,
                            `<input id="mmgisTracksSearch" type="text" placeholder="Filter layers…" aria-label="Filter layers"/>`,
                        `</div>`,
                    `</div>`,
                    `<div id="mmgisTimeUITracksRoot"></div>`,
                    `<div id="mmgisTimeUICalendarRoot" style="display:none;">`,
                        `<div id="mmgisTimeUIYearsRow" class="mmgisTimeUIExpandedRow">`,
                            `<div class="mmgisTimeUICalRowLabel">Year</div>`,
                            `<div class="mmgisTimeUICalRowTrack">`,
                                `<div id="mmgisTimeUIYearsRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                                `<div id="mmgisTimeUIYearsContainer" class="mmgisTimeUIExpandedRowContainer"></div>`,
                            `</div>`,
                        `</div>`,
                        `<div id="mmgisTimeUIMonthsRow" class="mmgisTimeUIExpandedRow">`,
                            `<div class="mmgisTimeUICalRowLabel">Month</div>`,
                            `<div class="mmgisTimeUICalRowTrack">`,
                                `<div id="mmgisTimeUIMonthsRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                                `<div id="mmgisTimeUIMonthsContainer" class="mmgisTimeUIExpandedRowContainer"></div>`,
                            `</div>`,
                        `</div>`,
                        `<div id="mmgisTimeUIDaysRow" class="mmgisTimeUIExpandedRow">`,
                            `<div class="mmgisTimeUICalRowLabel">Day</div>`,
                            `<div class="mmgisTimeUICalRowTrack">`,
                                `<div id="mmgisTimeUIDaysRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                                `<div id="mmgisTimeUIDaysContainer" class="mmgisTimeUIExpandedRowContainer"></div>`,
                            `</div>`,
                        `</div>`,
                        `<div id="mmgisTimeUIHoursRow" class="mmgisTimeUIExpandedRow">`,
                            `<div class="mmgisTimeUICalRowLabel">Hour</div>`,
                            `<div class="mmgisTimeUICalRowTrack">`,
                                `<div id="mmgisTimeUIHoursRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                                `<div id="mmgisTimeUIHoursContainer" class="mmgisTimeUIExpandedRowContainer"></div>`,
                            `</div>`,
                        `</div>`,
                    `</div>`,
                `</div>`,
            ].join('\n')
        }

        markup += `<div id="mmgisTimeUITopBar">\n`

        if (!isMobile) {
            // prettier-ignore
            markup += [
                `<div id="mmgisTimeUILeftGroup">`,
                    `<div id="mmgisTimeUIActionsLeft">`,
                        `<div id="mmgisTimeUITuneTrigger" class="mmgisTimeUIButton" role="button" tabindex="0" aria-label="Time settings and controls">`,
                            `<i class='mdi mdi-tune mdi-18px'></i>`,
                        `</div>`,
                        `<div id="mmgisTimeUIPlay" class="mmgisTimeUIButton mmgisTimeUIPlayInline" role="button" tabindex="0" aria-label="Play or pause timeline">`,
                            `<i class='mdi mdi-play mdi-18px'></i>`,
                        `</div>`,
                    `</div>`,
                    `<div class="vertDiv" id="mmgisTimeUIStartDiv"></div>`,
                    `<div id="mmgisTimeUIModeBadge" class="mmgisTimeUIModeBadge" role="button" tabindex="0" title="Point Mode (click to switch to Range)">`,
                        `<span class="mmgisTimeUIModeBadgeTitle">Mode</span>`,
                        `<span class="mmgisTimeUIModeBadgeVal"><i class='mdi mdi-target mdi-14px'></i> Point</span>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIStartWrapper">`,
                        `<div class="mmgisTimeUIInputHeader"><span>Start</span><b class="mmgisTimeUITz">UTC</b></div>`,
                        `<input id="mmgisTimeUIStart"/>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIStartWrapperFake">`,
                        `<div class="mmgisTimeUIInputHeader"><span>Start</span><b class="mmgisTimeUITz">UTC</b></div>`,
                        `<input id="mmgisTimeUIStartFake" type="text"/>`,
                    `</div>`,
                `</div>`,
                `<div class="vertDiv"></div>`,
                `<div id="mmgisTimeUITimeline">`,
                    `<div id="mmgisTimeUITimelineTickLane"></div>`,
                    `<div id="mmgisTimeUITimelineUnit"></div>`,
                    `<div id="mmgisTimeUITimelineHoverTip"></div>`,
                    `<div id="mmgisTimeUITimelineExtent"></div>`,
                    `<div id="mmgisTimeUITimelinePlayExtent"></div>`,
                    `<div id="mmgisTimeUITimelineHisto"></div>`,
                    `<div id="mmgisTimeUITimelineLanes"></div>`,
                    `<div id="mmgisTimeUITimelineHover"></div>`,
                    `<div id="mmgisTimeUITimelineInner"></div>`,
                    `<div id='mmgisTimeUITimelineSlider' class='svelteSlider'></div>`,
                `</div>`,
                `<div class="vertDiv"></div>`,
                `<div id="mmgisTimeUIRightGroup">`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIEndWrapper">`,
                        `<div class="mmgisTimeUIInputHeader mmgisTimeUIEndHeader">`,
                            `<span id="mmgisTimeUIEndLabel">End · UTC</span>`,
                            `<div class="mmgisTimeUIEndInlineControls">`,
                                `<div id="mmgisTimeUIFollowFeature" class="mmgisTimeUIButton mmgisTimeUIInlineFollow" role="button" tabindex="0" aria-label="Follow selected feature">`,
                                    `<i class='mdi mdi-crosshairs-gps mdi-14px'></i>`,
                                `</div>`,
                                `<div id="mmgisTimeUIPresent" class="mmgisTimeUIButton mmgisTimeUIInlineLive" role="button" tabindex="0" aria-label="Toggle live time">`,
                                    `<span class="mmgisTimeUILiveDot"></span><span>LIVE</span>`,
                                `</div>`,
                            `</div>`,
                        `</div>`,
                        `<input id="mmgisTimeUIEnd"/>`,
                        `<div id="mmgisTimeUIPresentProgress"></div>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIEndWrapperFake">`,
                        `<div class="mmgisTimeUIInputHeader"><span>End · UTC</span></div>`,
                        `<input id="mmgisTimeUIEndFake" type="text"/>`,
                    `</div>`,
                    `<div class="vertDiv"></div>`,
                    `<div id="mmgisTimeUIActionsRight">`,
                        `<div id="mmgisTimeUIExpand" class="mmgisTimeUIButton" role="button" tabindex="0" aria-label="Expand tracks and calendar drawer">`,
                            `<i class='mdi mdi-chevron-up mdi-20px'></i>`,
                        `</div>`,
                    `</div>`,
                `</div>`,
                `</div>`,
            ].join('\n')
        } else {
            // Mobile: keep original mobile markup intact
            // prettier-ignore
            markup += [
                `<div id="mmgisTimeUIMain">`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIStartWrapper">`,
                        `<span>Start Time</span>`,
                        `<input id="mmgisTimeUIStart"/>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIStartWrapperFake">`,
                        `<span>Start Time</span>`,
                        `<input id="mmgisTimeUIStartFake" type="text"/>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIEndWrapper">`,
                        `<span>End Time</span>`,
                        `<input id="mmgisTimeUIEnd"/>`,
                    `</div>`,
                    `<div class="mmgisTimeUIInput" id="mmgisTimeUIEndWrapperFake">`,
                        `<span>End Time</span>`,
                        `<input id="mmgisTimeUIEndFake" type="text"/>`,
                    `</div>`,
                `</div>`,
                `</div>`,
                `<div id="mmgisTimeUIExpandedContent" class="show">`,
                    `<div id="mmgisTimeUIYearsRow" class="mmgisTimeUIExpandedRow">`,
                        `<div id="mmgisTimeUIYearsContainer" class="mmgisTimeUIExpandedRowContainer">`,
                            `<div id="mmgisTimeUIYearsRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                        `</div>`,
                    `</div>`,
                    `<div id="mmgisTimeUIMonthsRow" class="mmgisTimeUIExpandedRow">`,
                        `<div id="mmgisTimeUIMonthsContainer" class="mmgisTimeUIExpandedRowContainer">`,
                            `<div id="mmgisTimeUIMonthsRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                        `</div>`,
                    `</div>`,
                    `<div id="mmgisTimeUIDaysRow" class="mmgisTimeUIExpandedRow">`,
                        `<div id="mmgisTimeUIDaysContainer" class="mmgisTimeUIExpandedRowContainer">`,
                            `<div id="mmgisTimeUIDaysRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                        `</div>`,
                    `</div>`,
                    `<div id="mmgisTimeUIHoursRow" class="mmgisTimeUIExpandedRow">`,
                        `<div id="mmgisTimeUIHoursContainer" class="mmgisTimeUIExpandedRowContainer">`,
                            `<div id="mmgisTimeUIHoursRange" class="mmgisTimeUIExpandedRowRange"></div>`,
                        `</div>`,
                    `</div>`,
                `</div>`,
            ].join('\n')
        }

        markup += [`</div>`].join('\n')

        // Unified Tune Popover (Desktop) — houses Mode, Quick Select, Playback & Stepping, and Fit actions
        // Preserves every existing element ID so all handlers & tests continue working seamlessly.
        // prettier-ignore
        const tunePopoverMarkup = [
            `<div id="timeUITunePopover">`,
                `<div class="mmgisTuneSection">`,
                    `<div class="mmgisTuneLabel">Time Mode</div>`,
                    `<div id="mmgisTimeUIMode" class="mmgisTuneSeg">`,
                        `<button type="button" class="mmgisTuneSegBtn active" data-mode-idx="0">Range</button>`,
                        `<button type="button" class="mmgisTuneSegBtn" data-mode-idx="1">Point</button>`,
                        `<div id="mmgisTimeUIModeDropdown" class="ui dropdown short" style="display:none;"></div>`,
                    `</div>`,
                `</div>`,
                `<div class="mmgisTuneSection">`,
                    `<div class="mmgisTuneLabel">Quick Select Period</div>`,
                    `<div class="mmgisTunePresetGrid">`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="5">Minute</button>`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="4">Hour</button>`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="3">Day</button>`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="2">Month</button>`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="1">Year</button>`,
                        `<button type="button" class="mmgisTunePresetChip" data-qs-idx="0">Decade</button>`,
                    `</div>`,
                    `<div id="mmgisTimeUIQuickSelectDropdown" class="ui dropdown short" style="display:none;"></div>`,
                `</div>`,
                `<div class="mmgisTuneSection" id="timeUIPlayPopover">`,
                    `<div class="mmgisTuneLabel">Playback &amp; Stepping</div>`,
                    `<div id='mmgisTimeUIStepWithinBeyond'>`,
                        `<div>Mode</div>`,
                        `<div id='mmgisTimeUIStepWithinBeyondDropdown' class='ui dropdown short'></div>`,
                    `</div>`,
                    `<div id='mmgisTimeUIStep'>`,
                        `<div>Step</div>`,
                        `<div style="display: flex; gap: 4px;">`,
                            `<input id='mmgisTimeUIRateInput' type="number" min="0" max="99" step="0.5" value="1" default="1" placeholder="1">`,
                            `<div id='mmgisTimeUIStepDropdown' class='ui dropdown short'></div>`,
                        `</div>`,
                    `</div>`,
                    `<div id='mmgisTimeUIRate'>`,
                        `<div>Every</div>`,
                        `<div id='mmgisTimeUIRateDropdown' class='ui dropdown short'></div>`,
                    `</div>`,
                    `<div id="mmgisTimeUIPopoverBottom">`,
                        `<div id="mmgisTimeUIBottomPrevious" class="mmgisTimeUIButton mmgisTuneActionBtn">`,
                            `<i class='mdi mdi-chevron-left mdi-18px'></i><span>Prev</span>`,
                        `</div>`,
                        `<div id="mmgisTimeUIPopoverPlay" class="mmgisTimeUIButton mmgisTuneActionBtn primary">`,
                            `<i class='mdi mdi-play mdi-18px'></i><span>Play</span>`,
                        `</div>`,
                        `<div id="mmgisTimeUIBottomNext" class="mmgisTimeUIButton mmgisTuneActionBtn">`,
                            `<span>Next</span><i class='mdi mdi-chevron-right mdi-18px'></i>`,
                        `</div>`,
                    `</div>`,
                `</div>`,
                `<div class="mmgisTuneSection">`,
                    `<div class="mmgisTuneLabel">Fit Window / Selection</div>`,
                    `<div class="mmgisTuneBtnRow">`,
                        `<div id="mmgisTimeUIFitWindow" class="mmgisTimeUIButton mmgisTuneActionBtn">`,
                            `<i class='mdi mdi-magnify-plus-outline mdi-16px'></i><span>Zoom Fit</span>`,
                        `</div>`,
                        `<div id="mmgisTimeUIFitTime" class="mmgisTimeUIButton mmgisTuneActionBtn">`,
                            `<i class='mdi mdi-arrow-expand-horizontal mdi-16px'></i><span>Select Window</span>`,
                        `</div>`,
                    `</div>`,
                `</div>`,
            `</div>`,
        ].join('\n')

        // Mobile play popover fallback
        // prettier-ignore
        const mobilePlayPopoverMarkup = [
            `<div id="timeUIPlayPopover">`,
                `<div id='mmgisTimeUIStepWithinBeyond'>`,
                    `<div>Mode</div>`,
                    `<div id='mmgisTimeUIStepWithinBeyondDropdown' class='ui dropdown short'></div>`,
                `</div>`,
                `<div id='mmgisTimeUIStep'>`,
                    `<div>Step</div>`,
                    `<div style="display: flex;">`,
                        `<input id='mmgisTimeUIRateInput' type="number" min="0" max="99" step="0.5" value="1" default="1" placeholder="1">`,
                        `<div id='mmgisTimeUIStepDropdown' class='ui dropdown short'></div>`,
                    `</div>`,
                `</div>`,
                `<div id='mmgisTimeUIRate'>`,
                    `<div>Every</div>`,
                    `<div id='mmgisTimeUIRateDropdown' class='ui dropdown short'></div>`,
                `</div>`,
                `<div id="mmgisTimeUIPopoverBottom">`,
                    `<div id="mmgisTimeUIPlay" class="mmgisTimeUIButton">`,
                        `<i class='mdi mdi-play mdi-24px'></i>`,
                    `</div>`,
                    `<div id="mmgisTimeUIBottomPrevious" class="mmgisTimeUIButton" style="display: none;">`,
                        `<i class='mdi mdi-chevron-left mdi-24px'></i>`,
                    `</div>`,
                    `<div id="mmgisTimeUIBottomNext" class="mmgisTimeUIButton" style="display: none;">`,
                        `<i class='mdi mdi-chevron-right mdi-24px'></i>`,
                    `</div>`,
                `</div>`,
            `</div>`,
        ].join('\n')

        if (isMobile) {
            // Stage #timeUI in a hidden container (not in #tools, which gets
            // cleared by other tools). MobileTimeUIToggle moves it into #tools
            // on demand and back here when toggled off.
            let staging = document.getElementById('timeUIMobileStaging')
            if (!staging) {
                staging = document.createElement('div')
                staging.id = 'timeUIMobileStaging'
                staging.style.display = 'none'
                document.body.appendChild(staging)
            }
            const tools = $('<div>')
                .attr('id', 'timeUI')
                .css({
                    display: 'flex',
                    'flex-flow': 'column',
                    overflow: 'hidden',
                    height: '100%',
                })
                .html(markup)
            $(staging).append(tools)

            const playPopover = $('<div>')
                .attr('id', 'timeUIPlayPopover_global')
                .html(mobilePlayPopoverMarkup)
            $('body').append(playPopover)
        } else {
            const timeUIDiv = $('<div>').attr('id', 'timeUI').html(markup)
            $('#splitscreens').append(timeUIDiv)

            const tunePopover = $('<div>')
                .attr('id', 'timeUITunePopover_global')
                .html(tunePopoverMarkup)
            $('body').append(tunePopover)
        }

        TimeUITracks.init(TimeUI)
        TimeUI.attachEvents()

        // Unsubscribe first in case init() is called multiple times
        L_.unsubscribeOnLayerToggle('TimeUI')

        // Subscribe to layer toggle events to refresh the histogram, the
        // coverage lanes, the pickers' data days and the Tracks drawer
        L_.subscribeOnLayerToggle('TimeUI', (layerName, isNowOn) => {
            const layer = L_.layers.data[layerName]
            if (layer?.time?.enabled !== true) return
            // Use shorter 1-second debounce for layer toggles
            if (LayerTypeRegistry.providesTimeHistogram(layer.type))
                TimeUI._refreshHistogramDebounced(1000)
            // A layer turned on is asked afresh, so data added since shows
            if (isNowOn) TimeUI._availability.forget(`${layerName}|`)
            // Every time-enabled layer has a lane (a vector's is its
            // configured range), so every toggle repaints them
            TimeUI._repaintPickerAvailability()
            if (TimeUI.expanded && TimeUI._expandedTab === 'tracks')
                TimeUITracks.render()
        })

        return TimeUI
    },
    getElement: function () {},
    getDateAdditionalSeconds: function (d) {
        let dateString = d
        let opMult = 1
        let additionalSeconds = 0
        if (typeof dateString === 'string') {
            const indexPlus = dateString.indexOf(' + ')
            const indexMinus = dateString.indexOf(' - ')
            if (indexPlus > -1 || indexMinus > -1) {
                if (indexMinus > indexPlus) opMult = -1
                const initialendSplit = dateString.split(
                    ` ${opMult === 1 ? '+' : '-'} `
                )
                dateString = initialendSplit[0]
                additionalSeconds = parseInt(initialendSplit[1]) || 0
                additionalSeconds = isNaN(additionalSeconds)
                    ? 0
                    : additionalSeconds
            }
            additionalSeconds *= opMult
        }
        return { dateString, additionalSeconds }
    },
    alignPopovers(e) {
        if (_getUIStore().getState().isMobile === true) {
            return
        }

        if (e == null) {
            const tuneTrigger = document.getElementById('mmgisTimeUITuneTrigger')
            if (tuneTrigger) {
                const bcr = tuneTrigger.getBoundingClientRect()
                $('#timeUITunePopover').css({
                    position: 'fixed',
                    left: `${Math.max(8, bcr.left)}px`,
                    bottom: `${window.innerHeight - bcr.top + 8}px`,
                })
            }

            // Update timeline handles & Track rail widths when layout changes
            TimeUI._updateRangeShiftButtonPositions()
            TimeUI._updateExtentIndicator()
            TimeUITracks.syncRailWidths()
        } else {
            setTimeout(() => {
                TimeUI.alignPopovers()
            }, 200)
        }
    },
    attachEvents: function (timeChange) {
        TimeUI._startingModeIndex = TimeUI.modeIndex
        // Set modeIndex to 1/Point if a deeplink had an endtime but no starttime
        if (L_.FUTURES.startTime == null && L_.FUTURES.endTime != null)
            TimeUI._startingModeIndex = 1

        // FIXME Figure out what this does
        if (_getUIStore().getState().isMobile !== true) {
            document.addEventListener('toolChange', TimeUI.alignPopovers)
        }

        // Unified Tune Popover (Desktop)
        $('#mmgisTimeUITuneTrigger').on('click', (ev) => {
            ev.stopPropagation()
            const pop = $('#timeUITunePopover')
            const willOpen = pop.css('display') === 'none'
            pop.css({ display: willOpen ? 'block' : 'none' })
            $('#mmgisTimeUITuneTrigger').toggleClass('active', willOpen)
            TimeUI._popoverTuneOpen = willOpen
            if (willOpen) TimeUI.alignPopovers()
        })

        // Close Tune popover when clicking outside or pressing Escape
        $(document).on('mousedown.timeUITune', (ev) => {
            if (!TimeUI._popoverTuneOpen) return
            if (
                $(ev.target).closest(
                    '#timeUITunePopover, #mmgisTimeUITuneTrigger'
                ).length === 0
            ) {
                $('#timeUITunePopover').css('display', 'none')
                $('#mmgisTimeUITuneTrigger').removeClass('active')
                TimeUI._popoverTuneOpen = false
            }
        })
        $(document).on('keydown.timeUITune', (ev) => {
            if (ev.key === 'Escape' && TimeUI._popoverTuneOpen) {
                $('#timeUITunePopover').css('display', 'none')
                $('#mmgisTimeUITuneTrigger').removeClass('active').trigger('focus')
                TimeUI._popoverTuneOpen = false
            }
        })

        // Keyboard Enter/Space activation for role="button" controls on TimeUI bar
        $('#timeUI').on('keydown', '[role="button"]', function (ev) {
            if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault()
                $(this).trigger('click')
            }
        })

        // Point mode badge on bar: click switches back to Range mode
        $('#mmgisTimeUIModeBadge').on('click', () => {
            TimeUI.changeMode(0)
        })

        // Mode segmented buttons inside Tune popover
        $('.mmgisTuneSegBtn').on('click', function () {
            const idx = parseInt($(this).attr('data-mode-idx'), 10)
            if (!isNaN(idx)) TimeUI.changeMode(idx)
        })

        // Quick Select direct chips inside Tune popover
        $('.mmgisTunePresetChip').on('click', function () {
            const idx = parseInt($(this).attr('data-qs-idx'), 10)
            if (!isNaN(idx)) {
                TimeUI.quickSelectPeriod(idx)
                $('#timeUITunePopover').css('display', 'none')
                $('#mmgisTimeUITuneTrigger').removeClass('active')
                TimeUI._popoverTuneOpen = false
            }
        })

        // Drawer view picker (Tracks | Calendar)
        $('#mmgisTimeUIExpandedViews > button').on('click', function () {
            TimeUI._setExpandedTab($(this).attr('data-tab'), true)
        })
        let storedTab = null
        try {
            storedTab = localStorage.getItem(COVERAGE.viewStorageKey)
        } catch (err) {
            storedTab = null
        }
        TimeUI._setExpandedTab(
            storedTab === 'calendar' ? 'calendar' : 'tracks',
            false
        )

        // Tracks drawer toolbar chips & search
        $('#mmgisTracksExpandAllBtn').on('click', function () {
            TimeUITracks.toggleExpandAll()
        })
        $('#mmgisTracksInViewBtn').on('click', function () {
            const active = TimeUITracks.toggleInViewOnly()
            $(this).toggleClass('active', active).attr('aria-pressed', active)
        })
        $('#mmgisTracksHasDataBtn').on('click', function () {
            const active = TimeUITracks.toggleHasDataOnly()
            $(this).toggleClass('active', active).attr('aria-pressed', active)
        })
        $('#mmgisTracksSearch').on('input', function () {
            TimeUITracks.setSearchQuery($(this).val())
        })

        // Top drag-resize handle for Expand-UP drawer (clamped to 65vh max)
        $('#mmgisTimeUIResizeBar').on('mousedown', function (e) {
            e.preventDefault()
            const split = document.querySelector(
                '#mmgisTimeUITracksRoot .mmgisTracksSplit'
            )
            if (!split) return
            const startY = e.clientY
            const startH = split.getBoundingClientRect().height
            const maxH = Math.round(window.innerHeight * 0.62)
            const onMove = (ev) => {
                const nextH = Math.max(
                    110,
                    Math.min(maxH, Math.round(startH + (startY - ev.clientY)))
                )
                TimeUITracks._customHeight = nextH
                split.style.height = `${nextH}px`
            }
            const onUp = () => {
                window.removeEventListener('mousemove', onMove)
                window.removeEventListener('mouseup', onUp)
            }
            window.addEventListener('mousemove', onMove)
            window.addEventListener('mouseup', onUp)
        })

        // Re-thin timeline ticks & sync rail widths when timeline resizes
        if (
            _getUIStore().getState().isMobile !== true &&
            typeof ResizeObserver !== 'undefined'
        ) {
            const tlEl = document.getElementById('mmgisTimeUITimeline')
            if (tlEl) {
                let resizeRaf = null
                TimeUI._timelineResizeObserver = new ResizeObserver(() => {
                    if (resizeRaf) cancelAnimationFrame(resizeRaf)
                    resizeRaf = requestAnimationFrame(() => {
                        if (
                            TimeUI._timelineStartTimestamp != null &&
                            TimeUI._timelineEndTimestamp != null
                        ) {
                            TimeUI._drawTimeLine()
                        }
                        TimeUITracks.syncRailWidths()
                    })
                })
                TimeUI._timelineResizeObserver.observe(tlEl)
            }
        }

        // Timeline pan and zoom
        // zoom
        $('#mmgisTimeUITimelineInner').on('wheel', function (e) {
            if (TimeUI.play) return
            // Hide hover highlight during zoom
            $('#mmgisTimeUITimelineHover').css('opacity', 0)
            const x = e.originalEvent.offsetX
            const width = document
                .getElementById('mmgisTimeUITimelineInner')
                .getBoundingClientRect().width
            // As opposed to per-cent
            const perun = x / width
            const direction = e.originalEvent.deltaY > 0 ? 1 : -1
            const AMOUNT = 0.07
            const dif =
                TimeUI._timelineEndTimestamp - TimeUI._timelineStartTimestamp
            const maxChangeAmount = dif * AMOUNT

            const nextStart =
                TimeUI._timelineStartTimestamp -
                0 -
                perun * maxChangeAmount * direction
            const nextEnd =
                TimeUI._timelineEndTimestamp -
                0 +
                (1 - perun) * maxChangeAmount * direction

            TimeUI._drawTimeLine(nextStart, nextEnd)

            TimeUI._refreshHistogramDebounced()
        })

        // Drag range extent middle handle to move entire range
        $(document).on(
            'mousedown',
            '#mmgisTimeUITimelineExtentHandle',
            function (e) {
                if (TimeUI.play || TimeUI.modes[TimeUI.modeIndex] !== 'Range') {
                    TimeUI._extentDragging = false
                    return
                }
                e.stopPropagation() // Prevent timeline pan from triggering
                TimeUI._extentDragging = true
                TimeUI._extentDragStartX = e.originalEvent.pageX
                TimeUI._extentDragStartTimestamp = TimeUI._startTimestamp
                TimeUI._extentDragEndTimestamp = TimeUI._endTimestamp
                // Show fake input boxes during drag
                $('#mmgisTimeUIStartWrapperFake').css('display', 'flex')
                $('#mmgisTimeUIEndWrapperFake').css('display', 'flex')
                $('body').on('mousemove', TimeUI._extentDrag)
            }
        )
        $('body').on('mouseup', function () {
            if (TimeUI._extentDragging === true) {
                $('body').off('mousemove', TimeUI._extentDrag)
                TimeUI._extentDragging = false
                // Hide fake input boxes
                $('#mmgisTimeUIStartWrapperFake').css('display', 'none')
                $('#mmgisTimeUIEndWrapperFake').css('display', 'none')

                // Now actually update the times (only once)
                if (
                    TimeUI._extentDragFinalStart != null &&
                    TimeUI._extentDragFinalEnd != null
                ) {
                    TimeUI.updateTimes(
                        TimeUI.removeOffset(TimeUI._extentDragFinalStart),
                        TimeUI.removeOffset(TimeUI._extentDragFinalEnd),
                        TimeUI.removeOffset(TimeUI._extentDragFinalEnd)
                    )
                    TimeUI._extentDragFinalStart = null
                    TimeUI._extentDragFinalEnd = null
                }
            }
        })

        // pan
        $('#mmgisTimeUITimelineInner').on('mousedown', function (e) {
            if (TimeUI.play) {
                TimeUI._timelineDragging = false
                return
            }
            TimeUI._timelineDragging = true
            TimeUI._dragOccurred = false // Reset drag flag on mousedown
            // Store initial mouse position for distance calculation
            TimeUI._dragStartPageX = e.originalEvent.pageX
            TimeUI._dragStartPageY = e.originalEvent.pageY
            $('#mmgisTimeUITimelineSlider').css({ pointerEvents: 'none' })
            TimeUI._lastDragPageX = e.originalEvent.pageX
            $('body').on('mousemove', TimeUI._timelineDrag)
        })
        $('body').on('mouseup', function () {
            if (TimeUI._timelineDragging === true) {
                $('#mmgisTimeUITimelineSlider').css({
                    pointerEvents: 'inherit',
                })
                $('#mmgisTimeUITimelineInner').off('body', TimeUI._timelineDrag)

                // If actual dragging occurred, set flag to ignore next click
                if (TimeUI._dragOccurred) {
                    TimeUI._justDragged = true
                    // Reset the flag after a short delay to ensure click is blocked
                    setTimeout(() => {
                        TimeUI._justDragged = false
                    }, 50)
                }

                TimeUI._lastDragPageX = 0
                TimeUI._dragStartPageX = 0
                TimeUI._dragStartPageY = 0
                TimeUI._timelineDragging = false
            }
        })

        // Click to select timeline interval
        $('#mmgisTimeUITimelineInner').on('click', function (e) {
            // Ignore click if it was actually a drag
            if (TimeUI._justDragged) {
                TimeUI._justDragged = false
                return
            }

            if (TimeUI.play) return
            if (!TimeUI._currentTimelineUnit) return

            const mode = TimeUI.modes[TimeUI.modeIndex]

            // Disable Present mode if active
            if (TimeUI.now) {
                TimeUI.toggleTimeNow(false)
            }

            // Calculate clicked timestamp from mouse position
            const x = e.originalEvent.offsetX
            const width = document
                .getElementById('mmgisTimeUITimelineInner')
                .getBoundingClientRect().width

            const clickedTimestamp = F_.linearScale(
                [0, width],
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                x
            )

            // Snap to start of the period containing the clicked timestamp
            const clickedMoment = moment.utc(clickedTimestamp)
            let periodStart, periodEnd

            // Handle decade specially (moment.js doesn't support 'decade')
            if (TimeUI._currentTimelineUnit === 'decade') {
                const year = clickedMoment.year()
                const decadeStart = Math.floor(year / 10) * 10
                periodStart = moment.utc().year(decadeStart).startOf('year')
                periodEnd = moment
                    .utc()
                    .year(decadeStart + 10)
                    .startOf('year')
            } else if (TimeUI._currentTimelineUnit === 'second') {
                // Handle second specially if needed
                periodStart = clickedMoment.clone().startOf('second')
                periodEnd = periodStart.clone().add(1, 'second')
            } else {
                // Normal moment.js units
                periodStart = clickedMoment
                    .clone()
                    .startOf(TimeUI._currentTimelineUnit)
                periodEnd = periodStart
                    .clone()
                    .add(1, TimeUI._currentTimelineUnit)
            }

            if (mode === 'Point') {
                // Point mode: Set active time to the period start
                TimeUI.updateTimes(
                    null,
                    periodStart.toISOString(),
                    periodStart.toISOString()
                )
            } else {
                // Range mode: Set start and end to encompass the period
                TimeUI.updateTimes(
                    periodStart.toISOString(),
                    periodEnd.toISOString(),
                    periodEnd.toISOString()
                )
            }

            TimeUI._remakeTimeSlider(true)
        })

        // Hover to highlight timeline period
        $('#mmgisTimeUITimelineInner').on('mousemove', function (e) {
            if (TimeUI.play) return
            if (!TimeUI._currentTimelineUnit) return

            const x = e.originalEvent.offsetX
            const width = document
                .getElementById('mmgisTimeUITimelineInner')
                .getBoundingClientRect().width

            const hoveredTimestamp = F_.linearScale(
                [0, width],
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                x
            )

            const hoveredMoment = moment.utc(hoveredTimestamp)
            let periodStart, periodEnd

            // Handle decade specially (moment.js doesn't support 'decade')
            if (TimeUI._currentTimelineUnit === 'decade') {
                const year = hoveredMoment.year()
                const decadeStart = Math.floor(year / 10) * 10
                periodStart = moment.utc().year(decadeStart).startOf('year')
                periodEnd = moment
                    .utc()
                    .year(decadeStart + 10)
                    .startOf('year')
            } else if (TimeUI._currentTimelineUnit === 'second') {
                periodStart = hoveredMoment.clone().startOf('second')
                periodEnd = periodStart.clone().add(1, 'second')
            } else {
                periodStart = hoveredMoment
                    .clone()
                    .startOf(TimeUI._currentTimelineUnit)
                periodEnd = periodStart
                    .clone()
                    .add(1, TimeUI._currentTimelineUnit)
            }

            // Calculate position and width for the highlight
            let startPos = F_.linearScale(
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                [0, 100],
                periodStart.valueOf()
            )
            let endPos = F_.linearScale(
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                [0, 100],
                periodEnd.valueOf()
            )

            // Clamp to timeline bounds
            startPos = Math.max(0, Math.min(100, startPos))
            endPos = Math.max(0, Math.min(100, endPos))

            $('#mmgisTimeUITimelineHover')
                .css('opacity', 1)
                .css('left', `${startPos}%`)
                .css('width', `${endPos - startPos}%`)

            // Floating hover timestamp readout (clamped inside timeline bounds) + crosshair sync
            const hoverPct = Math.max(0, Math.min(100, (x / width) * 100))
            const $tip = $('#mmgisTimeUITimelineHoverTip')
            $tip.text(`${hoveredMoment.format('YYYY-MM-DD HH:mm')} UTC`)
            const tipW = $tip[0]?.offsetWidth || 126
            const halfW = tipW / 2
            const clampedPx = Math.max(
                halfW + 4,
                Math.min(width - halfW - 4, x)
            )
            $tip.css({ opacity: 1, left: `${clampedPx}px` })
            TimeUITracks.setCrosshair(hoverPct)
        })

        $('#mmgisTimeUITimelineInner').on('mouseleave', function () {
            $('#mmgisTimeUITimelineHover').css('opacity', 0)
            $('#mmgisTimeUITimelineHoverTip').css('opacity', 0)
            TimeUITracks.setCrosshair(null)
        })
        // The lanes sit under the timeline's pointer surface, so it says
        // which layers have data at the pointer's time when it is over them
        $('#mmgisTimeUITimelineInner').on('mousemove', function (e) {
            TimeUI._showCoverageTipAt(e.clientX, e.clientY)
        })
        $('#mmgisTimeUITimelineInner').on('mouseleave', function () {
            TimeUI._coverageTippy?.hide()
        })

        // Time
        const options = {
            display: {
                viewMode: 'months',
                components: {
                    decades: true,
                    year: true,
                    month: true,
                    date: true,
                    hours: true,
                    minutes: true,
                    seconds: true,
                },
                buttons: {
                    today: false,
                    clear: false,
                    close: true,
                },
                theme: 'dark',
                icons: {
                    type: 'icons',
                    time: 'mdi mdi-clock-outline mdi-18px',
                    date: 'mdi mdi-calendar-outline mdi-18px',
                    up: 'mdi mdi-chevron-up mdi-18px',
                    down: 'mdi mdi-chevron-down mdi-18px',
                    previous: 'mdi mdi-chevron-left mdi-18px',
                    next: 'mdi mdi-chevron-right mdi-18px',
                    today: 'mdi mdi-calendar-today mdi-18px',
                    clear: 'mdi mdi-delete mdi-18px',
                    close: 'mdi mdi-check-bold mdi-18px',
                },
            },
            // Typed input is parsed with this; keep it in step with FORMAT
            localization: {
                format: 'yyyy-MM-dd HH:mm:ss',
                hourCycle: 'h23',
            },
            useCurrent: false,
            //promptTimeOnDateChange: true,
            promptTimeOnDateChangeTransitionDelay: 200,
        }

        const startElm = document.getElementById('mmgisTimeUIStart')
        TimeUI.startTempus = new TempusDominus(startElm, options)
        TimeUI.startTempus.dates.formatInput = function (date) {
            return moment(date).format(FORMAT)
        }

        const endElm = document.getElementById('mmgisTimeUIEnd')
        TimeUI.endTempus = new TempusDominus(endElm, options)
        TimeUI.endTempus.dates.formatInput = function (date) {
            return moment(date).format(FORMAT)
        }

        // Mark the days that the on layers have data for in both calendars
        TimeUI._attachPickerAvailability(TimeUI.startTempus)
        TimeUI._attachPickerAvailability(TimeUI.endTempus)

        // Don't let end date be before start date
        TimeUI.startTempus.subscribe(Namespace.events.change, (e) => {
            if (TimeUI.startTempus.dontChangeAnythingElse !== true) {
                TimeUI.setStartTime(
                    moment.utc(e.date).toISOString(),
                    TimeUI.startTempus.dontChangeNext,
                    null,
                    e.oldDate != null
                )
                TimeUI.startTempusSavedLastDate = e.date
                TimeUI.endTempus.updateOptions({
                    restrictions: {
                        minDate: e.date,
                    },
                })

                TimeUI._remakeTimeSlider()
                TimeUI.startTempus.dontChangeNext = false
                // Update expanded rows if expanded
                if (TimeUI.expanded) {
                    TimeUI._populateExpandedRows()
                }
            }
            TimeUI.startTempus.dontChangeAnythingElse = false
        })
        // Don't let start date be after end date
        TimeUI.endTempus.subscribe(Namespace.events.change, (e) => {
            if (
                TimeUI._startTimestamp != null &&
                TimeUI.endTempus.dontChangeAnythingElse !== true
            ) {
                TimeUI.setEndTime(
                    moment.utc(e.date).toISOString(),
                    TimeUI.endTempus.dontChangeNext,
                    e.oldDate != null
                )
                TimeUI.endTempusSavedLastDate = e.date

                TimeUI.startTempus.updateOptions({
                    restrictions: {
                        maxDate: e.date,
                    },
                })
                TimeUI._remakeTimeSlider()
                TimeUI.endTempus.dontChangeNext = false
                // Update expanded rows if expanded
                if (TimeUI.expanded) {
                    TimeUI._populateExpandedRows()
                }
            }
            TimeUI.endTempus.dontChangeAnythingElse = false
        })

        // Disable Now when picking so that date restrictions don't keep applying and hiding calendar
        TimeUI.startTempus.subscribe(Namespace.events.show, (e) => {
            if (TimeUI.now) {
                TimeUI.now = false
                TimeUI.reNow = true
            }
        })
        TimeUI.startTempus.subscribe(Namespace.events.hide, (e) => {
            if (TimeUI.reNow) {
                TimeUI.now = true
                TimeUI.reNow = false
            }
        })

        if (_getUIStore().getState().isMobile !== true) {
            tippy('#mmgisTimeUITuneTrigger', {
                content: 'Time Options (Mode, Quick Select, Playback, Fit)',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIPlay', {
                content: 'Play / Pause',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIFitTime', {
                content: 'Fit Time to Time-Window',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIFitWindow', {
                content: 'Fit Time-Window to Time',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIFollowFeature', {
                content: 'Follow Selected Feature',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIPresent', {
                content: 'Toggle Present / Live Mode',
                placement: 'top',
                theme: 'blue',
            })
            tippy('#mmgisTimeUIExpand', {
                content: 'Toggle Tracks & Calendar',
                placement: 'top',
                theme: 'blue',
            })
        }

        // Initialize live progress duration on load
        TimeUI._refreshLiveProgress()

        if (L_.configData.time?.startInPointMode == true) {
            TimeUI.modeIndex = TimeUI.modes.indexOf('Point')
            TimeUI._startingModeIndex = TimeUI.modes.indexOf('Point')
        }
        // Mode dropdown
        $('#mmgisTimeUIModeDropdown').html(
            Dropy.construct(TimeUI.modes, 'Mode', TimeUI._startingModeIndex, {
                openUp: true,
                dark: true,
            })
        )

        Dropy.init($('#mmgisTimeUIModeDropdown'), TimeUI.changeMode)

        // Quick Select dropdown
        const quickSelectOptions = [
            'Decade',
            'Year',
            'Month',
            'Day',
            'Hour',
            'Minute',
        ]
        $('#mmgisTimeUIQuickSelectDropdown').html(
            Dropy.construct(quickSelectOptions, 'Period', null, {
                openUp: true,
                dark: true,
            })
        )
        Dropy.init(
            $('#mmgisTimeUIQuickSelectDropdown'),
            TimeUI.quickSelectPeriod
        )

        // Step WithinBeyond dropdown
        $('#mmgisTimeUIStepWithinBeyondDropdown').html(
            Dropy.construct(
                ['Playback', 'Shift'],
                'Mode',
                TimeUI.stepWithinBeyondIndex,
                {
                    openUp: true,
                    dark: true,
                }
            )
        )
        Dropy.init($('#mmgisTimeUIStepWithinBeyondDropdown'), function (idx) {
            TimeUI.stepWithinBeyondIndex = idx
            const isMobile = _getUIStore().getState().isMobile === true
            if (idx === 0) {
                if (isMobile) {
                    $('#mmgisTimeUIPlay').css('display', 'inline-flex')
                    $('#mmgisTimeUIBottomPrevious').css('display', 'none')
                    $('#mmgisTimeUIBottomNext').css('display', 'none')
                } else {
                    $('#mmgisTimeUIPopoverPlay').css('display', 'inline-flex')
                    $('#mmgisTimeUIBottomPrevious').css('display', 'inline-flex')
                    $('#mmgisTimeUIBottomNext').css('display', 'inline-flex')
                }
                $('#mmgisTimeUIRate').css('display', 'flex')
            } else if (idx === 1) {
                if (isMobile) {
                    $('#mmgisTimeUIPlay').css('display', 'none')
                    $('#mmgisTimeUIRate').css('display', 'none')
                } else {
                    $('#mmgisTimeUIPopoverPlay').css('display', 'none')
                    $('#mmgisTimeUIRate').css('display', 'flex')
                }
                $('#mmgisTimeUIBottomPrevious').css('display', 'inline-flex')
                $('#mmgisTimeUIBottomNext').css('display', 'inline-flex')
            }
            TimeUI._refreshIntervals()
        })
        // Step dropdown
        $('#mmgisTimeUIStepDropdown').html(
            Dropy.construct(
                Object.keys(MS).map((k) => `${k.capitalizeFirstLetter()}`),
                'Step',
                TimeUI.stepIndex,
                {
                    openUp: true,
                    dark: true,
                }
            )
        )
        Dropy.init($('#mmgisTimeUIStepDropdown'), function (idx) {
            TimeUI.stepIndex = idx
            TimeUI._refreshIntervals()
        })
        // Rate dropdown
        $('#mmgisTimeUIRateDropdown').html(
            Dropy.construct(
                TimeUI.intervalNames,
                'Rate',
                TimeUI.intervalIndex,
                {
                    openUp: true,
                    dark: true,
                }
            )
        )
        Dropy.init($('#mmgisTimeUIRateDropdown'), function (idx) {
            TimeUI.intervalIndex = idx
            TimeUI._refreshIntervals()
            TimeUI._refreshLiveProgress()
        })

        // Interval Duration dropdown
        $('#mmgisTimeUIIntervalDurationDropdown').html(
            Dropy.construct(
                Object.keys(MS).map((k) => `1 ${k.capitalizeFirstLetter()}`),
                'Step',
                TimeUI.stepIndex,
                {
                    openUp: true,
                    dark: true,
                }
            )
        )
        Dropy.init($('#mmgisTimeUIIntervalDurationDropdown'), function (idx) {
            TimeUI.stepIndex = idx
            TimeUI._refreshIntervals()
        })
        // Interval Step dropdown
        $('#mmgisTimeUIIntervalStepDropdown').html(
            Dropy.construct(
                TimeUI.intervalNames,
                'Rate',
                TimeUI.intervalIndex,
                {
                    openUp: true,
                    dark: true,
                }
            )
        )
        Dropy.init($('#mmgisTimeUIIntervalStepDropdown'), function (idx) {
            TimeUI.intervalIndex = idx
            TimeUI._refreshIntervals()
        })

        let dateAddSec = null

        // Initial end
        if (L_.FUTURES.endTime != null) {
            L_.configData.time.initialend = L_.FUTURES.endTime
        }

        // parse formats like "2024-03-04T14:05:00Z + 10000000" for relative times
        dateAddSec = TimeUI.getDateAdditionalSeconds(
            L_.configData.time.initialend
        )
        if (
            L_.configData.time.initialend != null &&
            dateAddSec.dateString != 'now'
        ) {
            const dateStaged = new Date(dateAddSec.dateString)
            if (dateStaged == 'Invalid Date') {
                TimeUI._initialEnd = new Date()
                console.warn(
                    "Invalid 'Initial End Time' provided. Defaulting to 'now'."
                )
            } else TimeUI._initialEnd = dateStaged
        } else TimeUI._initialEnd = new Date()
        TimeUI._initialEnd.setSeconds(
            TimeUI._initialEnd.getSeconds() + dateAddSec.additionalSeconds
        )

        if (L_.configData.time.initialwindowend != null) {
            // parse formats like "2024-03-04T14:05:00Z + 10000000" for relative times
            dateAddSec = TimeUI.getDateAdditionalSeconds(
                L_.configData.time.initialwindowend
            )
            if (dateAddSec.dateString != 'now') {
                const dateStaged = new Date(dateAddSec.dateString)
                if (dateStaged == 'Invalid Date') {
                    TimeUI._timelineEndTimestamp = new Date()
                    console.warn(
                        "Invalid 'Initial Window End Time' provided. Defaulting to 'now'."
                    )
                } else {
                    dateStaged.setSeconds(
                        dateStaged.getSeconds() + dateAddSec.additionalSeconds
                    )
                    TimeUI._timelineEndTimestamp = dateStaged.getTime()
                }
            } else {
                const dateStaged = new Date()
                dateStaged.setSeconds(
                    dateStaged.getSeconds() + dateAddSec.additionalSeconds
                )
                TimeUI._timelineEndTimestamp = dateStaged.getTime()
            }
        }

        // Initial start
        // Start 1 month ago
        TimeUI._initialStart = new Date(TimeUI._initialEnd)
        if (L_.FUTURES.startTime != null) {
            L_.configData.time.initialstart = L_.FUTURES.startTime
        }

        if (L_.configData.time.initialstart == null)
            TimeUI._initialStart.setUTCMonth(
                TimeUI._initialStart.getUTCMonth() - 1
            )
        else {
            // parse formats like "2024-03-04T14:05:00Z + 10000000" for relative times
            dateAddSec = TimeUI.getDateAdditionalSeconds(
                L_.configData.time.initialstart
            )

            if (dateAddSec.dateString != 'now') {
                const dateStaged = new Date(dateAddSec.dateString)
                if (dateStaged == 'Invalid Date') {
                    TimeUI._initialStart.setUTCMonth(
                        TimeUI._initialStart.getUTCMonth() - 1
                    )
                    console.warn(
                        "Invalid 'Initial Start Time' provided. Defaulting to 1 month before the end time."
                    )
                } else {
                    dateStaged.setSeconds(
                        dateStaged.getSeconds() + dateAddSec.additionalSeconds
                    )
                    if (dateStaged.getTime() > TimeUI._initialEnd.getTime()) {
                        TimeUI._initialStart.setUTCMonth(
                            TimeUI._initialStart.getUTCMonth() - 1
                        )
                        console.warn(
                            "'Initial Start Time' cannot be later than the end time. Defaulting to 1 month before the end time."
                        )
                    } else TimeUI._initialStart = dateStaged
                }
            } else {
                const dateStaged = new Date()
                dateStaged.setSeconds(
                    dateStaged.getSeconds() + dateAddSec.additionalSeconds
                )
                if (dateStaged.getTime() > TimeUI._initialEnd.getTime()) {
                    TimeUI._initialStart.setUTCMonth(
                        TimeUI._initialStart.getUTCMonth() - 1
                    )
                    console.warn(
                        "'Initial Start Time' cannot be later than the end time. Defaulting to 1 month before the end time."
                    )
                } else TimeUI._initialStart = dateStaged
            }
        }

        // Initial Timeline window start
        if (L_.configData.time.initialwindowstart != null) {
            // parse formats like "2024-03-04T14:05:00Z + 10000000" for relative times
            dateAddSec = TimeUI.getDateAdditionalSeconds(
                L_.configData.time.initialwindowstart
            )

            if (dateAddSec.dateString != 'now') {
                const dateStaged = new Date(dateAddSec.dateString)
                if (dateStaged == 'Invalid Date') {
                    console.warn(
                        "Invalid 'Initial Window Start Time' provided."
                    )
                } else {
                    dateStaged.setSeconds(
                        dateStaged.getSeconds() + dateAddSec.additionalSeconds
                    )
                    if (
                        TimeUI._timelineEndTimestamp == null ||
                        dateStaged.getTime() > TimeUI._timelineEndTimestamp
                    ) {
                        console.warn(
                            "'Initial Window Start Time' cannot be later than the Initial Window End Time."
                        )
                    } else TimeUI._timelineStartTimestamp = dateStaged.getTime()
                }
            } else {
                const dateStaged = new Date()
                dateStaged.setSeconds(
                    dateStaged.getSeconds() + dateAddSec.additionalSeconds
                )
                if (
                    TimeUI._timelineEndTimestamp == null ||
                    dateStaged.getTime() > TimeUI._timelineEndTimestamp
                ) {
                    console.warn(
                        "'Initial Window Start Time' cannot be later than the Initial Window End Time."
                    )
                } else TimeUI._timelineStartTimestamp = dateStaged.getTime()
            }
        }

        // FIXME
        if (TimeUI.timeChange) {
            if (_getUIStore().getState().isMobile !== true) {
                // Initialize the time control times, but don't trigger events
                TimeUI.timeChange(
                    TimeUI._initialStart.toISOString(),
                    TimeUI._initialEnd.toISOString(),
                    null,
                    true
                )
            } else {
                // Mobile: use the same computed _initialStart/_initialEnd as desktop
                // (L_.TimeControl_ times aren't set yet at this point)
                TimeUI.timeChange(
                    TimeUI._initialStart.toISOString(),
                    TimeUI._initialEnd.toISOString(),
                    null,
                    true
                )
            }
        }
    },
    fina() {
        let date
        // Initial end
        date = new Date(TimeUI._initialEnd)
        const savedEndDate = new Date(date)

        const offsetEndDate = TimeUI.addOffset(date.getTime())
        const parsedEnd = TimeUI.endTempus.dates.parseInput(
            new Date(offsetEndDate)
        )
        TimeUI.endTempus.dates.setValue(parsedEnd)

        // Initial start
        // Start 1 month ago
        if (L_.configData.time.initialstart == null)
            date.setUTCMonth(date.getUTCMonth() - 1)
        else {
            const dateStaged = new Date(L_.configData.time.initialstart)
            if (dateStaged === 'Invalid Date') {
                date.setUTCMonth(date.getUTCMonth() - 1)
                console.warn(
                    "Invalid 'Initial Start Time' provided. Defaulting to 1 month before the end time."
                )
            } else if (dateStaged.getTime() > savedEndDate.getTime()) {
                date.setUTCMonth(date.getUTCMonth() - 1)
                console.warn(
                    "'Initial Start Time' cannot be later than the end time. Defaulting to 1 month before the end time."
                )
            } else date = dateStaged
        }
        date = new Date(TimeUI._initialStart)

        const offsetStartDate = TimeUI.addOffset(date.getTime())
        const parsedStart = TimeUI.startTempus.dates.parseInput(
            new Date(offsetStartDate)
        )
        TimeUI.startTempus.dates.setValue(parsedStart)

        $('#mmgisTimeUIPlay').on('click', TimeUI.togglePlay)
        $('#mmgisTimeUIPopoverPlay').on('click', TimeUI.togglePlay)
        $('#mmgisTimeUIBottomPrevious').on('click', TimeUI.stepPrevious)
        $('#mmgisTimeUIBottomNext').on('click', TimeUI.stepNext)
        $('#mmgisTimeUIFitTime').on('click', TimeUI.fitTimeToWindow)
        $('#mmgisTimeUIFitWindow').on('click', TimeUI.fitWindowToTime)
        $('#mmgisTimeUIFollowFeature').on('click', (e) => {
            e.stopPropagation()
            TimeUI.toggleFollowFeature()
        })
        $('#mmgisTimeUIPresent').on('click', (e) => {
            e.stopPropagation()
            TimeUI.toggleTimeNow()
        })
        $('#mmgisTimeUIExpand').on('click', TimeUI.toggleExpanded)
        // The lanes are redrawn when the timeline's width changes
        TimeUI._coverageResizeObserver?.disconnect()
        TimeUI._coverageResizeObserver = null
        const coverageTimeline = document.getElementById('mmgisTimeUITimeline')
        if (coverageTimeline != null && window.ResizeObserver) {
            TimeUI._coverageResizeObserver = new ResizeObserver(() =>
                TimeUI._renderCoverageLanes()
            )
            TimeUI._coverageResizeObserver.observe(coverageTimeline)
        }
        TimeUI._coverageTippy?.destroy()
        TimeUI._coverageTippy = null
        if (coverageTimeline != null)
            TimeUI._coverageTippy = tippy(coverageTimeline, {
                content: '',
                allowHTML: true,
                trigger: 'manual',
                placement: 'top',
                theme: 'blue',
                arrow: false,
                appendTo: document.body,
                maxWidth: 360,
            })

        TimeUI._remakeTimeSlider()
        TimeUI._setCurrentTime(true, savedEndDate)

        if (TimeUI.enabled) {
            TimeUI._makeHistogram()
        }

        if (L_.configData.time?.startInPointMode == true)
            TimeUI.changeMode(TimeUI.modes.indexOf('Point'))
        // Set modeIndex to 1/Point if a deeplink had an endtime but no starttime
        else if (TimeUI.modeIndex != TimeUI._startingModeIndex)
            TimeUI.changeMode(TimeUI._startingModeIndex)

        // Enable live (present) based on deeplink override, else config default
        const deeplinkLive = L_.FUTURES?.live
        if (TimeUI.now !== true) {
            if (deeplinkLive === true) {
                TimeUI.toggleTimeNow(true)
            } else if (
                deeplinkLive == null &&
                L_.configData.time?.liveByDefault === true
            ) {
                TimeUI.toggleTimeNow(true)
            }
        }
        TimeUI._refreshLiveProgress()

        // Apply expandedByDefault configuration
        // If TimeUI is currently visible, expand it now
        // If TimeUI is hidden, set the state so it expands when opened
        if (L_.configData.time?.expandedByDefault === true) {
            if ($('#timeUI').hasClass('active')) {
                // TimeUI is visible, expand it now
                // So that it gets flipped to true
                TimeUI.expanded = false
                TimeUI.toggleExpanded()
            } else {
                L_.subscribeOnTimeUIToggle(
                    'timeui_expanded_layout',
                    (isOpen) => {
                        if (isOpen) {
                            // So that it gets flipped to true
                            TimeUI.expanded = false
                            TimeUI.toggleExpanded()
                        }
                    }
                )
            }
            // Add the marker class to indicate default expanded state
            $('#timeUI').addClass('defaultExpanded')
        }

        // Restore follow state from deeplink after a delay to ensure layers are loaded
        if (L_.FUTURES.follow && L_.FUTURES.activePoint) {
            setTimeout(() => {
                TimeUI._restoreFollowFromDeeplink()
            }, 2000)
        }

        // Shift to view the selected elements in the expanded timeline
        TimeUI._shiftExpandedContainerView()

        if (_getUIStore().getState().isMobile === true) {
            // On mobile, expanded is always true so populate the rows
            TimeUI.expanded = true
            TimeUI._populateExpandedRows()
        }
    },
    _shiftExpandedContainerView() {
        // Shift to view the selected elements in the expanded timeline
        const containers = [
            'mmgisTimeUIYearsContainer',
            'mmgisTimeUIMonthsContainer',
            'mmgisTimeUIDaysContainer',
            'mmgisTimeUIHoursContainer',
        ]
        for (let container in containers) {
            let found = document.querySelectorAll(
                `#${containers[container]} > .selected`
            )
            if (found.length > 0) {
                found[0].scrollIntoView()
            }
        }
    },
    changeMode(idx) {
        TimeUI.modeIndex = idx
        $('.mmgisTuneSegBtn').removeClass('active')
        $(`.mmgisTuneSegBtn[data-mode-idx="${idx}"]`).addClass('active')
        if (TimeUI.modes[TimeUI.modeIndex] === 'Point') {
            $('#mmgisTimeUIStartWrapper').css({ display: 'none' })
            $('#mmgisTimeUIStartDiv').css({ display: 'block' })
            $('#mmgisTimeUIModeBadge').css({ display: 'flex' })
            if (!TimeUI.now) $('#mmgisTimeUIEndLabel').text('Active · UTC')
            // Remove end date enforcement
            TimeUI.endTempus.updateOptions({
                restrictions: {
                    minDate: new Date(0),
                },
            })
            TimeUI._savedRangeModeStartTime = TimeUI._startTimestamp
            TimeUI.updateTimes(TimeUI.removeOffset(0), null, null)
            $('#mmgisTimeUITimelineExtent').css('opacity', 0)
        } else {
            $('#mmgisTimeUIStartWrapper').css({ display: 'flex' })
            $('#mmgisTimeUIStartDiv').css({ display: 'block' })
            $('#mmgisTimeUIModeBadge').css({ display: 'none' })
            if (!TimeUI.now) $('#mmgisTimeUIEndLabel').text('End · UTC')
            // Reinforce min date
            TimeUI.endTempus.updateOptions({
                restrictions: {
                    minDate: TimeUI.startTempusSavedLastDate,
                },
            })
            if (TimeUI._savedRangeModeStartTime != null)
                TimeUI.updateTimes(
                    TimeUI.removeOffset(TimeUI._savedRangeModeStartTime),
                    null,
                    null
                )
            if (TimeUI._startTimestamp >= TimeUI._endTimestamp) {
                const offsetStartDate = new Date(TimeUI._endTimestamp)
                const parsedStart = TimeUI.startTempus.dates.parseInput(
                    new Date(offsetStartDate)
                )
                TimeUI.startTempus.dates.setValue(parsedStart)
            }
            $('#mmgisTimeUITimelineExtent').css('opacity', 1)
        }
        TimeUI._remakeTimeSlider(true)
        if (TimeUI.expanded && TimeUI._expandedTab === 'tracks') {
            TimeUITracks.render()
        } else {
            TimeUITracks.syncRailWidths()
        }
    },
    stepPrevious() {
        TimeUI._loopTime(true)
        if (TimeUI.modes[TimeUI.modeIndex] === 'Range')
            TimeUI.fitWindowToTime(true)
    },
    stepNext() {
        TimeUI._loopTime()
        if (TimeUI.modes[TimeUI.modeIndex] === 'Range')
            TimeUI.fitWindowToTime(true)
    },
    togglePlay(force, butDontActuallyPlay, dontRedrawExtent) {
        const mode = TimeUI.modes[TimeUI.modeIndex]
        if (TimeUI.play || force === false) {
            $('#mmgisTimeUIPlay')
                .removeClass('playing')
                .css('background', '')
                .css('color', '')
            $('#mmgisTimeUIPlay > i')
                .removeClass('mdi-pause')
                .addClass('mdi-play')
            $('#mmgisTimeUIPopoverPlay > i')
                .removeClass('mdi-pause')
                .addClass('mdi-play')
            $('#mmgisTimeUIPopoverPlay > span').text('Play')

            $('#mmgisTimeUITimelineExtent').css('opacity', 1)
            $('#mmgisTimeUITimelinePlayExtent').css('opacity', 0)
            TimeUI.play = false

            // Don't reposition active time on Stop for Point Mode
            if (mode === 'Point') {
                TimeUI._savedPlayEnd = null
            }

            // But do for Range Mode
            if (TimeUI._savedPlayEnd != null) {
                TimeUI.setCurrentTime(TimeUI._savedPlayEnd)
                TimeUI._remakeTimeSlider(true)
                TimeUI._savedPlayEnd = null
            }
        } else {
            $('#mmgisTimeUIPlay')
                .addClass('playing')
                .css('background', 'var(--color-p4)')
                .css('color', 'white')

            $('#mmgisTimeUIPlay > i')
                .removeClass('mdi-play')
                .addClass('mdi-pause')
            $('#mmgisTimeUIPopoverPlay > i')
                .removeClass('mdi-play')
                .addClass('mdi-pause')
            $('#mmgisTimeUIPopoverPlay > span').text('Pause')
            TimeUI.play = true
            TimeUI._savedPlayEnd = TimeUI.getCurrentTimestamp()
            TimeUI.now = false

            if (
                (dontRedrawExtent !== true ||
                    $('#mmgisTimeUITimelinePlayExtent').css('opacity') !==
                        '1') &&
                TimeUI.stepWithinBeyondIndex !== 1
            ) {
                $('#mmgisTimeUITimelineExtent').css('opacity', 0)
                if (mode === 'Point') {
                    $('#mmgisTimeUITimelinePlayExtent')
                        .css('opacity', 1)
                        .css('width', `100%`)
                        .css('left', `0px`)
                } else {
                    const timelineBCR = document
                        .getElementById('mmgisTimeUITimeline')
                        .getBoundingClientRect()
                    const left = F_.linearScale(
                        [
                            TimeUI._timelineStartTimestamp,
                            TimeUI._timelineEndTimestamp,
                        ],
                        [0, timelineBCR.width],
                        TimeUI.removeOffset(TimeUI._startTimestamp)
                    )
                    const right = F_.linearScale(
                        [
                            TimeUI._timelineStartTimestamp,
                            TimeUI._timelineEndTimestamp,
                        ],
                        [0, timelineBCR.width],
                        TimeUI.removeOffset(TimeUI._savedPlayEnd)
                    )
                    $('#mmgisTimeUITimelinePlayExtent')
                        .css('opacity', 1)
                        .css(
                            'width',
                            `${((right - left) / timelineBCR.width) * 100}%`
                        )
                        .css('left', `${(left / timelineBCR.width) * 100}%`)
                }
            }

            $('#mmgisTimeUIPresent').removeClass('on')
            $('#mmgisTimeUIEndWrapper').removeClass('live-active')
            $('#mmgisTimeUIEnd')
                .css('pointer-events', 'inherit')
                .prop('readonly', false)
                .removeAttr('tabindex')
            $('#mmgisTimeUIEndWrapper').css('cursor', 'inherit')
            const resetLbl = mode === 'Point' ? 'Active · UTC' : 'End · UTC'
            $('#mmgisTimeUIEndLabel').text(resetLbl)
            $('#mmgisTimeUIEndWrapper > span').text('End Time')
        }
        if (butDontActuallyPlay !== true) TimeUI._refreshIntervals()
        TimeUI._refreshLiveProgress()
    },
    _updateExtentIndicator(forceStartTimestamp, forceEndTimestamp) {
        if (TimeUI.play) return

        const mode = TimeUI.modes[TimeUI.modeIndex]

        if (mode === 'Point' || TimeUI.play) {
            $('#mmgisTimeUITimelineExtentHandle').remove()
        } else {
            const timelineBCR = document
                .getElementById('mmgisTimeUITimeline')
                .getBoundingClientRect()
            const left = F_.linearScale(
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                [0, timelineBCR.width],
                TimeUI.removeOffset(
                    forceStartTimestamp != null
                        ? forceStartTimestamp
                        : TimeUI._startTimestamp
                )
            )
            const right = F_.linearScale(
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                [0, timelineBCR.width],
                TimeUI.removeOffset(
                    forceEndTimestamp != null
                        ? forceEndTimestamp
                        : TimeUI._endTimestamp
                )
            )

            // Calculate percentages
            let leftPercent = (left / timelineBCR.width) * 100
            let rightPercent = (right / timelineBCR.width) * 100

            // Clamp to 0-100% range to only show visible portion
            leftPercent = Math.max(0, Math.min(100, leftPercent))
            rightPercent = Math.max(0, Math.min(100, rightPercent))

            const widthPercent = rightPercent - leftPercent

            $('#mmgisTimeUITimelineExtent')
                .css('opacity', 1)
                .css('width', `${widthPercent}%`)
                .css('left', `${leftPercent}%`)

            // Add or update the middle drag handle
            let extentHandle = $('#mmgisTimeUITimelineExtentHandle')
            if (extentHandle.length === 0) {
                $('#mmgisTimeUITimeline').append(
                    '<div id="mmgisTimeUITimelineExtentHandle">' +
                        '<i class="mdi mdi-drag-horizontal mdi-18px"></i>' +
                        '</div>'
                )
                extentHandle = $('#mmgisTimeUITimelineExtentHandle')
            }

            // Position handle in the middle of the extent
            const middlePos = left + (right - left) / 2
            extentHandle.css('left', `${middlePos}px`)
        }
    },
    _refreshIntervals(dontChange) {
        clearInterval(TimeUI.playInterval)
        if (TimeUI.play) {
            TimeUI._loopTime()
            TimeUI.playInterval = setInterval(
                TimeUI._loopTime,
                TimeUI.intervalValues[TimeUI.intervalIndex]
            )
        }

        clearInterval(TimeUI.presentTimeInterval)
        if (TimeUI.now) {
            TimeUI.presentTimeInterval = setInterval(() => {
                TimeUI._setCurrentTime(null, null, dontChange)
            }, TimeUI.intervalValues[TimeUI.intervalIndex])
        }
        TimeUI._refreshLiveProgress()
    },
    _refreshLiveProgress() {
        const dur = TimeUI.intervalValues[TimeUI.intervalIndex] || 1000
        const present = $('#mmgisTimeUIPresent')
        const progress = $('#mmgisTimeUIPresentProgress')
        progress.css('--live-duration', `${dur}ms`)
        if (TimeUI.now === true) {
            present.addClass('live')
            progress.css('opacity', 0.9)
            TimeUI._restartLiveProgressTransition()
        } else {
            present.removeClass('live')
            progress.css('opacity', 0)
            progress.css('transition', 'none')
            progress.css('width', '0')
        }
    },
    _restartLiveProgressTransition() {
        const dur = TimeUI.intervalValues[TimeUI.intervalIndex] || 1000
        const progress = $('#mmgisTimeUIPresentProgress')
        // Reset width to 0 without transition, then animate to 100%
        progress.css('transition', 'none')
        progress.css('width', '0')
        // Force reflow to apply width reset before re-enabling transition
        const _ = progress.get(0) && progress.get(0).offsetWidth
        progress.css('transition', `width ${dur}ms linear`)
        // Kick off the ramp
        progress.css('width', '100%')

        // Notify subscribers that progress is restarting
        if (TimeUI._progressCallbacks) {
            TimeUI._progressCallbacks.forEach((callback) => {
                try {
                    callback(dur)
                } catch (err) {
                    console.error('[TimeUI] Error in progress callback:', err)
                }
            })
        }
    },
    // Callback registration for components that want to sync with live progress
    _progressCallbacks: [],
    subscribeToProgress(callback) {
        if (!TimeUI._progressCallbacks) {
            TimeUI._progressCallbacks = []
        }
        TimeUI._progressCallbacks.push(callback)
    },
    unsubscribeFromProgress(callback) {
        if (!TimeUI._progressCallbacks) return
        const index = TimeUI._progressCallbacks.indexOf(callback)
        if (index > -1) {
            TimeUI._progressCallbacks.splice(index, 1)
        }
    },
    _loopTime(loopBackwards) {
        const mode = TimeUI.modes[TimeUI.modeIndex]
        const start =
            mode === 'Range'
                ? TimeUI._startTimestamp
                : TimeUI._timelineStartTimestamp

        const end =
            mode === 'Range'
                ? TimeUI._endTimestamp
                : TimeUI._timelineEndTimestamp
        const current = TimeUI.getCurrentTimestamp()
        const change =
            (loopBackwards === true ? -1 : 1) *
            (MS[Object.keys(MS)[TimeUI.stepIndex]] *
                parseFloat($('#mmgisTimeUIRateInput').val() || 1))

        let next = current + change

        if (TimeUI.stepWithinBeyondIndex === 0 || mode === 'Point') {
            if (mode === 'Point' && TimeUI.play !== true) {
                // Just push point in time forward
                TimeUI.updateTimes(null, TimeUI.removeOffset(next), next)
            } else {
                // Otherwise, keep within the time window for playback
                if (next > end) next = end
                if (current === end) next = start

                if (mode === 'Range') TimeUI.setCurrentTime(next)
                if (mode === 'Point')
                    TimeUI.setCurrentTime(next, null, null, true)
            }

            TimeUI._remakeTimeSlider(true)
        } else {
            let nextStart = TimeUI._startTimestamp + change
            TimeUI.updateTimes(
                TimeUI.removeOffset(nextStart),
                TimeUI.removeOffset(next),
                null
            )
        }
    },
    fitTimeToWindow() {
        let nextStart
        let nextEnd

        nextStart =
            TimeUI._timelineEndTimestamp != null
                ? TimeUI._timelineStartTimestamp
                : 0
        nextEnd =
            TimeUI._timelineStartTimestamp != null
                ? TimeUI.addOffset(TimeUI._timelineEndTimestamp)
                : 100

        TimeUI.updateTimes(nextStart, nextEnd, nextEnd)
    },
    fitWindowToTime(fitOnlyIfOutOfRange) {
        const rangeMode =
            TimeUI.modes[TimeUI.modeIndex] === 'Range' ? true : false

        let nextStart
        let nextEnd
        if (rangeMode) {
            // Match window edges exactly with time range
            nextStart = TimeUI.removeOffset(TimeUI._startTimestamp)
            nextEnd = TimeUI.removeOffset(TimeUI.getCurrentTimestamp())
        } else {
            // Adjust window such that Point is in its center
            const existingMin =
                TimeUI._timelineEndTimestamp != null
                    ? TimeUI._timelineStartTimestamp
                    : 0
            const existingMax =
                TimeUI._timelineStartTimestamp != null
                    ? TimeUI._timelineEndTimestamp
                    : 100
            const buffer = parseInt((existingMax - existingMin) / 2)

            nextStart = TimeUI.removeOffset(
                TimeUI.getCurrentTimestamp() - buffer
            )
            nextEnd = TimeUI.removeOffset(TimeUI.getCurrentTimestamp() + buffer)
        }
        if (fitOnlyIfOutOfRange === true) {
            if (TimeUI._timelineStartTimestamp < nextStart) {
                nextStart = null
            }
            if (TimeUI._timelineEndTimestamp > nextEnd) {
                nextEnd = null
            }
        }

        TimeUI._drawTimeLine(nextStart, nextEnd)

        clearTimeout(TimeUI._panHistoTimeout)
        TimeUI._clearHistogram()
        TimeUI._makeHistogram()
    },
    quickSelectPeriod(idx) {
        // Map index to period unit (must match quickSelectOptions order)
        const periods = ['decade', 'year', 'month', 'day', 'hour', 'minute']
        const unit = periods[idx]

        const mode = TimeUI.modes[TimeUI.modeIndex]

        // Disable Present mode if active
        if (TimeUI.now) {
            TimeUI.toggleTimeNow(false)
        }

        // Stop playback if active
        if (TimeUI.play) {
            TimeUI.togglePlay(false)
        }

        // Get the reference time (start time in Range mode, end time in Point mode)
        let referenceTime
        if (mode === 'Range') {
            referenceTime = moment.utc(
                TimeUI.removeOffset(TimeUI._startTimestamp)
            )
        } else {
            referenceTime = moment.utc(
                TimeUI.removeOffset(TimeUI._endTimestamp)
            )
        }

        // Snap to start of the period
        let periodStart, periodEnd

        // Handle decade specially (moment.js doesn't support 'decade')
        if (unit === 'decade') {
            const year = referenceTime.year()
            const decadeStart = Math.floor(year / 10) * 10
            periodStart = moment.utc().year(decadeStart).startOf('year')
            periodEnd = moment
                .utc()
                .year(decadeStart + 10)
                .startOf('year')
        } else {
            periodStart = referenceTime.clone().startOf(unit)
            periodEnd = periodStart.clone().add(1, unit)
        }

        if (mode === 'Point') {
            // Point mode: Just set the active time to the period start
            TimeUI.updateTimes(
                null,
                periodStart.toISOString(),
                periodStart.toISOString()
            )
        } else {
            // Range mode: Set start to period start and extend by period duration
            TimeUI.updateTimes(
                periodStart.toISOString(),
                periodEnd.toISOString(),
                periodEnd.toISOString()
            )
        }

        TimeUI._remakeTimeSlider(true)

        // Zoom timeline with 2-unit buffer on each side
        let bufferedStart, bufferedEnd
        if (unit === 'decade') {
            bufferedStart = periodStart.clone().subtract(20, 'years')
            bufferedEnd = periodEnd.clone().add(20, 'years')
        } else {
            bufferedStart = periodStart.clone().subtract(2, unit + 's')
            bufferedEnd = periodEnd.clone().add(2, unit + 's')
        }
        TimeUI._drawTimeLine(bufferedStart.valueOf(), bufferedEnd.valueOf())
        TimeUI._makeHistogram()

        // Close the Tune popover if open
        $('#timeUITunePopover').css({ display: 'none' })
        $('#mmgisTimeUITuneTrigger').removeClass('active')
        TimeUI._popoverTuneOpen = false
    },
    toggleTimeNow(force) {
        if ((!TimeUI.now && typeof force != 'boolean') || force === true) {
            $('#mmgisTimeUIPresent').addClass('on')
            $('#mmgisTimeUIEndWrapper')
                .addClass('live-active')
                .css('cursor', 'not-allowed')
            $('#mmgisTimeUIEnd')
                .css('pointer-events', 'none')
                .prop('readonly', true)
                .attr('tabindex', '-1')
                .trigger('blur')
            // Keep header concise beside the red LIVE pill (no duplicate "LIVE" text)
            $('#mmgisTimeUIEndLabel').text('UTC')
            $('#mmgisTimeUIEndWrapper > span').text('Live Time')
            TimeUI.now = true
            TimeUI.togglePlay(false)
        } else {
            clearInterval(TimeUI.presentTimeInterval)
            $('#mmgisTimeUIPresent').removeClass('on')
            $('#mmgisTimeUIEndWrapper')
                .removeClass('live-active')
                .css('cursor', 'inherit')
            $('#mmgisTimeUIEnd')
                .css('pointer-events', 'inherit')
                .prop('readonly', false)
                .removeAttr('tabindex')
            // Restore label
            const isPt = TimeUI.modes[TimeUI.modeIndex] === 'Point'
            $('#mmgisTimeUIEndLabel').text(isPt ? 'Active · UTC' : 'End · UTC')
            $('#mmgisTimeUIEndWrapper > span').text('Active Time')
            TimeUI.now = false

            // Disable follow mode when Present mode is turned off
            if (TimeUI.followEnabled) {
                TimeUI.clearFollowedFeature()
            }
        }
        TimeUI._refreshIntervals(true)
    },
    toggleFollowFeature() {
        if (!TimeUI.followEnabled) {
            // Check if we have a selected feature
            const activeFeature = L_.activeFeature
            if (
                !activeFeature ||
                !activeFeature.layer ||
                !activeFeature.layer.options ||
                !activeFeature.layer.options.layerName
            ) {
                // Show toast message
                Toast.info('Select a feature from a real-time layer first', 3000)
                return
            }

            const layerName = activeFeature.layer.options.layerName

            // Check if layer can be followed
            if (!TimeUI.canFollowLayer(layerName)) {
                return
            }

            // Enable following
            TimeUI.setFollowedFeature(activeFeature)
        } else {
            // Disable following
            TimeUI.clearFollowedFeature()
        }
    },
    canFollowLayer: function (layerName) {
        const layer = L_.layers.data[layerName]
        if (!layer) {
            // Show toast message
            Toast.error('Layer not found.', 3000)
            return false
        }

        // Layer must be time-enabled
        if (!layer.time || layer.time.enabled !== true) {
            // Show toast message
            Toast.error('Selected layer does not support real-time updates.', 3000)
            return false
        }

        // Layer must fetch new data (global or requery types)
        if (layer.time.type !== 'global' && layer.time.type !== 'requery') {
            // Show toast message
            Toast.error('Selected layer does not support real-time updates.', 3000)
            return false
        }

        // Present mode should be on for real-time following
        if (!TimeUI.now) {
            // Show toast message
            Toast.error('Present Mode is not active.', 3000)
            return false
        }

        return true
    },
    setFollowedFeature: function (feature) {
        if (!feature || !feature.feature) return

        TimeUI.followedFeature = {
            layerName: feature.layer.options.layerName,
            featureId:
                feature.feature.id ||
                F_.getIn(
                    feature.feature.properties,
                    L_.layers.data[feature.layer.options.layerName]?.variables
                        ?.useKeyAsName
                ) ||
                feature.feature.properties.name ||
                null,
            properties: feature.feature.properties,
            geometry: feature.feature.geometry,
        }
        TimeUI.followEnabled = true

        // Update UI
        $('#mmgisTimeUIFollowFeature')
            .css('background', 'var(--color-p4)')
            .css('color', 'white')
    },
    clearFollowedFeature: function () {
        TimeUI.followedFeature = null
        TimeUI.followEnabled = false

        // Update UI
        $('#mmgisTimeUIFollowFeature')
            .css('background', '')
            .css('color', 'var(--color-a5)')
    },
    toggleExpanded() {
        TimeUI.expanded = !TimeUI.expanded

        if (_getUIStore().getState().isMobile === true) {
            TimeUI.expanded = true
        }

        if (TimeUI.expanded) {
            // Expand the TimeUI (Expand UP above pinned bottom bar)
            $('#timeUI').addClass('expanded')
            $('#mmgisTimeUIExpandedContent').addClass('show')
            $('#mmgisTimeUIExpand').addClass('active')
            $('#mmgisTimeUIExpand > i')
                .removeClass('mdi-chevron-up')
                .addClass('mdi-chevron-down')

            // Populate the active drawer tab
            if (
                _getUIStore().getState().isMobile !== true &&
                TimeUI._expandedTab === 'tracks'
            ) {
                $('#mmgisTimeUITracksRoot').show()
                $('#mmgisTimeUICalendarRoot').hide()
                $('#mmgisTimeUIDrawerTools').css('display', 'flex')
                TimeUITracks.render()
            } else {
                TimeUI._populateExpandedRows()
            }
            TimeUI._renderCoverageLanes()

            // Realign popovers for expanded height
            TimeUI.alignPopovers()
        } else {
            // Collapse the TimeUI
            $('#timeUI').removeClass('expanded').removeClass('defaultExpanded')
            $('#mmgisTimeUIExpandedContent').removeClass('show')
            $('#mmgisTimeUIExpand').removeClass('active')
            $('#mmgisTimeUIExpand > i')
                .removeClass('mdi-chevron-down')
                .addClass('mdi-chevron-up')

            TimeUITracks.clearMapHighlight()

            // Realign popovers for collapsed height
            TimeUI.alignPopovers()
        }
        TimeUI._updateBottomUIHeight()
    },
    _populateExpandedRows() {
        // Populate Years Row
        TimeUI._populateYearsRow()

        // Populate Months Row
        TimeUI._populateMonthsRow()

        // Populate Days Row
        TimeUI._populateDaysRow()

        // Populate Hours Row
        TimeUI._populateHoursRow()

        if (_getUIStore().getState().isMobile !== true) {
            // Update range indicators
            TimeUI._updateRangeIndicators()
            if (TimeUI.expanded && TimeUI._expandedTab === 'tracks') {
                TimeUITracks.renderThrottled()
            } else if (TimeUI.expanded && TimeUI._expandedTab === 'calendar') {
                // Ensure selected Year/Month/Day/Hour stays visible on narrow screens
                ;[
                    'mmgisTimeUIYearsContainer',
                    'mmgisTimeUIMonthsContainer',
                    'mmgisTimeUIDaysContainer',
                    'mmgisTimeUIHoursContainer',
                ].forEach((cid) => {
                    const sel = document.querySelector(`#${cid} > .selected`)
                    if (sel && typeof sel.scrollIntoView === 'function') {
                        sel.scrollIntoView({
                            inline: 'center',
                            block: 'nearest',
                        })
                    }
                })
            }
        } else {
            // Update highlighted buttons as range if mobile
            TimeUI._updateRangeIndicatorsMobile()
        }
        TimeUI._paintButtonLanes()

        // Convert UTC timestamps to local time using addOffset to match display
        const startTime = moment(TimeUI.removeOffset(TimeUI._startTimestamp))
        const endTime = moment(TimeUI.removeOffset(TimeUI._endTimestamp))
    },
    _calculateRangePositions(containerType) {
        // Convert UTC timestamps to local time using addOffset to match display
        const startTime = moment.utc(
            moment(TimeUI.removeOffset(TimeUI._startTimestamp))
        )
        const endTime = moment.utc(
            moment(TimeUI.removeOffset(TimeUI._endTimestamp))
        )

        const mode = TimeUI.modes[TimeUI.modeIndex]

        let startPercent = 0
        let endPercent = 100

        let startPeriod = null
        let endPeriod = null

        if (containerType === 'years') {
            // Calculate fractional range for years row (last 20 years)
            const currentYear = moment().year()
            const firstVisibleYear = currentYear - 19
            const totalYears = 20

            // Calculate fractional position within the year (in local time)
            const startYearBegin = moment.utc([startTime.year(), 0, 1])
            const startYearEnd = moment.utc([startTime.year() + 1, 0, 1])
            const startYearFraction =
                (startTime.valueOf() - startYearBegin.valueOf()) /
                (startYearEnd.valueOf() - startYearBegin.valueOf())

            const endYearBegin = moment.utc([endTime.year(), 0, 1])
            const endYearEnd = moment.utc([endTime.year() + 1, 0, 1])
            const endYearFraction =
                (endTime.valueOf() - endYearBegin.valueOf()) /
                (endYearEnd.valueOf() - endYearBegin.valueOf())

            // Calculate position as percentage of visible years
            startPercent =
                ((startTime.year() - firstVisibleYear + startYearFraction) /
                    totalYears) *
                100
            endPercent =
                ((endTime.year() - firstVisibleYear + endYearFraction) /
                    totalYears) *
                100
            startPeriod = moment(TimeUI._startTimestamp).year()
            endPeriod = moment(TimeUI._endTimestamp).year()
        } else if (containerType === 'months') {
            // Calculate fractional range for months row (12 months)
            const selectedYear = moment
                .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
                .year()
            const totalMonths = 12

            // Calculate start position
            if (startTime.year() === selectedYear) {
                const startMonthBegin = moment.utc([
                    selectedYear,
                    startTime.month(),
                    1,
                ])
                // Handle December (month 11) + 1 = month 12 which rolls to next year
                const startMonthEnd =
                    startTime.month() === 11
                        ? moment.utc([selectedYear + 1, 0, 1])
                        : moment.utc([selectedYear, startTime.month() + 1, 1])
                const startMonthFraction =
                    (startTime.valueOf() - startMonthBegin.valueOf()) /
                    (startMonthEnd.valueOf() - startMonthBegin.valueOf())
                startPercent =
                    ((startTime.month() + startMonthFraction) / totalMonths) *
                    100
                startPeriod = startTime.month()
            } else if (startTime.year() < selectedYear) {
                startPercent = 0
                startPeriod = 0
            } else {
                startPercent = 100
                startPeriod = 11
            }

            // Calculate end position
            if (endTime.year() === selectedYear) {
                const endMonthBegin = moment.utc([
                    selectedYear,
                    endTime.month(),
                    1,
                ])
                // Handle December (month 11) + 1 = month 12 which rolls to next year
                const endMonthEnd =
                    endTime.month() === 11
                        ? moment.utc([selectedYear + 1, 0, 1])
                        : moment.utc([selectedYear, endTime.month() + 1, 1])
                const endMonthFraction =
                    (endTime.valueOf() - endMonthBegin.valueOf()) /
                    (endMonthEnd.valueOf() - endMonthBegin.valueOf())
                endPercent =
                    ((endTime.month() + endMonthFraction) / totalMonths) * 100
                endPeriod = endTime.month()
            } else if (endTime.year() > selectedYear) {
                endPercent = 100
                endPeriod = 11
            } else {
                endPercent = 0
                endPeriod = 0
            }
        } else if (containerType === 'days') {
            // Calculate fractional range for days row
            const selectedYear = moment
                .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
                .year()
            const selectedMonth = moment
                .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
                .month()
            const daysInMonth = moment
                .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
                .daysInMonth()

            // Calculate start position
            if (
                startTime.year() === selectedYear &&
                startTime.month() === selectedMonth
            ) {
                const startDayBegin = moment
                    .utc([selectedYear, selectedMonth, startTime.date()])
                    .startOf('day')
                const startDayEnd = moment
                    .utc([selectedYear, selectedMonth, startTime.date()])
                    .endOf('day')

                const startDayFraction =
                    (startTime.valueOf() - startDayBegin.valueOf()) /
                    (startDayEnd.valueOf() - startDayBegin.valueOf())
                startPercent =
                    ((startTime.date() - 1 + startDayFraction) / daysInMonth) *
                    100
                startPeriod = startTime.date()
            } else if (
                startTime.isBefore(moment([selectedYear, selectedMonth, 1]))
            ) {
                startPercent = 0
                startPeriod = 0
            } else {
                startPercent = 100
                endPeriod = 0
            }

            // Calculate end position
            if (
                endTime.year() === selectedYear &&
                endTime.month() === selectedMonth
            ) {
                const endDayBegin = moment
                    .utc([selectedYear, selectedMonth, endTime.date()])
                    .startOf('day')
                const endDayEnd = moment
                    .utc([selectedYear, selectedMonth, endTime.date()])
                    .endOf('day')
                const endDayFraction =
                    (endTime.valueOf() - endDayBegin.valueOf()) /
                    (endDayEnd.valueOf() - endDayBegin.valueOf())
                endPercent =
                    ((endTime.date() - 1 + endDayFraction) / daysInMonth) * 100
                endPeriod = endTime.date()
            } else if (
                endTime.isAfter(
                    moment([selectedYear, selectedMonth, daysInMonth]).endOf(
                        'day'
                    )
                )
            ) {
                endPercent = 100
                endPeriod = daysInMonth
            } else {
                endPercent = 0
            }
        } else if (containerType === 'hours') {
            // Calculate fractional range for hours row (24 hours)
            const selectedYear = moment(
                TimeUI.removeOffset(TimeUI._endTimestamp)
            ).year()
            const selectedMonth = moment(
                TimeUI.removeOffset(TimeUI._endTimestamp)
            ).month()
            const selectedDay = moment(
                TimeUI.removeOffset(TimeUI._endTimestamp)
            ).date()
            const totalHours = 24

            // Calculate start position
            if (
                startTime.year() === selectedYear &&
                startTime.month() === selectedMonth &&
                startTime.date() === selectedDay
            ) {
                const startHourBegin = moment
                    .utc([
                        selectedYear,
                        selectedMonth,
                        selectedDay,
                        startTime.hour(),
                    ])
                    .startOf('hour')
                const startHourEnd = moment
                    .utc([
                        selectedYear,
                        selectedMonth,
                        selectedDay,
                        startTime.hour(),
                    ])
                    .endOf('hour')

                const startHourFraction =
                    (startTime.valueOf() - startHourBegin.valueOf()) /
                    (startHourEnd.valueOf() - startHourBegin.valueOf())
                startPercent =
                    ((startTime.hour() + startHourFraction) / totalHours) * 100
                startPeriod = startTime.hour()
            } else if (
                startTime.isBefore(
                    moment([selectedYear, selectedMonth, selectedDay])
                )
            ) {
                startPercent = 0
                startPeriod = 0
            } else {
                startPercent = 100
                startPeriod = totalHours
            }

            // Calculate end position
            if (
                endTime.year() === selectedYear &&
                endTime.month() === selectedMonth &&
                endTime.date() === selectedDay
            ) {
                const endHourBegin = moment
                    .utc([
                        selectedYear,
                        selectedMonth,
                        selectedDay,
                        endTime.hour(),
                    ])
                    .startOf('hour')
                const endHourEnd = moment
                    .utc([
                        selectedYear,
                        selectedMonth,
                        selectedDay,
                        endTime.hour(),
                    ])
                    .endOf('hour')
                const endHourFraction =
                    (endTime.valueOf() - endHourBegin.valueOf()) /
                    (endHourEnd.valueOf() - endHourBegin.valueOf())
                endPercent =
                    ((endTime.hour() + endHourFraction) / totalHours) * 100
                endPeriod = endTime.hour()
            } else if (
                endTime.isAfter(
                    moment([
                        selectedYear,
                        selectedMonth,
                        selectedDay,
                        23,
                    ]).endOf('hour')
                )
            ) {
                endPercent = 100
                endPeriod = totalHours
            } else {
                endPercent = 0
                endPeriod = 0
            }
        }

        // Clamp to visible range
        startPercent = Math.max(0, Math.min(100, startPercent))
        endPercent = Math.max(0, Math.min(100, endPercent))

        let widthPercent = endPercent - startPercent

        // In Point mode, show narrow indicator (minimum 2% width)
        if (mode === 'Point') {
            widthPercent = Math.max(2, widthPercent)
        }

        return {
            left: startPercent,
            width: widthPercent,
            startPeriod,
            endPeriod,
        }
    },
    _updateRangeIndicators() {
        // Calculate and apply range positions for all rows
        const yearsRange = TimeUI._calculateRangePositions('years')
        const monthsRange = TimeUI._calculateRangePositions('months')
        const daysRange = TimeUI._calculateRangePositions('days')
        const hoursRange = TimeUI._calculateRangePositions('hours')

        // Helper function to convert percentage to pixels based on scrollable content width
        const applyRangePosition = (
            rangeSelector,
            containerSelector,
            rangeData
        ) => {
            const container = $(containerSelector)
            const scrollWidth = container[0].scrollWidth

            // Convert percentage to pixels based on full scrollable content width
            const leftPx = (rangeData.left / 100) * scrollWidth
            const widthPx = (rangeData.width / 100) * scrollWidth

            $(rangeSelector).css({
                left: leftPx + 'px',
                width: widthPx + 'px',
            })
        }

        // Update all range indicators with pixel-based positioning
        applyRangePosition(
            '#mmgisTimeUIYearsRange',
            '#mmgisTimeUIYearsContainer',
            yearsRange
        )
        applyRangePosition(
            '#mmgisTimeUIMonthsRange',
            '#mmgisTimeUIMonthsContainer',
            monthsRange
        )
        applyRangePosition(
            '#mmgisTimeUIDaysRange',
            '#mmgisTimeUIDaysContainer',
            daysRange
        )
        applyRangePosition(
            '#mmgisTimeUIHoursRange',
            '#mmgisTimeUIHoursContainer',
            hoursRange
        )
    },
    _updateRangeIndicatorsMobile() {
        const yearsRange = TimeUI._calculateRangePositions('years')
        const monthsRange = TimeUI._calculateRangePositions('months')
        const daysRange = TimeUI._calculateRangePositions('days')
        const hoursRange = TimeUI._calculateRangePositions('hours')

        const applyMobileRange = (
            containerSelector,
            containerType,
            rangeData
        ) => {
            $(containerSelector)
                .find('.mmgisTimeUIExpandedItem')
                .each(function () {
                    if (
                        $(this).attr(`data-${containerType}`) >=
                            rangeData.startPeriod &&
                        $(this).attr(`data-${containerType}`) <
                            rangeData.endPeriod
                    ) {
                        $(this).addClass('range')
                    }
                })
        }

        applyMobileRange('#mmgisTimeUIYearsContainer', 'year', yearsRange)
        applyMobileRange('#mmgisTimeUIMonthsContainer', 'month', monthsRange)
        applyMobileRange('#mmgisTimeUIDaysContainer', 'day', daysRange)
        applyMobileRange('#mmgisTimeUIHoursContainer', 'hour', hoursRange)
    },
    _populateYearsRow() {
        const container = $('#mmgisTimeUIYearsContainer')
        const rangeIndicator = $('#mmgisTimeUIYearsRange').detach()
        container.empty()
        container.append(rangeIndicator)

        // Get last 20 years
        const currentYear = moment().year()
        const startYear = currentYear - 19

        // Determine which year is currently selected (use addOffset to get local time)
        const selectedYear = moment
            .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
            .year()

        for (let year = startYear; year <= currentYear; year++) {
            const yearButton = $('<div>')
                .addClass('mmgisTimeUIExpandedItem')
                .text(year)
                .attr('data-year', year)

            // Highlight if this is the selected year
            if (year === selectedYear) {
                yearButton.addClass('selected')
            }

            // Add click handler
            yearButton.on('click', function () {
                TimeUI._selectYear(year)
            })

            container.append(yearButton)
        }
    },
    _populateMonthsRow() {
        const container = $('#mmgisTimeUIMonthsContainer')
        const rangeIndicator = $('#mmgisTimeUIMonthsRange').detach()
        container.empty()
        container.append(rangeIndicator)

        // Get 12 months
        const months = moment.months()

        // Determine which month is currently selected (use addOffset to get local time)
        const selectedMonth = moment
            .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
            .month()

        for (let i = 0; i < months.length; i++) {
            const monthButton = $('<div>')
                .addClass('mmgisTimeUIExpandedItem')
                .text(months[i])
                .attr('data-month', i)

            // Highlight if this is the selected month
            if (i === selectedMonth) {
                monthButton.addClass('selected')
            }

            // Add click handler
            monthButton.on('click', function () {
                TimeUI._selectMonth(i)
            })

            container.append(monthButton)
        }
    },
    _populateDaysRow() {
        const container = $('#mmgisTimeUIDaysContainer')
        const rangeIndicator = $('#mmgisTimeUIDaysRange').detach()
        container.empty()
        container.append(rangeIndicator)

        // Get the number of days in the selected month (use addOffset to get local time)
        const selectedMoment = moment(TimeUI._endTimestamp)
        const daysInMonth = selectedMoment.daysInMonth()
        const selectedDay = selectedMoment.date()

        for (let day = 1; day <= daysInMonth; day++) {
            const dayButton = $('<div>')
                .addClass('mmgisTimeUIExpandedItem')
                .text(day)
                .attr('data-day', day)

            // Highlight if this is the selected day
            if (day === selectedDay) {
                dayButton.addClass('selected')
            }

            // Add click handler
            dayButton.on('click', function () {
                TimeUI._selectDay(day)
            })

            container.append(dayButton)
        }
    },
    _selectYear(year) {
        // Select the entire year (Jan 1 00:00:00 to Dec 31 23:59:59)
        const startOfYear = moment.utc([year, 0, 1]).startOf('year').valueOf()
        const endOfYear = moment.utc([year, 11, 31]).endOf('year').valueOf()

        // Use the proper updateTimes function (removeOffset to convert local to UTC)
        TimeUI.updateTimes(startOfYear, endOfYear, endOfYear)

        // Pan the timeline to show the selected extent
        TimeUI.fitWindowToTime()

        // Refresh the expanded rows to update selection
        TimeUI._populateExpandedRows()
    },
    _selectMonth(monthIndex) {
        // Select the entire month for the current year (use addOffset to get local time)
        const selectedYear = moment
            .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
            .utc()
            .year()

        const startOfMonth = moment([selectedYear, monthIndex, 1])
            .startOf('month')
            .valueOf()
        const endOfMonth = moment([selectedYear, monthIndex, 1])
            .endOf('month')
            .valueOf()

        // Use the proper updateTimes function (removeOffset to convert local to UTC)
        TimeUI.updateTimes(
            TimeUI.removeOffset(startOfMonth),
            TimeUI.removeOffset(endOfMonth),
            TimeUI.removeOffset(endOfMonth)
        )

        // Pan the timeline to show the selected extent
        TimeUI.fitWindowToTime()

        // Refresh the expanded rows to update selection
        TimeUI._populateExpandedRows()
    },
    _selectDay(day) {
        // Select the entire day for the current month/year (use addOffset to get local time)
        const selectedMoment = moment
            .utc(moment(TimeUI.removeOffset(TimeUI._endTimestamp)))
            .utc()

        const selectedYear = selectedMoment.year()
        const selectedMonth = selectedMoment.month()
        const startOfDay = moment([selectedYear, selectedMonth, day])
            .startOf('day')
            .valueOf()
        const endOfDay = moment([selectedYear, selectedMonth, day])
            .endOf('day')
            .valueOf()

        // Use the proper updateTimes function (removeOffset to convert local to UTC)
        TimeUI.updateTimes(
            TimeUI.removeOffset(startOfDay),
            TimeUI.removeOffset(endOfDay),
            TimeUI.removeOffset(endOfDay)
        )

        // Pan the timeline to show the selected extent
        TimeUI.fitWindowToTime()

        // Refresh the expanded rows to update selection
        TimeUI._populateExpandedRows()
    },
    _populateHoursRow() {
        const container = $('#mmgisTimeUIHoursContainer')
        const rangeIndicator = $('#mmgisTimeUIHoursRange').detach()
        container.empty()
        container.append(rangeIndicator)

        // Get the selected hour
        const selectedMoment = moment.utc(
            moment(TimeUI.removeOffset(TimeUI._endTimestamp))
        )

        const selectedHour = selectedMoment.hour()

        // Generate 24 hours in 12-hour format with AM/PM
        for (let hour = 0; hour < 24; hour++) {
            // Convert to 12-hour format
            const hour12 = hour % 12 === 0 ? 12 : hour % 12
            const ampm = hour < 12 ? 'AM' : 'PM'
            const hourText = `${hour12} ${ampm}`

            const hourButton = $('<div>')
                .addClass('mmgisTimeUIExpandedItem')
                .text(hourText)
                .attr('data-hour', hour)

            // Highlight if this is the selected hour
            if (hour === selectedHour) {
                hourButton.addClass('selected')
            }

            // Add click handler
            hourButton.on('click', function () {
                TimeUI._selectHour(hour)
            })

            container.append(hourButton)
        }
    },
    _selectHour(hour) {
        // Select the entire hour for the current day/month/year
        const selectedMoment = moment(TimeUI._endTimestamp)
        const selectedYear = selectedMoment.year()
        const selectedMonth = selectedMoment.month()
        const selectedDay = selectedMoment.date()
        const startOfHour = moment([
            selectedYear,
            selectedMonth,
            selectedDay,
            hour,
        ])
            .startOf('hour')
            .valueOf()
        const endOfHour = moment([
            selectedYear,
            selectedMonth,
            selectedDay,
            hour,
        ])
            .endOf('hour')
            .valueOf()

        // Use the proper updateTimes function (removeOffset to convert local to UTC)
        TimeUI.updateTimes(
            TimeUI.removeOffset(startOfHour),
            TimeUI.removeOffset(endOfHour),
            TimeUI.removeOffset(endOfHour)
        )

        // Pan the timeline to show the selected extent
        TimeUI.fitWindowToTime()

        // Refresh the expanded rows to update selection
        TimeUI._populateExpandedRows()
    },
    _findFollowedFeature: function (layerName) {
        if (!TimeUI.followedFeature) return null

        const layer = L_.layers.layer[layerName]
        if (!layer) return null

        let foundFeature = null

        // Search through layer features
        layer.eachLayer(function (sublayer) {
            if (foundFeature) return

            if (sublayer.feature) {
                // Try to match by ID first
                if (TimeUI.followedFeature.featureId) {
                    const currentId =
                        sublayer.feature.id ||
                        F_.getIn(
                            sublayer.feature.properties,
                            L_.layers.data[layerName]?.variables?.useKeyAsName
                        ) ||
                        sublayer.feature.properties.name

                    if (currentId === TimeUI.followedFeature.featureId) {
                        foundFeature = sublayer
                        return
                    }
                }

                // If no ID match, try to match by properties (fallback)
                // This is less reliable but handles cases where features are recreated
                if (!foundFeature && sublayer.feature.properties) {
                    let propsMatch = true
                    const keyProps = ['name', 'id', 'sol', 'site']
                    for (let prop of keyProps) {
                        if (
                            TimeUI.followedFeature.properties[prop] !==
                                undefined &&
                            sublayer.feature.properties[prop] !==
                                TimeUI.followedFeature.properties[prop]
                        ) {
                            propsMatch = false
                            break
                        }
                    }
                    if (propsMatch) {
                        foundFeature = sublayer
                    }
                }
            }
        })

        return foundFeature
    },
    panToFollowedFeature: function () {
        if (!TimeUI.followEnabled || !TimeUI.followedFeature) return

        const layerName = TimeUI.followedFeature.layerName

        // Check if layer is still on
        if (!L_.layers.on[layerName]) {
            TimeUI.clearFollowedFeature()
            return
        }

        const feature = TimeUI._findFollowedFeature(layerName)

        if (feature) {
            let panTarget = null

            // Get center based on geometry type
            if (feature._latlng) {
                // Point geometry
                panTarget = feature._latlng
            } else if (feature.getBounds) {
                // Line or polygon geometry
                panTarget = feature.getBounds().getCenter()
            }

            if (panTarget && Map_.map) {
                // Use panTo for immediate panning
                Map_.map.panTo(panTarget)

                // Update the followed feature info in case geometry changed
                TimeUI.followedFeature.geometry = feature.feature.geometry
            }
        } else {
            // Feature not found - it may have gone out of time range
        }
    },
    _restoreFollowFromDeeplink: function () {
        // Check if we have an active point from the deeplink
        if (!L_.FUTURES.activePoint) {
            console.log('No active point found in deeplink')
            return
        }

        const layerName = L_.FUTURES.activePoint.layerName

        // Check if we can follow this layer
        if (!TimeUI.canFollowLayer(layerName)) {
            console.log(
                'Cannot restore follow state - layer not followable:',
                layerName
            )
            return
        }

        // Wait for the active feature to be set
        const waitForActiveFeature = () => {
            if (L_.activeFeature && L_.activeFeature.layerName === layerName) {
                // Enable follow mode
                TimeUI.toggleFollowFeature()
            } else {
                // Try again in a bit
                setTimeout(waitForActiveFeature, 500)
            }
        }

        waitForActiveFeature()
    },
    _remakeTimeSlider(ignoreHistogram) {
        if (_getUIStore().getState().isMobile === true) {
            return
        }

        const rangeMode =
            TimeUI.modes[TimeUI.modeIndex] === 'Range' ? true : false

        if (TimeUI.timeSlider) {
            TimeUI.timeSlider.$destroy()
            TimeUI.timeSlider = null
            $('#mmgisTimeUITimelineSlider').empty()
            if (rangeMode) $('#mmgisTimeUITimelineSlider').addClass('rangeMode')
            else $('#mmgisTimeUITimelineSlider').removeClass('rangeMode')
        }

        if (
            TimeUI._timelineStartTimestamp == null ||
            TimeUI._timelineEndTimestamp == null
        )
            return

        TimeUI._updateExtentIndicator()

        if (!TimeUI.play) {
            TimeUI._timeSliderTimestamp = TimeUI._endTimestamp
        }
        TimeUI.timeSlider = new RangeSliderPips({
            target: document.querySelector('#mmgisTimeUITimelineSlider'),
            props: {
                values: rangeMode
                    ? [
                          TimeUI.removeOffset(TimeUI._startTimestamp),
                          TimeUI.removeOffset(TimeUI.getCurrentTimestamp()),
                      ]
                    : [TimeUI.removeOffset(TimeUI.getCurrentTimestamp())],
                pips: false,
                min:
                    TimeUI._timelineEndTimestamp != null
                        ? TimeUI._timelineStartTimestamp
                        : 0,
                max:
                    TimeUI._timelineStartTimestamp != null
                        ? TimeUI._timelineEndTimestamp
                        : 100,
                range: rangeMode,
                pushy: false,
                float: false,
                springValues: {
                    stiffness: 0.15,
                    damping: 0.4,
                },
                handleFormatter: (v) => {
                    return moment.utc(TimeUI.removeOffset(v)).format(FORMAT)
                },
            },
        })
        TimeUI.timeSlider.$on('start', (e) => {
            TimeUI.toggleTimeNow(false)
            if (TimeUI.play) {
                TimeUI._savedPlayEnd = null
                TimeUI.togglePlay(false)
            }
            TimeUI._updateExtentIndicator()
        })
        TimeUI.timeSlider.$on('change', (e) => {
            let idx = 0
            if (TimeUI.modes[TimeUI.modeIndex] === 'Point') idx -= 1
            const date = new Date(e.detail.value)
            const offsetNowDate = TimeUI.addOffset(date.getTime())
            if (e.detail.activeHandle === idx) {
                $('#mmgisTimeUIStartWrapperFake').css('display', 'flex')
                $('#mmgisTimeUIStartFake').val(
                    moment
                        .utc(TimeUI.removeOffset(offsetNowDate))
                        .format(FORMAT)
                )
                TimeUI._updateExtentIndicator(moment.utc(offsetNowDate))
            }
            if (e.detail.activeHandle === idx + 1) {
                $('#mmgisTimeUIEndWrapperFake').css('display', 'flex')
                $('#mmgisTimeUIEndFake').val(
                    moment
                        .utc(TimeUI.removeOffset(offsetNowDate))
                        .format(FORMAT)
                )
                TimeUI._updateExtentIndicator(null, moment.utc(offsetNowDate))
            }
            // Update arrow button positions as handles move
            if (rangeMode) {
                TimeUI._updateRangeShiftButtonPositions()
            }
        })
        TimeUI.timeSlider.$on('stop', (e) => {
            $('#mmgisTimeUIStartWrapperFake').css('display', 'none')
            $('#mmgisTimeUIEndWrapperFake').css('display', 'none')

            let idx = 0
            if (TimeUI.modes[TimeUI.modeIndex] === 'Point') idx -= 1

            const date = new Date(e.detail.value)
            const offsetNowDate = TimeUI.addOffset(date.getTime())
            if (e.detail.activeHandle === idx) {
                const parsedNow = TimeUI.startTempus.dates.parseInput(
                    new Date(offsetNowDate)
                )
                TimeUI.startTempus.dates.setValue(parsedNow)
            }
            if (e.detail.activeHandle === idx + 1) {
                const parsedNow = TimeUI.endTempus.dates.parseInput(
                    new Date(offsetNowDate)
                )
                TimeUI.endTempus.dates.setValue(parsedNow)
            }
            TimeUI._updateExtentIndicator()
        })

        // Add arrow shift buttons to handles in range mode
        if (rangeMode && !TimeUI.play) {
            TimeUI._addRangeShiftButtons()
            setTimeout(() => {
                TimeUI._addRangeShiftButtons()
            }, 10) // Delay to ensure slider is fully rendered
        } else {
            // Remove arrow buttons when not in range mode
            $('.timeUIRangeShiftBtn').remove()
            if (TimeUI.play) {
                $('#mmgisTimeUITimelineExtentHandle').remove()
            }
        }

        const useUIStore = require('../UserInterface_/store/uiStore').default
        if (useUIStore.getState().timeUIActive && ignoreHistogram !== true)
            TimeUI._makeHistogram()

        TimeUI._renderIndicators()
    },
    _addRangeShiftButtons: function () {
        // Remove any existing buttons first
        $('.timeUIRangeShiftBtn').remove()

        const handles = $('#mmgisTimeUITimelineSlider .rangeHandle')
        if (handles.length !== 2) return

        // Add buttons to the timeline container (not inside the slider)
        const timeline = $('#mmgisTimeUITimeline')

        // Add left arrow for start handle
        timeline.append(
            '<div class="timeUIRangeShiftBtn timeUIRangeShiftLeft">' +
                '<i class="mdi mdi-menu-left mdi-36px"></i>' +
                '</div>'
        )

        // Add right arrow for end handle
        timeline.append(
            '<div class="timeUIRangeShiftBtn timeUIRangeShiftRight">' +
                '<i class="mdi mdi-menu-right mdi-36px"></i>' +
                '</div>'
        )

        // Position the buttons based on handle positions
        TimeUI._updateRangeShiftButtonPositions()

        // Attach click handlers
        $('.timeUIRangeShiftLeft').on('click', function (e) {
            e.stopPropagation()
            TimeUI._shiftRange(-1) // Shift left
        })

        $('.timeUIRangeShiftRight').on('click', function (e) {
            e.stopPropagation()
            TimeUI._shiftRange(1) // Shift right
        })
    },
    _updateRangeShiftButtonPositions: function () {
        const handles = $('#mmgisTimeUITimelineSlider .rangeHandle')
        if (handles.length !== 2) return

        const leftBtn = $('.timeUIRangeShiftLeft')
        const rightBtn = $('.timeUIRangeShiftRight')

        const sliderW = $('#mmgisTimeUITimeline').innerWidth() || 500
        if (leftBtn.length && handles[0]) {
            const leftHandle = $(handles[0])
            const leftPos = leftHandle.position().left
            const clampedLeft = Math.max(4, Math.min(sliderW - 22, leftPos - 14))
            leftBtn.css('left', `${clampedLeft}px`)
        }

        if (rightBtn.length && handles[1]) {
            const rightHandle = $(handles[1])
            const rightPos = rightHandle.position().left
            const clampedRight = Math.max(
                24,
                Math.min(sliderW - 20, rightPos + 24)
            )
            rightBtn.css('left', `${clampedRight}px`)
        }
    },
    // When each layer has data: `${layerName}|years` -> the years it has data
    // in, and `${layerName}|${YYYY}` -> its 'YYYY-MM-DD' days and 'YYYY-MM'
    // months in that year (see TimeCoverage). Failures aren't kept, answers
    // are refreshed after a while, a layer turned on is asked afresh, and at
    // most 4 requests run at once.
    _availability: createAvailabilityCache({
        onSettle: () => TimeUI._repaintPickerAvailability(),
    }),
    // name -> color slot, kept across toggles (see assignColorSlots)
    _coverageColorSlots: new Map(),
    // Merged data days per layer and years, valid for one cache version
    _coverageSpansMemo: new Map(),
    _coverageSpansMemoVersion: -1,
    _coverageSignature: null,
    // The on, time-enabled layers, in layer order
    _coverageLayers() {
        return Object.keys(L_.layers.data).filter(
            (name) =>
                L_.layers.data[name]?.time?.enabled === true &&
                L_.layers.on[name] === true
        )
    },
    // The layers whose data days the pickers mark: the same ones the timeline
    // histogram draws — on, time-enabled, and of a type that can say when its
    // data exists.
    _pickerAvailabilityLayers() {
        return TimeUI._coverageLayers().filter((name) => {
            const layerObj = L_.layers.data[name]
            return (
                LayerTypeRegistry.providesTimeHistogram(layerObj.type) &&
                LayerInterface.hasOp(
                    LayerTypeRegistry.get(layerObj.type)?.time,
                    'availability'
                )
            )
        })
    },
    // Shows the drawer's Tracks or Calendar tab; `remember` keeps the choice
    // for the next visit
    _setExpandedTab(tab, remember) {
        TimeUI._expandedTab = tab === 'calendar' ? 'calendar' : 'tracks'
        const isTracks = TimeUI._expandedTab === 'tracks'
        if (remember) {
            try {
                localStorage.setItem(
                    COVERAGE.viewStorageKey,
                    TimeUI._expandedTab
                )
            } catch (err) {
                // Storage can be unavailable (private mode); the choice then
                // lasts for this page only
            }
        }
        $('#mmgisTimeUIExpandedViews > button').each(function () {
            const on = this.dataset.tab === TimeUI._expandedTab
            this.classList.toggle('active', on)
            this.setAttribute('aria-pressed', on ? 'true' : 'false')
        })
        $('#mmgisTimeUITracksRoot').toggle(isTracks)
        $('#mmgisTimeUICalendarRoot').toggle(!isTracks)
        $('#mmgisTimeUIDrawerTools').css('display', isTracks ? 'flex' : 'none')
        $('#mmgisTimeUIResizeBar').css('display', isTracks ? 'flex' : 'none')
        if (!TimeUI.expanded) return
        if (isTracks) TimeUITracks.render()
        else TimeUI._populateExpandedRows()
        TimeUI._renderCoverageLanes()
    },
    // Whether the layer may have data in UTC year `y`: the coarse answer says
    // so for the years it covers, and years outside it are asked directly
    _mayHaveDataIn(years, y) {
        return y < COVERAGE_YEARS_FROM || y >= COVERAGE_YEARS_TO || years.has(y)
    },
    // The picker shows UTC wall time in local fields (see addOffset), so a
    // cell's local year/month/date are the UTC day it stands for.
    _attachPickerAvailability(tempus) {
        if (tempus?.display == null) return
        const pad = (n) => String(n).padStart(2, '0')
        tempus.display.paint = (unit, date, classes) => {
            if ((unit !== 'date' && unit !== 'month') || date == null) return
            const y = date.getFullYear()
            const monthKey = `${y}-${pad(date.getMonth() + 1)}`
            const cellKey =
                unit === 'month' ? monthKey : `${monthKey}-${pad(date.getDate())}`
            const layers = TimeUI._pickerAvailabilityLayers()
            for (let i = 0; i < layers.length; i++) {
                // Only years the layer may have data in are asked about
                const years = TimeUI._coverageYearsFor(layers[i])
                if (!(years instanceof Set) || !TimeUI._mayHaveDataIn(years, y))
                    continue
                const known = TimeUI._pickerAvailabilityFor(layers[i], y)
                if (known instanceof Set && known.has(cellKey)) {
                    classes.push('mmgisTimeUIHasData')
                    return
                }
            }
        }
    },
    // Asks a layer's type when it has data in [startMs, endMs]. Items that
    // straddle the window's edge count (ctx.overlap), so a STAC item running
    // from December into January shows in both years.
    _askAvailability(layerName, startMs, endMs, bins, purpose) {
        const layerObj = L_.layers.data[layerName]
        const timeModule = LayerTypeRegistry.get(layerObj?.type)?.time
        const ctx = {
            startTime: new Date(startMs).toISOString(),
            endTime: new Date(endMs).toISOString(),
            bins,
            overlap: true,
        }
        return Promise.resolve(
            LayerInterface.run(timeModule, 'availability', [layerObj, ctx])
        ).catch((err) => {
            console.warn(
                `ERROR! time.availability failed for ${purpose} of ${layerName} /// ${
                    err?.message || err
                }`
            )
            throw err
        })
    },
    // The layer's data days and months in year `y` (UTC), undefined while
    // they are being asked, or null if asking failed; the open pickers
    // repaint when the answer lands. A whole year is one request, and is a
    // range the STAC time query still bins by day.
    _pickerAvailabilityFor(layerName, y) {
        return TimeUI._availability.get(`${layerName}|${y}`, () =>
            TimeUI._askAvailability(
                layerName,
                Date.UTC(y, 0, 1),
                Date.UTC(y + 1, 0, 1),
                366,
                'the data days'
            ).then((times) => availabilityKeys(times, y))
        )
    },
    // Redraw the day and month grids of whichever picker is open; coalesced so a burst of
    // answers (one per layer) repaints once.
    _repaintPickerAvailability() {
        if (TimeUI._pickerRepaintQueued) return
        TimeUI._pickerRepaintQueued = true
        requestAnimationFrame(() => {
            TimeUI._pickerRepaintQueued = false
            ;[TimeUI.startTempus, TimeUI.endTempus].forEach((tempus) => {
                // _update is tempus-dominus' own (private) redraw
                if (
                    tempus?.display?.isVisible &&
                    typeof tempus.display._update === 'function'
                ) {
                    tempus.display._update('date')
                    tempus.display._update('month')
                }
            })
            TimeUI._renderCoverageLanesNow()
        })
    },
    // Which years a layer has data in: Set<number> once known, undefined while
    // being asked, null if asking failed. One coarse question per layer, so
    // the day-resolution per-year queries are only made for years that hold
    // something.
    _coverageYearsFor(layerName) {
        return TimeUI._availability.get(`${layerName}|years`, () =>
            TimeUI._askAvailability(
                layerName,
                TIMELINE_MIN_MS,
                TIMELINE_MAX_MS,
                COVERAGE_YEARS_TO - COVERAGE_YEARS_FROM,
                'the coverage years'
            ).then(availabilityYears)
        )
    },
    // A layer's real data days inside [startMs, endMs] as merged [a, b)
    // spans, plus how many days that is; undefined until the answers are in,
    // null if one failed. `hasData` says whether the layer has data at all.
    // With no window (startMs null, as on mobile, which has no timeline),
    // only `hasData`.
    _coverageSpansFor(layerName, startMs, endMs) {
        const years = TimeUI._coverageYearsFor(layerName)
        if (years == null) return years
        if (startMs == null)
            return { spans: [], days: 0, hasData: years.size > 0 }

        const version = TimeUI._availability.version
        if (TimeUI._coverageSpansMemoVersion !== version) {
            TimeUI._coverageSpansMemo.clear()
            TimeUI._coverageSpansMemoVersion = version
        }
        const y0 = new Date(startMs).getUTCFullYear()
        const y1 = new Date(endMs).getUTCFullYear()
        const memoKey = `${layerName}|${y0}|${y1}`
        let merged = TimeUI._coverageSpansMemo.get(memoKey)
        if (merged == null) {
            const keySets = []
            let pending = false
            let failed = false
            for (let y = y0; y <= y1; y++) {
                if (!TimeUI._mayHaveDataIn(years, y)) continue
                const known = TimeUI._pickerAvailabilityFor(layerName, y)
                if (known === undefined) pending = true
                else if (known === null) failed = true
                else keySets.push(known)
            }
            if (pending) return undefined
            if (failed) return null
            merged = mergeDays(keySets).spans
            // Asking may have stored an answer (and moved the version on)
            if (TimeUI._availability.version === version)
                TimeUI._coverageSpansMemo.set(memoKey, merged)
        }
        return {
            ...clipSpans(merged, startMs, endMs),
            hasData: years.size > 0 || merged.length > 0,
        }
    },
    // Lanes are drawn on the next frame, so a burst of zoom, pan and resize
    // events draws once
    _renderCoverageLanes() {
        if (TimeUI._coverageRenderQueued) return
        TimeUI._coverageRenderQueued = true
        requestAnimationFrame(() => {
            TimeUI._coverageRenderQueued = false
            TimeUI._renderCoverageLanesNow()
        })
    },
    // One lane per on, time-enabled layer along the bottom of the timeline:
    // solid where the layer really has data, dim and hatched for a configured
    // dataStartTime/dataEndTime that is only an advertised range. Also the
    // expanded panel's labelled lanes and the Year/Month/Day/Hour buttons'
    // strips, whichever is showing. Nothing is redrawn when nothing it
    // depends on changed.
    _renderCoverageLanesNow() {
        const container = document.getElementById('mmgisTimeUITimelineLanes')
        const content = document.getElementById('mmgisTimeUIExpandedContent')
        const timeline = document.getElementById('mmgisTimeUITimeline')
        const t0 = TimeUI._timelineStartTimestamp
        const t1 = TimeUI._timelineEndTimestamp
        const hasTimeline =
            container != null && t0 != null && t1 != null && t1 > t0
        const isMobile = _getUIStore().getState().isMobile === true
        const expanded = content?.classList.contains('show') === true
        // Mobile has no Tracks tab, so it always shows the dates
        const view =
            isMobile || TimeUI._expandedTab === 'calendar' ? 'dates' : 'lanes'

        const signature = [
            hasTimeline ? `${t0}-${t1}` : '',
            TimeUI._availability.version,
            TimeUI._coverageLayers()
                .map((name) => L_.layers.data[name].display_name || name)
                .join('\n'),
            expanded,
            view,
            TimeUI._endTimestamp,
            timeline?.getBoundingClientRect().width,
            document.documentElement.dataset.themeTone,
        ].join('|')
        if (signature === TimeUI._coverageSignature) return
        TimeUI._coverageSignature = signature

        // The rows are worked out even with no timeline (mobile), since the
        // Year/Month/Day/Hour buttons draw them too
        const rows = hasTimeline
            ? TimeUI._coverageRowsFor(t0, t1)
            : TimeUI._coverageRowsFor(null, null)
        TimeUI._coverageRows = rows
        if (hasTimeline) TimeUI._drawTimelineLanes(container, rows, t0, t1)

        if (isMobile || (expanded && view === 'dates'))
            TimeUI._paintButtonLanes()
        // The Tracks rows draw the same coverage under their feature marks
        if (hasTimeline && expanded && view === 'lanes')
            TimeUITracks.renderThrottled()
    },
    // The on, time-enabled layers' lanes, in layer order: real data spans in
    // [t0, t1] where the layer's type can say when it has data, else its
    // configured dataStartTime/dataEndTime as an approximate span, else an
    // empty lane that says so. A layer whose answer is still on its way is
    // left out until it lands (`rows.pending` counts them).
    _coverageRowsFor(t0, t1) {
        const exact = new Set(TimeUI._pickerAvailabilityLayers())
        const names = TimeUI._coverageLayers()
        const slots = assignColorSlots(
            names,
            TimeUI._coverageColorSlots,
            COVERAGE.paletteSize
        )
        const rows = []
        let pending = 0
        names.forEach((name) => {
            const layerObj = L_.layers.data[name]
            const row = {
                name,
                label: layerObj.display_name || name,
                color: `var(--coverage-${slots.get(name) + 1})`,
                kind: 'exact',
                spans: [],
                approxSpans: [],
                days: 0,
            }
            if (exact.has(name)) {
                const coverage = TimeUI._coverageSpansFor(name, t0, t1)
                if (coverage === undefined) {
                    pending++
                    return
                }
                if (coverage?.hasData) {
                    row.spans = coverage.spans
                    row.days = coverage.days
                    rows.push(row)
                    return
                }
                if (coverage === null) row.failed = true
            }
            const a = parseUtc(layerObj.time.dataStartTime)
            const b = parseUtc(layerObj.time.dataEndTime)
            if (!isNaN(a) && !isNaN(b) && b > a) {
                row.kind = 'approx'
                row.approxSpans = [[a, b]]
            } else if (!exact.has(name)) row.kind = 'unknown'
            rows.push(row)
        })
        rows.pending = pending
        rows.slots = slots
        return rows
    },
    // A row's bars and tooltip for its layer's lane in the Tracks drawer
    _coverageLane(row, t0, t1) {
        const dayLevel = t1 - t0 < COVERAGE.dayLevelBelowMs
        return {
            bars: TimeUI._coverageBars(
                row,
                t0,
                t1,
                COVERAGE.minTimelineBarPct,
                dayLevel
            ),
            tip: coverageTip(row, { dayLevel }),
        }
    },
    // At most `max` rows: past that, the last one is shared by the rest
    _collapseCoverageRows(rows, max) {
        if (rows.length <= max) return rows
        const rest = rows.slice(max - 1)
        return [
            ...rows.slice(0, max - 1),
            {
                name: null,
                kind: 'more',
                label: `${rest.length} more layers`,
                color: 'var(--coverage-more)',
                spans: mergeSpans(rest.map((r) => r.spans)),
                approxSpans: mergeSpans(rest.map((r) => r.approxSpans)),
                members: rest,
            },
        ]
    },
    // The bars of a row across [t0, t1]: approximate ones first, so real data
    // is drawn over them. `allApprox` draws real data as approximate too.
    _coverageBars(row, t0, t1, minPct, allApprox) {
        const pct = (ms) => ((ms - t0) / (t1 - t0)) * 100
        const bars = (spans, approx) =>
            spans
                .filter(([a, b]) => b > t0 && a < t1)
                .map(([a, b]) => {
                    const left = Math.max(0, pct(a))
                    const width = Math.max(minPct, Math.min(100, pct(b)) - left)
                    return `<div class="${
                        approx ? 'approx' : ''
                    }" style="left:${Math.min(left, 100 - width).toFixed(
                        3
                    )}%;width:${width.toFixed(3)}%"></div>`
                })
                .join('')
        return bars(row.approxSpans, true) + bars(row.spans, allApprox)
    },
    _drawTimelineLanes(container, rows, t0, t1) {
        const shown = TimeUI._collapseCoverageRows(rows, COVERAGE.timelineRows)
        const laneHeight = shown.length
            ? Math.max(
                  1,
                  Math.min(
                      COVERAGE.timelineLaneMax,
                      COVERAGE.timelineHeight / shown.length
                  )
              )
            : 0
        const dayLevel = t1 - t0 < COVERAGE.dayLevelBelowMs
        TimeUI._timelineLaneRows = shown
        TimeUI._timelineLaneHeight = laneHeight
        TimeUI._timelineDayLevel = dayLevel
        container.style.height = `${shown.length * laneHeight}px`
        container.classList.toggle(
            'thin',
            laneHeight - 1 < COVERAGE.hatchMinPx
        )
        container.innerHTML = shown
            .map(
                (row, i) =>
                    `<div class="mmgisTimeUILane" style="--lane-color:${
                        row.color
                    };top:${i * laneHeight}px;height:${Math.max(
                        1,
                        laneHeight - 1
                    )}px">${TimeUI._coverageBars(
                        row,
                        t0,
                        t1,
                        COVERAGE.minTimelineBarPct,
                        dayLevel
                    )}</div>`
            )
            .join('')
    },
    // Which layers have data at the pointer's time, while it is over the
    // timeline's lanes
    _showCoverageTipAt(clientX, clientY) {
        const tip = TimeUI._coverageTippy
        const container = document.getElementById('mmgisTimeUITimelineLanes')
        const rows = TimeUI._timelineLaneRows
        const t0 = TimeUI._timelineStartTimestamp
        const t1 = TimeUI._timelineEndTimestamp
        if (tip == null) return
        if (container == null || !rows?.length || t0 == null || t1 == null) {
            tip.hide()
            return
        }
        const rect = container.getBoundingClientRect()
        // A little above the lanes counts, since they are thin
        if (
            clientY < rect.top - 4 ||
            clientY > rect.bottom ||
            clientX < rect.left ||
            clientX > rect.right ||
            rect.width === 0
        ) {
            tip.hide()
            return
        }
        const ms = t0 + ((clientX - rect.left) / rect.width) * (t1 - t0)
        const esc = F_.escapeHtml
        const state = {
            data: TimeUI._timelineDayLevel ? 'data that day' : 'data',
            approx: 'advertised range',
            none: 'no data',
        }
        const at = new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
        // Placed above the lanes at the pointer
        tip.setProps({
            getReferenceClientRect: () => ({
                width: 0,
                height: 0,
                top: rect.top,
                bottom: rect.top,
                left: clientX,
                right: clientX,
                x: clientX,
                y: rect.top,
            }),
        })
        tip.setContent(
            [
                `<div class="mmgisTimeUICoverageTip">`,
                `<div class="mmgisTimeUICoverageTipTime">${at} UTC</div>`,
                ...rowsAt(rows, ms).map(
                    ({ row, state: s }) =>
                        `<div class="${s}"><span style="background:${
                            row.color
                        }"></span>${esc(row.label)} · ${state[s]}</div>`
                ),
                `</div>`,
            ].join('')
        )
        tip.show()
    },
    // Draws each layer's lane across the Year, Month, Day and Hour buttons, in
    // a fixed slot per layer so a lane continues from one button to the next.
    // Availability is day-resolution, so the Hour buttons only show
    // advertised ranges: a data day says nothing about its hours.
    _paintButtonLanes() {
        // Before the first lane render (as on mobile, opening the dates)
        if (TimeUI._coverageRows == null)
            TimeUI._coverageRows = TimeUI._coverageRowsFor(null, null)
        const rows = TimeUI._coverageRows
        const yearButtons = $('#mmgisTimeUIYearsContainer [data-year]')
        if (rows == null || TimeUI._endTimestamp == null || !yearButtons.length)
            return

        const selected = moment.utc(
            moment(TimeUI.removeOffset(TimeUI._endTimestamp))
        )
        const y = selected.year()
        const m = selected.month()
        const d =
            parseInt(
                $('#mmgisTimeUIDaysContainer .selected').attr('data-day')
            ) || selected.date()
        const firstYear = parseInt(yearButtons.first().attr('data-year'))
        const lastYear = parseInt(yearButtons.last().attr('data-year'))
        const from = Date.UTC(Math.min(firstYear, y), 0, 1)
        const to = Date.UTC(Math.max(lastYear, y) + 1, 0, 1)
        const layers = TimeUI._collapseCoverageRows(
            rows.map((row) =>
                row.kind !== 'exact'
                    ? row
                    : {
                          ...row,
                          spans:
                              TimeUI._coverageSpansFor(row.name, from, to - 1)
                                  ?.spans || [],
                      }
            ),
            COVERAGE.buttonRows
        )
        const laneHeight = Math.max(
            1,
            Math.min(
                COVERAGE.buttonLaneMax,
                COVERAGE.buttonHeight / (layers.length || 1)
            )
        )
        // The layers named in a button's tooltip, a shared lane's one by one
        const members = layers.flatMap((layer) =>
            layer.kind === 'more' ? layer.members : [layer]
        )
        const overlapping = (spans, a, b) =>
            (spans || []).some(([s, e]) => e > a && s < b)

        const paint = (selector, attr, periodOf, hourLevel) => {
            $(selector)
                .find(`[${attr}]`)
                .each(function () {
                    this.querySelector('.mmgisTimeUIItemLanes')?.remove()
                    // Only a title this put there is taken away
                    if (this.dataset.coverageTitle != null) {
                        this.removeAttribute('title')
                        delete this.dataset.coverageTitle
                    }
                    const [a, b] = periodOf(parseInt(this.getAttribute(attr)))
                    const shown = (layer) => ({
                        spans: hourLevel ? [] : layer.spans,
                        approxSpans: layer.approxSpans,
                    })
                    const hits = members
                        .map((layer) => {
                            const s = shown(layer)
                            if (overlapping(s.spans, a, b)) return layer.label
                            if (overlapping(s.approxSpans, a, b))
                                return `${layer.label} (advertised range)`
                            return null
                        })
                        .filter((hit) => hit != null)
                    if (!hits.length) return
                    const strips = layers.map(
                        (layer) =>
                            `<div class="mmgisTimeUILane" style="--lane-color:${
                                layer.color
                            };position:relative;height:${laneHeight}px">${TimeUI._coverageBars(
                                shown(layer),
                                a,
                                b,
                                COVERAGE.minButtonBarPct,
                                false
                            )}</div>`
                    )
                    this.insertAdjacentHTML(
                        'beforeend',
                        `<div class="mmgisTimeUIItemLanes">${strips.join(
                            ''
                        )}</div>`
                    )
                    if (this.getAttribute('title') == null) {
                        this.title = hits.join('\n')
                        this.dataset.coverageTitle = ''
                    }
                })
        }
        paint('#mmgisTimeUIYearsContainer', 'data-year', (v) => [
            Date.UTC(v, 0, 1),
            Date.UTC(v + 1, 0, 1),
        ])
        paint('#mmgisTimeUIMonthsContainer', 'data-month', (v) => [
            Date.UTC(y, v, 1),
            Date.UTC(y, v + 1, 1),
        ])
        paint('#mmgisTimeUIDaysContainer', 'data-day', (v) => [
            Date.UTC(y, m, v),
            Date.UTC(y, m, v + 1),
        ])
        paint(
            '#mmgisTimeUIHoursContainer',
            'data-hour',
            (v) => [Date.UTC(y, m, d, v), Date.UTC(y, m, d, v + 1)],
            true
        )
    },
    _refreshHistogramDebounced(delay = 3000) {
        clearTimeout(TimeUI._histogramRefreshTimeout)
        TimeUI._clearHistogram()
        TimeUI._histogramRefreshTimeout = setTimeout(() => {
            TimeUI._makeHistogram()
        }, delay)
    },
    _clearHistogram() {
        $('#mmgisTimeUITimelineHisto').empty()
        TimeUI.lastHistoStartTimestamp = null
        TimeUI.lastHistoEndTimestamp = null
    },
    _makeHistogram() {
        // Histogram is drawn inside the timeline slider which doesn't exist on mobile
        if (_getUIStore().getState().isMobile === true) return

        const startTimestamp = TimeUI.removeOffset(
            TimeUI._timelineStartTimestamp
        )
        const endTimestamp = TimeUI.removeOffset(TimeUI._timelineEndTimestamp)

        // Don't remake if nothing changes
        if (
            TimeUI.lastHistoStartTimestamp === startTimestamp &&
            TimeUI.lastHistoEndTimestamp === endTimestamp
        )
            return
        else {
            TimeUI.lastHistoStartTimestamp = startTimestamp
            TimeUI.lastHistoEndTimestamp = endTimestamp
        }

        const NUM_BINS = Math.max(
            Math.min(endTimestamp - startTimestamp, 255),
            1
        )
        const bins = new Array(NUM_BINS).fill(0)

        const ctx = {
            startTime: new Date(TimeUI._timelineStartTimestamp).toISOString(),
            endTime: new Date(TimeUI._timelineEndTimestamp).toISOString(),
            bins: NUM_BINS,
        }

        // Every on, time-enabled layer whose type can say when its data exists.
        // What "exists" means, and where the answer comes from, is the type's:
        // core asks for times and counts and does the binning and drawing.
        const asked = []
        Object.keys(L_.layers.data).forEach((name) => {
            const layerObj = L_.layers.data[name]
            if (
                layerObj == null ||
                layerObj.time?.enabled !== true ||
                L_.layers.on[name] !== true ||
                !LayerTypeRegistry.providesTimeHistogram(layerObj.type)
            )
                return

            const timeModule = LayerTypeRegistry.get(layerObj.type)?.time
            if (!LayerInterface.hasOp(timeModule, 'availability')) {
                console.warn(
                    `Layer type '${layerObj.type}' declares capabilities.time.histogram but implements no time.availability, so '${name}' contributes nothing to the time bar's availability.`
                )
                return
            }

            asked.push({
                name,
                type: layerObj.type,
                promise: Promise.resolve(
                    LayerInterface.run(timeModule, 'availability', [
                        layerObj,
                        ctx,
                    ])
                ).catch((err) => {
                    console.warn(
                        `ERROR! time.availability of layer type '${layerObj.type}' failed for ${name} /// ${
                            err?.message || err
                        }`
                    )
                    return null
                })
            })
        })

        Promise.all(asked.map((request) => request.promise)).then((results) => {
            const warnedInvalidTimes = new Set()
            results.forEach((times, index) => {
                if (!Array.isArray(times)) return
                const request = asked[index]
                times.forEach((entry) => {
                    const at = TimeUI.removeOffset(
                        new Date(entry?.t).getTime()
                    )
                    if (isNaN(at)) {
                        const warningKey = `${request.type}/${request.name}`
                        if (!warnedInvalidTimes.has(warningKey)) {
                            warnedInvalidTimes.add(warningKey)
                            console.warn(
                                `Invalid time.availability value '${entry?.t}' for layer type '${request.type}' layer '${request.name}'.`
                            )
                        }
                        return
                    }
                    const total =
                        entry.total == null ? 1 : parseInt(entry.total)
                    if (isNaN(total)) return
                    // Reported times are truncated to whatever bin size the
                    // type queried with, so they can land just outside the
                    // timeline.
                    const binIndex = Math.min(
                        Math.max(
                            Math.floor(
                                F_.linearScale(
                                    [startTimestamp, endTimestamp],
                                    [0, NUM_BINS],
                                    at
                                )
                            ),
                            0
                        ),
                        NUM_BINS - 1
                    )
                    bins[binIndex] += total
                })
            })

            const minmax = F_.getMinMaxOfArray(bins)
            const histoElm = $('#mmgisTimeUITimelineHisto')
            histoElm.empty()

            if (minmax.max > 0) {
                bins.forEach((b) => {
                    histoElm.append(
                        `<div style="width:${(1 / NUM_BINS) * 100}%; opacity:${
                            (b > 0 ? 20 : 0) + (b / minmax.max) * 80
                        }%;"></div>`
                    )
                })
            }
        })
    },
    _setCurrentTime(force, forceDate, disableChange) {
        if (TimeUI.now === true || force === true) {
            let date = forceDate || new Date()
            const offsetNowDate = TimeUI.addOffset(date.getTime())
            const parsedNow = TimeUI.endTempus.dates.parseInput(
                new Date(offsetNowDate)
            )
            //disableChange = true
            TimeUI.setCurrentTime(parsedNow, disableChange)
            //TimeUI._remakeTimeSlider(true)
            TimeUI.endTempus.dates.setValue(parsedNow)
            // Subtle tick flash indicator when live updates (title text)
            if (TimeUI.now === true) {
                const endLabel = $(
                    '#mmgisTimeUIEndLabel, #mmgisTimeUIEndWrapper > span'
                )
                endLabel.addClass('flash')
                clearTimeout(TimeUI._flashTimeout)
                TimeUI._flashTimeout = setTimeout(() => {
                    endLabel.removeClass('flash')
                }, 600)
                // Restart progress bar exactly on tick
                TimeUI._restartLiveProgressTransition()
            }
        }
    },
    updateTimes(start, end, current) {
        let date

        // Start
        let offsetStartDate = null
        let parsedStart = null
        if (start != null) {
            date = new Date(start)
            offsetStartDate = TimeUI.addOffset(date)
            parsedStart = TimeUI.startTempus.dates.parseInput(
                new Date(offsetStartDate)
            )
        }
        // End
        let offsetEndDate = null
        let parsedEnd = null
        if (end != null) {
            date = new Date(end)
            offsetEndDate = TimeUI.addOffset(date)
            parsedEnd = TimeUI.endTempus.dates.parseInput(
                new Date(offsetEndDate)
            )
        }

        if (parsedStart != null && parsedEnd != null) {
            if (offsetStartDate.getTime() > offsetEndDate.getTime()) {
                console.warn(
                    `updateTimes: Cannot set start time after end time. ${parsedStart} > ${parsedEnd}`
                )
                return false
            }
        }

        if (parsedStart != null) {
            TimeUI.endTempus.updateOptions({
                restrictions: {
                    minDate: parsedStart,
                },
            })
        }
        if (parsedEnd != null) {
            TimeUI.startTempus.updateOptions({
                restrictions: {
                    maxDate: parsedEnd,
                },
            })
        }

        if (parsedStart) {
            TimeUI.startTempus.dontChangeNext = true
            TimeUI.startTempus.dates.setValue(parsedStart)
        }
        if (parsedEnd) {
            TimeUI.endTempus.dontChangeNext = true
            TimeUI.endTempus.dates.setValue(parsedEnd)
        }

        // Current
        if (current != null) {
            TimeUI.setCurrentTime(current, true)
            TimeUI._remakeTimeSlider(true)
        }

        TimeUI.change()
        return true
    },
    setStartTime(
        ISOString,
        disableChange,
        dontRedrawTimeline,
        andMatchTimeline
    ) {
        const timestamp = Date.parse(ISOString)
        TimeUI._startTimestamp = timestamp
        if (TimeUI._timelineStartTimestamp == null)
            TimeUI._timelineStartTimestamp = TimeUI.removeOffset(
                TimeUI._startTimestamp
            )

        if (dontRedrawTimeline != true)
            TimeUI._drawTimeLine(
                andMatchTimeline
                    ? TimeUI.removeOffset(TimeUI._startTimestamp)
                    : null
            )
        if (disableChange != true) TimeUI.change()
    },
    addOffset(timestamp) {
        const utcDate = new Date(timestamp)
        return new Date(
            utcDate.getUTCFullYear(),
            utcDate.getUTCMonth(),
            utcDate.getUTCDate(),
            utcDate.getUTCHours(),
            utcDate.getUTCMinutes(),
            utcDate.getUTCSeconds(),
            utcDate.getUTCMilliseconds()
        )
    },
    removeOffset(timestamp) {
        const localDate = new Date(timestamp)
        return new Date(
            Date.UTC(
                localDate.getFullYear(),
                localDate.getMonth(),
                localDate.getDate(),
                localDate.getHours(),
                localDate.getMinutes(),
                localDate.getSeconds(),
                localDate.getMilliseconds()
            )
        )
    },
    getCurrentTimestamp(removeOffset) {
        let currentTimestamp = TimeUI._timeSliderTimestamp
        if (currentTimestamp == null) currentTimestamp = TimeUI._endTimestamp
        else if (
            currentTimestamp < TimeUI._startTimestamp ||
            currentTimestamp > TimeUI._endTimestamp
        )
            currentTimestamp = TimeUI._endTimestamp

        if (removeOffset) {
            return TimeUI.removeOffset(currentTimestamp)
        } else return currentTimestamp
    },
    setEndTime(ISOString, disableChange, andMatchTimeline) {
        const sliderFixedToEnd =
            TimeUI._endTimestamp === TimeUI.getCurrentTimestamp()
        const timestamp = Date.parse(ISOString)
        TimeUI._endTimestamp = timestamp

        if (TimeUI._timelineEndTimestamp == null)
            TimeUI._timelineEndTimestamp = TimeUI.removeOffset(
                TimeUI._endTimestamp
            )

        TimeUI._drawTimeLine(
            null,
            andMatchTimeline ? TimeUI.removeOffset(TimeUI._endTimestamp) : null
        )

        if (sliderFixedToEnd) {
            TimeUI._timeSliderTimestamp = TimeUI._endTimestamp
            if (disableChange != true) TimeUI.change()
        }
    },
    setCurrentTime(
        ISOString,
        disableChange,
        dontRemoveOffset,
        ignoreDontChange
    ) {
        if (typeof ISOString === 'string') {
            TimeUI._timeSliderTimestamp = TimeUI.addOffset(ISOString)
        } else {
            TimeUI._timeSliderTimestamp = ISOString
        }

        if (TimeUI.play) {
            const date = new Date(TimeUI._timeSliderTimestamp)
            const offsetNowDate = new Date(date.getTime())
            const parsedNow = TimeUI.endTempus.dates.parseInput(
                new Date(offsetNowDate)
            )
            if (ignoreDontChange !== true)
                TimeUI.endTempus.dontChangeAnythingElse = true
            TimeUI.endTempus.dates.setValue(parsedNow)
        }

        if (disableChange != true) TimeUI.change()
    },
    change() {
        if (
            typeof TimeUI.timeChange === 'function' &&
            TimeUI._startTimestamp != null &&
            TimeUI._endTimestamp != null
        ) {
            const mode = TimeUI.modes[TimeUI.modeIndex]
            TimeUI.timeChange(
                new Date(
                    mode === 'Range'
                        ? TimeUI.removeOffset(TimeUI._startTimestamp)
                        : 0
                ).toISOString(),
                // use currentTime as endTime if in playmode
                TimeUI.play === true
                    ? new Date(TimeUI.getCurrentTimestamp(true)).toISOString()
                    : new Date(
                          TimeUI.removeOffset(TimeUI._endTimestamp)
                      ).toISOString(),
                new Date(TimeUI.getCurrentTimestamp(true)).toISOString()
            )
        }
        // Update expanded rows if expanded
        if (TimeUI.expanded) {
            TimeUI._populateExpandedRows()
            TimeUI._shiftExpandedContainerView()
        }
    },
    _timelineDrag: function (e) {
        if (TimeUI._timelineDragging === true) {
            const nextPageX = e.originalEvent.pageX
            const nextPageY = e.originalEvent.pageY

            // Calculate distance moved from initial mousedown position
            const dx = nextPageX - TimeUI._dragStartPageX
            const dy = nextPageY - TimeUI._dragStartPageY
            const distanceMoved = Math.sqrt(dx * dx + dy * dy)

            // Only consider it a drag if movement exceeds threshold (5 pixels)
            const DRAG_THRESHOLD = 5
            if (distanceMoved > DRAG_THRESHOLD) {
                TimeUI._dragOccurred = true
            }

            const pageDx = nextPageX - TimeUI._lastDragPageX
            const width = document
                .getElementById('mmgisTimeUITimelineInner')
                .getBoundingClientRect().width
            const dif =
                TimeUI._timelineEndTimestamp - TimeUI._timelineStartTimestamp

            const nextStart =
                TimeUI._timelineStartTimestamp - 0 - (dif / width) * pageDx
            const nextEnd =
                TimeUI._timelineEndTimestamp - 0 - (dif / width) * pageDx

            TimeUI._drawTimeLine(nextStart, nextEnd)

            TimeUI._refreshHistogramDebounced()

            TimeUI._lastDragPageX = nextPageX
        }
    },
    _extentDrag: function (e) {
        if (TimeUI._extentDragging === true) {
            const nextPageX = e.originalEvent.pageX
            const dx = nextPageX - TimeUI._extentDragStartX
            const width = document
                .getElementById('mmgisTimeUITimelineInner')
                .getBoundingClientRect().width
            const timelineDif =
                TimeUI._timelineEndTimestamp - TimeUI._timelineStartTimestamp
            const timeDelta = (timelineDif / width) * dx

            // Calculate new start and end, maintaining the range size
            const rangeSize =
                TimeUI._extentDragEndTimestamp -
                TimeUI._extentDragStartTimestamp
            let nextStart = TimeUI._extentDragStartTimestamp + timeDelta
            let nextEnd = TimeUI._extentDragEndTimestamp + timeDelta

            // Clamp to timeline bounds
            if (nextStart < TimeUI.addOffset(TimeUI._timelineStartTimestamp)) {
                nextStart = TimeUI.addOffset(
                    TimeUI._timelineStartTimestamp
                ).getTime()
                nextEnd = nextStart + rangeSize
            }
            if (nextEnd > TimeUI.addOffset(TimeUI._timelineEndTimestamp)) {
                nextEnd = TimeUI.addOffset(
                    TimeUI._timelineEndTimestamp
                ).getTime()
                nextStart = nextEnd - rangeSize
            }

            // Store final values for mouseup
            TimeUI._extentDragFinalStart = nextStart
            TimeUI._extentDragFinalEnd = nextEnd

            // Only update visual indicators during drag (not actual times)
            const offsetStartDate = nextStart
            const offsetEndDate = nextEnd

            // Update fake input boxes
            $('#mmgisTimeUIStartFake').val(
                moment.utc(TimeUI.removeOffset(offsetStartDate)).format(FORMAT)
            )
            $('#mmgisTimeUIEndFake').val(
                moment.utc(TimeUI.removeOffset(offsetEndDate)).format(FORMAT)
            )

            // Update extent indicator position
            TimeUI._updateExtentIndicator(
                moment.utc(nextStart),
                moment.utc(nextEnd)
            )

            // Update slider handle positions visually (without triggering events)
            if (TimeUI.timeSlider) {
                TimeUI.timeSlider.$set({
                    values: [
                        TimeUI.removeOffset(nextStart),
                        TimeUI.removeOffset(nextEnd),
                    ],
                })
                // Update arrow button positions to follow the handles
                TimeUI._updateRangeShiftButtonPositions()
            }
        }
    },
    _shiftRange: function (direction) {
        // direction: -1 for left, 1 for right
        const rangeSize = TimeUI._endTimestamp - TimeUI._startTimestamp
        const shift = rangeSize * direction

        let nextStart = TimeUI._startTimestamp + shift
        let nextEnd = TimeUI._endTimestamp + shift

        // Clamp to timeline bounds
        if (nextStart < TimeUI._timelineStartTimestamp) {
            nextStart = TimeUI._timelineStartTimestamp
            nextEnd = nextStart + rangeSize
        }
        if (nextEnd > TimeUI._timelineEndTimestamp) {
            nextEnd = TimeUI._timelineEndTimestamp
            nextStart = nextEnd - rangeSize
        }

        // Update times
        TimeUI.updateTimes(
            TimeUI.removeOffset(nextStart),
            TimeUI.removeOffset(nextEnd),
            TimeUI.removeOffset(nextEnd)
        )
    },
    _drawTimeLine(forceStart, forceEnd) {
        const timelineElm = $('#mmgisTimeUITimelineInner')
        timelineElm.empty()

        let s = forceStart || TimeUI._timelineStartTimestamp
        let e = forceEnd || TimeUI._timelineEndTimestamp

        if (e == null || s == null) return

        s = Math.max(s - 0, TIMELINE_MIN_MS)
        e = Math.min(e - 0, TIMELINE_MAX_MS)

        TimeUI._timelineStartTimestamp = parseInt(s)
        TimeUI._timelineEndTimestamp = parseInt(e)

        const dif = e - s

        let unit = null

        if (dif / MS.decade > 2) {
            unit = 'decade'
        } else if (dif / MS.year > 2) {
            unit = 'year'
        } else if (dif / MS.month > 1) {
            unit = 'month'
        } else if (dif / MS.day > 1.5) {
            unit = 'day'
        } else if (dif / MS.hour > 2) {
            unit = 'hour'
        } else if (dif / MS.minute > 2) {
            unit = 'minute'
        } else unit = 'second'

        // Fall back to next finer unit if too few ticks exist in the span
        const unitOrder = [
            'decade',
            'year',
            'month',
            'day',
            'hour',
            'minute',
            'second',
        ]
        let bigTicks = F_.getTimeStartsBetweenTimestamps(s, e, unit)
        while (bigTicks.length < 2) {
            const idxU = unitOrder.indexOf(unit)
            if (idxU === -1 || idxU >= unitOrder.length - 1) break
            unit = unitOrder[idxU + 1]
            bigTicks = F_.getTimeStartsBetweenTimestamps(s, e, unit)
        }

        // Store current timeline unit for click selection
        TimeUI._currentTimelineUnit = unit

        // Update top-right unit badge (out of the first tick so labels never stack)
        const tlWidth =
            timelineElm.get(0)?.getBoundingClientRect().width || 500
        const unitLabel = `${unit.toUpperCase()}S`
        const contextDate =
            unit === 'day' || unit === 'hour' || unit === 'minute'
                ? `${moment.utc(s).format('MMM YYYY').toUpperCase()} · ${unitLabel}`
                : unitLabel
        const $unitEl = $('#mmgisTimeUITimelineUnit').text(
            tlWidth < 300 ? unitLabel : contextDate
        )

        // Width-aware tick thinning: enforce minimum pixel gap so labels NEVER overlap
        const minLabelGap = tlWidth < 320 ? 46 : 56
        const measuredBadgeW = $unitEl[0]?.offsetWidth || (tlWidth < 300 ? 44 : 88)
        const rightGuard = measuredBadgeW + 44
        let lastLabelPx = -999

        const fragments = []
        for (let i = 0; i < bigTicks.length; i++) {
            const left = F_.linearScale([s, e], [0, 100], bigTicks[i].ts)
            if (left >= 0 && left <= 100) {
                const px = (left / 100) * tlWidth
                const showLabel =
                    px - lastLabelPx >= minLabelGap &&
                    px < tlWidth - rightGuard
                if (showLabel) {
                    lastLabelPx = px
                    const lbl = String(bigTicks[i].label)
                    const isBoundary =
                        lbl.includes('00:00') ||
                        lbl === '1' ||
                        lbl === '1st' ||
                        lbl === 'Jan'
                    fragments.push(
                        `<div class="mmgisTimeUITick" style="left: ${left}%">` +
                            `<div class="mmgisTimeUITickBig"></div>` +
                            `<div class="mmgisTimeUITickLabel${isBoundary ? ' boundary' : ''}" id="mmgisTimeUITickLabel_${i}">${bigTicks[i].label}</div>` +
                            `</div>`
                    )
                } else {
                    fragments.push(
                        `<div class="mmgisTimeUITick" style="left: ${left}%">` +
                            `<div class="mmgisTimeUITickMinor"></div>` +
                            `</div>`
                    )
                }
            }
        }
        timelineElm.html(fragments.join('\n'))

        TimeUI._remakeTimeSlider(true)
        TimeUI._renderIndicators()
        if (TimeUI.expanded && TimeUI._expandedTab === 'tracks') {
            TimeUITracks.renderThrottled()
        }
        TimeUI._renderCoverageLanes()
    },
    _updateBottomUIHeight() {
        if (_getUIStore().getState().isMobile === true) {
            return
        }

        // The centralized BottomElementPositioner (React) handles all
        // bottom-anchored element positioning via the Zustand store.
        // The MutationObserver in UserInterfaceLayout.jsx watches #timeUI
        // class changes and updates timeUIActive/timeUIExpanded in the
        // store, which triggers BottomElementPositioner to recalculate.
        // No direct CSS manipulation needed here.
    },

    /**
     * Add an indicator line to the timeline.
     * @param {string} id - unique identifier for this indicator
     * @param {string} groupId - group identifier (for bulk removal)
     * @param {string} color - CSS color for the line
     * @param {string|number} time - ISO string or ms timestamp
     */
    addIndicator(id, groupId, color, time) {
        const ts = typeof time === 'string' ? new Date(time).getTime() : time
        _indicators.set(id, { id, groupId, color, time: ts })
        TimeUI._renderIndicators()
    },

    /**
     * Remove indicator(s) from the timeline.
     * @param {string|null} id - specific indicator id, or null to match by group
     * @param {string|null} groupId - remove all indicators with this group id
     */
    removeIndicator(id, groupId) {
        if (id != null) {
            _indicators.delete(id)
        }
        if (groupId != null) {
            for (const [key, val] of _indicators) {
                if (val.groupId === groupId) _indicators.delete(key)
            }
        }
        TimeUI._renderIndicators()
    },

    _renderIndicators() {
        // Remove existing indicator DOM elements
        $('.mmgisTimeUIIndicatorLine').remove()

        if (
            TimeUI._timelineStartTimestamp == null ||
            TimeUI._timelineEndTimestamp == null
        ) return

        const timeline = document.getElementById('mmgisTimeUITimeline')
        if (!timeline) return

        for (const [, ind] of _indicators) {
            const leftPct = F_.linearScale(
                [TimeUI._timelineStartTimestamp, TimeUI._timelineEndTimestamp],
                [0, 100],
                ind.time
            )
            if (leftPct < 0 || leftPct > 100) continue

            const line = document.createElement('div')
            line.className = 'mmgisTimeUIIndicatorLine'
            line.style.left = leftPct + '%'
            line.style.borderLeftColor = ind.color
            line.dataset.indicatorId = ind.id
            timeline.appendChild(line)
        }
    },
}

function interfaceWithMMWebGIS() {
    this.separateFromMMWebGIS = function () {
        separateFromMMWebGIS()
    }

    //MMWebGIS should always have a div with id 'tools'
    const tools = $('#tools')
    //Clear it
    tools.empty()

    //Add the markup to tools or do it manually
    //tools.html(markup)

    TimeUI.init(TimeUI.timeChange, true)

    function separateFromMMWebGIS() {
        // Clean up layer toggle subscription
        L_.unsubscribeOnLayerToggle('TimeUI')

        // Clear any pending histogram refresh timeout
        clearTimeout(TimeUI._histogramRefreshTimeout)

        if (TimeUI._timelineResizeObserver) {
            TimeUI._timelineResizeObserver.disconnect()
            TimeUI._timelineResizeObserver = null
        }
        $(document).off('.timeUITune')

        const tools = $('#tools')

        //Clear it
        tools.empty()
    }
}

export default TimeUI
