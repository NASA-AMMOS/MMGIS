---
title: Rasters & TMS Tiles
slug: data-processing/rasters
sidebar:
  order: 1
description: "Convert GeoTIFF imagery into static XYZ/TMS tile pyramids or client-side Image layers, handle nodata, and prepare planetary rasters for MMGIS."
---

Prepare raster imagery (`.tif`, `.vrt`) into static XYZ/TMS tile pyramids for [Tile Layers](/MMGIS/configure/layers/tile/) or single-file client-side overlays for [Image Layers](/MMGIS/configure/layers/image/). For dynamic on-the-fly tiling without pre-rendering pyramids, see [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/).

## Prerequisites

Install GDAL (`gdalwarp`, `gdal_translate`, and Python `osgeo.gdal` bindings) via your package manager (`apt install gdal-bin python3-gdal`, `brew install gdal`, or `conda install -c conda-forge gdal`).

## 1. Normalize Projection & Nodata (Tile Layers)

For multi-band RGB imagery destined for static TMS/XYZ tiles, normalize the CRS and add an alpha channel for clean transparency:

```bash
# Reproject to Web Mercator (EPSG:3857) or Geographic (EPSG:4326) with alpha transparency
gdalwarp -t_srs EPSG:3857 -dstalpha -r bilinear input.tif warped.tif
```

:::caution[Single-Band Image Layers]
Do **not** pass `-dstalpha` when preparing single-band scientific rasters for an **Image** layer (`georaster` colormapping). Adding an alpha band turns a 1-band GeoTIFF into a 2-band raster and disables single-band colormapping.
:::

For non-Earth planetary bodies with custom radii or polar projections, see [Custom Planetary Projections & CRS](/MMGIS/miscellaneous/custom-projections/).

## 2. Generate Static TMS / XYZ Tile Pyramids

Use MMGIS's bundled GDAL tiling utilities under `auxiliary/gdal2customtiles/` or `auxiliary/bulk_tiles/`:

```bash
# Single raster with custom extent/projection support (produces TMS tiles by default)
python auxiliary/gdal2customtiles/gdal2customtiles.py -p mercator -z 0-16 warped.tif output_tiles/

# Batch-tile a directory of GeoTIFFs with matching GDAL colormaps (requires lxml + GDAL)
python auxiliary/bulk_tiles/bulk_tiles.py -i /path/to/tifs/ -c /path/to/colormaps/ -o /path/to/output/
```

See [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) and [`bulk_tiles.py`](/MMGIS/scripts/bulk-tiles/) for all flags.

## 3. Wire a Tile Layer in Configure

1. Copy the output tile directory to `/Missions/<Mission>/Layers/<LayerName>/`.
2. In Configure, add a **Tile** layer and set **Source URL** to `Layers/<LayerName>/{z}/{x}/{y}.png`.
3. Set the **Tile Format** dropdown to **`TMS`** (default for `gdal2customtiles.py`) or **`WMTS`** (standard XYZ north-down Y order, e.g. `gdal2tiles --xyz`).
4. Set **Minimum Zoom**, **Maximum Native Zoom**, and **Maximum Zoom** — or click **Populate Fields From tilemapresource.xml** to auto-fill bounds and zoom levels from the generated `tilemapresource.xml`.

## 4. Client-Side Image Layers (Single GeoTIFF)

For small georeferenced `.tif`/`.tiff` rasters (RGB or single-band scientific data) that don't need a tile pyramid or TiTiler:
1. Keep single-band rasters strictly 1-band with explicit nodata (no `-dstalpha`); converting to a COG improves streaming performance.
2. Place the `.tif` under `/Missions/<Mission>/Data/` and add an [Image Layer](/MMGIS/configure/layers/image/) pointing at `Data/<file>.tif`.
3. Configure `min`, `max`, `nodata`, and colormap ramp in Configure for single-band visualization.
