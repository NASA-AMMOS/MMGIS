---
title: rastertolegend.py
slug: scripts/rastertolegend
sidebar:
  order: 6
description: "Generate a color-relief raster and MMGIS-compatible _legend.csv from a DEM and 3-column RGB color table."
---

`auxiliary/rastertolegend/rastertolegend.py` generates a color-relief raster (`<raster_stem>_<colorfile_stem><raster_ext>`) and an MMGIS-compatible legend CSV (`<raster_stem>_<colorfile_stem>_legend.csv`) from an input DEM and color relief table.

## Prerequisites

Requires Python `osgeo.gdal` bindings and the `gdaldem` CLI on `PATH`.

## Usage

```bash
python auxiliary/rastertolegend/rastertolegend.py input_dem.tif color_relief.txt [-discrete]
```

- Leaving the final argument blank invokes `gdaldem color-relief` with **GDAL's default linear interpolation** (expects percentage thresholds like `100%`, `50%`, `0%` in `color_relief.txt`).
- Passing `-discrete` passes `-nearest_color_entry` to `gdaldem` and supports absolute elevation thresholds.

## Color Relief Format

`color_relief.txt` must use **3-column `R G B`** lines (4-column `R G B A` lines — such as output from `quantize_colormap.py` — fail during hex conversion):

```text
100% 255 0 0
50% 255 255 0
0% 0 128 0
nv 0 0 0
```
