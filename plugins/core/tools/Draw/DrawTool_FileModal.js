import $ from 'jquery'
import F_ from '@basics/Formulae_/Formulae_'
import L_ from '@basics/Layers_/Layers_'

import CursorInfo from '@basics/UserInterface_/components/CursorInfo/CursorInfo'
import Toast from '@design/components/Toast/Toast'
import Modal from '@basics/UserInterface_/components/Modal/Modal'
import Dropy from '@external/Dropy/dropy'
import tippy from 'tippy.js'
import shp from '@external/shpjs/shapefile'

import DrawTool_Templater from './DrawTool_Templater'
import {
    chosenFolder,
    defaultFolderIndex,
    descriptionForFolder,
    folderChoices,
    folderToken,
    preferredFolders,
} from './folderLogic'

import './DrawTool_FileModal.css'

const DrawTool_FileModal = {
    newFileModalTemplateIndex: 0,
    /**
     * What the designer rebuilt from the chosen template the moment it was
     * chosen: `{ name, template }`, or null when no existing template is open.
     * Create compares against this, not against the configured template —
     * see `_designerUnchanged`.
     */
    newFileModalDesignBaseline: null,
    /** The designer's current template, `{ name, template }`, or null. */
    _readDesigner: function () {
        const t = DrawTool_Templater.getDesignedTemplate(
            'drawToolFileModalTemplateContainer',
            {}
        )
        return t && typeof t === 'object' ? t : null
    },
    /**
     * Was an existing template opened in the designer and left exactly as it
     * opened? Compared rebuilt-to-rebuilt, because the designer's rebuild of a
     * configured template is never byte-identical to the configuration.
     */
    _designerUnchanged: function () {
        const base = DrawTool_FileModal.newFileModalDesignBaseline
        if (!base) return false
        const now = DrawTool_FileModal._readDesigner()
        if (!now || now.name !== base.name) return false
        return (
            DrawTool_Templater.areTemplatesEqual(base.template, now.template) &&
            DrawTool_Templater.areTemplatesEqual(now.template, base.template)
        )
    },
    newFileModal: function (DrawTool, cb) {
        // prettier-ignore
        /*
         * `variables.templatesLocked` — the deployment says templates are
         * read-only here.
         *
         * The point of a promoted template is that it is the SAME form
         * everywhere; a deployment that hands one out generally does not want it
         * edited on the way in. Until now there was no way to say so: the
         * designer was reachable from the New File modal, from the file-info
         * pencil, and implicitly from the submit path, and every one of them
         * could quietly produce a file whose form had drifted from the config's.
         *
         * Locked hides all three. Templates can still be CHOSEN and filled in —
         * only authoring goes away.
         */
        const templatesLocked = DrawTool.vars.templatesLocked === true
        const modalContent = [
            "<div class='drawToolFileModal'>",
                "<div id='drawToolFileModalHeading'>",
                    "<div>",
                        "<i class='mdi mdi-file-plus mdi-24px'></i>",
                        "<div id='drawToolFileModalHeadingName'>",
                            "New File",
                        "</div>",
                    "</div>",
                    "<div id='drawToolFileUpload'>",
                        "Upload",
                        "<i class='mdi mdi-upload mdi-18px'></i>",
                        "<input title='Upload' type=file accept='.json, .geojson, .rksml, .shp, .dbf' multiple>",
                    "</div>",
                    "<div id='drawToolDrawFilesNewLoading'><div></div></div>",
                "</div>",
                "<div id='drawToolFileModalBody'>",
                    "<div class='flexbetween'>",
                        "<div id='drawToolFileModalBodyName'>",
                            "<div><div>File Name</div></div>",
                            "<input class='drawToolFileModalName' placeholder='Enter a new filename' type='text' value=''></input>",
                        "</div>",
                        "<div id='drawToolFileModalBodyTemplate'>",
                            "<div>Property Template<i id='drawToolFileModalBodyTemplateInfo' class='mdi mdi-information mdi-14px'></i></div>",
                            "<div>",
                                "<div id='drawToolFileModalTemplateDropdown' class='ui dropdown short'></div>",
                                "<span>or</span>",
                                templatesLocked ? "" : "<div id='drawToolFileModalTemplateNew' class='drawToolButton1'>NEW</div>",
                            "</div>",
                        "</div>",
                    "</div>",
                    "<div id='drawToolFileModalBodyFolder'>",
                        "<div>Folder<i id='drawToolFileModalBodyFolderInfo' class='mdi mdi-information mdi-14px'></i></div>",
                        "<div id='drawToolFileModalFolderDropdown' class='ui dropdown short'></div>",
                        "<span>or</span>",
                        "<input id='drawToolFileModalFolderNew' placeholder='New folder' type='text' autocomplete='off' value=''></input>",
                    "</div>",
                    "<div id='drawToolFileModelUploadedFrom'></div>",
                    "<div id='drawToolFileModalTemplateContainer'></div>",
                "</div>",
                "<div id='drawToolFileModalActions'>",
                    "<div id='drawToolFileModalActionsCancel' class='drawToolButton1'>Cancel</div>",
                    "<div id='drawToolFileModalActionsCreate' class='drawToolButton1'>CREATE</div>",
                "</div>",
            "</div>"
        ].join('\n')
        const templates = DrawTool.vars.templates || {}

        /*
         * Which folder the file goes in. Promoted folders first, then any other
         * folder already in use, defaulting to the folder open in the list —
         * so a file made with a folder open lands in it. Before this a new file
         * always landed in "unassigned", whatever was open. See folderLogic.js.
         */
        const folderItems = folderChoices(
            preferredFolders(DrawTool.vars.preferredFolders),
            (DrawTool.files || []).flatMap((f) =>
                DrawTool.getTagsFoldersFromFileDescription(f, true, 'folders')
            )
        )
        let folderIndex = defaultFolderIndex(
            folderItems,
            DrawTool.Files?.currentOpenFolderName,
            $('#drawToolDrawGroupingDiv > .active').attr('type')
        )

        let allTemplates = {}
        if (DrawTool.files) {
            DrawTool.files.forEach((f) => {
                if (
                    f.template != null &&
                    f.template.name != null &&
                    f.template.template != null
                ) {
                    allTemplates[f.template.name] = f.template.template
                }
            })
        }

        /*
         * One entry per template NAME.
         *
         * The list is the configured templates plus every template already in
         * use by a file, and those two sets overlap the moment anybody creates a
         * file from a configured template — which is the normal case, not an
         * edge one. Without the filter the promoted template appears twice, the
         * two entries are indistinguishable, and picking either resolves through
         * `templates[name]` anyway, so one of them is dead.
         */
        const templateItems = ['NONE']
            .concat(Object.keys(templates))
            .concat(
                Object.keys(allTemplates)
                    .filter((name) => !Object.prototype.hasOwnProperty.call(templates, name))
                    .sort()
            )

        allTemplates = {
            ...allTemplates,
            ...JSON.parse(JSON.stringify(templates || {})),
        }

        let body = false
        Modal.remove()
        Modal.set(modalContent, function () {
            tippy('#drawToolFileModalBodyTemplateInfo', {
                content: `Assign a form to this file that each feature's properties must conform to.`,
                placement: 'right',
                theme: 'blue',
            })

            //Upload
            $('#drawToolFileUpload > input').on('change', function (evt) {
                $('#drawToolDrawFilesNewLoading').css('opacity', '1')
                $('#drawToolFileUpload > i').css('color', '#1169d3')

                var files = evt.target.files // FileList object

                // use the 1st file from the list
                var f = files[0]
                var ext = F_.getExtension(f.name).toLowerCase()
                switch (ext) {
                    case 'shp':
                    case 'dbf':
                        var shpFile
                        var dbfFile
                        for (var i = 0; i < files.length; i++) {
                            if (
                                F_.getExtension(files[i].name).toLowerCase() ==
                                'shp'
                            )
                                shpFile = files[i]
                            if (
                                F_.getExtension(files[i].name).toLowerCase() ==
                                'dbf'
                            )
                                dbfFile = files[i]
                        }
                        if (shpFile && dbfFile) {
                            var shpBuffer
                            var dbfBuffer

                            var readerSHP = new FileReader()
                            readerSHP.onload = function (e) {
                                shpBuffer = e.target.result
                                var readerDBF = new FileReader()
                                readerDBF.onload = function (e) {
                                    dbfBuffer = e.target.result
                                    bothLoaded()
                                }
                                readerDBF.readAsArrayBuffer(dbfFile)
                            }
                            readerSHP.readAsArrayBuffer(shpFile)

                            function bothLoaded() {
                                var featureArray = []
                                shp.open(shpBuffer, dbfBuffer)
                                    .then((source) =>
                                        source
                                            .read()
                                            .then(function log(result) {
                                                if (result.done) {
                                                    var geojsonResult =
                                                        F_.getBaseGeoJSON()
                                                    geojsonResult.features =
                                                        featureArray
                                                    body = {
                                                        file_name: f.name,
                                                        intent: 'all',
                                                        geojson:
                                                            JSON.stringify(
                                                                geojsonResult
                                                            ),
                                                    }
                                                    uploaded(body, f)
                                                    return
                                                }

                                                featureArray.push(
                                                    F_.geoJSONFeatureMetersToDegrees(
                                                        result.value
                                                    )
                                                )
                                                return source.read().then(log)
                                            })
                                    )
                                    .catch((error) => {
                                        endLoad()
                                    })
                            }
                        } else {
                            CIU('Warning! FileManager - missing .shp or .dbf')
                        }
                        break
                    case 'json':
                    case 'geojson':
                        var reader = new FileReader()
                        // Closure to capture the file information.

                        reader.onload = (function (file) {
                            return function (e) {
                                body = {
                                    file_name: file.name,
                                    intent: 'all',
                                    geojson: e.target.result,
                                }
                                if (
                                    body.geojson &&
                                    JSON.parse(body.geojson).type !==
                                        'FeatureCollection'
                                ) {
                                    CIU(
                                        'Uploaded object has no type: "FeatureCollection". Are you sure this is geojson?'
                                    )
                                    return
                                }
                                uploaded(body, file)
                            }
                        })(f)

                        // Read in the image file as a data URL.
                        reader.readAsText(f)
                        break
                    case 'rksml':
                        const readerRKSML = new FileReader()
                        // Closure to capture the file information.

                        readerRKSML.onload = (function (file) {
                            return function (e) {
                                let rksmlBody = {
                                    to: 'geojson',
                                    abbreviated: true,
                                    rksml: e.target.result,
                                }

                                $.ajax({
                                    type: 'POST',
                                    url: `${
                                        window.mmgisglobal.ROOT_PATH
                                            ? window.mmgisglobal.ROOT_PATH + '/'
                                            : ''
                                    }API/rksml/convert`,
                                    data: rksmlBody,
                                    xhrFields: {
                                        withCredentials: true,
                                    },
                                    success: function (data) {
                                        if (
                                            data &&
                                            data.type !== 'FeatureCollection'
                                        ) {
                                            CIU(
                                                'RKSML failed to convert into GeoJSON.'
                                            )
                                            return
                                        }

                                        body = {
                                            file_name: file.name,
                                            intent: 'all',
                                            geojson: JSON.stringify(data),
                                        }

                                        uploaded(body, file)
                                    },
                                    error: function () {
                                        endLoad()
                                    },
                                })
                            }
                        })(f)

                        // Read in the image file as a data URL.
                        readerRKSML.readAsText(f)
                        break
                    default:
                        CIU(
                            'Only .json, .geojson, .rksml and .shp (with .dbf) files may be uploaded'
                        )
                }

                function uploaded(body, file) {
                    $('#drawToolFileModelUploadedFrom').text(
                        `Uploaded from: ${body.file_name} (${F_.humanFileSize(
                            file.size
                        )})`
                    )
                    $('.drawToolFileModalName').val(
                        (body.file_name || '').replace(/\.[^/.]+$/, '')
                    )
                    if (body?.geojson) {
                        try {
                            const geojson = JSON.parse(body.geojson)

                            // First, check if there's a template in _metadata
                            let templateToRender = null
                            if (
                                geojson._metadata &&
                                geojson._metadata[0] &&
                                geojson._metadata[0].template
                            ) {
                                // The _metadata[0].template already has the correct structure
                                templateToRender = geojson._metadata[0].template
                            }

                            // Otherwise, generate from first feature (but filter internal fields)
                            const templateFromThisFeature = templateToRender
                                ? null
                                : geojson.features[0] || null

                            DrawTool_Templater.renderDesignTemplate(
                                'drawToolFileModalTemplateContainer',
                                templateToRender,
                                true,
                                templateFromThisFeature
                            )
                        } catch (err) {}
                    }
                    endLoad()
                }

                function endLoad() {
                    $('#drawToolDrawFilesNewLoading').css('opacity', '0')
                    $('#drawToolFileUpload > i').css('color', 'unset')
                }
                function CIU(message) {
                    Toast.warning(message, 6000)
                    endLoad()
                }
            })

            tippy('#drawToolFileModalBodyFolderInfo', {
                content: `The folder this file is listed in. A folder groups files that belong together; a file can be moved to another folder later from its info.`,
                placement: 'right',
                theme: 'blue',
            })
            $('#drawToolFileModalFolderDropdown').html(
                Dropy.construct(folderItems, 'Folder', folderIndex, {
                    openUp: false,
                    dark: true,
                })
            )
            Dropy.init($('#drawToolFileModalFolderDropdown'), function (idx) {
                folderIndex = idx
            })

            DrawTool_FileModal.newFileModalTemplateIndex = 0
            DrawTool_FileModal.newFileModalDesignBaseline = null
            $('#drawToolFileModalTemplateDropdown').html(
                Dropy.construct(
                    templateItems,
                    'Templates',
                    DrawTool_FileModal.newFileModalTemplateIndex,
                    {
                        openUp: false,
                        dark: true,
                    }
                )
            )
            Dropy.init($('#drawToolFileModalTemplateDropdown'), function (idx) {
                DrawTool_FileModal.newFileModalTemplateIndex = idx

                // Choosing a template is a CHOICE, not an edit. Rendering the
                // designer here as a "preview" is what put a per-field editor on
                // screen for every question, and what left it in the DOM for the
                // submit path to read back.
                if (templatesLocked) return

                DrawTool_Templater.renderDesignTemplate(
                    'drawToolFileModalTemplateContainer',
                    {
                        name: templateItems[idx],
                        template: allTemplates[templateItems[idx]],
                    }
                )
                DrawTool_FileModal.newFileModalDesignBaseline =
                    DrawTool_FileModal._readDesigner()
            })

            $('#drawToolFileModalTemplateNew').on('click', function () {
                DrawTool_FileModal.newFileModalDesignBaseline = null
                DrawTool_Templater.renderDesignTemplate(
                    'drawToolFileModalTemplateContainer'
                )
            })

            $('#drawToolFileModalActionsCreate').on('click', function () {
                const val = $('.drawToolFileModalName').val()
                const intent = 'all'
                //templateItems[DrawTool_FileModal.newFileModalTemplateIndex]
                if (val == null || val === '') {
                    Toast.warning('Please enter a file name.', 6000)
                    return
                }
                if (/[&\'\"<>]/g.test(val)) {
                    Toast.warning('Invalid file name.', 6000)
                    return
                }
                let chosenTemplate =
                    templateItems[DrawTool_FileModal.newFileModalTemplateIndex]
                if (chosenTemplate === 'NONE') chosenTemplate = null
                else {
                    if (templates[chosenTemplate] != null)
                        chosenTemplate = JSON.stringify({
                            name: chosenTemplate,
                            template: templates[chosenTemplate],
                        })
                    else chosenTemplate = null
                }

                let finalBody
                if (body !== false) {
                    finalBody = body
                    finalBody.file_name = val || 'New File'
                    finalBody.template = chosenTemplate
                } else
                    finalBody = {
                        file_name: val || 'New File',
                        intent: intent,
                        template: chosenTemplate,
                    }
                // A typed new folder wins over the dropdown: typing one is the
                // more deliberate act.
                const folderChoice = chosenFolder(
                    folderItems[folderIndex],
                    $('#drawToolFileModalFolderNew').val()
                )
                const folderDescription = descriptionForFolder(folderChoice)
                if (folderDescription !== '')
                    finalBody.file_description = folderDescription

                // Nothing was designed, so nothing is read back. Skipping this
                // is not an optimisation: `getDesignedTemplate` RECONSTRUCTS a
                // template from the designer's DOM, and the reconstruction is
                // not byte-identical to the configured one — so a locked
                // deployment that still ran it refused to create the file at
                // all, with "a template by the name '...' already exists".
                //
                // The same reconstruction is why an UNLOCKED deployment refused
                // an admin template picked and left alone: the rebuilt copy
                // never equals the configured one, so every file made from a
                // mission template had to be renamed into a new template. An
                // untouched designer is a choice, not a design.
                const designedTemplate = templatesLocked ||
                    DrawTool_FileModal._designerUnchanged()
                    ? true
                    : DrawTool_Templater.getDesignedTemplate(
                          'drawToolFileModalTemplateContainer',
                          allTemplates
                      )
                if (designedTemplate === true) {
                    // Do nothing and continue; user was not designing a new template
                } else if (designedTemplate === false) {
                    // User was designing, but it had errors
                    return
                } else {
                    finalBody.template = JSON.stringify(designedTemplate)
                }

                DrawTool.makeFile(finalBody, function (file_id) {
                    /*
                     * Open the folder the file went into before the list is
                     * rebuilt. populateFiles builds every folder shut and then
                     * re-opens only `currentOpenFolderName`, so a file made into
                     * any other folder (a new one especially) is created,
                     * selected, and hidden inside a closed folder, which reads as
                     * the create not having worked. The name is stored
                     * URI-encoded, as the list writes it.
                     */
                    if (folderDescription !== '' && DrawTool.Files)
                        DrawTool.Files.currentOpenFolderName = encodeURIComponent(
                            folderToken(folderChoice)
                        )
                    DrawTool.populateFiles(file_id)

                    Modal.remove()
                    $('.drawToolFileModalName').val('')
                })
            })

            $('#drawToolFileModalActionsCancel').on('click', function () {
                // Clean up any temporary point markers before closing
                DrawTool_Templater.cleanupAllPointMarkers()
                Modal.remove()
                $('.drawToolFileModalName').val('')
            })

            if (typeof cb === 'function') cb()
        })
    },
}

export default DrawTool_FileModal
