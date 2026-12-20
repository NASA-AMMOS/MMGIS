---
title: STAC & COG Processing
slug: data-processing/stac-and-cog
description: "Convert rasters to Cloud-Optimized GeoTIFFs (COGs), organize STAC catalogs, and serve dynamic tiles with TiTiler."
---

Instead of pre-rendering static XYZ tile pyramids for every raster, MMGIS can stream **Cloud-Optimized GeoTIFFs (COGs)** dynamically through [TiTiler](/MMGIS/adjacent-servers/titiler/) and index multi-scene collections with [STAC](/MMGIS/adjacent-servers/stac/) and [TiTiler-pgSTAC](/MMGIS/adjacent-servers/titiler-pgstac/).

## 1. Convert a Raster to a Cloud-Optimized GeoTIFF (COG)

Use GDAL (`>= 3.1`) to create a tiled, overview-enabled COG with compression:

```bash
gdal_translate input.tif output_cog.tif \
  -of COG \
  -co COMPRESS=DEFLATE \
  -co PREDICTOR=2 \
  -co OVERVIEW_RESAMPLING=AVERAGE \
  -co BIGTIFF=IF_SAFER
```

Verify COG layout with `gdalinfo output_cog.tif` (confirm `LAYOUT=COG` under Image Structure Metadata).

## 2. Serve a Single COG via TiTiler

Place the COG under a mission's `/Missions/<Mission>/` folder (or an allowlisted HTTP/S3 URL) and configure a **Tile** layer pointing at the proxied TiTiler endpoint:

```text
titiler/cog/tiles/WebMercatorQuad/{z}/{x}/{y}@1x?url=Missions/<Mission>/Data/output_cog.tif&rescale=0,255
```

:::note
When serving local files under `/Missions/`, make sure `TITILER_ALLOWED_URL_PREFIXES` includes your local `/Missions/` path or container mount prefix. See [Adjacent Servers → TiTiler](/MMGIS/adjacent-servers/titiler/).
:::

## 3. Index Multi-Scene Rasters with STAC & pgSTAC

For time-series imagery or large multi-scene mosaics:
1. Enable the `stac` and `titiler-pgstac` services in `docker-compose.yml` (`WITH_STAC=true`, `WITH_TITILER_PGSTAC=true`).
2. Create a STAC Collection and ingest STAC Items referencing your COGs via the [Configure → STAC](/MMGIS/configure/pages/stac/) page or the STAC API (`POST /stac/collections`, `POST /stac/collections/<id>/items`).
3. Add a **Tile** layer in Configure pointing at `titilerpgstac/collections/<collection>/tiles/WebMercatorQuad/{z}/{x}/{y}` (or enable temporal filtering via [Configure → Tabs → Time](/MMGIS/configure/tabs/time/)).
