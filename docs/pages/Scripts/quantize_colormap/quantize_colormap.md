---
title: quantize_colormap.py
slug: scripts/quantize-colormap
sidebar:
  order: 5
description: "Generate quantized Matplotlib colormaps from GeoTIFF files."
---

`auxiliary/quantize_colormap/quantize_colormap.py` generates quantized Matplotlib colormaps from a GeoTIFF file or directory of GeoTIFFs.

## Usage

```bash
python quantize_colormap.py [-h] [-c COLORMAP] [-i INPUT] [-n NODATA] [-o OUTPUT_DIR] [-0] [-m]
```

## Options

| Flag | Description |
| --- | --- |
| `-c`, `--colormap` | Matplotlib colormap name to use. |
| `-i`, `--input` | Single GeoTIFF file or directory containing raw input GeoTIFFs. |
| `-n`, `--nodata` | Nodata value to exclude. |
| `-o`, `--output_dir` | Directory for generated colormap files. |
| `-0`, `--ignore_zeroes` | Ignore zero and negative values. |
| `-m`, `--ignore_min` | Ignore the minimum value. |
