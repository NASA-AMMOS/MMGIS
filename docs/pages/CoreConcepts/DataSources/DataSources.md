---
title: Data Sources & Layer URLs
slug: core-concepts/data-sources
sidebar:
  order: 5
description: "Decision guide for where spatial and tabular data lives in MMGIS — static mission files, PostGIS GeoDatasets, CSV Datasets, STAC/COG collections, and dynamic Draw/API feeds."
---

MMGIS separates **where data is stored** from **how a layer renders it**. A single mission can mix static files on disk, PostGIS tables, dynamic Cloud-Optimized GeoTIFFs (COGs), and live collaborative Draw layers by choosing the appropriate URL scheme in Configure.

## Data Source Decision Matrix

| Data Source | Layer URL Pattern | Best For | Managed In |
| --- | --- | --- | --- |
| **Mission-Local Static Files** | `Layers/...` or `Data/...` (resolved under `/Missions/<Mission>/`) | Baked TMS/XYZ tile pyramids, small-to-medium GeoJSON, 3D models, panoramas, PDFs. | Disk (`Missions/<Mission>/`) |
| **External HTTP(S) Services** | `https://...` | Public/CORS-enabled XYZ/WMTS tiles, remote GeoJSON, external STAC/COG endpoints, 3D Tilesets. | External host (or [Service Connections](/MMGIS/plugins/connections/)) |
| **PostGIS GeoDatasets** | `geodatasets:<name>` | Large vector datasets needing spatial/temporal queries, pagination, or dynamic MVT vector tiles. | [Configure → GeoDatasets](/MMGIS/configure/managers/geodatasets/) |
| **Tabular Datasets** | `variables.datasetLinks` (references bare dataset name on a vector layer) | Science/chemistry CSV tables joined to vector features by key (e.g., Chemistry tool plots). | [Configure → Datasets](/MMGIS/configure/managers/datasets/) |
| **STAC Collections & COGs** | `stac-collection:<name>` (or external STAC URL) | Dynamic raster tiling, band math, colormaps, and time-series queries without pre-tiling. | [Configure → STAC](/MMGIS/configure/managers/stac/) + [Adjacent Servers](/MMGIS/adjacent-servers/) |
| **Dynamic Draw & API Feeds** | `api:publishedall`, `api:published:<intent>`, `api:drawn:<file_id>`, `api:tacticaltargets` | Live collaborative annotations, ROIs, traverses, and published operational targets. | [Draw Tool](/MMGIS/tools/draw/) |

## Enhanced GeoJSON & Virtual Layers

- **Enhanced GeoJSON:** Standard GeoJSON features can carry optional MMGIS conventions under `properties` — including `properties.style` (per-feature styling), `properties.images[]` (media rendered in the Viewer Panel), and `properties.annotation` (text callouts). See [Enhanced GeoJSON](/MMGIS/configure/formats/enhanced-geojson/).
- **Remote Virtual Layers:** Serve dynamic or externally generated GeoJSON/tile definitions on demand without duplicating files on disk — see [Remote Virtual Layer](/MMGIS/configure/formats/remote-virtual-layer/).

## Further Reading

- [Layer URLs Reference](/MMGIS/configure/formats/layer-urls/) — exact syntax for every `geodatasets:`, `stac-collection:`, `api:`, and time-templated URL.
- [Getting Data In (Data Processing)](/MMGIS/data-processing/) — end-to-end recipes for preparing rasters, DEMs, vectors, vector tiles, 3D assets, STAC/COG collections, and viewer media.
