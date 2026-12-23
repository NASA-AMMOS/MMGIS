---
title: rasters2customtiles.py
slug: scripts/raster2customtiles
sidebar:
  order: 2
description: "Convenience wrapper around gdal2customtiles.py that translates input rasters into EPSG:4326."
---

`auxiliary/gdal2customtiles/rasters2customtiles.py` _(Python 3.10.5)_ is a convenience wrapper around [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) that translates input rasters into `EPSG:4326` and sets ground control points.

:::caution[Legacy Windows-Oriented Wrapper]
`rasters2customtiles.py` requires both `input_file` and `output` arguments, invokes `gdal2customtiles.py` relative to the current working directory, and passes a command string to `subprocess.Popen` without `shell=True` (which fails on Linux/macOS). Use [`gdal2customtiles.py`](/MMGIS/scripts/gdal2customtiles/) directly on all platforms.
:::

## Usage

```bash
cd auxiliary/gdal2customtiles
python rasters2customtiles.py [options] input_file output_dir
```

Run `python rasters2customtiles.py --help` to see all supported flags.
