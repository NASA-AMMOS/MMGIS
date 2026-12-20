---
title: Data Processing
slug: data-processing
sidebar:
  order: 0
description: "Data preparation pipelines for every supported file type in MMGIS: rasters, COGs/STAC, DEMs, vectors, vector tiles, 3D models, viewer media, tabular datasets, velocity fields, and time-enabled data."
---

Pipelines and best practices for preparing every supported geospatial, 3D, media, temporal, and tabular file type before wiring it into MMGIS layers (see [Configure → Formats](/MMGIS/configure/formats/) for MMGIS-side URL prefixes and styling schemas).

## Supported File Types & Guides

| Guide | File Types Covered | Target MMGIS Layer / Feature |
| --- | --- | --- |
| [Rasters & TMS Tiles](/MMGIS/data-processing/rasters/) | GeoTIFF, VRT, PNG/WebP XYZ & TMS pyramids | [Tile](/MMGIS/configure/layers/tile/), [Image](/MMGIS/configure/layers/image/) |
| [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/) | Cloud-Optimized GeoTIFFs (`.tif`), STAC JSON | [Tile](/MMGIS/configure/layers/tile/) via [TiTiler](/MMGIS/adjacent-servers/titiler/) & [STAC](/MMGIS/adjacent-servers/stac/) |
| [DEMs & Elevation](/MMGIS/data-processing/dems/) | Float32 DEM GeoTIFFs, 32-bit RGBA PNG tiles, COG DEMs | [Data](/MMGIS/configure/layers/data/), Globe Terrain, [Viewshed](/MMGIS/tools/viewshed/), [Sightline](/MMGIS/tools/sightline/), [Measure](/MMGIS/tools/measure/) |
| [Vectors & GeoDatasets](/MMGIS/data-processing/vectors/) | GeoJSON, `.kml`, `.ndgeojson`, Shapefile, GeoPackage | [Vector](/MMGIS/configure/layers/vector/), [GeoDatasets](/MMGIS/configure/managers/geodatasets/) |
| [Vector Tiles](/MMGIS/data-processing/vector-tiles/) | PostGIS MVT (`geodatasets:`), `.pbf`/`.mvt`, TileJSON, TiPG | [Vector Tile](/MMGIS/configure/layers/vector-tile/) |
| [3D Models & 3D Tiles](/MMGIS/data-processing/3d/) | `.glb`, `.gltf`, `.obj`, `.dae`, OGC 3D Tiles (`tileset.json`) | [Model](/MMGIS/configure/layers/model/), [3D Tiles](/MMGIS/configure/layers/3dtiles/) |
| [Viewer Media & Panoramas](/MMGIS/data-processing/viewer-media/) | `.xml` DZI, panoramas, mosaics, `.mp4`/`.webm`, `.gif`, `.pdf`, radargrams | [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/), [Video](/MMGIS/configure/layers/video/), [Curtain](/MMGIS/tools/curtain/) |
| [Tabular & Datasets](/MMGIS/data-processing/datasets/) | `.csv` tables, `legend.csv`, colormap LUTs | [Datasets](/MMGIS/configure/managers/datasets/), [Legend](/MMGIS/tools/legend/) |
| [Velocity & Vector Fields](/MMGIS/data-processing/velocity/) | Velocity JSON / GRIB2-JSON, GeoJSON particles, GeoTIFF arrows | [Velocity](/MMGIS/configure/layers/velocity/), [Veloserver](/MMGIS/adjacent-servers/veloserver/) |
| [Time-Enabled Data](/MMGIS/data-processing/time/) | `/{t}/` Time Tiles, temporal GeoJSON/GeoDatasets, STAC items | [Time Control](/MMGIS/configure/tabs/time/), [Time Tiles](/MMGIS/configure/formats/time-tiles/) |

## Quick Decision Guide

- **Rasters:** Small single GeoTIFF (`< 50 MB`) → [Image Layer](/MMGIS/data-processing/rasters/#4-client-side-image-layers-single-geotiff); dynamic single/multi-scene rasters with TiTiler → [STAC & COG](/MMGIS/data-processing/stac-and-cog/); static zero-backend tiles → [Rasters & TMS Tiles](/MMGIS/data-processing/rasters/).
- **Vectors:** Static `< ~10k` features → GeoJSON or `.kml` on a [Vector Layer](/MMGIS/data-processing/vectors/); searchable/editable/temporal vectors → [GeoDatasets](/MMGIS/data-processing/vectors/#2-large-vector-files-geodatasets--ndgeojson); `> ~100k` features → [Vector Tiles](/MMGIS/data-processing/vector-tiles/).
- **Where files live:** Place mission-local files under `/Missions/<Mission>/Layers/<LayerName>/` (tile pyramids, 3D tilesets) or `/Missions/<Mission>/Data/` (GeoJSON, COGs, DEMs, models, media). Relative layer URLs in Configure resolve from `/Missions/<Mission>/`.

See [Auxiliary Scripts](/MMGIS/scripts/) for the bundled Python and Node.js CLI scripts referenced throughout these guides, and [SPICE Kernels](/MMGIS/configure/spice/) for ephemeris setup used by Sightline.
