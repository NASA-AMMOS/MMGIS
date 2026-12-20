---
layout: page
title: Tabs
permalink: /configure/tabs
parent: Configure
has_children: true
nav_order: 1
---

# Configure Tabs

The React Configure application (`configure/src/components/Tabs/`) organizes per-mission configuration into **7 tabs**:

| Current Tab | What It Configures |
|---|---|
| **Home** | Mission overview, initial view (lat/lon/zoom), projection & planetary radius, version history, and **Reference Mission Blueprints** (create from `blueprints/Missions/` variants such as Earth or Lunar South Pole, or **Save to Blueprint** via `POST /api/configure/reference-mission/save-to-base`). |
| **[Layers](/MMGIS/configure/tabs/layers)** | Nested header groups and map layers, layer-type forms, styles, data shaders, interactions, and layer attachments. |
| **[Tools](/MMGIS/configure/tabs/tools)** | Enable/disable sidebar tools and edit schema-driven tool plugin settings. |
| **Components** | Enable/disable page-level UI components (such as `Search` and `OperationsClock`; see [Components](/MMGIS/configure/components)). |
| **UserInterface** | Branding, color scheme, toolbar/panel visibility, and layout options (consolidates legacy *Look* and *Panels* settings). |
| **[Coordinates](/MMGIS/configure/tabs/coordinates)** | Coordinate systems, display precision, and secondary coordinate readouts. |
| **[Time](/MMGIS/configure/tabs/time)** | Global time bar defaults, time range, and time-enabled layer behavior. |

> **Legacy Tab Pages:** The child pages for *Overall*, *Initial*, *Projection*, *Look*, and *Panels* document individual config fields that now live under the **Home** and **UserInterface** tabs in the React Configure UI.
