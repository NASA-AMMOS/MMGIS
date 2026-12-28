---
title: Auxiliary Scripts
slug: scripts
sidebar:
  order: 8
description: "Reference for standalone data-processing and formatting scripts under /auxiliary."
---

Standalone Python and Node.js utilities under `/auxiliary` for tiling rasters, encoding DEMs, building colormaps and legends, converting large GeoJSON files, and compiling DrawTool geologic symbols.

| Script | Directory | Purpose |
| --- | --- | --- |
| [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) | `auxiliary/gdal2customtiles/` | Tile custom-extent rasters, encode 32-bit RGBA DEM tiles, and composite overlapping tilesets. |
| [`rasters2customtiles.py`](/MMGIS/scripts/raster2customtiles/) | `auxiliary/gdal2customtiles/` | Convenience wrapper around `gdal2customtiles.py` that translates rasters to `EPSG:4326`. |
| [`bulk_tiles.py`](/MMGIS/scripts/bulk-tiles/) | `auxiliary/bulk_tiles/` | Batch-process directories of GeoTIFFs into tiles, legends, and MMGIS layer JSON. |
| [`geojson2ndgeojson.js`](/MMGIS/scripts/geojson2ndgeojson/) | `auxiliary/geojson2ndgeojson/` | Convert large GeoJSON `FeatureCollection` files into newline-delimited GeoJSON (`.ndgeojson`). |
| [`quantize_colormap.py`](/MMGIS/scripts/quantize-colormap/) | `auxiliary/quantize_colormap/` | Generate quantized Matplotlib colormaps from GeoTIFF files. |
| [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/) | `auxiliary/rastertolegend/` | Generate color-relief rasters and MMGIS-compatible `legend.csv` files from a DEM. |
| [`compileGeologic.js`](/MMGIS/scripts/compile-geologic/) | `auxiliary/compileGeologic/` | Compile FGDC geologic patterns, linework, and symbols into `geologic.json` for DrawTool. |
| [`resolve-tile-url.js`](/MMGIS/scripts/resolve-tile-url/) | `auxiliary/resolve-tile-url/` | Resolve rotating/versioned TileJSON endpoints into `{z}/{x}/{y}` vector tile URLs. |
| [`tifs2cogs.py`](/MMGIS/scripts/tifs2cogs/) | `auxiliary/stac/tifs2cogs/` | Batch-convert GeoTIFF directories into Cloud-Optimized GeoTIFFs (COGs). |
| [`create-stac-items.py`](/MMGIS/scripts/create-stac-items/) | `auxiliary/stac/create-stac-items/` | Generate STAC Item JSONs from COGs and bulk-ingest them into an MMGIS STAC collection. |
| [`1bto4b`](/MMGIS/scripts/1bto4b/) | `auxiliary/1bto4b/` | Encode 1-band float32 rasters (DEMs/data) into 4-band RGBA PNG tile pyramids. |
| [`populateMosaics.js`](/MMGIS/scripts/populate-mosaics/) | `auxiliary/populateMosaics/` | Populate panoramic `properties.images[]` entries on rover GeoJSON features from a CSV table. |
