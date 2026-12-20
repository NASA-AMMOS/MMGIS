---
title: User Interface
slug: configure/tabs/user-interface
sidebar:
  order: 8
description: "Configure MMGIS branding, colors, UI element toggles, secondary tools, and Viewer/Map/Globe panels."
---

The **User Interface** tab controls mission branding, theme colors, chrome visibility, secondary toolbar buttons, and which visualization panels (Viewer, 2D Map, and 3D Globe) are enabled.

## Rebranding & Help

| Setting | Description |
| --- | --- |
| **Page Name** | Sets the browser tab title and top-bar title (defaults to `MMGIS`). |
| **Square Logo Image URL** | Custom square logo URL replacing the default MMGIS icon. |
| **Help / Help URL** | Adds a Help button in the bottom-left toolbar linking to mission documentation. |
| **Show Attributions on Map** | Shows a collapsible attributions dropdown for all currently visible layers beside the zoom controls (attributions always appear in the About modal). |

## UI Element Toggles

Toggle individual workspace elements on or off: **Top Bar**, **Tool Bar**, **Scale Bar**, **Coordinates**, **Map Zoom Control** (`+`/`-` buttons), and **Map Graticule** (lat/lon grid overlay).

## Colors

Customize mission CSS colors (`Body Color`, `TopBar Color`, `ToolBar Color`, `Map Color` for no-data background regions, and `Highlight Color` for selected vector features).

## Secondary Tools

| Tool | Description |
| --- | --- |
| **Copy Link** | Adds a toolbar button that generates and copies a shortened deep link to the current map view and layer state. |
| **Screenshot** | Captures the current 2D map viewport as an image. |
| **Fullscreen** | Toggles browser fullscreen mode. |

## Visualization Panels

MMGIS provides a tri-renderer workspace:

### Viewer Panel
Sits to the left of the 2D Map and expands via the middle-left double arrow. Displays feature-attached media configured under `properties.images[]`:
- **Regular Image & Animated GIF** (`type: "image"`)
- **PDF Document** (`type: "document"`)
- **Video** (`type: "video"`, `.mp4` / `.webm` with native controls)
- **Radargram** (`type: "radargram"` with `mode`, `topElev`, `depth`, `length` for the [Curtain Tool](/MMGIS/tools/curtain/))
- **3D Model** (`isModel: true`, `.obj` / `.dae` with optional `texture`)
- **Deep Zoom Image (DZI)** (`isDZI: true`, OpenSeadragon `.xml` pyramid)
- **Panoramic / PhotoSphere** (`isPanoramic: true` with `rows`, `columns`, `azmin`, `azmax`, `elmin`, `elmax`, `elzero`, `originOffset`)

### 2D Map
The primary Leaflet map panel (always enabled).

### 3D Globe
Sits to the right of the 2D Map and renders terrain and layers in 3D using LithoSphere or Cesium. For detailed Viewer and 3D Globe architecture and DEM setup, see [3D Globe & Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/).
