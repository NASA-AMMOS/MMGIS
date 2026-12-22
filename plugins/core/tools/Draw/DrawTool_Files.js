import $ from 'jquery'
import { safeHTML } from '@essence/services/Sanitize'
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'
import LayerGeologic from '@basics/Layers_/LayerGeologic/LayerGeologic'
import Globe_ from '@basics/Globe_/Globe_'
import Map_ from '@basics/Map_/Map_'
import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'
import Toast from '@design/components/Toast/Toast'
import Select from '@design/components/Select/Select'
import React from 'react'
import { createRoot } from 'react-dom/client'
import Modal from '@basics/UserInterface_/components/Modal/Modal'

import DrawTool_Templater from './DrawTool_Templater'
import { preferredFolders } from './folderLogic'

import '../../../../src/external/JQuery/jquery.autocomplete'
import * as tokml from '@maphubs/tokml'
import shpwrite from '@mapbox/shp-write'
import { saveAs } from 'file-saver'

import calls from '@pre/calls'

// For values written into single-quoted attributes
const attr = (v) => String(v).replace(/&/g, '&amp;').replace(/'/g, '&apos;').replace(/</g, '&lt;')
// For untrusted values written as element text content (including inside
// <textarea>, where DOMPurify is inappropriate because the content is literal)
const escapeText = (v) =>
    String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

var DrawTool = null
var Files = {
    init: function (tool) {
        DrawTool = tool
        DrawTool.populateFiles = Files.populateFiles
        DrawTool.refreshFile = Files.refreshFile
        DrawTool.toggleFile = Files.toggleFile
        DrawTool.toggleLabels = Files.toggleLabels
        DrawTool.maintainLayerOrder = Files.maintainLayerOrder
        DrawTool.removePopupsFromLayer = Files.removePopupsFromLayer
        DrawTool.refreshNoteEvents = Files.refreshNoteEvents
        DrawTool.refreshMasterCheckbox = Files.refreshMasterCheckbox
        DrawTool.hideAssociatedPoints = Files.hideAssociatedPoints
        DrawTool.showAssociatedPoints = Files.showAssociatedPoints
        DrawTool.removeAssociatedPoints = Files.removeAssociatedPoints
        DrawTool.renderAssociatedPoints = Files.renderAssociatedPoints
        DrawTool.Files = Files // Expose Files object for access from DrawTool
    },
    currentOpenFolderName: null,
    prevFilterString: '',
    populateFiles: function (activeFileId) {
        $('#drawToolDrawFilesListMaster *').remove()
        $('#drawToolDrawFilesList *').remove()

        // To ensure tag/folders are alphabetical, we're going to sort the files first
        const groupingType = $('#drawToolDrawGroupingDiv > .active').attr(
            'type'
        )
        const filesInGroupOrder = JSON.parse(JSON.stringify(DrawTool.files))

        if (groupingType != 'none') {
            filesInGroupOrder.sort((a, b) => {
                if (
                    a._tagFolders[groupingType][0] === 'untagged' ||
                    a._tagFolders[groupingType][0] === 'unassigned'
                )
                    return 1
                return a._tagFolders[groupingType][0].localeCompare(
                    b._tagFolders[groupingType][0]
                )
            })
            if (groupingType === 'folders') {
                // Then add elevated folders at the top
                const filesInGroupOrderEFolder = JSON.parse(
                    JSON.stringify(filesInGroupOrder)
                )
                filesInGroupOrderEFolder.sort((a, b) => {
                    if (
                        a._tagFolders['efolders'][0] &&
                        a._tagFolders['efolders'][0] !== 'unassigned'
                    )
                        return a._tagFolders['efolders'][0].localeCompare(
                            b._tagFolders['efolders'][0]
                        )
                    return 0
                })
                for (var i = 0; i < filesInGroupOrderEFolder.length; i++) {
                    addFileToList(filesInGroupOrderEFolder[i], 'efolders')
                }
            }
        }
        // Promoted folders next, in configured order: after the elevated
        // folders, before every folder that exists only because a file has it.
        if (groupingType === 'folders')
            preferredFolders(DrawTool.vars.preferredFolders).forEach((f) =>
                ensureGroup(f, 'folders', true)
            )
        for (var i = 0; i < filesInGroupOrder.length; i++) {
            addFileToList(filesInGroupOrder[i])
        }

        Files.recalculateFolderCounts()

        $('#drawToolMaster').toggle(DrawTool.files.some((f) => f.is_master))

        //Master Header
        $('.drawToolMasterHeaderLeftLeft').off('click')
        $('.drawToolMasterHeaderLeftLeft').on('click', function () {
            $('#drawToolDrawFilesListMaster').toggleClass('active')
            var isActive = $('#drawToolDrawFilesListMaster').hasClass('active')
            if (isActive) {
                $('.drawToolMasterHeaderLeftLeft i').removeClass(
                    'mdi-folder-star'
                )
                $('.drawToolMasterHeaderLeftLeft i').addClass('mdi-folder-open')
            } else {
                $('.drawToolMasterHeaderLeftLeft i').removeClass(
                    'mdi-folder-open'
                )
                $('.drawToolMasterHeaderLeftLeft i').addClass('mdi-folder-star')
            }
        })
        $('.drawToolFileMasterCheckbox').off('click')
        $('.drawToolFileMasterCheckbox').on('click', function () {
            $('.drawToolFileMasterCheckbox').toggleClass('on')
            var isActive = $('.drawToolFileMasterCheckbox').hasClass('on')
            if (isActive) {
                //Turn on all master files
                for (var f in DrawTool.files) {
                    var id = DrawTool.files[f].id
                    if (
                        DrawTool.files[f].is_master &&
                        DrawTool.filesOn.indexOf(id) == -1
                    ) {
                        DrawTool.toggleFile(id)
                        $(
                            '.drawToolFileCheckbox[file_id="' + id + '" ]'
                        ).addClass('on')
                    }
                }
            } else {
                //Turn off all master files
                for (var f in DrawTool.files) {
                    var id = DrawTool.files[f].id
                    if (
                        DrawTool.files[f].is_master &&
                        DrawTool.filesOn.indexOf(id) != -1
                    ) {
                        DrawTool.toggleFile(id)
                        $(
                            '.drawToolFileCheckbox[file_id="' + id + '" ]'
                        ).removeClass('on')
                    }
                }
            }
        })

        //Draw type
        $('#drawToolDrawingTypeDiv > div').off('click')
        $('#drawToolDrawingTypeDiv > div').on('click', function (e) {
            const drawType = $(this).attr('draw')
            if (
                DrawTool.intentType == 'all' ||
                ((DrawTool.intentType === 'roi' ||
                    DrawTool.intentType === 'campaign' ||
                    DrawTool.intentType === 'campsite') &&
                    (drawType === 'polygon' ||
                        drawType === 'circle' ||
                        drawType === 'rectangle'))
            ) {
                /*
                 * A MOMENTARY button does its work and leaves the toolbar alone.
                 *
                 * Every other type here is a MODE: you arm it, complete it with
                 * a gesture on the map, and the highlight is what tells you the
                 * map is armed. Mark My Position has no second half - there is
                 * nothing to aim at - so it is not a mode and must not look like
                 * one.
                 *
                 * That means it does not take the highlight AND does not clear
                 * anybody else's. Marking a point while drawing polygons should
                 * leave you drawing polygons; clearing the row instead left the
                 * toolbar with nothing selected, which reads as the mark having
                 * cancelled the tool you were using.
                 */
                if ($(this).attr('momentary') == null) {
                    $('#drawToolDrawingTypeDiv > div').removeClass('active')
                    $('#drawToolDrawingTypeDiv > div').css('border-radius', 0)
                    $('#drawToolDrawingTypeDiv > div').css(
                        'background',
                        'var(--color-a2)'
                    )
                    $(this).addClass('active')
                    $(this).css(
                        'background',
                        $('#drawToolDrawingTypeDiv').css('background')
                    )
                }

                console.warn('[drawtype] ' + drawType)
                DrawTool.setDrawingType(drawType)
            } else {
                console.warn('[drawtype] ' + drawType + ' refused by intent ' + DrawTool.intentType)
                Toast.info(`Please select a file from the list below (by clicking on its name). If none exist, make one with the create button below.`, 6000)
            }
        })

        //Grouping
        $('#drawToolDrawGroupingDiv > div').off('click')
        $('#drawToolDrawGroupingDiv > div').on('click', function (e) {
            $('#drawToolDrawGroupingDiv > div').each(function (idx, val) {
                $(val).removeClass('active')
            })
            $(this).addClass('active')
            DrawTool.populateFiles()
        })

        //Filter
        $('#drawToolDrawFilterClear').off('click')
        $('#drawToolDrawFilterClear').on('click', function () {
            $('#drawToolDrawFilter').val('')
            fileFilter()
        })
        $('#drawToolDrawFilter').off('input')
        $('#drawToolDrawFilter').on('input', fileFilter)
        $('#drawToolDrawSortDiv > div').off('click')
        $('#drawToolDrawSortDiv > div').on('click', function (e) {
            $(this).toggleClass('active')
            window._toolStates = window._toolStates || {}
            window._toolStates.draw = window._toolStates.draw || {}
            window._toolStates.draw.filter =
                window._toolStates.draw.filter || {}
            window._toolStates.draw.filter[$(this).attr('type')] =
                $(this).hasClass('active')
            fileFilter()
        })

        $('#drawToolDrawFilter').off('keydown')
        $('#drawToolDrawFilter').on('keydown', function (e) {
            if (e.which === 13)
                // Enter key
                $(this).blur()
        })

        $('.drawToolFilterDropdown li').off('click')
        $('.drawToolFilterDropdown li').on('click', function () {
            $(this).toggleClass('active')
            $(this).find('.drawToolFilterCheckbox').toggleClass('on')
            fileFilter()
        })
        $('#drawToolDrawIntentFilterDiv > div').off('mouseenter')
        $('#drawToolDrawIntentFilterDiv > div').on('mouseenter', function () {
            var that = this
            clearTimeout(DrawTool.tooltipTimeout1)
            DrawTool.tooltipTimeout1 = setTimeout(function () {
                $('#drawToolDrawFilterDivToolTip').css(
                    'background',
                    DrawTool.categoryStyles[$(that).attr('intent')].color
                )
                $('#drawToolDrawFilterDivToolTip').addClass('active')
                $('#drawToolDrawFilterDivToolTip').text($(that).attr('tooltip'))
            }, 500)
        })
        $('#drawToolDrawIntentFilterDiv > div').off('mouseleave')
        $('#drawToolDrawIntentFilterDiv > div').on('mouseleave', function () {
            clearTimeout(DrawTool.tooltipTimeout1)
            $('#drawToolDrawFilterDivToolTip').css(
                'background',
                'rgba(255,255,255,0)'
            )
            $('#drawToolDrawFilterDivToolTip').removeClass('active')
            $('#drawToolDrawFilterDivToolTip').text('')
        })

        fileFilter()
        function fileFilter() {
            //filter over name, intent, id, description and keywords for now
            var on = 0
            var off = 0

            var string = $('#drawToolDrawFilter').val()
            if (string != null && string != '') string = string.toLowerCase()
            string = string.trim()
            string = string.split(' ')
            // ignore empty tags
            string = string.filter((s) => s != '#')
            const tags = string.filter((s) => s.length > 1 && s[0] === '#')

            var intents = []
            $('.drawToolFilterDropdown .active').each(function () {
                intents.push($(this).attr('intent'))
            })

            var sorts = []
            $('#drawToolDrawSortDiv .active').each(function () {
                sorts.push($(this).attr('type'))
            })

            $('.drawToolDrawFilesListElem').each(function () {
                var fileId = parseInt($(this).attr('file_id'))
                var file = F_.objectArrayIndexOfKeyWithValue(
                    DrawTool.files,
                    'id',
                    parseInt(fileId)
                )
                if (file != null) file = DrawTool.files[file]

                const fileNameLower = $(this).attr('file_name').toLowerCase()
                const fileOwnerLower = $(this).attr('file_owner').toLowerCase()
                let fileDescLower = ''
                if (file)
                    fileDescLower = file.file_description
                        .toLowerCase()
                        .split(' ')

                var show = false
                if (
                    (string.length === 0 ||
                        string.some((s) => fileNameLower.includes(s)) ||
                        string.some((s) => fileOwnerLower.includes(s)) ||
                        (fileDescLower &&
                            string.some(
                                (s) => s[0] != '#' && fileDescLower.includes(s)
                            )) ||
                        (fileDescLower &&
                            tags.length > 0 &&
                            tags.every((t) => fileDescLower.includes(t)))) &&
                    (sorts.indexOf('on') == -1 ||
                        DrawTool.filesOn.indexOf(fileId) != -1) &&
                    (sorts.indexOf('owned') == -1 ||
                        (file != null &&
                            file.file_owner === mmgisglobal.user)) &&
                    (sorts.indexOf('public') == -1 ||
                        (file != null && file.public == '1')) &&
                    (intents.length == 0 ||
                        (file != null && intents.indexOf(file.intent) != -1))
                )
                    show = true

                if (file.is_master) show = true

                if (show) {
                    $(this).css('opacity', 1)
                    $(this).css('height', '30px')
                    $(this).css(
                        'border-bottom',
                        '1px solid rgba(171, 171, 171, 0.25);'
                    )
                    $(this).attr('visible', 'true')
                    on++
                } else {
                    $(this).css('opacity', 0)
                    $(this).css('height', '0px')
                    $(this).css('border-bottom', 'none')
                    $(this).attr('visible', 'false')
                    off++
                }
            })

            $('#drawToolDrawFilterCount').text(on + '/' + (on + off))
            $('#drawToolDrawFilterCount').css('padding-right', '7px')

            const string2 = $('#drawToolDrawFilter').val()
            if (
                (string2 == '' || string2[string2.length - 1] == ' ') &&
                $('#drawToolDrawFilterByTagAutocomplete').css('display') !=
                    'none'
            )
                $('#drawToolDrawFilter').blur()
            else if (Files.prevFilterString != string2)
                $('#drawToolDrawFilter').focus()

            Files.prevFilterString = string2

            Files.recalculateFolderCounts()
        }

        /*
         * A group's header and its (initially empty) list, made once per name.
         *
         * `preferred` marks a folder the deployment promotes: it is listed even
         * with no files in it, which is what lets a folder structure be handed
         * out before anybody has made a file (see folderLogic.js).
         */
        function ensureGroup(g, groupingType, preferred) {
            const gEnc = encodeURIComponent(g)
            const group = $(
                `#drawToolDrawFilesList > .drawToolDrawFilesGroupElem[group_name="${gEnc}"]`
            )
            if (group.length > 0) {
                if (preferred) group.attr('preferred', 'true')
                return
            }
            const iconClass = Files.getGroupingIcons(groupingType).closed
            // prettier-ignore
            const groupElem = $('<div>')
                .attr('class', `drawToolDrawFilesGroupElem`)
                .attr('group_name', gEnc)
                .html(
                    [
                        `<div class='drawToolDrawFilesGroupElemHead' state='off' group_name='${gEnc}' groupingtype='${groupingType}'>`,
                            `<div class='${g === 'unassigned' || g === 'untagged' ? 'drawToolDrawFilesGroupElemUn' : ''}'>`,
                                `<div class='drawToolDrawFilesGroupElemChevron'><i class='mdi ${iconClass} mdi-18px'></i></div>`,
                                `<div>${escapeText(groupingType === 'alphabetical' ? g.substring(1) : g)}</div>`,
                            `</div>`,
                            `<div class='drawToolDrawFilesGroupElemCount' count='0'></div>`,
                        `</div>`,
                        '<div class="drawToolDrawFilesGroupListElem" style="display: none;"></div>',
                    ].join('\n')
                )
            if (preferred) groupElem.attr('preferred', 'true')
            $('#drawToolDrawFilesList').append(groupElem)
        }

        function addFileToList(file, groupingType) {
            const efoldersOnly = groupingType === 'efolders' ? true : false
            groupingType =
                groupingType ||
                $('#drawToolDrawGroupingDiv > .active').attr('type')
            var checkState = ''
            var onState = ' on'
            var shieldState = ''
            var ownedByUser = false

            if (DrawTool.currentFileId == file.id) checkState = ' checked'

            if (DrawTool.filesOn.indexOf(file.id) == -1) onState = ''

            if (file.public == 1) shieldState = '-outline'

            if (
                mmgisglobal.user == file.file_owner ||
                (file.file_owner_group &&
                    F_.diff(file.file_owner_group, DrawTool.userGroups).length >
                        0)
            )
                ownedByUser = true

            const isListEdit =
                file.public == '1' &&
                file.publicity_type == 'list_edit' &&
                typeof file.public_editors?.includes === 'function' &&
                (file.public_editors.includes(mmgisglobal.user) || ownedByUser)
            const isAllEdit =
                file.public == '1' && file.publicity_type == 'all_edit'

            // prettier-ignore
            var markup = [
                "<div class='flexbetween' style='height: 30px; line-height: 30px;'>",
                    "<div class='drawToolFileSelector flexbetween' file_id='" + file.id + "' file_owner='" + attr(file.file_owner) + "' file_intent='" + attr(file.intent) + "'>",
                    "<div class='drawToolIntentColor' style='height: 100%; width: 7px; background: " + DrawTool.categoryStyles[file.intent].color + "'></div>",
                    "<div class='drawToolFileInfo'>",
                        "<i title='Owned by you!' class='drawToolFileOwner mdi" + (file.is_master ? ' mdi-account-tie' : isAllEdit ? ' mdi-account-group' : isListEdit ? ' mdi-account-multiple' : (ownedByUser) ? ' mdi-account' : '' ) + " mdi-18px " + ( (file.is_master || ownedByUser || isAllEdit || isListEdit) ? 'alwaysShow' : '' )  + "' style='pointer-events: " + ( (ownedByUser) ? 'all' : 'none' ) + "' file_id='" + file.id + "'></i>",
                        `<div class='drawToolFileName' title='${String(file.file_name).replace(/'/g, "&apos;")}\nIntent: ${String(file.intent).replace(/'/g, "&apos;")}\nAuthor: ${String(file.file_owner).replace(/'/g, "&apos;")}\nId: ${file.id}\nSelect to draw in,\nInfo button for information,\nCheck-box to toggle on,\nRight-Click for actions'>${safeHTML(file.file_name)}</div>`,
                    "</div>",
                    "</div>",
                    "<div class='flexbetween'>",
                        "<div class='flexbetween'>",
                            "<i title='Private' class='drawToolFilePublicity mdi mdi-shield" + shieldState + " mdi-18px' style='display: " + ((shieldState == '') ? 'inherit' : 'none') + "'></i>",
                        "</div>",
                        (!file.is_master) ? "<i class='drawToolFileEdit mdi mdi-information-outline mdi-18px' file_id='" + file.id + "'></i>" : '',
                        "<div class='drawToolFileCheckbox" + onState + "' file_id='" + file.id + "'></div>",
                    "</div>",
                "</div>",
                ].join('\n');
            if (file.is_master && !efoldersOnly) {
                const masterLi = $('<li>')
                    .attr('class', `drawToolDrawFilesListElem${checkState}`)
                    .attr('file_id', file.id)
                    .attr('file_name', file.file_name)
                    .attr('file_owner', file.file_owner)
                    .html(markup)
                $('#drawToolDrawFilesListMaster').append(masterLi)

                var lastMasterName = $(
                    '#drawToolDrawFilesListMaster li:last-child .drawToolFileName'
                ).text()
                $(
                    '#drawToolDrawFilesListMaster li:last-child .drawToolFileName'
                ).text(
                    DrawTool.intentNameMapping[lastMasterName.toLowerCase()]
                        ? DrawTool.intentNameMapping[
                              lastMasterName.toLowerCase()
                          ] + 's'
                        : lastMasterName
                )
            } else {
                if (file._tagFolders[groupingType]) {
                    file._tagFolders[groupingType].forEach((g) => {
                        const gEnc = encodeURIComponent(g)

                        ensureGroup(g, groupingType)
                        if (
                            $(
                                `.drawToolDrawFilesGroupElem[group_name="${gEnc}"] .drawToolDrawFilesGroupListElem > .drawToolDrawFilesListElem[file_id="${file.id}"]`
                            ).length === 0
                        ) {
                            const groupLi = $('<li>')
                                .attr(
                                    'class',
                                    `drawToolDrawFilesListElem${checkState}`
                                )
                                .attr('file_id', file.id)
                                .attr('file_name', file.file_name)
                                .attr('file_owner', file.file_owner)
                                .html(markup)
                            $(`.drawToolDrawFilesGroupElem[group_name="${gEnc}"] .drawToolDrawFilesGroupListElem`).append(groupLi)
                        }
                    })
                } else if (!efoldersOnly) {
                    const ungroupedLi = $('<li>')
                        .attr('class', `drawToolDrawFilesListElem${checkState}`)
                        .attr('file_id', file.id)
                        .attr('file_name', file.file_name)
                        .attr('file_owner', file.file_owner)
                        .html(markup)
                    $('#drawToolDrawFilesList').append(ungroupedLi)
                }
            }
        }

        $('.drawToolDrawFilesListElem').on('mouseout', function () {
            clearTimeout(DrawTool.fileTooltipTimeout)
            clearTimeout(DrawTool.fileTooltipTimeout2)
            $('.drawToolFileDescriptionTooltip').removeClass('active')
        })

        $('.drawToolDrawFilesGroupElemHead').on('click', function () {
            const elm = $(this)
            const elmg = elm.attr('groupingtype')
            const isOpen = elm.attr('state') === 'on'
            const li = elm.parent().find('.drawToolDrawFilesGroupListElem')

            const icons = Files.getGroupingIcons(elmg)
            if (isOpen) {
                elm.attr('state', 'off')
                Files.currentOpenFolderName = null
                li.css({ display: 'none' })
                elm.find('i').removeClass(icons.open)
                elm.find('i').addClass(icons.closed)
            } else {
                // First turn all off
                $('.drawToolDrawFilesGroupElemHead').each(function (idx, val) {
                    const elm2 = $(val)
                    const elmg2 = elm2.attr('groupingtype')
                    const li2 = elm2
                        .parent()
                        .find('.drawToolDrawFilesGroupListElem')
                    elm2.attr('state', 'off')
                    li2.css({ display: 'none' })

                    const icons2 = Files.getGroupingIcons(elmg2)
                    elm2.find('i').removeClass(icons2.open)
                    elm2.find('i').addClass(icons2.closed)
                })
                elm.attr('state', 'on')
                Files.currentOpenFolderName = elm.attr('group_name')
                li.css({ display: 'block' })
                elm.find('i').removeClass(icons.closed)
                elm.find('i').addClass(icons.open)
            }
        })

        if (Files.currentOpenFolderName != null)
            $(
                `.drawToolDrawFilesGroupElemHead[group_name="${CSS.escape(
                    Files.currentOpenFolderName
                )}"]`
            ).trigger('click')

        //Li Elem Context Menu
        $(
            '.drawToolDrawFilesListElem, #drawToolDrawPublished, .drawToolDrawFilesGroupElemHead'
        ).off('contextmenu')
        $(
            '.drawToolDrawFilesListElem, #drawToolDrawPublished, .drawToolDrawFilesGroupElemHead'
        ).on('contextmenu', function (e) {
            e.preventDefault()
            let elm = $(this)
            const isPub = elm.attr('id') === 'drawToolDrawPublished'
            let activeTagFolType = $(
                '#drawToolDrawGroupingDiv > div.active'
            ).attr('type')
            const isHead = elm.hasClass('drawToolDrawFilesGroupElemHead')
            if (isHead) activeTagFolType = elm.attr('groupingtype')
            const headGroup = decodeURIComponent(elm.attr('group_name'))

            const isLead = DrawTool.userGroups.indexOf('mmgis-group') != -1

            const leadIsEdit =
                isLead && DrawTool.vars.leadsCanEditFileInfo === true

            if (
                isHead &&
                !(
                    activeTagFolType === 'tags' ||
                    activeTagFolType === 'folders'
                ) &&
                !leadIsEdit
            )
                return

            hideContextMenu(true)

            const fileId = elm.attr('file_id')
            const file = DrawTool.getFileObjectWithId(fileId)

            const hasTemplate = file?.template?.template != null

            let rect = $(this).get(0).getBoundingClientRect()
            // Export GeoJSON
            // Export GeoJSON [Forced Template]
            const topStyle = rect.y + rect.height - 1
            // prettier-ignore
            let markup = [
                `<div id='drawToolDrawFilesListElemContextMenu' style='top: ${topStyle}px; left: 40px; width: ${rect.width}px; z-index: 2000; font-size: 14px; ${topStyle > window.innerHeight / 1.5 ? 'transform: translateY(calc(-100% - 29px));': ''}'>`,
                    '<ul>',
                        !isHead ? [
                        `<li id="cmExport">`,
                            `<div><i class='mdi mdi-download mdi-14px'></i><div>Export</div></div>`,
                            '<div>',
                                '<div>Format</div>',
                                '<select id="cmExportFormat" class="dropdown">',
                                    '<option value="geojson" selected>GeoJSON</option>',
                                    '<option value="kml">KML</option>',
                                    '<option value="shp">SHP</option>',
                                '</select>',
                            '</div>',
                            L_.Coordinates.mainType != 'll' ? [
                            '<div>',
                                '<div>Coords</div>',
                                '<select id="cmExportCoords" class="cmExportCoords dropdown">',
                                    '<option value="source" selected>Source</option>',
                                    `<option value="${L_.Coordinates.mainType}">Converted (${L_.Coordinates.mainType})</option>`,
                                '</select>',
                            '</div>'] .join('\n') : '',
                            hasTemplate ? [
                            '<div>',
                                '<div>Force Template</div>',
                                '<select class="cmExportTemplateForced dropdown">',
                                    '<option value="false" selected>False</option>',
                                    '<option value="true">True</option>',
                                '</select>',
                            '</div>'].join('\n') : '',
                            '<div><div id="cmExportGo" class="mmgisButton5">Export</div></div>',
                        `</li>`].join('\n') : '',
                        // Other
                        (!isHead && !isPub) ? `<li id='cmToggleLabels'><i class='mdi mdi-label-outline mdi-14px'></i>Toggle Labels</li>` : "",
                        isHead ? `<li id='drawToolcmRenameTagFol'><i class='mdi mdi-rename-box mdi-14px'></i>Rename ${activeTagFolType === 'tags' ? "Tag" : "Folder"}</li>` : "",
                        isHead ? `<li id='drawToolcmRemoveTagFol'><i class='mdi mdi-delete-forever mdi-14px'></i>Remove ${activeTagFolType === 'tags' ? "Tag" : "Folder"}</li>` : "",
                    '</ul>',
                '</div>',
            ].join('\n')

            $('body').append(markup)

            let body = {
                id: elm.attr('file_id'),
            }
            if (isPub) {
                body = {
                    id: '[1,2,3,4,5]',
                    published: true,
                }
            }

            $('#cmExportGo').on('click', () => {
                let format = $('#cmExportFormat')
                if (format) format = format.val() || 'geojson'
                else format = 'geojson'
                let coords = $('#cmExportCoords')
                if (coords) coords = coords.val() || 'source'
                else coords = 'source'
                let templateForced = $('#cmExportTemplateForced')
                if (templateForced)
                    templateForced = templateForced.val() || 'false'
                else templateForced = 'false'

                DrawTool.getFile(body, function (d) {
                    let geojson = d.geojson
                    let filename = ''
                    if (isPub) {
                        filename = 'CAMP_Latest_Map'
                        geojson._metadata = d.file
                    } else {
                        filename =
                            d.file[0].file_name +
                            '_' +
                            d.file[0].id +
                            '_' +
                            d.file[0].file_owner
                        geojson._metadata = [d.file[0]]
                    }

                    //Genericize it to a map/all type
                    if (geojson._metadata[0].intent != 'all') {
                        for (var i = 0; i < geojson.features.length; i++) {
                            var newIntent = null
                            var t =
                                geojson.features[i].geometry.type.toLowerCase()
                            if (t == 'polygon' || t == 'multipolygon')
                                newIntent = 'polygon'
                            else if (
                                t == 'linestring' ||
                                t == 'multilinestring'
                            )
                                newIntent = 'line'
                            else newIntent = 'point'
                            geojson.features[i].properties._.intent = newIntent
                        }
                        geojson._metadata[0].intent = 'all'
                    }

                    DrawTool.expandPointprops(geojson)
                    if (coords != 'source')
                        geojson =
                            L_.convertGeoJSONLngLatsToPrimaryCoordinates(
                                geojson
                            )
                    if (templateForced === 'true')
                        geojson = DrawTool.enforceTemplate(
                            geojson,
                            d?.file?.[0]?.template,
                            templateForced
                        )

                    switch (format) {
                        case 'geojson':
                            F_.downloadObject(geojson, filename, '.geojson')
                            break
                        case 'kml':
                            let kmlTimestampField = null
                            if (d?.file?.[0]?.template?.template) {
                                d.file[0].template.template.forEach((f) => {
                                    if (f.type === 'date' && f.isEnd === true)
                                        kmlTimestampField = f.field
                                })
                            }

                            const kml = tokml(
                                F_.geoJSONForceSimpleStyleSpec(geojson, true),
                                {
                                    name: filename,
                                    description: 'description',
                                    timestamp: kmlTimestampField,
                                    documentName: d.file[0].file_name,
                                    documentDescription: 'Generated by MMGIS',
                                    simplestyle: true,
                                }
                            )
                            F_.downloadObject(kml, filename, '.kml', 'xml')
                            break
                        case 'shp':
                            const folder =
                                d.file[0].file_name +
                                '_' +
                                d.file[0].id +
                                '_' +
                                d.file[0].file_owner
                            calls.api(
                                'proj42wkt',
                                {
                                    proj4: window.mmgisglobal.customCRS
                                        .projString,
                                },
                                (data) => {
                                    shpwrite
                                        .zip(geojson, {
                                            outputType: 'blob',
                                            prj: data,
                                        })
                                        .then((content) => {
                                            saveAs(content, `${folder}.zip`)
                                        })
                                },
                                function (err) {
                                    Toast.warning(`Failed to generate shapefile's .prj.`, 6000)
                                }
                            )
                            break
                        default:
                    }
                })
            })

            $('#drawToolDrawFilesListElemContextMenu #cmToggleLabels').on(
                'click',
                (function (isPub) {
                    return function () {
                        if (isPub) return
                        DrawTool.toggleLabels(elm.attr('file_id'))
                    }
                })(isPub)
            )

            $('#drawToolcmRenameTagFol').on(
                'click',
                (function (activeTagFolType, headGroup) {
                    return function () {
                        const newKeyword = prompt(
                            `RENAME - Enter a new name for the '${headGroup}' ${
                                activeTagFolType === 'tags' ? 'tag' : 'folder'
                            }.`
                        )
                        if (newKeyword && newKeyword.length > 0) {
                            calls.api(
                                'files_modifykeyword',
                                {
                                    keyword: headGroup,
                                    type: activeTagFolType,
                                    newKeyword: newKeyword.toLowerCase(),
                                },
                                function () {
                                    Toast.success(`Successfully renamed the '${headGroup}' ${
                                            activeTagFolType === 'tags'
                                                ? 'tag'
                                                : 'folder'
                                        } to '${newKeyword}'!`, 3500)
                                    DrawTool.getFiles(function () {
                                        DrawTool.populateFiles()
                                    })
                                },
                                function () {
                                    Toast.error(`Failed to remove ${
                                            activeTagFolType === 'tags'
                                                ? 'tag'
                                                : 'folder'
                                        }!`, 3500)
                                }
                            )
                        } else {
                            Toast.info(`No new name entered. Nothing to do.`, 3500)
                        }
                    }
                })(activeTagFolType, headGroup)
            )

            $('#drawToolcmRemoveTagFol').on(
                'click',
                (function (activeTagFolType, headGroup) {
                    return function () {
                        const newKeyword = prompt(
                            `REMOVE - Re-enter this ${
                                activeTagFolType === 'tags'
                                    ? "tag's"
                                    : "folder's"
                            } name ('${headGroup}') to remove it. This operation does not remove user's files — it only unassigns all files from this ${
                                activeTagFolType === 'tags' ? 'tag' : 'folder'
                            }.`
                        )
                        if (newKeyword === headGroup) {
                            calls.api(
                                'files_modifykeyword',
                                {
                                    keyword: headGroup,
                                    type: activeTagFolType,
                                },
                                function () {
                                    Toast.success(`Successfully removed the '${headGroup}' ${
                                            activeTagFolType === 'tags'
                                                ? 'tag'
                                                : 'folder'
                                        }!`, 3500)
                                    DrawTool.getFiles(function () {
                                        DrawTool.populateFiles()
                                    })
                                },
                                function () {
                                    Toast.error(`Failed to remove ${
                                            activeTagFolType === 'tags'
                                                ? 'tag'
                                                : 'folder'
                                        }!`, 3500)
                                }
                            )
                        } else {
                            Toast.error(`Check failed. Names don't match. Entered '${newKeyword}'. Required: '${headGroup}'`, 3500)
                        }
                    }
                })(activeTagFolType, headGroup)
            )

            var count = 1 //It has to start in one
            $('#drawToolDrawFilesListElemContextMenu').on(
                'mouseenter',
                function () {
                    count++
                }
            )
            $('#drawToolDrawFilesListElemContextMenu').on(
                'mouseleave',
                function () {
                    count--
                    setTimeout(function () {
                        if (count <= 0) hideContextMenu()
                    }, 50)
                }
            )
            function enter() {
                count++
            }
            function leave() {
                count--
                setTimeout(function () {
                    if (count <= 0) {
                        hideContextMenu()
                        elm.off('mouseenter', enter)
                        elm.off('mouseleave', leave)
                    }
                }, 50)
            }
            elm.on('mouseenter', enter)
            elm.on('mouseleave', leave)

            function hideContextMenu(immediately) {
                if (immediately) {
                    $('#drawToolDrawFilesListElemContextMenu').remove()
                } else
                    $('#drawToolDrawFilesListElemContextMenu').animate(
                        {
                            opacity: 0,
                        },
                        250,
                        function () {
                            $('#drawToolDrawFilesListElemContextMenu').remove()
                            $('.drawToolFileOwner').css({
                                color: 'white',
                            })
                            $('.drawToolFileName').css({
                                color: 'unset',
                            })
                        }
                    )
            }
        })

        $('.drawToolFileEdit').off('click')
        $('.drawToolFileEdit').on('click', function () {
            var elm = $(this).parent().parent().parent()
            const ownedByUser = mmgisglobal.user == elm.attr('file_owner')

            const fileId = $(this).attr('file_id')
            const file = DrawTool.getFileObjectWithId(fileId)
            if (file == null) return

            var top = elm.offset().top + 22 + 'px'
            elm = elm.find('.drawToolFileEditOn')
            elm.css('top', top)
            var display = elm.css('display')
            if (display == 'none') elm.css('display', 'inherit')

            const isLead = DrawTool.userGroups.indexOf('mmgis-group') != -1
            const leadIsEdit =
                isLead && DrawTool.vars.leadsCanEditFileInfo === true

            const existingTagFol = DrawTool.getTagsFoldersFromFileDescription(
                file,
                true
            )
            const buildTagItemHtml = (tag, type, itemClass, showClose) => {
                const el = $('<div>')
                    .attr('tag', tag)
                    .attr('type', type)
                    .addClass(itemClass)
                el.append(
                    $('<div>')
                        .addClass('drawToolFileEditOnTagName')
                        .text(tag)
                )
                if (showClose) {
                    el.append(
                        $('<div>')
                            .addClass('drawToolFileEditOnTagClose')
                            .attr('title', 'Delete Tag')
                            .append(
                                $('<i>').addClass(
                                    'mdi mdi-close mdi-14px'
                                )
                            )
                    )
                } else {
                    el.append(
                        $('<span>').css('width', '6px')
                    )
                }
                return el[0].outerHTML
            }
            let efoldersHtml =
                existingTagFol.efolders.length > 0
                    ? existingTagFol.efolders
                          .map((tag) =>
                              buildTagItemHtml(tag, 'efolders', 'drawToolFileEditOnEFolder', leadIsEdit)
                          )
                          .join('\n')
                    : null
            let foldersHtml =
                existingTagFol.folders.length > 0
                    ? existingTagFol.folders
                          .map((tag) =>
                              buildTagItemHtml(tag, 'folders', 'drawToolFileEditOnFolder', ownedByUser || leadIsEdit)
                          )
                          .join('\n')
                    : null
            let tagsHtml = existingTagFol.tags
                .map((tag) =>
                    buildTagItemHtml(tag, 'tags', 'drawToolFileEditOnTag', ownedByUser || leadIsEdit)
                )
                .join('\n')

            const missionMarkup = isLead && !file.is_master
                ? `<div id='drawToolFileEditOnMissionDropdown'></div>`
                : `<div>${safeHTML(file.mission || 'NONE')}</div>`
            let selectedMission = file.mission || ''
            let missionRoot = null

            // prettier-ignore
            const modalContentEditable = [
                "<div class='drawToolFileEditOn' file_id='" + fileId + "'  file_owner='" + attr(file.file_owner) + "' file_name='" + attr(file.file_name) + "'>",
                    "<div id='drawToolFileEditOnHeading'>",
                        "<div>",
                            "<i class='mdi mdi-file mdi-36px'></i>",
                            "<div id='drawToolFileEditOnHeadingName'>",
                                "<input class='drawToolFileNameInput' type='text' value='" + attr(file.file_name) + "'></input>",
                            "</div>",
                        "</div>",
                        "<div>",
                            `<div id="drawToolFileEditOnHeadingOwner">by ${safeHTML(file.file_owner)}${ownedByUser ? ' (you)' : ''}</div>`,
                            "<select id='drawToolFileEditOnPublicityDropdown' class='ui dropdown dropdown_2 unsetMaxWidth'>",
                                `<option value='private' ${file.public == '0' ? 'selected' : ''}>Private</option>`,
                                `<option value='public read_only' ${file.public == '1' && file.publicity_type != 'list_edit' && file.publicity_type != 'all_edit' ? 'selected' : ''}>Public - Read-Only</option>`,
                                `<option value='public list_edit' ${file.public == '1' && file.publicity_type == 'list_edit' ? 'selected' : ''}>Public - List-Editors</option>`,
                                `<option value='public all_edit' ${file.public == '1' && file.publicity_type == 'all_edit' ? 'selected' : ''}>Public - All-Edit</option>`,
                            "</select>",
                        "</div>",
                    "</div>",
                    `<div class='drawToolFileEditListEditors' style='display: ${file.public == '1' && file.publicity_type == 'list_edit' ? 'flex' : 'none'}'>`,
                        "<div>File Editors:</div>",
                        `<input id='drawToolFileEditListEditors' type='text' placeholder='Comma-separated names of users who can edit this file...' value='${attr(file.public_editors && typeof file.public_editors.join === 'function' ? file.public_editors.join(',') : '')}'></input>`,
                    "</div>",
                    "<div class='drawToolFileEditOnDates'>",
                        "<div>",
                            "<div>Created:</div>",
                            `<div>${file.created_on.split('.')[0].replace('T', ' ')}</div>`,
                        "</div>",
                        "<div>",
                            "<div>Modified:</div>",
                            `<div>${file.updated_on.split('.')[0].replace('T', ' ')}</div>`,
                        "</div>",
                        // Locked deployments SHOW which template a file carries
                        // but drop the pencil: knowing the form is useful,
                        // rewriting it is the thing being prevented.
                        `<div class='drawToolFileTemplate' ${DrawTool.vars.templatesLocked === true ? '' : "id='drawToolFileTemplateEdit'"}>`,
                            "<div>Template:</div>",
                            `<div><div>${safeHTML(file.template?.name || 'NONE')}</div>${DrawTool.vars.templatesLocked === true ? '' : "<i class='mdi mdi-pencil mdi-14px'></i>"}</div>`,
                        "</div>",
                    "</div>",
                    "<div class='drawToolFileEditOnDates drawToolFileEditOnMission'>",
                        "<div>",
                            "<div>Mission:</div>",
                            missionMarkup,
                        "</div>",
                    "</div>",
                    "<div class='drawToolFileEditOnDescription'>",
                        "<textarea class='drawToolFileDesc' rows='9' placeholder='Description...'>" + escapeText(DrawTool.stripTagsFromDescription(file.file_description)) + "</textarea>",
                    "</div>",
                    "<div id='drawToolFileEditOnTags'>",

                        "<div id='drawToolFileEditOnTagsNewCont'>",
                            "<input id='drawToolFileEditOnTagsNew' type='text' placeholder='Add a tag, add to folder...'></input>",
                            "<div>",
                                isLead ? "<div id='drawToolFileEditOnEFoldersNewAdd' title='Add to Elevated Folder'><i class='mdi mdi-subdirectory-arrow-right mdi-18px'></i><i class='mdi mdi-folder-upload mdi-18px'></i></div>" : "",
                                "<div id='drawToolFileEditOnFoldersNewAdd' title='Add to Folder'><i class='mdi mdi-subdirectory-arrow-right mdi-18px'></i><i class='mdi mdi-folder mdi-18px'></i></div>",
                                "<div id='drawToolFileEditOnTagsNewAdd' title='Add Tag'><i class='mdi mdi-plus mdi-18px'></i><i class='mdi mdi-tag-text mdi-18px'></i></div>",
                            "</div>",
                        "</div>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-folder-upload mdi-14px'></i> Elevated Folders</div>",
                        "<div id='drawToolFileEditOnEFoldersList'>",
                            efoldersHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-folder mdi-14px'></i> Folders</div>",
                        "<div id='drawToolFileEditOnFoldersList'>",
                            foldersHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-tag-text mdi-14px'></i> Tags</div>",
                        "<div id='drawToolFileEditOnTagsList'>",
                            tagsHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                    "</div>",
                    "<div id='drawToolFileEditOnActions'>",
                        "<div id='drawToolFileEditOnDelete' title='Delete File'><i class='drawToolFileDelete mdi mdi-delete-forever mdi-18px'></i></div>",
                        "<div class='flexbetween'>",
                            "<div class='drawToolFileCancel drawToolButton1'>Cancel</div>",
                            "<div class='drawToolFileSave drawToolButton1'>Save</div>",
                        "</div>",
                    "</div>",
                "</div>"
                ].join('\n')

            let template = file.template || null

            // prettier-ignore
            const modalContent = [
                "<div class='drawToolFileEditOn' file_id='" + fileId + "' file_owner='" + attr(file.file_owner) + "' file_name='" + attr(file.file_name) + "'>",
                    "<div id='drawToolFileEditOnHeading'>",
                        "<div>",
                            "<i class='mdi mdi-file mdi-36px'></i>",
                            "<div id='drawToolFileEditOnHeadingName'>",
                                `<div class='drawToolFileNameInput'>${safeHTML(file.file_name)}</div>`,
                            "</div>",
                        "</div>",
                        "<div>",
                            `<div id="drawToolFileEditOnHeadingOwner">by ${safeHTML(file.file_owner)}</div>`,
                        "</div>",
                    "</div>",
                    "<div class='drawToolFileEditOnDates'>",
                        "<div>",
                            "<div>Created:</div>",
                            `<div>${file.created_on.split('T')[0]}</div>`,
                        "</div>",
                        "<div>",
                            "<div>Modified:</div>",
                            `<div>${file.updated_on.split('T')[0]}</div>`,
                        "</div>",
                        "<div class='drawToolFileTemplate'>",
                            "<div>Template:</div>",
                            `<div><div>${safeHTML(template?.name || 'NONE')}</div></div>`,
                        "</div>",
                    "</div>",
                    "<div class='drawToolFileEditOnDates drawToolFileEditOnMission'>",
                        "<div>",
                            "<div>Mission:</div>",
                            missionMarkup,
                        "</div>",
                    "</div>",
                    "<div class='drawToolFileEditOnDescription'>",
                        "<textarea class='drawToolFileDesc' rows='9' placeholder='No description...' disabled>" + escapeText(DrawTool.stripTagsFromDescription(file.file_description)) + "</textarea>",
                    "</div>",
                    "<div id='drawToolFileEditOnTags' style='padding-top: 10px;'>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-folder-upload mdi-14px'></i> Elevated Folders</div>",
                        "<div id='drawToolFileEditOnEFoldersList'>",
                            efoldersHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-folder mdi-14px'></i> Folders</div>",
                        "<div id='drawToolFileEditOnFoldersList'>",
                            foldersHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                        "<div id='drawToolFileEditOnTagFolHead'><i class='mdi mdi-tag-text mdi-14px'></i> Tags</div>",
                        "<div id='drawToolFileEditOnTagsList'>",
                            tagsHtml || "<div class='drawToolNoTagFol'>None</div>",
                        "</div>",
                    "</div>",
                    "<div id='drawToolFileEditOnActions'>",
                        "<div></div>",
                        "<div class='flexbetween'>",
                            "<div class='drawToolFileCancel drawToolButton1'>Cancel</div>",
                            isLead && !file.is_master ? "<div class='drawToolFileSaveMission drawToolButton1'>Save</div>" : "",
                        "</div>",
                    "</div>",
                "</div>"
                ].join('\n')

            Modal.set(
                ownedByUser ||
                    (DrawTool.userGroups.indexOf('mmgis-group') != -1 &&
                        DrawTool.vars.leadsCanEditFileInfo)
                    ? modalContentEditable
                    : modalContent,
                function () {
                    if (isLead) {
                        calls.api(
                            'missions',
                            {},
                            function (s) {
                                const container = document.getElementById(
                                    'drawToolFileEditOnMissionDropdown'
                                )
                                if (!container) return
                                const options = (s.missions || []).map(
                                    (m) => ({ value: m, label: m })
                                )
                                if (!file.mission)
                                    options.unshift({ value: '', label: 'NONE' })
                                const render = () =>
                                    missionRoot.render(
                                        <Select
                                            value={selectedMission}
                                            placeholder='NONE'
                                            options={options}
                                            onValueChange={(v) => {
                                                selectedMission = v
                                                render()
                                            }}
                                        />
                                    )
                                missionRoot = createRoot(container)
                                render()
                            },
                            function () {}
                        )
                    }
                    //
                    $('#drawToolFileTemplateEdit').on('click', () => {
                        // prettier-ignore
                        const templateEditMarkup = [
                            `<div id='drawToolFileTemplateEditModal'>`,
                                `<div id='drawToolFileTemplateEditModalTitle'>`,
                                    `<div><i class='mdi mdi-form-select mdi-18px'></i><div>Template</div></div>`,
                                    `<div id='drawToolFileTemplateEditModalClose'><i class='mmgisHoverBlue mdi mdi-close mdi-18px'></i></div>`,
                                `</div>`,
                                `<div id='drawToolFileTemplateContainer'>`,
                                `</div>`,
                                `<div id='drawToolFileTemplateEditModalActions'>`,
                                    `<div id='drawToolFileTemplateEditModalActionsCancel' class='drawToolButton1'>Cancel</div>`,
                                    `<div id='drawToolFileTemplateEditModalActionsDone' class='drawToolButton1'>Done</div>`,
                                `</div>`,
                            `</div>`
                        ].join('\n')
                        Modal.set(
                            templateEditMarkup,
                            function () {
                                $(`#drawToolFileTemplateEditModalClose`).on(
                                    'click',
                                    function () {
                                        Modal.remove(false, 1)
                                    }
                                )
                                $(
                                    `#drawToolFileTemplateEditModalActionsCancel`
                                ).on('click', function () {
                                    Modal.remove(false, 1)
                                })
                                DrawTool_Templater.renderDesignTemplate(
                                    'drawToolFileTemplateContainer',
                                    {
                                        name: template?.name,
                                        template: template?.template,
                                    },
                                    template?.name == null
                                )
                                $(
                                    `#drawToolFileTemplateEditModalActionsDone`
                                ).on('click', function () {
                                    let allTemplates = {}
                                    if (DrawTool.files) {
                                        DrawTool.files.forEach((f) => {
                                            if (
                                                f.template != null &&
                                                f.template.name != null &&
                                                f.template.template != null
                                            ) {
                                                allTemplates[f.template.name] =
                                                    f.template.template
                                            }
                                        })
                                    }
                                    allTemplates = {
                                        ...allTemplates,
                                        ...JSON.parse(
                                            JSON.stringify(
                                                DrawTool.vars.templates || {}
                                            )
                                        ),
                                    }
                                    const designedTemplate =
                                        DrawTool_Templater.getDesignedTemplate(
                                            'drawToolFileTemplateContainer',
                                            allTemplates
                                        )
                                    if (designedTemplate === true) {
                                        template = null
                                        $(
                                            `#drawToolFileTemplateEdit > div > div`
                                        )
                                            .text('NONE')
                                            .css({
                                                color: 'var(--color-green)',
                                            })
                                        // Do nothing and continue; user was not designing a new template
                                    } else if (designedTemplate === false) {
                                        // User was designing, but it had errors
                                        return
                                    } else {
                                        template = JSON.parse(
                                            JSON.stringify(designedTemplate)
                                        )
                                        $(
                                            `#drawToolFileTemplateEdit > div > div`
                                        )
                                            .text(template.name)
                                            .css({
                                                color: 'var(--color-green)',
                                            })
                                    }
                                    Modal.remove(false, 1)
                                })
                            },
                            function () {},
                            1
                        )
                    })
                    // Set up events
                    $('#drawToolFileEditOnTagsNew').autocomplete({
                        lookup: DrawTool.tags,
                    })
                    $('.autocomplete-suggestions')
                        .css({
                            'max-height': '60vh',
                            'overflow-y': 'auto',
                            'overflow-x': 'hidden',
                            border: '1px solid var(--color-mmgis)',
                            'border-top': 'none',
                            'background-color': 'var(--color-a)',
                            'z-index': 1000000,
                        })
                        .addClass('mmgisScrollbar')

                    const tagFolderAdd = (type) => {
                        let rawNewTag = $('#drawToolFileEditOnTagsNew')
                            .val()
                            .toLowerCase()

                        let newTag = rawNewTag
                            .replace('tag:', '')
                            .replace('elevated-folder:', '')
                            .replace('folder:', '')

                        if (existingTagFol[type] == null) return
                        // empty
                        if (newTag.length === 0) return

                        // not alphanumeric
                        if (
                            newTag.indexOf(' ') > -1 ||
                            newTag.indexOf('~') > -1 ||
                            newTag.indexOf('$') > -1
                        ) {
                            Toast.warning(`${
                                    type === 'tag' ? 'Tags' : 'Folders'
                                } may not contain spaces, dollar-signs or tildes!`, 3500)
                            return
                        }

                        // duplicate
                        if (existingTagFol[type].includes(newTag)) return
                        let listId = null
                        let itemClass = null
                        switch (type) {
                            case 'tags':
                                listId = 'drawToolFileEditOnTagsList'
                                itemClass = 'drawToolFileEditOnTag'
                                break
                            case 'folders':
                                listId = 'drawToolFileEditOnFoldersList'
                                itemClass = 'drawToolFileEditOnFolder'
                                break

                            case 'efolders':
                                listId = 'drawToolFileEditOnEFoldersList'
                                itemClass = 'drawToolFileEditOnEFolder'
                                break
                            default:
                                break
                        }

                        // Remove 'None' if any
                        $(`#${listId} .drawToolNoTagFol`).remove()

                        const tagItem = $('<div>')
                            .attr('tag', newTag)
                            .attr('type', type)
                            .addClass(itemClass)
                        tagItem.append(
                            $('<div>')
                                .addClass('drawToolFileEditOnTagName')
                                .text(newTag)
                        )
                        tagItem.append(
                            $('<div>')
                                .addClass('drawToolFileEditOnTagClose')
                                .attr(
                                    'title',
                                    type === 'tags'
                                        ? 'Delete Tag'
                                        : 'Remove from Folder'
                                )
                                .append(
                                    $('<i>').addClass(
                                        'mdi mdi-close mdi-14px'
                                    )
                                )
                        )
                        $(`#${listId}`).append(tagItem)
                        $('.drawToolFileEditOnTagClose').off('click')
                        $('.drawToolFileEditOnTagClose').on(
                            'click',
                            function (e) {
                                e.stopPropagation()
                                if (
                                    $(this).parent().parent().children()
                                        .length === 1
                                )
                                    $(this)
                                        .parent()
                                        .parent()
                                        .append(
                                            '<div class="drawToolNoTagFol">None</div>'
                                        )
                                const removedTag = $(this).parent().attr('tag')
                                const removedType = $(this)
                                    .parent()
                                    .attr('type')
                                $(this).parent().remove()

                                const index =
                                    existingTagFol[removedType].indexOf(
                                        removedTag
                                    )
                                existingTagFol[removedType].splice(index, 1)
                            }
                        )
                        $('#drawToolFileEditOnTagsNew').val('')
                        existingTagFol[type].push(newTag)
                    }
                    $('#drawToolFileEditOnPublicityDropdown').on(
                        'change',
                        function () {
                            $('.drawToolFileEditListEditors').css({
                                display:
                                    $(this).val() === 'public list_edit'
                                        ? 'flex'
                                        : 'none',
                            })
                        }
                    )
                    $('#drawToolFileEditOnTagsNewAdd').on('click', function () {
                        tagFolderAdd('tags')
                    })
                    $('#drawToolFileEditOnFoldersNewAdd').on(
                        'click',
                        function () {
                            tagFolderAdd('folders')
                        }
                    )
                    $('#drawToolFileEditOnEFoldersNewAdd').on(
                        'click',
                        function () {
                            tagFolderAdd('efolders')
                        }
                    )

                    $('.drawToolFileEditOnTagClose').on('click', function (e) {
                        e.stopPropagation()
                        const removedTag = $(this).parent().attr('tag')
                        const removedType = $(this).parent().attr('type')
                        $(this).parent().remove()
                        const index =
                            existingTagFol[removedType].indexOf(removedTag)
                        existingTagFol[removedType].splice(index, 1)
                    })

                    //cancel
                    $('.drawToolFileCancel').on('click', function () {
                        Modal.remove()
                    })

                    // Leads may reassign the mission even when other file info is read-only
                    $('.drawToolFileSaveMission').on('click', function () {
                        const mission = selectedMission
                        if (!mission || mission === file.mission) {
                            Modal.remove()
                            return
                        }
                        DrawTool.changeFile(
                            { id: fileId, mission: mission },
                            function () {
                                Modal.remove()
                                Toast.success('Successfully changed file mission!', 3500)
                                if (DrawTool.filesOn.indexOf(parseInt(fileId)) !== -1)
                                    DrawTool.toggleFile(parseInt(fileId), 'off', true)
                                DrawTool.getFiles(function () {
                                    DrawTool.populateFiles()
                                })
                            },
                            function () {
                                Toast.error('Failed to change file mission!', 3500)
                            }
                        )
                    })

                    //save
                    $('.drawToolFileSave').on('click', function () {
                        const elm = $(this).parent().parent().parent()
                        //Only select files you own
                        if (
                            !(
                                mmgisglobal.user === elm.attr('file_owner') ||
                                (DrawTool.userGroups.indexOf('mmgis-group') !=
                                    -1 &&
                                    DrawTool.vars.leadsCanEditFileInfo)
                            )
                        )
                            return

                        var fileid = elm.attr('file_id')
                        var filename = elm.find('.drawToolFileNameInput').val()
                        var description = elm
                            .find('.drawToolFileDesc')
                            .val()
                            .trimStart()
                            .trimEnd()
                        if (!description.replace(/\s/g, '').length) {
                            description = ''
                        }
                        var body = {
                            id: fileid,
                            file_name: filename,
                            file_description:
                                description +
                                existingTagFol['efolders']
                                    .map((t) => ' ~^' + t)
                                    .join('') +
                                existingTagFol['folders']
                                    .map((t) => ' ~@' + t)
                                    .join('') +
                                existingTagFol['tags']
                                    .map((t) => ' ~#' + t)
                                    .join(''),
                            public:
                                elm
                                    .find(
                                        '#drawToolFileEditOnPublicityDropdown'
                                    )
                                    .val()
                                    .indexOf('public') != -1
                                    ? 1
                                    : 0,
                            template: JSON.stringify(template),
                            publicity_type: elm
                                .find('#drawToolFileEditOnPublicityDropdown')
                                .val()
                                .includes('public')
                                ? elm
                                      .find(
                                          '#drawToolFileEditOnPublicityDropdown'
                                      )
                                      .val()
                                      .replace('public ', '')
                                : null,
                            public_editors: elm
                                .find('#drawToolFileEditListEditors')
                                .val(),
                        }
                        if (isLead && !file.is_master && selectedMission)
                            body.mission = selectedMission

                        DrawTool.changeFile(
                            body,
                            function (d) {
                                Modal.remove()
                                Toast.success('Successfully saved changes to file!', 3500)
                                elm.find('.drawToolFileName').text(filename)
                                var files_i = F_.objectArrayIndexOfKeyWithValue(
                                    DrawTool.files,
                                    'id',
                                    parseInt(fileid)
                                )
                                if (files_i !== -1)
                                    DrawTool.files[files_i].file_name = filename

                                if (
                                    body.mission &&
                                    body.mission !== file.mission &&
                                    DrawTool.filesOn.indexOf(parseInt(fileId)) !== -1
                                )
                                    DrawTool.toggleFile(parseInt(fileId), 'off', true)
                                DrawTool.getFiles(function () {
                                    DrawTool.populateFiles()
                                })
                            },
                            function () {
                                Toast.error('Failed to save changes to file!', 3500)
                            }
                        )
                    })

                    $('.drawToolFilePublic').on('click', function () {
                        var icon = $(this).find('i')
                        var publicVal = icon.attr('public')
                        if (publicVal == '0') {
                            icon.removeClass('mdi-shield')
                            icon.addClass('mdi-shield-outline')
                            icon.attr('public', '1')
                            $(this)
                                .find('.drawToolFilePublicName')
                                .text('Public')
                        } else {
                            icon.removeClass('mdi-shield-outline')
                            icon.addClass('mdi-shield')
                            icon.attr('public', '0')
                            $(this)
                                .find('.drawToolFilePublicName')
                                .text('Private')
                        }
                    })

                    $('#drawToolFileEditOnDelete').on('click', function () {
                        const filenameToDelete = $(this)
                            .parent()
                            .parent()
                            .attr('file_name')
                        let response = prompt(
                            'Are you sure you want to delete ' +
                                filenameToDelete +
                                ' (Y/N)?'
                        )
                        if (response == null) return
                        response = response.toLowerCase()
                        if (!(response == 'yes' || response == 'y')) return

                        var body = {
                            id: $(this).parent().parent().attr('file_id'),
                        }
                        var layerId = 'DrawTool_' + body.id

                        DrawTool.removeFile(
                            body,
                            (function (layerId, id) {
                                return function (d) {
                                    //Remove each feature in its group
                                    if (
                                        L_.layers.layer.hasOwnProperty(layerId)
                                    ) {
                                        for (
                                            var i = 0;
                                            i < L_.layers.layer[layerId].length;
                                            i++
                                        ) {
                                            Map_.rmNotNull(
                                                L_.layers.layer[layerId][i]
                                            )
                                        }
                                        //And from the Globe
                                        Globe_.litho.removeLayer(
                                            'camptool_' + layerId
                                        )
                                    }
                                    //Remove from filesOn
                                    let f = DrawTool.filesOn.indexOf(
                                        parseInt(id)
                                    )
                                    if (f != -1) DrawTool.filesOn.splice(f, 1)
                                    // Re-list, as the other file actions do: the
                                    // deleted file is still in DrawTool.files, so
                                    // a later re-render (a filter toggle, a search)
                                    // would otherwise bring it back.
                                    DrawTool.getFiles(function () {
                                        DrawTool.populateFiles()
                                    })
                                }
                            })(layerId, body.id),
                            function () {
                                // The row went before the answer; put it back.
                                DrawTool.getFiles(function () {
                                    DrawTool.populateFiles()
                                })
                            }
                        )
                        $(
                            `.drawToolDrawFilesListElem[file_id="${body.id}"]`
                        ).remove()
                        // Folder counts are only recomputed by populateFiles and
                        // the filters, so without this a folder kept the deleted
                        // file in its count (and stayed listed when emptied)
                        // until a filter was toggled.
                        Files.recalculateFolderCounts()
                        Modal.remove()
                    })
                },
                function () {
                    // on close
                    if (missionRoot) {
                        missionRoot.unmount()
                        missionRoot = null
                    }
                    // Just incase this gets stuck
                    $('.autocomplete-suggestions').remove()
                }
            )
            return false
        })

        //Highlight layer if on
        $('.drawToolDrawFilesListElem').off('mouseenter')
        $('.drawToolDrawFilesListElem').on('mouseenter', function () {
            if (DrawTool.timeToggledOn) return
            $(this).find('.drawToolFileEdit').addClass('shown')
            var fileId = parseInt($(this).attr('file_id'))
            var l = L_.layers.layer['DrawTool_' + fileId]
            if (!l) return
            for (var i = 0; i < l.length; i++) {
                if (l[i] != null && l[i].temporallyHidden != true) {
                    // Skip associated points - they shouldn't be highlighted on file hover
                    if (l[i]._isAssociatedPoint === true) continue

                    if (typeof l[i].setStyle === 'function')
                        l[i].setStyle({ color: '#7fff00' })
                    else if (l[i].hasOwnProperty('_layers')) {
                        //Arrow
                        var layers = l[i]._layers
                        layers[Object.keys(layers)[0]].setStyle({
                            color: '#7fff00',
                        })
                        layers[Object.keys(layers)[1]].setStyle({
                            color: '#7fff00',
                        })
                    } else
                        $('.DrawToolAnnotation_' + fileId).addClass('highlight')
                }
            }
        })
        $('.drawToolDrawFilesListElem').off('mouseleave')
        $('.drawToolDrawFilesListElem').on('mouseleave', function () {
            if (DrawTool.timeToggledOn) return

            $(this).find('.drawToolFileEdit').removeClass('shown')
            var fileId = parseInt($(this).attr('file_id'))
            var l = L_.layers.layer['DrawTool_' + fileId]
            if (!l) return
            for (var i = 0; i < l.length; i++) {
                var style
                if (l[i] != null) {
                    // Skip associated points - they don't have feature.properties.style
                    if (l[i]._isAssociatedPoint === true) continue

                    if (
                        !l[i].hasOwnProperty('feature') &&
                        l[i].hasOwnProperty('_layers')
                    )
                        style =
                            l[i]._layers[Object.keys(l[i]._layers)[0]].feature
                                .properties.style
                    else style = l[i].feature.properties.style

                    let color = style.color

                    // Keep the active feature highlighted after mouseleave
                    if (Map_.activeLayer) {
                        if (
                            typeof l[i].setStyle === 'function' &&
                            ((l[i].hasOwnProperty('_layers') &&
                                l[i].hasLayer(Map_.activeLayer)) ||
                                Map_.activeLayer === l[i])
                        ) {
                            color =
                                (L_.configData.look &&
                                    L_.configData.look.highlightcolor) ||
                                'red'
                        } else if (
                            l[i].hasOwnProperty('_layers') &&
                            Map_.activeLayer === l[i]
                        ) {
                            color =
                                (L_.configData.look &&
                                    L_.configData.look.highlightcolor) ||
                                'red'
                        }
                    }

                    if (typeof l[i].setStyle === 'function')
                        l[i].setStyle({ ...style, color })
                    else if (l[i].hasOwnProperty('_layers')) {
                        //Arrow
                        var layers = l[i]._layers
                        if (l[i].isLinework) {
                            const geoColor = F_.getIn(
                                style,
                                'geologic.color',
                                null
                            )
                            color =
                                geoColor != null
                                    ? F_.colorCodeToColor(geoColor)
                                    : color
                        }
                        layers[Object.keys(layers)[0]].setStyle({ color })
                        layers[Object.keys(layers)[1]].setStyle({ color })
                    } else
                        $('.DrawToolAnnotation_' + fileId).removeClass(
                            'highlight'
                        )
                    if (Map_.activeLayer === l[i]) {
                        $('.DrawToolAnnotation_' + fileId).addClass('hovered')
                    }
                }
            }
        })
        // Select file
        $('.drawToolFileSelector').off('click')
        $('.drawToolFileSelector').on('click', function () {
            // Only select files you own
            const fileId = $(this).attr('file_id')
            var fileFromId = DrawTool.getFileObjectWithId(fileId)

            if (
                mmgisglobal.user !== fileFromId.file_owner &&
                fileFromId &&
                F_.diff(fileFromId.file_owner_group, DrawTool.userGroups)
                    .length == 0
            ) {
                // Now check public list_edit
                if (
                    !(
                        (fileFromId.public == '1' &&
                            fileFromId.publicity_type == 'all_edit') ||
                        (fileFromId.public == '1' &&
                            fileFromId.publicity_type == 'list_edit' &&
                            fileFromId.public_editors != null &&
                            typeof fileFromId.public_editors.includes ===
                                'function' &&
                            fileFromId.public_editors.includes(
                                mmgisglobal.user
                            ))
                    )
                )
                    return
            }

            const wasOn = $(this).parent().parent().hasClass('checked')

            $('.drawToolFileCheckbox').removeClass('checked')
            $('.drawToolDrawFilesListElem').removeClass('checked')

            let once = false

            $(`.drawToolFileSelector[file_id=${fileId}]`).each((idx, that) => {
                var checkbox = $(that).parent().find('.drawToolFileCheckbox')
                if (!wasOn) {
                    checkbox.addClass('checked')
                    checkbox.addClass('on')
                    checkbox.parent().parent().parent().addClass('checked')

                    if (!once) {
                        var intent = $(that).attr('file_intent')
                        if (DrawTool.intentType != intent) {
                            DrawTool.intentType = intent
                            DrawTool.setDrawing(true)
                        }

                        DrawTool.currentFileId = parseInt(
                            checkbox.attr('file_id')
                        )
                        if (
                            DrawTool.filesOn.indexOf(DrawTool.currentFileId) ==
                            -1
                        )
                            checkbox.click()
                        once = true
                    }
                } else if (!once) {
                    DrawTool.intentType = null
                    DrawTool.switchDrawingType(null)
                    DrawTool.setDrawing(false)
                    DrawTool.currentFileId = null
                    DrawTool.toggleFile(fileId, 'off')
                    once = true
                }
            })
        })

        //Visible File
        $('.drawToolFileCheckbox').off('click')
        $('.drawToolFileCheckbox').on('click', DrawTool.toggleFile)

        if (activeFileId != null) {
            $(`.drawToolFileSelector[file_id=${activeFileId}]`).first().click()
        }
    },
    /**
     * Remove associated point markers for a specific feature
     * @param {number} featureId - ID of the feature whose points should be removed
     * @param {string} layerId - Layer ID (e.g., 'DrawTool_123')
     */
    removeAssociatedPoints: function (featureId, layerId) {
        if (!layerId || !L_.layers.layer[layerId]) return

        const layer = L_.layers.layer[layerId]
        // Filter out and remove associated points for this feature
        for (let i = layer.length - 1; i >= 0; i--) {
            const item = layer[i]
            if (item && item._isAssociatedPoint === true && item._parentFeatureId === featureId) {
                // Remove from map
                Map_.rmNotNull(item)
                // Remove from layer array
                layer.splice(i, 1)
            }
        }
    },
    /**
     * Hide associated point markers for a specific feature (during editing)
     * @param {number} featureId - ID of the feature whose points should be hidden
     * @param {string} layerId - Layer ID (e.g., 'DrawTool_123')
     */
    hideAssociatedPoints: function (featureId, layerId) {
        if (!layerId || !L_.layers.layer[layerId]) return

        const layer = L_.layers.layer[layerId]
        for (let i = 0; i < layer.length; i++) {
            const item = layer[i]
            if (item && item._isAssociatedPoint === true && item._parentFeatureId === featureId) {
                // Hide the marker by removing it from map (but keep in layer array)
                if (Map_.map.hasLayer(item)) {
                    Map_.map.removeLayer(item)
                    item._wasHidden = true
                }
            }
        }
    },
    /**
     * Show associated point markers for a specific feature (after editing)
     * @param {number} featureId - ID of the feature whose points should be shown
     * @param {string} layerId - Layer ID (e.g., 'DrawTool_123')
     */
    showAssociatedPoints: function (featureId, layerId) {
        if (!layerId || !L_.layers.layer[layerId]) return

        const layer = L_.layers.layer[layerId]
        for (let i = 0; i < layer.length; i++) {
            const item = layer[i]
            if (item && item._isAssociatedPoint === true && item._parentFeatureId === featureId && item._wasHidden) {
                // Show the marker by adding it back to map
                item.addTo(Map_.map)
                delete item._wasHidden
            }
        }
    },
    /**
     * Render permanent point markers for a feature's point template fields
     * @param {object} feature - GeoJSON feature with properties
     * @param {number} fileId - ID of the file containing the feature
     * @param {string} layerId - Layer ID (e.g., 'DrawTool_123')
     */
    renderAssociatedPoints: function (feature, fileId, layerId) {
        // Get the file's template
        const file = DrawTool.getFileObjectWithId(fileId)
        if (!file || !file.template || !file.template.template) return

        const template = file.template.template

        // Which fields put something on the map.
        //
        // `point` is built in; anything else has to say so by registering an
        // `associatedMarkers` renderer. Both kinds are collected here so a
        // registered type gets the same treatment as `point` — markers pushed
        // onto the PARENT FILE'S layer array, which is what makes them appear
        // and disappear with the file and hide while the feature is edited.
        // Reimplementing that in a plugin would mean a second set of markers
        // that ignore the layer toggle.
        const markerFields = template.filter(
            (t) =>
                t.type === 'point' ||
                typeof DrawTool_Templater._typeImpl(t.type)?.associatedMarkers === 'function'
        )
        if (markerFields.length === 0) return

        // Remove any existing associated points for this feature first
        if (feature.properties && feature.properties._) {
            Files.removeAssociatedPoints(feature.properties._.id, layerId)
        }

        // Ensure point marker pane exists with high z-index
        if (!Map_.map.getPane('drawToolPoints')) {
            Map_.map.createPane('drawToolPoints')
            Map_.map.getPane('drawToolPoints').style.zIndex = 650
        }

        // Render markers for each field that contributes them
        markerFields.forEach((pointField) => {
            const points = feature.properties[pointField.field]
            if (!points || !Array.isArray(points) || points.length === 0) return

            const custom = DrawTool_Templater._typeImpl(pointField.type)
            if (pointField.type !== 'point' && custom?.associatedMarkers) {
                const markers = custom.associatedMarkers(pointField, points, feature) || []
                markers.forEach((marker) => {
                    marker._isAssociatedPoint = true
                    marker._parentFeatureId = feature.properties._.id
                    marker.addTo(Map_.map)
                    L_.layers.layer[layerId].push(marker)
                })
                return
            }

            points.forEach((point) => {
                // Create permanent circle marker
                const marker = L.circleMarker(
                    [point.coords[1], point.coords[0]],
                    {
                        radius: 6,
                        weight: 2,
                        color: 'black',  // Stroke is always black
                        fillColor: point.color,
                        fillOpacity: 0.8,
                        pane: 'drawToolPoints',
                    }
                )

                // Mark as associated point (not an independent feature)
                marker._isAssociatedPoint = true
                marker._parentFeatureId = feature.properties._.id

                // Bind popup with point name and parent feature name
                const popupContent = `
                    <div style="font-size: 13px;">
                        <strong>${F_.sanitize(point.name)}</strong><br>
                        <em>Parent: ${F_.sanitize(
                            feature.properties.name || 'Unnamed Feature'
                        )}</em>
                    </div>
                `
                marker.bindPopup(popupContent)

                // Add to map
                marker.addTo(Map_.map)

                // Add to the same layer as parent feature for coordinated visibility
                L_.layers.layer[layerId].push(marker)
            })
        })
    },
    refreshFile: function (
        id,
        time,
        populateShapesAfter,
        selectedFeatureIds,
        asPublished,
        cb,
        forceGeoJSON,
        dontUpdateSourceGeoJSON,
        forceReload
    ) {
        let parsedId =
            typeof parseInt(id) === 'number' && !Array.isArray(id)
                ? parseInt(id)
                : 'master'
        //Can't refresh what isn't there
        if (
            parsedId != 'master' &&
            L_.layers.layer.hasOwnProperty('DrawTool_' + parsedId) == false
        )
            return

        // Check if DynamicExtent is enabled and should be used
        const useDynamicExtent = DrawTool.dynamicExtent.enabled &&
                                  !forceGeoJSON &&
                                  !asPublished &&
                                  parsedId !== 'master'

        if (useDynamicExtent) {
            // Use extent-based loading
            Files.reloadFileInExtent(
                parsedId,
                time,
                populateShapesAfter,
                selectedFeatureIds,
                cb,
                dontUpdateSourceGeoJSON,
                forceReload
            )
            return
        }

        var body = {
            id: JSON.stringify(id),
            time: time,
        }
        if (asPublished == true) body.published = true

        if (forceGeoJSON) {
            keepGoing(
                {
                    geojson: forceGeoJSON,
                },
                parsedId,
                selectedFeatureIds,
                dontUpdateSourceGeoJSON
            )
        } else {
            DrawTool.getFile(
                body,
                (function (index, selectedFeatureIds) {
                    return function (data) {
                        keepGoing(data, index, selectedFeatureIds)
                    }
                })(parsedId, selectedFeatureIds)
            )
        }

        function keepGoing(
            data,
            index,
            selectedFeatureIds,
            dontUpdateSourceGeoJSON
        ) {
            var layerId = 'DrawTool_' + index
            //Remove it first
            if (L_.layers.layer.hasOwnProperty(layerId)) {
                for (var i = 0; i < L_.layers.layer[layerId].length; i++) {
                    //Close any popups/labels
                    var popupLayer = L_.layers.layer[layerId][i]
                    DrawTool.removePopupsFromLayer(popupLayer)
                    Map_.rmNotNull(L_.layers.layer[layerId][i])
                }
                // Reset to empty array instead of leaving null holes
                // This ensures new features start at index 0 and stay synchronized
                L_.layers.layer[layerId] = []
                //And from the Globe
                Globe_.litho.removeLayer('camptool_' + layerId)
            }

            let features = data.geojson.features
            if (dontUpdateSourceGeoJSON != true)
                DrawTool.fileGeoJSONFeatures[index] = features

            let coreFeatures = JSON.parse(JSON.stringify(data.geojson))
            coreFeatures.features = []

            for (var i = 0; i < features.length; i++) {
                if (!features[i].properties.hasOwnProperty('style')) {
                    features[i].properties.style = F_.clone(
                        DrawTool.defaultStyle
                    )
                    if (features[i].geometry.type.toLowerCase() == 'point')
                        features[i].properties.style.fillOpacity = 1
                }
                const style = features[i].properties.style

                if (features[i].properties.arrow === true) {
                    const c = features[i].geometry.coordinates
                    const start = new L.LatLng(c[0][1], c[0][0])
                    const end = new L.LatLng(c[1][1], c[1][0])

                    L_.addArrowToMap(
                        layerId,
                        start,
                        end,
                        features[i].properties.style,
                        features[i]
                    )
                } else if (features[i].properties.annotation === true) {
                    L_.createAnnotation(
                        features[i],
                        'DrawToolAnnotation',
                        layerId,
                        id,
                        features[i].properties._.id,
                        true
                    )

                    DrawTool.refreshNoteEvents()
                } else if (features[i].geometry.type === 'Point') {
                    L_.layers.layer[layerId].push(
                        LayerGeologic.createSymbolMarker(
                            features[i].geometry.coordinates[1],
                            features[i].geometry.coordinates[0],
                            features[i].properties.style
                        ).addTo(Map_.map)
                    )
                    L_.layers.layer[layerId][
                        L_.layers.layer[layerId].length - 1
                    ].feature = features[i]
                } else if (features[i].geometry.type === 'LineString') {
                    L_.layers.layer[layerId].push(
                        LayerGeologic.createLinework(features[i], style).addTo(
                            Map_.map
                        )
                    )
                } else {
                    L_.layers.layer[layerId].push(
                        L.geoJson(
                            {
                                type: 'FeatureCollection',
                                features: [features[i]],
                            },
                            {
                                // eslint-disable-next-line
                                style: function (feature) {
                                    if (
                                        feature.properties.style?.geologic &&
                                        typeof LayerGeologic.getUrl ===
                                            'function'
                                    ) {
                                        const style = feature.properties.style
                                        const g = style.geologic

                                        const fillImage =
                                            LayerGeologic.getFillPattern(
                                                LayerGeologic.getUrl(
                                                    g.type,
                                                    LayerGeologic.getTag(
                                                        g.tag,
                                                        g.color
                                                    )
                                                ),
                                                g.size,
                                                g.fillColor
                                                    ? g.fillColor[0] === '#'
                                                        ? F_.hexToRGBA(
                                                              g.fillColor,
                                                              g.fillOpacity ==
                                                                  null
                                                                  ? 1
                                                                  : g.fillOpacity
                                                          )
                                                        : g.fillColor || 'none'
                                                    : 'none',
                                                L_.Map_.map
                                            )

                                        return {
                                            ...feature.properties.style,
                                            fillPattern: fillImage,
                                        }
                                    }
                                    return feature.properties.style
                                },
                            }
                        ).addTo(Map_.map)
                    )
                }

                if (features[i].properties.arrow !== true) {
                    var last = L_.layers.layer[layerId].length - 1
                    var llast = L_.layers.layer[layerId][last]
                    var layer

                    if (llast.hasOwnProperty('_layers'))
                        layer = llast._layers[Object.keys(llast._layers)[0]]
                    else {
                        layer = Object.assign({}, llast)
                    }
                    coreFeatures.features.push(layer.feature)
                }

                // Render associated points for this feature
                Files.renderAssociatedPoints(features[i], index, layerId)
            }

            if (coreFeatures.features.length > 0) {
                // 3D doesn't support patterns yet so we'll reset their polygon fills to 0
                const coreFeaturesNormalized = []
                coreFeatures.features.forEach((f) => {
                    const feat = JSON.parse(JSON.stringify(f))
                    if (feat.properties?.style?.geologic?.type === 'pattern')
                        feat.properties.style.fillOpacity = 0
                    coreFeaturesNormalized.push(feat)
                })
                Globe_.litho.addLayer('clamped', {
                    name: 'camptool_' + layerId,
                    on: true,
                    geojson: F_.getBaseGeoJSON(coreFeaturesNormalized),
                    opacity: 1,
                    minZoom: 0,
                    maxZoom: 30,
                    style: {
                        // Prefer feature[f].properties.style values
                        letPropertiesStyleOverride: true,
                    },
                })
            }

            if (populateShapesAfter)
                DrawTool.populateShapes(id, selectedFeatureIds)

            L_.enforceVisibilityCutoffs([layerId])
            DrawTool.maintainLayerOrder()
            DrawTool.timeFilterDrawingLayer(index)

            DrawTool.refreshMasterCheckbox()

            //Keep labels on if they were on before
            let indexOf = DrawTool.labelsOn.indexOf(index + '')
            if (indexOf != -1) {
                DrawTool.labelsOn.splice(indexOf, 1)
                DrawTool.toggleLabels(index + '')
            }

            // Restore feature selection after reload
            const restoreState = DrawTool.dynamicExtent?.pendingRestore
            if (restoreState?.selectedFeatureId) {
                const selectedId = restoreState.selectedFeatureId
                const wasEditing = restoreState.wasEditing || false
                let featureFound = false

                // Find the reloaded feature with this ID
                for (let i = 0; i < L_.layers.layer[layerId].length; i++) {
                    const layer = L_.layers.layer[layerId][i]
                    if (!layer) continue

                    let feature = layer.feature
                    let contextMenuLayer = layer

                    // Handle arrow/grouped layers
                    if (!feature && layer.hasOwnProperty('_layers')) {
                        const sublayers = layer._layers
                        feature = sublayers[Object.keys(sublayers)[0]]?.feature
                        contextMenuLayer = sublayers[Object.keys(sublayers)[0]]
                    }

                    if (feature?.properties?._ && feature.properties._.id === selectedId) {
                        featureFound = true

                        // Trigger click event on the layer (matching DrawTool_Shapes.js pattern)
                        // Small delay to ensure layer is fully added to map
                        setTimeout(() => {
                            if (layer.hasOwnProperty('_layers')) {
                                // Arrow layer - fire on first sublayer
                                layer._layers[Object.keys(layer._layers)[0]].fireEvent('click')
                            } else {
                                // Regular layer
                                layer.fireEvent('click')
                            }

                            // Restore editing mode if it was active
                            if (wasEditing && DrawTool.contextMenuLayer?.enableEdit) {
                                setTimeout(() => {
                                    if (DrawTool.contextMenuLayer.snapediting) {
                                        DrawTool.contextMenuLayer.snapediting.enable()
                                    } else {
                                        DrawTool.contextMenuLayer.enableEdit()
                                    }
                                    DrawTool.isEditing = true
                                }, 50)
                            }
                        }, 10)

                        break
                    }
                }

                // If feature not found (panned out of extent), deselect it —
                // but ONLY from the file that actually holds it.
                //
                // This runs once per refreshed file, and a pan refreshes every
                // file that is on. With more than one, the first file that does
                // not contain the selected feature reached here, found "not
                // found", and deselected it — tearing down the edit panel of a
                // feature living in a completely different file.
                //
                // WHAT IT LOOKED LIKE: fill in half a form, drag the map, and
                // the form scrolls to the top and empties. The owning file
                // re-selects the feature a moment later and rebuilds the panel
                // from STORED properties, so everything typed and not yet saved
                // is gone with nothing to say so. It needs two files on to
                // happen at all, which is why it survived single-file use.
                const selectedMeta = DrawTool.contextMenuLayer?.feature?.properties?._
                const ownedByThisFile =
                    selectedMeta != null &&
                    selectedMeta.file_id != null &&
                    layerId === 'DrawTool_' + selectedMeta.file_id
                if (!featureFound && ownedByThisFile) {
                    if (selectedMeta.id === selectedId) {
                        DrawTool.contextMenuLayer = null
                        DrawTool.isEditing = false
                        L_.resetLayerFills()
                    }
                }

                // Clear pending restore state
                delete DrawTool.dynamicExtent.pendingRestore
            }

            if (typeof cb === 'function') {
                cb()
            }
        }
    },
    /**
     * Reload file features based on current map extent (DynamicExtent)
     * @param {int} fileId
     * @param {number} time
     * @param {boolean} populateShapesAfter
     * @param {array} selectedFeatureIds
     * @param {function} cb
     * @param {boolean} dontUpdateSourceGeoJSON
     */
    reloadFileInExtent: function(
        fileId,
        time,
        populateShapesAfter,
        selectedFeatureIds,
        cb,
        dontUpdateSourceGeoJSON,
        forceReload
    ) {
        const parsedId = fileId || 'master'

        // Check if already loading
        if (DrawTool.dynamicExtent.isLoading[parsedId]) {
            return // Avoid duplicate requests
        }

        // Get current map bounds
        const bounds = Map_.map.getBounds()
        const zoom = Map_.map.getZoom()
        const center = Map_.map.getCenter()

        // Get the map's CRS (from L_.layers.data projection or default)
        const mapCRS = Map_.projection?.epsg || 'EPSG:4326'

        // Check if we should reload based on move threshold (unless forceReload is true)
        const lastLoc = DrawTool.dynamicExtent.lastRequestedLocation[parsedId]
        const moveThreshold = DrawTool.dynamicExtent.moveThreshold

        if (lastLoc != null && !forceReload) {
            // Calculate distance moved
            const dist = F_.lngLatDistBetween(lastLoc.lng, lastLoc.lat, center.lng, center.lat)

            // Parse threshold (format: "1000" or "1000/z")
            let thresholdMeters = parseFloat(moveThreshold)
            if (moveThreshold.indexOf('/z') > -1) {
                thresholdMeters = thresholdMeters / Math.pow(2, zoom)
            }

            // Don't reload if we haven't moved far enough
            if (dist < thresholdMeters) {
                if (typeof cb === 'function') cb()
                return
            }
        }

        // Mark as loading
        DrawTool.dynamicExtent.isLoading[parsedId] = true

        // Build request body with extent
        const body = {
            id: JSON.stringify(parsedId),
            time: time || Math.floor(Date.now()),
            minx: bounds.getWest(),
            miny: bounds.getSouth(),
            maxx: bounds.getEast(),
            maxy: bounds.getNorth(),
            crs: mapCRS,
            limit: 1000, // Limit DynamicExtent to 1k features for performance
        }

        // Add temporal filter if TimeControl is enabled
        if (typeof TimeControl !== 'undefined' && L_.TimeControl_) {
            const currentTime = L_.TimeControl_
            if (currentTime) {
                try {
                    const startTime = new Date(L_.TimeControl_.getStartTime()).getTime()
                    const endTime = new Date(L_.TimeControl_.getEndTime()).getTime()
                    if (!isNaN(startTime) && !isNaN(endTime)) {
                        body.startTime = startTime
                        body.endTime = endTime
                        body.timeProp = DrawTool.dynamicExtent.timeProp
                    }
                } catch (e) {
                    // TimeControl not available or error getting times
                }
            }
        }

        // Store the requested extent and location
        DrawTool.dynamicExtent.lastRequestedExtent[parsedId] = {
            minx: body.minx,
            miny: body.miny,
            maxx: body.maxx,
            maxy: body.maxy,
            crs: mapCRS,
            timestamp: Date.now(),
        }
        DrawTool.dynamicExtent.lastRequestedLocation[parsedId] = {
            lng: center.lng,
            lat: center.lat,
        }

        // Make API request
        DrawTool.getFile(body, function(data) {
            // Mark as no longer loading
            DrawTool.dynamicExtent.isLoading[parsedId] = false

            if (!data || !data.geojson) {
                console.error('DrawTool: Failed to load features in extent')
                if (typeof cb === 'function') cb()
                return
            }

            // Track if this file hit the feature limit
            const features = data.geojson.features
            const featureCount = features.length
            const hitLimit = featureCount >= 1000

            // Store truncation state per file
            if (!DrawTool.dynamicExtent.truncated) {
                DrawTool.dynamicExtent.truncated = {}
            }

            // Check if we should show notification (file just turned on)
            const previouslyTruncated = DrawTool.dynamicExtent.truncated[parsedId]
            DrawTool.dynamicExtent.truncated[parsedId] = hitLimit

            // Show CursorInfo notification when file turns on and hits limit
            // Only show if this is a new truncation state (wasn't truncated before, or first time loading)
            if (hitLimit && !previouslyTruncated) {
                const fileName = DrawTool.getFileObjectWithId(parsedId)?.file_name || 'file'
                Toast.warning(`Only showing top 1k features for ${fileName}`, 5000)
            }

            // Don't clear features here - let refreshFile's keepGoing handle it
            // This prevents flickering where features disappear before new ones load

            // Render new features using existing keepGoing logic
            if (dontUpdateSourceGeoJSON != true) {
                DrawTool.fileGeoJSONFeatures[parsedId] = features
            }

            // Call the keepGoing function from refreshFile with the loaded data
            // refreshFile with forceGeoJSON will go through keepGoing which clears and re-renders
            // Only repopulate shapes if:
            // - Explicitly requested via populateShapesAfter, OR
            // - Shapes tab is active AND we're in 'onscreen' mode (not filtered)
            const isShapesTabInOnscreenMode = DrawTool.activeContent === 'shapes' &&
                                               DrawTool.Shapes &&
                                               DrawTool.Shapes.mode === 'onscreen'
            const shouldPopulateShapes = populateShapesAfter || isShapesTabInOnscreenMode

            DrawTool.refreshFile(
                parsedId,
                time,
                shouldPopulateShapes,
                selectedFeatureIds,
                false,
                cb,
                data.geojson,
                dontUpdateSourceGeoJSON
            )
        })
    },
    /**
     * Adds or removes a file
     * if fileId is not define, expects an element with a file_id attr
     * @param {int} fileId *optional*
     * @param {'on' || 'off'} forceToggle *optional*
     */
    toggleFile: function (
        fileId,
        forceToggle,
        populateShapesAfter,
        asPublished,
        forcePopulateShapes,
        cb
    ) {
        var argumented = typeof fileId === 'number' || fileId === 'master'

        var id = parseInt($(this).attr('file_id'))
        if (argumented) id = fileId

        var layerId = 'DrawTool_' + id

        if (
            forceToggle == 'off' ||
            (forceToggle != 'on' && DrawTool.filesOn.indexOf(id) != -1)
        ) {
            //OFF
            if (DrawTool.currentFileId == id) {
                $(`.drawToolFileSelector[file_id=${id}]`).click()
            }

            DrawTool.filesOn = DrawTool.filesOn.filter(function (v) {
                return v !== id
            })

            if (!argumented) {
                DrawTool.populateShapes()
                //Change icon
                $(`.drawToolFileCheckbox[file_id=${id}]`).removeClass('on')
                $(`.drawToolFileCheckbox[file_id=${id}]`)
                    .parent()
                    .parent()
                    .parent()
                    .removeClass('on')
            }
            //Remove each feature in its group
            if (L_.layers.layer.hasOwnProperty(layerId)) {
                for (var i = 0; i < L_.layers.layer[layerId].length; i++) {
                    Map_.rmNotNull(L_.layers.layer[layerId][i])
                }
                //And from the Globe
                Globe_.litho.removeLayer('camptool_' + layerId)
            }

            // Clean up any temporary point markers when toggling file off
            DrawTool_Templater.cleanupAllPointMarkers()

            // Clear DynamicExtent state when file is turned off so it reloads fresh on next turn-on
            if (DrawTool.dynamicExtent) {
                // Clear truncation state so notification shows again on next turn-on
                if (DrawTool.dynamicExtent.truncated) {
                    delete DrawTool.dynamicExtent.truncated[id]
                }
                // Clear location/extent tracking to bypass moveThreshold check on next toggle ON
                if (DrawTool.dynamicExtent.lastRequestedLocation) {
                    delete DrawTool.dynamicExtent.lastRequestedLocation[id]
                }
                if (DrawTool.dynamicExtent.lastRequestedExtent) {
                    delete DrawTool.dynamicExtent.lastRequestedExtent[id]
                }
            }

            DrawTool.refreshMasterCheckbox()

            if (forcePopulateShapes) {
                $(`.drawToolContextMenuHeaderClose[file_id=${id}]`).click()
                DrawTool.populateShapes()
            }
        } else {
            //ON
            DrawTool.filesOn.push(id)

            if (!argumented) {
                //Change icon
                $(`.drawToolFileCheckbox[file_id=${id}]`).addClass('on')
                $(`.drawToolFileCheckbox[file_id=${id}]`)
                    .parent()
                    .parent()
                    .parent()
                    .addClass('on')
            }
            //Get the file if we don't already have it
            L_.layers.layer[layerId] = []
            DrawTool.refreshFile(
                id == 'master' ? DrawTool.masterFileIds : id,
                null,
                populateShapesAfter != null ? populateShapesAfter : !argumented,
                null,
                asPublished,
                cb
            )
        }
        DrawTool.lastToggledFileId = id
    },
    toggleLabels: function (file_id) {
        var l = L_.layers.layer['DrawTool_' + file_id]
        let indexOf = DrawTool.labelsOn.indexOf(file_id)
        var isOn = indexOf != -1
        if (isOn) DrawTool.labelsOn.splice(indexOf, 1)
        else DrawTool.labelsOn.push(file_id)

        if (l) {
            for (var i = 0; i < l.length; i++) {
                if (l[i] != null) {
                    if (l[i]._layers) {
                        var p = l[i]._layers[Object.keys(l[i]._layers)[0]]
                        if (isOn) p.closePopup()
                        else p.openPopup()
                    } else if (l[i].feature.properties.annotation != true) {
                        var p = l[i]
                        if (isOn) p.closePopup()
                        else p.openPopup()
                    }
                }
            }
        }
    },
    maintainLayerOrder: function () {
        for (var i = 0; i < DrawTool.intentOrder.length; i++) {
            for (var j = 0; j < DrawTool.filesOn.length; j++) {
                var file = DrawTool.getFileObjectWithId(DrawTool.filesOn[j])
                if (file && file.intent === DrawTool.intentOrder[i]) {
                    for (var e of L_.layers.layer[
                        'DrawTool_' + DrawTool.filesOn[j]
                    ])
                        if (e != null && typeof e.bringToFront === 'function')
                            e.bringToFront()
                }
            }
        }
    },
    removePopupsFromLayer: function (popupLayer) {
        if (popupLayer != null) {
            if (popupLayer._layers) {
                var p = popupLayer._layers[Object.keys(popupLayer._layers)[0]]

                let wasOpen = p.getPopup() ? p.getPopup().isOpen() : false
                if (wasOpen) return wasOpen
                p.closePopup()
                p.unbindPopup()
            } else if (
                !popupLayer.feature ||
                popupLayer.feature.properties.annotation != true
            ) {
                let wasOpen = popupLayer.getPopup()
                    ? popupLayer.getPopup().isOpen()
                    : false
                if (wasOpen) return wasOpen
                popupLayer.closePopup()
                popupLayer.unbindPopup()
            }
        }
        return false
    },
    refreshNoteEvents() {
        $('.drawToolAnnotation').off('mouseover')
        $('.drawToolAnnotation').on('mouseover', function () {
            var layer = 'DrawTool_' + $(this).attr('layer')
            var index = $(this).attr('index')
            $('.drawToolShapeLi').removeClass('hovered')
            $('.drawToolShapeLi .drawToolShapeLiItem').mouseleave()
            $('#drawToolShapeLiItem_' + layer + '_' + index).addClass('hovered')
            $(
                '#drawToolShapeLiItem_' +
                    layer +
                    '_' +
                    index +
                    ' .drawToolShapeLiItem'
            ).mouseenter()
        })
        $('.drawToolAnnotation').off('mouseout')
        $('.drawToolAnnotation').on('mouseout', function () {
            $('.drawToolShapeLi').removeClass('hovered')
            $('.drawToolShapeLi .drawToolShapeLiItem').mouseleave()
        })
        $('.drawToolAnnotation').off('click')
        $('.drawToolAnnotation').on('click', function () {
            var layer = 'DrawTool_' + $(this).attr('layer')
            var index = $(this).attr('index')
            var shape = L_.layers.layer[layer][index]
            if (!mmgisglobal.shiftDown) {
                if (typeof shape.getBounds === 'function')
                    Map_.map.fitBounds(shape.getBounds())
                else Map_.map.panTo(shape._latlng)
            }

            shape.fireEvent('click')
        })
    },
    refreshMasterCheckbox: function () {
        //Have master file checkbox on only when all master files are on too
        var masterCheckShouldBeOn = true
        for (var f in DrawTool.files) {
            if (
                DrawTool.files[f].is_master &&
                DrawTool.filesOn.indexOf(DrawTool.files[f].id) == -1
            ) {
                masterCheckShouldBeOn = false
                break
            }
        }
        if (masterCheckShouldBeOn)
            $('.drawToolFileMasterCheckbox').addClass('on')
        else $('.drawToolFileMasterCheckbox').removeClass('on')
    },
    getGroupingIcons: function (groupingType) {
        let iconClassOpen = ''
        let iconClassClosed = ''
        switch (groupingType) {
            case 'folders':
                iconClassOpen = 'mdi-folder-open'
                iconClassClosed = 'mdi-folder-outline'
                break
            case 'efolders':
                iconClassOpen = 'mdi-folder-open'
                iconClassClosed = 'mdi-folder-upload-outline'
                break
            case 'tags':
                iconClassOpen = 'mdi-tag-text'
                iconClassClosed = 'mdi-tag-text-outline'
                break
            case 'author':
                iconClassOpen = 'mdi-folder-open'
                iconClassClosed = 'mdi-folder-account'
                break
            case 'alphabetical':
                iconClassOpen = 'mdi-alphabetical-variant'
                iconClassClosed = 'mdi-alphabetical'
                break
            default:
                iconClassOpen = 'mdi-folder-open'
                iconClassClosed = 'mdi-folder-outline'
                break
        }

        return { open: iconClassOpen, closed: iconClassClosed }
    },
    recalculateFolderCounts: function () {
        $(`.drawToolDrawFilesGroupElem`).each(function (idx, item) {
            let count = 0
            $(item)
                .find(`.drawToolDrawFilesGroupListElem > li`)
                .each(function (idx2, item2) {
                    if ($(item2).attr('visible') === 'true') count++
                })
            const countElm = $(item).find(`.drawToolDrawFilesGroupElemCount`)
            countElm.attr('count', count)
            countElm.text(`${count === 0 ? '' : count}`)

            // A promoted folder stays listed when empty: being there before
            // any file is the point of promoting it. Others hide, which also
            // hides a folder whose files the filter has removed.
            if (count === 0 && $(item).attr('preferred') !== 'true') {
                $(item).addClass('drawToolHideEmptyGroup')
            } else $(item).removeClass('drawToolHideEmptyGroup')
        })
    },
}

export default Files
