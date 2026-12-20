---
title: Tabs
slug: configure/tabs
sidebar:
  order: 1
description: "Overview of the 7 per-mission configuration tabs in the MMGIS Configure application."
---

The React Configure application (`configure/src/components/Tabs/`) organizes per-mission configuration into **7 tabs** in the exact order shown in the Configure top bar:

| Tab | What It Configures |
| --- | --- |
| [Home](/MMGIS/configure/tabs/home/) | Initial view (latitude, longitude, zoom), planetary radii, version history, config import/export, mission clone/rename/delete, and Reference Mission blueprints. |
| [Layers](/MMGIS/configure/tabs/layers/) | Nested header groups and map layers, layer-type forms, styles, data shaders, interactions, and layer attachments. |
| [Tools](/MMGIS/configure/tabs/tools/) | Enable/disable sidebar tools and edit schema-driven tool plugin settings. |
| [Components](/MMGIS/configure/tabs/components/) | Enable/disable page-level UI component plugins such as `Search` and `OperationsClock` (shown when components are registered). |
| [Coordinates](/MMGIS/configure/tabs/coordinates/) | Custom planetary projections (`EPSG`, `proj4`, `tilemapresource.xml`), primary/secondary coordinate readouts, elevation sampling, and right-click menu actions. |
| [Time](/MMGIS/configure/tabs/time/) | Global time bar defaults, time range, and time-enabled layer behavior. |
| [User Interface](/MMGIS/configure/tabs/user-interface/) | Branding, color scheme, toolbar/panel visibility, and secondary panels (Viewer, 2D Map, and 3D Globe). |
