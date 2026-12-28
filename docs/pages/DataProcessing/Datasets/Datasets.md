---
title: Tabular & Datasets
slug: data-processing/datasets
sidebar:
  order: 8
description: "Prepare CSV tables for MMGIS Datasets (wired via variables.datasetLinks), generate legend.csv files, and build quantized colormaps."
---

Prepare non-spatial tabular data, legends, and color lookup tables for [Datasets](/MMGIS/configure/managers/datasets/), [Legend Tool](/MMGIS/tools/legend/), and scientific chart tools.

## 1. CSV Tables for MMGIS Datasets

MMGIS **Datasets** store queryable tabular rows in PostgreSQL (accessible via `/api/datasets/*` and linked onto layers via `variables.datasetLinks`):
- Export tables as UTF-8 **`.csv`** with a clean header row and no duplicate column names (Configure's Datasets upload UI accepts **`.csv` files only**).
- Include a consistent join key column (e.g. `target_name`, `sol`, or `sample_id`) matching a property on your Vector / VectorTile / Query / Model features.
- Upload via [Configure → Managers → Datasets](/MMGIS/configure/managers/datasets/) (or `/api/datasets/upload` with a Long-Term API Token).
- Wire the dataset onto a layer's **Raw Variables** using the **bare dataset name** (there is no `datasets:` URL prefix):

```json
{
  "datasetLinks": [
    {
      "prop": "target_name",
      "dataset": "my_dataset",
      "column": "target_name",
      "type": "none"
    }
  ]
}
```

## 2. Legends & Quantized Colormaps

- **`legend.csv`:** Wired via a layer's **Legend** field in Configure. Columns are `color,strokecolor,shape,value`, where valid `shape` values include `circle`, `square`, `rect`, `discreet` *(MMGIS's exact spelling for discrete swatches)*, `continuous`, an image filename, or a Material Design Icon (`mdi-*`) name.
- **Generating `legend.csv` from a DEM/raster:** Run [`rastertolegend.py`](/MMGIS/scripts/rastertolegend/) with a 3-column `R G B` GDAL color-relief file.
- **Quantized Matplotlib colormaps:** Run [`quantize_colormap.py`](/MMGIS/scripts/quantize-colormap/) to produce 11-decile GDAL color-relief `.txt` files (`val R G B A`). Note that its 4-column RGBA output must have the alpha column stripped before being passed to `rastertolegend.py`.
- **DrawTool geologic symbology:** MMGIS loads static JSON files from `src/essence/Basics/Layers_/LayerGeologic/{patterns,linework,symbols}.json`. See [`compileGeologic.js`](/MMGIS/scripts/compile-geologic/) for the internal pattern indexing helper.
