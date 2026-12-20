---
title: Data Processing
slug: data-processing
sidebar:
  order: 0
description: "Data preparation pipelines for every supported file type in MMGIS: rasters, COGs/STAC, DEMs, vectors, vector tiles, 3D models, viewer media, and tabular datasets."
---

Pipelines and best practices for preparing every supported geospatial, 3D, media, and tabular file type before wiring it into MMGIS layers (see [Configure → Formats](/MMGIS/configure/formats/) for MMGIS-side URL prefixes and styling schemas).

| Guide | File Types Covered | Target MMGIS Layer / Feature |
| --- | --- | --- |
| [Rasters & TMS Tiles](/MMGIS/data-processing/rasters/) | GeoTIFF, VRT, PNG/WebP XYZ & TMS pyramids | [Tile](/MMGIS/configure/layers/tile/), [Image](/MMGIS/configure/layers/image/) |
| [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/) | Cloud-Optimized GeoTIFFs (`.tif`), STAC JSON | [Tile](/MMGIS/configure/layers/tile/) via [TiTiler](/MMGIS/adjacent-servers/titiler/) & [STAC](/MMGIS/adjacent-servers/stac/) |
| [DEMs & Elevation](/MMGIS/data-processing/dems/) | Float32 DEM GeoTIFFs, 32-bit RGBA PNG tiles | [Data](/MMGIS/configure/layers/data/), Globe Terrain, [Viewshed](/MMGIS/tools/viewshed/), [Sightline](/MMGIS/tools/sightline/) |
| [Vectors & GeoDatasets](/MMGIS/data-processing/vectors/) | GeoJSON, `.ndgeojson`, Shapefile, GeoPackage | [Vector](/MMGIS/configure/layers/vector/), [GeoDatasets](/MMGIS/configure/managers/geodatasets/) |
| [Vector Tiles](/MMGIS/data-processing/vector-tiles/) | MVT / `.pbf`, MBTiles, TileJSON, TiPG | [Vector Tile](/MMGIS/configure/layers/vector-tile/) |
| [3D Models & 3D Tiles](/MMGIS/data-processing/3d/) | `.glb`, `.gltf`, `.obj`, `.dae`, OGC 3D Tiles (`tileset.json`) | [Model](/MMGIS/configure/layers/model/), [3D Tiles](/MMGIS/configure/layers/3dtiles/) |
| [Viewer Media & Panoramas](/MMGIS/data-processing/viewer-media/) | `.dzi`, panoramas, mosaics, `.mp4`/`.webm`, `.pdf` | [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/), [Video](/MMGIS/configure/layers/video/) |
| [Tabular & Datasets](/MMGIS/data-processing/datasets/) | `.csv`, `.json`, `legend.csv`, colormap LUTs | [Datasets](/MMGIS/configure/managers/datasets/), [Legend](/MMGIS/tools/legend/) |

See [Auxiliary Scripts](/MMGIS/scripts/) for the bundled Python and Node.js CLI scripts referenced throughout these guides.
