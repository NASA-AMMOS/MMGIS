---
title: Tabs
slug: configure/tabs
sidebar:
  order: 1
description: "The React Configure application (configure/src/components/Tabs/) organizes per-mission configuration into 7 tabs:"
---

The React Configure application (`configure/src/components/Tabs/`) organizes per-mission configuration into **7 tabs**:

| Current Tab | What It Configures |
|---|---|
| **Home** | Mission status, initial view (lat/lon/zoom), planetary radii, paths, landing page card (`look.card.*`), version history, and **Reference Mission Blueprints** (create from `blueprints/Missions/` variants such as Earth or Lunar South Pole, or **Save to Blueprint** via `POST /api/configure/reference-mission/save-to-base`). |
| **[Layers](/MMGIS/configure/tabs/layers)** | Nested header groups and map layers, layer-type forms, styles, data shaders, interactions, and layer attachments. |
| **[Tools](/MMGIS/configure/tabs/tools)** | Enable/disable sidebar tools and edit schema-driven tool plugin settings. |
| **Components** | Enable/disable page-level UI components (such as `Search` and `OperationsClock`; shown when components are available — see [Component Plugins](/MMGIS/plugins/components/)). |
| **[Coordinates](/MMGIS/configure/tabs/coordinates)** | Custom projection (`projection.epsg`, `projection.proj`, bounds, origin, resolution), coordinate systems, display precision, and secondary coordinate readouts. |
| **[Time](/MMGIS/configure/tabs/time)** | Global time bar defaults, time range, and time-enabled layer behavior. |
| **User Interface** | Branding, color scheme, toolbar/panel visibility, and layout options (consolidates legacy *Look* and *Panels* settings). |

> **Legacy Tab Pages:** The child pages for *Overall*, *Initial*, *Projection*, *Look*, and *Panels* document individual config fields that now live under the **Home**, **Coordinates**, and **User Interface** tabs in the React Configure UI.
