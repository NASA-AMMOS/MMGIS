---
title: Layer Type Plugins
slug: plugins/layertypes
sidebar:
  order: 3
description: "Pluggable MMGIS layer type renderers controlling how geospatial datasets display in 2D Leaflet, 3D Cesium/LithoSphere, and the Viewer."
---

**Layer Type plugins** (`plugins/<container>/layertypes/<LayerTypeName>/`) define how a category of geospatial data is configured in the Configure CMS and rendered across MMGIS's 2D map, 3D globe, and Viewer panel.

## Core Layer Types

`Data` · `Header` · `Image` · `Model` · `Query` · `ThreeDTiles` · `Tile` · `Vector` · `VectorTile` · `Velocity` · `Video`

See [Configure → Layers](/MMGIS/configure/layers/) for full configuration options of each built-in layer type.

## Capabilities

- Registers a schema and Configure CMS form for mission authors.
- Provides renderer adapters for Leaflet (2D), LithoSphere/Cesium (3D), and/or Viewer panels.
- Integrates with [Layer Attachments](/MMGIS/plugins/layerattachments/) and [Interactions](/MMGIS/plugins/interactions/).
