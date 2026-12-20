---
title: bulk_tiles.py
slug: scripts/bulk-tiles
sidebar:
  order: 3
description: "Batch-process directories of GeoTIFF rasters into tile pyramids, legends, and MMGIS layer JSON."
---

`auxiliary/bulk_tiles/bulk_tiles.py` batch-processes directories of input GeoTIFF rasters into tiles, legend CSVs, and optional MMGIS layer configuration JSON snippets.

## Prerequisites

Requires Python `lxml` (`pip install lxml`) and GDAL CLI tools (`gdaldem`, `gdal2tiles`) on `PATH`. An existing `-c COLORMAP_DIR` is required (missing colormap directories raise `UnboundLocalError`).

## Usage

```bash
python auxiliary/bulk_tiles/bulk_tiles.py [-h] [-c COLORMAP_DIR] [-d] [-i INPUT_DIR] [-j JSON_CONFIG] \
                     [-l LEGENDS_DIR] [-o OUTPUT_DIR] [-p PROCESS_DIR] \
                     [--prefix PREFIX]
```

## Options

| Flag | Description |
| --- | --- |
| `-c`, `--colormap_dir` | Directory containing colormaps. |
| `-d`, `--discrete` | Use discrete color values. |
| `-i`, `--input_dir` | Directory containing raw input GeoTIFF files. |
| `-j`, `--json_config` | If specified, outputs JSON layer configurations ready to copy into an MMGIS mission config. |
| `-l`, `--legends_dir` | Directory on disk to store generated legend CSV files. |
| `-o`, `--output_dir` | Directory on disk to store output tile files. |
| `-p`, `--process_dir` | Directory containing intermediate processed files. |
| `--prefix` | Process only files beginning with this prefix string. |
