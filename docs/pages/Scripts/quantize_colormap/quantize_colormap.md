---
title: quantize_colormap.py
slug: scripts/quantize-colormap
sidebar:
  order: 5
description: "Generate 11-decile quantized Matplotlib GDAL color-relief .txt files (val R G B A) from GeoTIFFs."
---

`auxiliary/quantize_colormap/quantize_colormap.py` computes 11 deciles (`100%, 90%, ..., 10%, min`) from a GeoTIFF (or directory of GeoTIFFs) and writes GDAL color-relief `.txt` files (`val R G B A`).

## Prerequisites

Requires Python `osgeo.gdal`, `matplotlib`, and `numpy`. The output directory (`-o`) must already exist before running.

## Usage

```bash
python auxiliary/quantize_colormap/quantize_colormap.py [-h] [-c COLORMAP] [-i INPUT] [-n NODATA] [-o OUTPUT_DIR] [-0] [-m]
```

## Options

| Flag | Default | Description |
| --- | --- | --- |
| `-c`, `--colormap` | `viridis` | Matplotlib colormap name to use. |
| `-i`, `--input` | `Raw/` | Single GeoTIFF file or directory of GeoTIFFs (**directories must end with a trailing `/`** or 0 files are matched). |
| `-n`, `--nodata` | `nv` | Appends a transparent `0 0 0 0` entry at this value if `<= min` (use `-n=-9999` for negative numbers). Does **not** filter nodata from percentile calculations — use `-m` or `-0` to exclude nodata values. |
| `-o`, `--output_dir` | `Colormaps/` | Pre-existing directory for generated `.txt` colormap files. |
| `-0`, `--ignore_zeroes` | `false` | Exclude zero and negative values from percentile calculation. |
| `-m`, `--ignore_min` | `false` | Exclude the minimum value (useful when nodata is the lowest value). |

:::note
`quantize_colormap.py` writes 4-column `R G B A` entries; strip the alpha column before passing its output to [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/).
:::
