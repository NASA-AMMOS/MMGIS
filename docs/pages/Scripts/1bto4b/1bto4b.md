---
title: 1bto4b (RGBA Data Tiles)
slug: scripts/1bto4b
sidebar:
  order: 11
description: "Encode single-band float32 rasters (DEMs and scientific data) into 4-band RGBA PNG tile pyramids."
---

`auxiliary/1bto4b/` provides modified `gdal2tiles` scripts that pack single-band floating-point raster values into 4-band RGBA PNG tiles suitable for MMGIS [Data Layers](/MMGIS/configure/layers/data/) and 3D Globe elevation DEM tiles.

:::caution[Deprecated — Use `gdal2customtiles.py --dem` Instead]
`gdal2tiles1bto4b_v3.py` currently fails on Python 3 (`TypeError: ord() expected string of length 1, but int found` when encoding float32 bytes), and `rasterstotiles1bto4b_v3.py` is Windows/CWD-dependent. Use [`gdal2customtiles.py --dem`](/MMGIS/scripts/gdal2customtiles/) for static RGBA DEM/Data tiles, or [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/) with TiTiler for dynamic tiling.
:::

## Included Scripts

| Script | Description |
| --- | --- |
| `gdal2tiles1bto4b_v3.py` | Python 3 version of `gdal2tiles` that encodes 1-band float32 data into 4-band RGBA PNG tiles. |
| `rasterstotiles1bto4b_v3.py` | Wrapper that creates a georeferenced `EPSG:4326` `.vrt` via `gdal_translate` and invokes `gdal2tiles1bto4b_v3.py -z 10-16 -p mercator -a 0,0,0`. |
| `gdal2tiles1bto4b.py` / `gdal2tiles1bto4bsimple.py` | Legacy Python 2 variants (along with their `rasterstotiles1bto4b*.py` wrappers). |

## Usage

```bash
# Tile a single-band float32 GeoTIFF directly with Python 3
python auxiliary/1bto4b/gdal2tiles1bto4b_v3.py -z 10-16 -p mercator -a 0,0,0 input_dem.tif output_tiles/

# Or run the VRT + tiling wrapper
python auxiliary/1bto4b/rasterstotiles1bto4b_v3.py input_dem.tif
```
