---
title: Layers, Attachments & Interactions
slug: core-concepts/layers-attachments-interactions
sidebar:
  order: 3
description: "How MMGIS organizes spatial data into a nested layer tree, composes visual Layer Attachments, and runs declarative 3-phase Interaction pipelines on feature events."
---

Every map in MMGIS is driven by three composable building blocks: a **nested Layer Tree**, optional **Layer Attachments**, and declarative **Interactions**.

## 1. Nested Layer Tree & Layer Types

Layers are organized into collapsible `Header` groups inside a mission's configuration and rendered by the `L_` layer controller. MMGIS includes **11 core layer types**:

| Category | Core Layer Types | Typical Use |
| --- | --- | --- |
| **Organization** | [Header](/MMGIS/configure/layers/header/) | Collapsible folder grouping child layers in the Layers tool. |
| **Raster & Elevation** | [Tile](/MMGIS/configure/layers/tile/), [Data](/MMGIS/configure/layers/data/), [Image](/MMGIS/configure/layers/image/), [Velocity](/MMGIS/configure/layers/velocity/), [Video](/MMGIS/configure/layers/video/) | Pre-rendered TMS/XYZ tiles, dynamic COG/STAC tiles, WebGL float rasters, georeferenced overlays, wind/ocean vectors, and video. |
| **Vector** | [Vector](/MMGIS/configure/layers/vector/), [Vector Tile](/MMGIS/configure/layers/vector-tile/), [Query](/MMGIS/configure/layers/query/) | GeoJSON, PostGIS GeoDatasets, Mapbox Vector Tiles (MVT), and dynamic spatial/attribute queries. |
| **3D** | [3D Tiles](/MMGIS/configure/layers/3dtiles/), [Model](/MMGIS/configure/layers/model/) | Photogrammetry / LiDAR OGC 3D Tilesets and positioned `.glb`/`.gltf`/`.dae`/`.obj` models. |

### Raster Rendering Modes

MMGIS supports three complementary ways to style raster imagery:

- **Pre-rendered RGB/RGBA Tiles (`Tile`):** Static TMS/XYZ pyramids baked ahead of time (fastest for basemaps).
- **Dynamic Server-Side COG/STAC Tiling (`Tile` + TiTiler):** On-the-fly band math, colormaps, rescaling, and temporal mosaics from Cloud-Optimized GeoTIFFs.
- **Client-Side GPU `DataShaders` (`Data`):** Decodes 32-bit float elevation or science values packed into 4-band RGBA PNG tiles directly in WebGL for live colormapping, min/max clamping, hillshading, and contour overlays in the browser.

## 2. Layer Attachments

[Layer Attachments](/MMGIS/layer-attachments/) bind additional visualizations directly to a host layer's features without duplicating its data source. Attachments come in two forms:

- **Toggleable Sublayers:** Independently switchable overlays driven by the parent layer — [Labels](/MMGIS/layer-attachments/labels/), [Image Overlays](/MMGIS/layer-attachments/image-overlays/), [Path Gradient](/MMGIS/layer-attachments/path-gradient/), [Uncertainty Ellipses](/MMGIS/layer-attachments/uncertainty-ellipses/), [Model](/MMGIS/layer-attachments/model/), [Pairings](/MMGIS/layer-attachments/pairings/), and [Coordinate Markers](/MMGIS/layer-attachments/coordinate-markers/).
- **Decorations:** Visual cues rendered inline with parent geometry, such as [Bearing](/MMGIS/layer-attachments/bearing/) arrows.

## 3. Declarative Interactions

[Interactions](/MMGIS/plugins/interactions/) define what happens when a user clicks, hovers, or leaves a feature. Instead of monolithic hard-coded layer modes, each layer composes a **3-phase pipeline**:

1. **`preamble`** — Prepare state (for example, `Select` highlights the clicked feature or `CursorShow` updates the pointer).
2. **`main`** — Perform the primary action (for example, `InfoOpen` opens the Info panel, `ViewerOpenPanel` expands the Viewer, or `DrawContextMenu` opens editing controls).
3. **`postamble`** — Synchronize secondary panels and state (for example, `ViewerUpdate` loads `properties.images[]` into the Viewer or `SearchUrl` updates the browser URL for deep linking).

## Extending with Plugins

All layer types, attachments, interactions, tools, and UI components follow MMGIS's unified manifest-driven [Plugin System](/MMGIS/plugins/), allowing teams to add custom domain renderers or behaviors without modifying core code.
