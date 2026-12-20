---
title: STAC & COG Processing
slug: data-processing/stac-and-cog
sidebar:
  order: 2
description: "Convert rasters to Cloud-Optimized GeoTIFFs (COGs), bulk-ingest STAC items, and serve dynamic tiles with TiTiler and pgSTAC."
---

Instead of pre-rendering static XYZ tile pyramids for every raster, MMGIS can stream **Cloud-Optimized GeoTIFFs (COGs)** dynamically through [TiTiler](/MMGIS/adjacent-servers/titiler/) and dynamically mosaic multi-scene collections with [STAC](/MMGIS/adjacent-servers/stac/) and [TiTiler-pgSTAC](/MMGIS/adjacent-servers/titiler-pgstac/).

## 1. Convert GeoTIFFs to COGs

Convert a single file with GDAL (`>= 3.1`):

```bash
gdal_translate input.tif output-cog.tif \
  -of COG \
  -co COMPRESS=DEFLATE \
  -co PREDICTOR=2 \
  -co OVERVIEW_RESAMPLING=AVERAGE \
  -co BIGTIFF=IF_SAFER
```

Or batch-convert an entire directory using [`tifs2cogs.py`](/MMGIS/scripts/tifs2cogs/):

```bash
python auxiliary/stac/tifs2cogs/tifs2cogs.py /path/to/raw_tifs /path/to/cogs
```

Verify COG layout with `gdalinfo output-cog.tif` (confirm `LAYOUT=COG` under Image Structure Metadata).

## 2. Serve an Individual COG via TiTiler

With `WITH_TITILER=true`:
1. Place the COG under `/Missions/<Mission>/...` (or an allowlisted HTTP/S3 URL).
2. In Configure, create a **Tile** layer, enter the COG path in `URL`, and check **Use TiTiler** (or target `titiler/cog/tiles/WebMercatorQuad/{z}/{x}/{y}@1x?url=...`).

:::note
Make sure `TITILER_ALLOWED_URL_PREFIXES` covers your `/Missions/` path or remote bucket prefix. See [Adjacent Servers → TiTiler](/MMGIS/adjacent-servers/titiler/).
:::

## 3. Mosaic Multi-Scene COGs with STAC & pgSTAC

With `WITH_STAC=true` and `WITH_TITILER_PGSTAC=true`:
1. Create a STAC Collection in [Configure → Managers → STAC](/MMGIS/configure/managers/stac/) (or `POST /stac/collections`).
2. Generate and bulk-ingest STAC Items from your COGs with [`create-stac-items.py`](/MMGIS/scripts/create-stac-items/):
   ```bash
   python auxiliary/stac/create-stac-items/create-stac-items.py \
     "http://localhost:8888" <mmgis_token> <collection_id> /path/to/cogs \
     --upsert --path_remove /local/prefix/ --path_replace_with /
   ```
3. In Configure, set a **Tile** layer's `URL` to `stac-collection:<collection_id>` (or `stac-collection:https://other-mmgis.com/titilerpgstac/collections/<collection_id>` for external CORS-enabled instances — see [Layer URLs](/MMGIS/configure/formats/layer-urls/)).
