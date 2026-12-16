---
layout: page
title: Draw
permalink: /tools/draw
parent: Tools
---

# Draw

The Draw tool is an advanced vector data creation and editing tool supporting a multi-user environment. Users can create and manage their own files which can have points, lines, and polygons as well as arrows and text to support annotation. Files can be viewed between users and features copied from one file to another.

## Tool Configuration

There are five files that are group editable with the correct permission. The group authentication is set an environment variable in the .env file during startup. These files are meant as collaborative layers that a only a few people will manage and contribute to do to the potential of race conditions on who did the last edit.

### Example Tool Tab Variables

```javascript
{
    "intents": [
        "Polygon_1_Alias",
        "Polygon_2_Alias",
        "Polygon_3_Alias",
        "Line_Alias",
        "Point_Alias"
    ],
    "preferredFolders": ["Site-A", "Site-B"],
    "preferredTags": [
        "campaign1",
        "campaign2",
        "science1",
        "science2",
        "plan1",
        "plan2",
        "done"
    ],
    "hoverLengthOnLines": false,
    "defaultDrawClipping": "over || under || off",
    "defaultPublicFilter": false,
    "defaultYoursOnlyFilter": true,
    "defaultOnFilter": false,
    "leadsCanEditFileInfo": false,
    "templates": {
        "example_1": [
            {
                "type": "slider",
                "field": "a",
                "min": 0,
                "max": 100,
                "step": 1,
                "default": 0
            },
            {
                "type": "number",
                "field": "b",
                "min": 0,
                "max": 100,
                "step": 1,
                "required": true,
                "default": 3
            },
            {
                "type": "text",
                "field": "c",
                "minLength": 2,
                "maxLength": 4,
                "required": true,
                "regex": null,
                "default": null
            },
            {
                "type": "textarea",
                "field": "d",
                "maxLength": 10,
                "required": true,
                "default": "hi"
            },
            {
                "type": "checkbox",
                "field": "e",
                "default": true
            },
            {
                "type": "dropdown",
                "field": "f",
                "items": [
                    "Yes",
                    "No",
                    "Maybe"
                ],
                "default": "No"
            },
            {
                "type": "incrementer",
                "field": "g",
                "default": "ID-#"
            },
            {
                "type": "date",
                "field": "h",
                "format": "YYYY-MM-DDTHH:mm:ss",
                "default": "2000-01-01T00:00:00" // Can be "NOW", "STARTTIME" or "ENDTIME" too for dynamic defaults
            }
        ],
        "example_2": [
            {
                "type": "checkbox",
                "field": "i",
                "default": false
            }
        ]
    }
}
```

_"intents"_: The names in quotes will be the group file names.  
_"preferredTags"_: Users can attach tags or keyword to files to organize them. Preferred Tags are curated tags and promoted over user generated ones.  
_"preferredFolders"_: Folders that are always listed when files are grouped by folder, even before any file is in them, and offered first in the New File dialog's Folder choice. Use them to hand out a folder structure, such as one folder per site or survey, where each folder holds files that belong together. A space in a name becomes `-`, because a folder is stored as a `~@Name` token in a file's description. New File puts the file in the folder chosen there, which starts as the folder open in the list. Files can still be moved between folders later from a file's info.  
_"hoverLengthOnLines"_: If true, the hover text for line features will include the total length of the line in meters.
_"defaultDrawClipping"_: Default clipping mode for drawing: "over || under || off".
_"defaultPublicFilter"_: When the DrawTool first opens, filter the file list down to only public files or not. default: false
_"defaultYoursOnlyFilter"_: When the DrawTool first opens, filter the file list down to only files you own or not. default: true.
_"defaultOnFilter"_: When the DrawTool first opens, filter the file list down to only files that are on or not. default: false.
_"leadsCanEditFileInfo"_: If true, lead roles can edit the file info, (name, description, tags, folder, make private) of any user's public file.
_"templatesLocked"_: If true, templates can be chosen and filled in but not created or edited from the map.  
_"templates"_: Templates create forms for feature properties. For instance, all features in a given draw file could, in the feature's edit panel, have the field "Reviewed" be togglable via a checkbox. Users may make their own templates too but the ones configured here are promoted and cannot be delete.

In Configure, templates are one JSON object, edited in a JSON box: each key is a template's name and its value is the template's list of fields, as in the example above. The JSON can be kept and versioned outside MMGIS and pasted in. A plain list of fields with no template names, which earlier versions of the Configure page saved, is not read: the Draw tool offers no promoted templates and logs a warning in the browser console. Re-enter such a list as `{ "Template name": [ ...fields ] }`.

#### Field options

Every field has a `field` (the property key stored on the feature) and a `type`. Other options, by type:

