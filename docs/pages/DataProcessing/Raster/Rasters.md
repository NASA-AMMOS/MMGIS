---
title: Rasters & TMS Tiles
slug: data-processing/rasters
sidebar:
  order: 1
description: "Convert GeoTIFF imagery into static XYZ/TMS tile pyramids, handle nodata/overviews, and prepare planetary rasters for MMGIS."
---

Prepare raster imagery (`.tif`, `.vrt`) into static XYZ/TMS tile pyramids for [Tile Layers](/MMGIS/configure/layers/tile/) or single-file overlays for [Image Layers](/MMGIS/configure/layers/image/). For dynamic on-the-fly tiling without pre-rendering pyramids, see [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/).

## 1. Normalize Projection & Nodata

Ensure your source raster has a clean CRS and explicit nodata / alpha transparency before tiling:

```bash
# Reproject to Web Mercator (EPSG:3857) or Geographic (EPSG:4326) with alpha transparency
gdalwarp -t_srs EPSG:3857 -dstalpha -r bilinear input.tif warped.tif
```

For non-Earth planetary bodies with custom radii or polar projections, see [Custom Planetary Projections & CRS](/MMGIS/miscellaneous/custom-projections/).

## 2. Generate Static TMS / XYZ Tile Pyramids

Use MMGIS's bundled GDAL tiling utilities under `auxiliary/gdal2customtiles/` or `auxiliary/bulk_tiles/`:

```bash
# Single raster with custom extent/projection support
python auxiliary/gdal2customtiles/gdal2customtiles.py -p mercator -z 0-16 warped.tif output_tiles/

# Convenience wrapper that builds an EPSG:4326 VRT first
python auxiliary/gdal2customtiles/rasters2customtiles.py input.tif

# Batch-tile a directory of GeoTIFFs and generate legends + layer JSON
python auxiliary/bulk_tiles/bulk_tiles.py /path/to/tifs/
```

See [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/), [`rasters2customtiles.py`](/MMGIS/scripts/raster2customtiles/), and [`bulk_tiles.py`](/MMGIS/scripts/bulk-tiles/) for all flags.

## 3. Wire into MMGIS

Place the output tile directory under `/Missions/<Mission>/Layers/<LayerName>/` and point a **Tile** layer's `URL` field at `Layers/<LayerName>/{z}/{x}/{y}.png` (with `TMS` checked if generated in TMS Y-axis order).
