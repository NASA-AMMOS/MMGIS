---
title: Layers
slug: configure/layers
sidebar:
  order: 2
description: "Overview of all 11 core MMGIS layer types (Vector, Tile, 3D Tiles, Data, Image, Model, Query, VectorTile, Velocity, Video, Header) and attachments."
---

MMGIS ships with **11 core layer types** (plus reusable [Layer Attachments](/MMGIS/layer-attachments/)).

| Layer Type | Use Case |
| --- | --- |
| [Header](/MMGIS/configure/layers/header/) | Folder/group node organizing child layers in the layer tree. |
| [Tile](/MMGIS/configure/layers/tile/) | XYZ/TMS raster tile pyramids, COGs via TiTiler, and WMS/WMTS imagery. |
| [Vector](/MMGIS/configure/layers/vector/) | GeoJSON files and PostGIS `geodatasets:<name>` feature layers. |
| [Vector Tile](/MMGIS/configure/layers/vector-tile/) | Mapbox Vector Tiles (MVT) and PostGIS `geodatasets:<name>` vector tiles. |
| [3D Tiles](/MMGIS/configure/layers/3dtiles/) | Cesium 3D Tilesets (photogrammetry meshes, point clouds, buildings) on the 3D globe. |
| [Data](/MMGIS/configure/layers/data/) | DEM / elevation and scientific raster tiles rendered with WebGL DataShaders. |
| [Image](/MMGIS/configure/layers/image/) | Single-band GeoTIFF and Cloud Optimized GeoTIFF (COG) rasters rendered client-side on the 2D map. |
| [Model](/MMGIS/configure/layers/model/) | 3D COLLADA (`.dae`) and OBJ (`.obj`) models placed on the LithoSphere 3D globe. |
| [Query](/MMGIS/configure/layers/query/) | Dynamic parameterized spatial/tabular queries. |
| [Velocity](/MMGIS/configure/layers/velocity/) | Animated wind/current/vector-field particle layers. |
| [Video](/MMGIS/configure/layers/video/) | Georeferenced video overlays. |