- `required` (all types): the feature cannot be saved with this field empty.
- `default` (all types): the starting value. A date field may use `"NOW"`, `"STARTTIME"` or `"ENDTIME"`; a text-like field may use `"$USER"`.
- `min`, `max`, `step` (`slider`, `number`).
- `minLength`, `maxLength`, `regex` (`text`, `textarea`).
- `items` (`dropdown`): the list of choices.
- `format` (`date`): for example `"YYYY-MM-DD HH:mm:ss"`.
- `intersectedGeodataset`, `intersectedProp`, `intersectedConflict` (all types): fill the field in from a GeoDataset the drawn shape intersects. `intersectedProp` is the property (or path) to copy. `intersectedConflict` says what to do when the shape intersects no feature or several: `"default"` (use `default`), `"null"`, `"first"`, `"last"`, or `"array"` (a comma-separated string of every intersected value).

#### Labels, sections and conditional fields

Every template field may also have:

- `label`: the question as people read it. The form shows it instead of `field`, which stays the short property key stored on the feature. Example: `"field": "canopy_ht", "label": "Canopy height (m)"`.
- `showIf`: show the field only when another field's answer matches. A hidden field is neither saved nor validated, so a `required` field the user cannot see never blocks a save. One test is `{ "field": "<other field>", <test> }` where the test is one of `"equals": value`, `"not": value`, `"in": [values]`, `"notIn": [values]` or `"truthy": true|false`. An array of tests must all pass. Values are compared exactly, so a number field's test needs a number and a checkbox's a `true`/`false`.

A field of `"type": "header"` is a section title: it shows its `label` (or `field`) and stores nothing.

A field of `"type": "tally"` counts things by tapping (or clicking) instead of typing a number. It has two forms:

- **By category:** `"categories": ["Grass", "Forb", "Shrub"]` gives a counter with − and + for each. Stored as `{ "Grass": 3, "Forb": 1, "Shrub": 0, "_total": 4 }`.
- **Over a grid**, such as a quadrat frame: `"gridRows": 3, "gridCols": 6` lays out cells named A1 to C6, and each tap adds one to that cell (a +/− switch sets whether taps add or subtract). `"series": ["Seedlings", "Flowering heads"]` lists the things that can be counted over the same cells, one after another. Stored as `{ "Seedlings": { "A1": 2, "C4": 1 }, "Flowering heads": { "B2": 5 }, "_total": 8 }`, with only counted cells kept.

Counts never go below zero. `_total` is every count added together.

A field of `"type": "photo"` holds photographs answering the question, optionally limited by `"maxPhotos"`. Stored as a list of `{ "id", "name", "coords": [lng, lat], "capturedAt", "heading", "url" }`. Each photo with `coords` is drawn on the map as a yellow dot belonging to its feature. MMGIS has no image upload yet, so photos are added by a client that can take them (such as the field-data-collection app, which sets `DrawTool.Templater.providers.photo`). Elsewhere the field lists the photos already attached and hides "Add photo".

A field of `"type": "track_ref"` links one recorded track: a line feature from the Draw files on the map, chosen from a list. Stored as `{ "name", "distance_m", "start_time", "end_time", "local_hint": { "file_id", "feature_id" } }`. The ids in `local_hint` are only meaningful where the link was made.

A text-like field with `"default": "$USER"` fills in the signed-in user's name.

```javascript
"Vegetation plot": [
    { "field": "plot_type", "type": "dropdown", "items": ["Grass", "Shrub", "Forest"] },
    { "field": "canopy", "type": "header", "label": "Canopy" },
    { "field": "canopy_ht", "type": "number", "label": "Canopy height (m)",
      "showIf": { "field": "plot_type", "equals": "Forest" } },
    { "field": "observer", "type": "text", "label": "Observer", "default": "$USER" }
]
```

The template designer in the Draw tool edits these too. A tally row chooses "by category" or "over a grid of cells", then takes the categories, or the rows, columns and things counted. A photo row takes an optional maximum. Each field row has a **Label** box and a **Show only if** row: pick another field, then a test (is, is not, is one of, is not one of, is checked / filled in, is unchecked / empty), then a value. A dropdown field offers its own options to pick from, and a checkbox offers checked or unchecked. Renaming a field carries the conditions that refer to it. A condition the row cannot show, such as several tests written by hand, is kept unchanged and can be replaced. Saving refuses a condition that refers to a field the template no longer has.

## Tool Use

The Draw Tool has three panels: one for making files and controlling the initial feature creation, another for editing features and their properties, and lastly a panel for controlling the edit history. You can navigate between the panels by clicking on the icons at the top: Pencil icon (default) for panel 1, Shapes icon for panel 2, and Clock icon for panel 3.

### Panels

![](/MMGIS/assets/images/draw_panels.jpg)

#### Panel 1

This panel creates files, manages them, and is where you initially make features.

- To create a file, type in a new file name where it says "New File" at the top. The feature type defaults to "Map", which can hold all the different vector types (point, line, polygon) and annotations (arrows and text). Left-click the '+' sign or hit return in the 'New File' area to create the file. It will appear below the 'Lead Maps' Other

#### Panel 2

The shapes panel shows all the currently drawn features is a list. It serves as a quick way to view, select (and group select with CTRL and SHIFT) and navigate to the corresponding features on the map. The bottom section allows users to copy selected features to other files.

#### Panel 3

The history panel shows a complete history of the current working file. Every drawing action can be undone here.
