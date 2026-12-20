---
title: DEMs & Elevation
slug: data-processing/dems
sidebar:
  order: 3
description: "Prepare float32 DEM GeoTIFFs into 32-bit RGBA PNG elevation tiles or COG DEMs for 3D Globe terrain, Data layers, Viewshed, and Sightline."
---

MMGIS uses single-band floating-point Digital Elevation Models (DEMs) in two places:
- **Client-side 3D Globe terrain & WebGL Data layers** — read **32-bit RGBA-encoded PNG tile pyramids** (packing IEEE-754 float32 elevation into R/G/B/A channels).
- **Server-side analysis** ([Viewshed](/MMGIS/tools/viewshed/), [Sightline](/MMGIS/tools/sightline/), [Measure](/MMGIS/tools/measure/) elevation profiles, and `Utils` GDAL endpoints) — read raw **float32 GeoTIFF / COG DEMs** directly on disk.

## 1. Prepare a Float32 GeoTIFF DEM

Ensure the DEM is single-band `Float32` with an explicit nodata value (avoid integer quantization when meter/sub-meter vertical precision matters):

```bash
gdal_translate -ot Float32 -a_nodata -9999 input_dem.tif dem_float32.tif
```

For server-side tools (Measure, Viewshed, Sightline), convert to a COG (`gdal_translate -of COG -co COMPRESS=DEFLATE -co PREDICTOR=3`) and place it under `/Missions/<Mission>/Data/`.

## 2. Encode 32-Bit RGBA PNG DEM Tiles (Globe Terrain & Data Layers)

Use [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) with `--dem` (recommended) or [`1bto4b`](/MMGIS/scripts/1bto4b/) to pack float32 elevation into RGBA PNG tiles:

```bash
python auxiliary/gdal2customtiles/gdal2customtiles.py \
  --dem -p mercator -z 0-16 dem_float32.tif output_dem_tiles/
```

## 3. Generate a Matching Color Legend

To style a [Data Layer](/MMGIS/configure/layers/data/) or hillshade overlay with a legend, use [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/) or [`quantize_colormap.py`](/MMGIS/scripts/quantize-colormap/).
