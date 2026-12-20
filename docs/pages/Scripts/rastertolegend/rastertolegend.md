---
title: rastertolegend.py
slug: scripts/rastertolegend
sidebar:
  order: 6
description: "Generate a color-relief raster and MMGIS-compatible legend.csv from a DEM and color table."
---

`auxiliary/rastertolegend/rastertolegend.py` generates a color-relief raster (`inputCR.ext`) and an MMGIS-compatible `legend.csv` from an input DEM and color relief table.

## Usage

```bash
python rastertolegend.py input_dem color_relief.txt [-discrete]
```

- Leaving the final argument blank uses `exact_color_entry` interpolation.
- Passing `-discrete` switches to `nearest_color_entry`.

## Color Relief Format

`color_relief.txt` maps elevation percentages to `R G B` (and `nv` for nodata `R G B A`):

```text
100% 255 0 0
50% 255 255 0
0% 0 128 0
nv 0 0 0 0
```
