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

Or batch-convert an entire directory using [`tifs2cogs.py`](/MMGIS/scripts/tifs2cogs/) (`pip install rio-cogeo`):

```bash
python auxiliary/stac/tifs2cogs/tifs2cogs.py /path/to/raw_tifs /path/to/cogs
```

Verify COG layout with `gdalinfo output-cog.tif` (confirm `LAYOUT=COG` under Image Structure Metadata).

## 2. Serve an Individual COG via TiTiler

With `WITH_TITILER=true`:
1. Place the COG under `/Missions/<Mission>/Data/` (or an allowlisted HTTP/S3 URL).
2. In Configure, create a **Tile** layer:
   - Set **Source Type** to **`COG`** (or prefix `COG:` onto `url` in raw JSON — leaving Source Type as `url` will **not** route through TiTiler).
   - Enter the COG path in **Source URL** (e.g. `Data/output-cog.tif`).
   - On the **COG** tab, enable **Use TiTiler** (MMGIS routes tiles to `titiler/cog/tiles/<tileMatrixSet>/{z}/{x}/{y}.webp?url=...`).

:::note[TiTiler URL Allowlist (`TITILER_ALLOWED_URL_PATTERNS`)]
Make sure `TITILER_ALLOWED_URL_PATTERNS` in `.env` (a **JSON array of regex patterns**, e.g. `'["^/Missions/(?!.*\\.\\.).*$"]'`) matches your `/Missions/` mount or remote bucket URL. See [Adjacent Servers → TiTiler](/MMGIS/adjacent-servers/titiler/).
:::

## 3. Mosaic Multi-Scene COGs with STAC & pgSTAC

With `WITH_STAC=true` and `WITH_TITILER_PGSTAC=true`:
1. Create a STAC Collection in [Configure → Managers → STAC](/MMGIS/configure/managers/stac/) (or `POST /stac/collections`).
2. Generate a Long-Term API Token in [Configure → Managers → Keys](/MMGIS/configure/managers/keys/) with STAC write access (`<mmgis_token>`).
3. Generate and bulk-ingest STAC Items from your COGs with [`create-stac-items.py`](/MMGIS/scripts/create-stac-items/):
   ```bash
   python auxiliary/stac/create-stac-items/create-stac-items.py \
     "http://localhost:8888" <mmgis_token> <collection_id> /path/to/cogs \
     --upsert --path_remove /host/path/to/MMGIS/ --path_replace_with /
   ```
   (`--path_remove` / `--path_replace_with` maps your local machine path to the path TiTiler sees inside its container, e.g. `/Missions/...`.)
4. In Configure, create a **Tile** layer, set **Source Type** to **`stac-collection`**, and enter `<collection_id>` (equivalent to `stac-collection:<collection_id>` in raw JSON — or `stac-collection:https://other-mmgis.com/titilerpgstac/collections/<collection_id>` for external CORS-enabled instances; see [Layer URLs](/MMGIS/configure/formats/layer-urls/)).

:::tip[Identifier Time Series]
The [Identifier Tool](/MMGIS/tools/identifier/) STAC Time Series mode requires a `stac-collection:` layer with item timestamps (`--time_from_fn`); it does not work on individual `COG:` layers.
:::
