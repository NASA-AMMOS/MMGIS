---
title: Tabular & Datasets
slug: data-processing/datasets
sidebar:
  order: 8
description: "Prepare CSV/JSON tables for MMGIS Datasets, generate legend.csv files, and build quantized colormaps."
---

Prepare non-spatial tabular data, legends, and color lookup tables for [Datasets](/MMGIS/configure/managers/datasets/), [Legend Tool](/MMGIS/tools/legend/), and scientific chart tools.

## 1. CSV / JSON Tables for MMGIS Datasets

MMGIS **Datasets** store queryable tabular rows in PostgreSQL (accessible via `/api/datasets/*` and `datasets:<name>` URLs):
- Export tables as UTF-8 **CSV** (with a clean header row and no duplicate column names) or an array of flat **JSON** objects.
- Include a consistent join key column (e.g. `target_name`, `sol`, or `sample_id`) matching the corresponding property on your GeoJSON/GeoDataset features.
- Upload via [Configure → Managers → Datasets](/MMGIS/configure/managers/datasets/) (or the Datasets backend API).

## 2. Legends & Quantized Colormaps

- **`legend.csv` from a DEM/raster:** Run [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/) to generate both a color-relief raster and an MMGIS-ready `legend.csv` (color, strokecolor, shape, value).
- **Quantized Matplotlib colormaps:** Run [`quantize_colormap.py`](/MMGIS/scripts/quantize-colormap/) to produce discrete color ramps scaled to your GeoTIFF's min/max values.
- **DrawTool geologic symbology:** Compile custom FGDC pattern SVGs into `geologic.json` with [`compileGeologic.js`](/MMGIS/scripts/compile-geologic/).
