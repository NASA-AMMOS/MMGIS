---
title: gdal2customtiles.py
slug: scripts/gdal2customtiles
sidebar:
  order: 1
description: "Extended GDAL tiling script supporting custom world extents, 32-bit RGBA DEM encoding, and tile compositing."
---

`auxiliary/gdal2customtiles/gdal2customtiles.py` _(Python 3.10.5)_ accepts all [gdal2tiles.py](https://gdal.org/en/stable/programs/gdal2tiles.html) options (built off GDAL 3.5.2 and tested with GDAL 3.4.3) and adds custom world extents, 32-bit DEM PNG encoding, and tile compositing. **Prerequisites:** Python `osgeo.gdal` bindings (`numpy` for `near-composite`, `Pillow` for `antialias`).

## Raster Extents

Tile partial world rasters. Useful for tiling non-Mercator and non-geodetic projected data.

**Requires:**

- `-p raster` — Required for generating tiles with a custom extent.
- `--extentworld ulx,uly,lrx,lry,pixel_resolution` — Full bounding area of the projection for the planetary body, in meters using upper-left (`ul`) and lower-right (`lr`) order as reported by `gdalinfo`, comma-separated with no spaces.

### Example

```bash
python gdal2customtiles.py -p raster --extentworld -931100.000,931100.000,931100.000,-931100.000,100 inputs/WAC_GLOBAL_P900S0000_100M.tif outputs/WAC_GLOBAL_P900S0000_100M
python gdal2customtiles.py -p raster --extentworld -931100.000,931100.000,931100.000,-931100.000,100 inputs/ldem_87s_5mpp_hillshade.tif outputs/ldem_87s_5mpp_hillshade
```

- `WAC_GLOBAL_P900S0000_100M.tif` is in Lunar South Polar projection (`IAU2000:30120`) and covers the full projection world-space, so its bounds and pixel resolution come directly from its metadata (`--extentworld -931100.000,931100.000,931100.000,-931100.000,100`).
  - _If your basemap does not cover the full world-space, compute the world-space bounds and resolution relative to your datasets._
- `ldem_87s_5mpp_hillshade.tif` covers only a small region of the same projection, so it reuses the same `--extentworld` values.

:::note
Only works if the configured zoom range (`-z 0-10`) encompasses the native zoom of the raster.
:::

## Digital Elevation Model Tiles

Generate Digital Elevation Model (DEM) tiles by encoding any 32-bit image data into the RGBA channels of a PNG. MMGIS uses this format for 3D terrain meshes and Data Layers.

**Requires:** `--dem` (note: `--dem` defaults `--tilesize` to `32`; `--extentworld` parses `ulx,uly,lrx,lry,pixel_resolution` even though `--help` prints `minx,maxx,miny,maxy`).

### Example

```bash
python gdal2customtiles.py -p raster --extentworld -4022404.001,4022036.893,4022036.893,-4022404.001,367.108150109358121 --dem inputdem.tif output_dir
```

### Notes

- Only 32-bit images can be tiled with `--dem`.
- Current `--dem` tiles do not seam-match tile edges (better for Data Layers and the Viewshed Tool, but not ideal for MMGIS' 3D Globe/LithoSphere). For seam-matched edges, use `legacy/gdal2customtiles.py` or `legacy/gdal2customtiles_py27.py`.
- Certain resampling methods can corrupt `--dem` results.
- To preserve `0` values without clashing with nodata (`0,0,0,0`), all `0` values are mapped to `2^31` (`2147483648`, RGBA `79,0,0,0`) and decoded back to `0` by MMGIS.

## Compositing Tiles

Adds the `near-composite` resampling algorithm, which uses nearest-neighbor resampling and overlays new tiles onto existing tiles in the output directory to accumulate or combine tilesets at the tile-image level. Run order and input extents determine overwrites.

### Example

```bash
python gdal2customtiles.py -r near-composite --srcnodata=-9999 --processes=40 --tilesize=128 --dem input_A.tif output_dir
python gdal2customtiles.py -r near-composite --srcnodata=-9999 --processes=40 --tilesize=128 --dem input_B.tif output_dir
```

:::note
Nodata values are treated as transparent and will not overwrite existing pixels in the output tile images.
:::
