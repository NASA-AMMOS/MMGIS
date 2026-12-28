---
title: DEMs & Elevation
slug: data-processing/dems
sidebar:
  order: 3
description: "Prepare float32 DEM GeoTIFFs into 32-bit RGBA PNG elevation tiles or dynamic COG/STAC DEMs for 3D Globe terrain, Data layers, Viewshed, Sightline, and Measure."
---

MMGIS consumes single-band floating-point Digital Elevation Models (DEMs) in three ways depending on the layer or tool:

| Consumer | Required DEM Format | Where Configured |
| --- | --- | --- |
| **3D Globe Terrain** & **[Viewshed Tool](/MMGIS/tools/viewshed/)** | **32-bit RGBA-encoded PNG tile pyramid** (`demtileurl`, decoded client-side via `F_.RGBAto32()`) — or `demparser: "tif"` on Tile layers | Tile/Data layer `DEM Tile URL` (`demtileurl`) or Viewshed `demtileurl` |
| **[Data Layers](/MMGIS/configure/layers/data/)** (WebGL shaders) | Static **32-bit RGBA PNG tiles**, OR dynamic **COG / STAC DEMs** via TiTiler (`demparser`: `npy` [default], `terrarium`, `terrainrgb`, `rgba`, `tif`) | Data layer `DEM Source Type` (`url`, `COG`, `stac-collection`) + `shader` Raw Variables |
| **[Measure Tool](/MMGIS/tools/measure/)**, **[Sightline Tool](/MMGIS/tools/sightline/)**, & **Utils GDAL API** | Raw **Float32 GeoTIFF / COG DEM** on disk (or GDAL [Remote Virtual Layer](/MMGIS/configure/formats/remote-virtual-layer/) `/vsicurl/` / `/vsis3/`) | Tool `dem` / `dems[]` path (Sightline also uses [SPICE kernels](/MMGIS/configure/spice/) and optionally legacy RGBA `data` tilesets) |

## 1. Prepare a Float32 GeoTIFF / COG DEM

Preserve floating-point vertical precision and set an explicit nodata value:

```bash
gdal_translate -ot Float32 -a_nodata -9999 -of COG -co COMPRESS=DEFLATE -co PREDICTOR=3 input_dem.tif dem_cog.tif
```

Place `dem_cog.tif` under `/Missions/<Mission>/Data/` for server-side tools (Measure, Sightline, Utils GDAL endpoints) or for dynamic `COG:` / `stac-collection:` Data layers.

## 2. Encode 32-Bit RGBA PNG DEM Tiles (Viewshed, Data Layers & Globe Terrain)

Use [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) with `--dem` to pack IEEE-754 float32 elevation into RGBA PNG tiles:

```bash
python auxiliary/gdal2customtiles/gdal2customtiles.py \
  --dem -p mercator -z 0-16 dem_cog.tif output_dem_tiles/
```

:::caution[Tile Size (`32px`) & LithoSphere Globe Seam-Matching]
- `--dem` defaults to `--tilesize=32` (32×32 px per tile, vs `256` for imagery).
- Current `gdal2customtiles.py --dem` tiles do **not** seam-match adjacent tile edges, which can show hairline cracks on the 3D Globe (LithoSphere). For seamless LithoSphere terrain tiles, use `auxiliary/gdal2customtiles/legacy/gdal2customtiles.py` (see [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/)).
:::

## 3. Generate a Matching Color Legend

To create a color-relief overlay and `legend.csv` from a DEM, use [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/). Note that [`quantize_colormap.py`](/MMGIS/scripts/quantize-colormap/) outputs 4-column `R G B A` files, whereas `rastertolegend.py` expects 3-column `R G B` color-relief files — strip the alpha column before passing a quantized colormap to `rastertolegend.py`.
