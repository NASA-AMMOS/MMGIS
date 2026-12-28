---
title: tifs2cogs.py
slug: scripts/tifs2cogs
sidebar:
  order: 9
description: "Batch-convert a directory of GeoTIFF files into Cloud-Optimized GeoTIFFs (COGs) with rio-cogeo."
---

`auxiliary/stac/tifs2cogs/tifs2cogs.py` batch-converts all `.tif` files in an input folder into deflate-compressed Cloud-Optimized GeoTIFFs (`*-cog.tif`) using `rio-cogeo` (`GDAL_NUM_THREADS=ALL_CPUS`, `BIGTIFF=IF_SAFER`, internal mask, and 128px overview block size).

## Prerequisites

```bash
pip install rio-cogeo
```

## Usage

```bash
python auxiliary/stac/tifs2cogs/tifs2cogs.py <input_folder> <output_folder>
```

| Argument | Description |
| --- | --- |
| `input_folder` | Directory containing source `.tif` rasters. |
| `output_folder` | Destination directory where `<name>-cog.tif` outputs are written (created automatically if missing). |

:::caution[Avoid `"tif"` in `output_folder` Path]
`tifs2cogs.py` builds output paths via `re.sub('.tif', '-cog.tif', full_path)` (case-insensitive) and only scans `.tif` files (not `.tiff`). Avoid naming `output_folder` with the substring `tif` (e.g. `my_tifs_out`), or outputs will be written into a mangled sibling directory (`my-cog.tifs_out`).
:::

See [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/) for the full COG → STAC → TiTiler workflow.
