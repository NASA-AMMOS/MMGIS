---
title: Layers
slug: tools/layers
description: "The Layers tool is MMGIS's primary layer-management panel, supporting missions with hundreds or thousands of nested layers via a virtualized layer tree."
---

The **Layers** tool is MMGIS's primary layer-management panel, supporting missions with hundreds or thousands of nested layers via a virtualized layer tree.

## Capabilities

- **Hierarchy & Visibility:** Expand/collapse nested `header` groups and toggle individual layers or entire groups on and off across the 2D Map and 3D Globe.
- **Search, Filtering & Tags:** Filter the layer tree by layer name, layer type, visibility state, or configured `tags` to locate layers quickly in large missions.
- **Opacity & Visual Controls:** Adjust layer opacity, blending/filter settings (brightness, contrast, saturation), and ordering.
- **Data Shaders & Dynamic Styling:** For `data` / COG / TiTiler raster layers, switch color ramps, adjust min/max stretch bounds, and tune shader parameters live.
- **STAC & Vector Filtering:** Filter STAC mosaic layers by collection/time/properties and inspect or filter GeoDataset / vector layer attributes.
- **Composite Layer Attachments:** Toggle individual [Layer Attachments](/MMGIS/configure/layers/attachments) (such as Labels, Uncertainty Ellipses, Pairings, or Path Gradients) attached to a host layer.
- **Downloads & Info:** View layer Markdown descriptions, zoom to layer bounds, and download underlying vector GeoJSON or linked assets when permitted.
