---
title: Tabs
slug: configure/tabs
sidebar:
  order: 1
description: "Overview of the 7 per-mission configuration tabs in the MMGIS Configure application."
---

The React Configure application (`configure/src/components/Tabs/`) organizes per-mission configuration into **7 tabs** in the exact order shown in the Configure top bar.

:::tip[Inline Field Help]
Field-level documentation, defaults, and constraints for `Home`, `Coordinates`, `Time`, and `User Interface` live **inline inside the Configure UI** (sourced from `configure/src/metaconfigs/tab-*-config.json`) so they stay in sync with the form controls.
:::

| Tab | What It Configures | Related Reference |
| --- | --- | --- |
| **Home** | Mission status (`active` / `archived` / `hidden`), initial view (`lat`, `lon`, `zoom`, `site`), planetary radii, `/Missions` folder name, landing-page card, version rollback, JSON import/export, clone/rename/delete, and Reference Mission blueprints. | [Reference Mission Blueprints](/MMGIS/configure/blueprints/) |
| **Layers** | Nested header groups and map layers, layer-type forms, vector/tile styling, data shaders, interactions, and layer attachments. | [Layer Types](/MMGIS/configure/layers/) · [Layer Attachments](/MMGIS/layer-attachments/) · [Interactions](/MMGIS/plugins/interactions/) |
| **Tools** | Enable/disable sidebar analysis and authoring tools and edit schema-driven tool plugin settings. | [Tools](/MMGIS/tools/) |
| **Components** | Enable/disable persistent workspace UI component plugins such as `Search` and `OperationsClock` (shown when components are registered). | [Components](/MMGIS/plugins/components/) |
| **Coordinates** | Custom planetary projections (`EPSG`, `proj4`, `tilemapresource.xml`), primary/secondary coordinate readouts, elevation DEM sampling, and right-click menu actions. | [Custom Projections](/MMGIS/miscellaneous/custom-projections/) |
| **Time** | Global time bar defaults, time range, time formats, and time-enabled layer synchronization. | [Time-Enabled Data](/MMGIS/data-processing/time/) · [Time Tiles](/MMGIS/configure/formats/time-tiles/) |
| **User Interface** | Mission branding, color scheme, toolbar/panel visibility, and tri-renderer panels (2D Map, 3D Globe, and Viewer Panel). | [Globe & Viewer](/MMGIS/miscellaneous/globe-and-viewer/) |
