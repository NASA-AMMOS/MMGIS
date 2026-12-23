---
title: create-stac-items.py
slug: scripts/create-stac-items
sidebar:
  order: 10
description: "Generate STAC Item JSONs from COGs/GeoTIFFs and bulk-ingest them into an MMGIS STAC collection."
---

`auxiliary/stac/create-stac-items/create-stac-items.py` extracts geospatial and temporal metadata from `.tif` / COG files using `rio-stac`, optionally rewrites internal asset paths for TiTiler and fixes antimeridian crossings, and bulk-uploads items to `/stac/collections/<collection_id>/bulk_items` (or writes them to a JSON file).

## Prerequisites

```bash
pip install requests rio-stac antimeridian
```

## Usage

```bash
# Bulk-upsert COGs into an existing MMGIS STAC collection
python auxiliary/stac/create-stac-items/create-stac-items.py \
  "http://localhost:8888" <mmgis_token> <collection_id> /path/to/COGs \
  --upsert --path_remove /local/prefix/ --path_replace_with /

# Write generated STAC items to a local JSON file instead of POSTing
python auxiliary/stac/create-stac-items/create-stac-items.py \
  "http://localhost:8888" <mmgis_token> <collection_id> /path/to/COGs \
  --output-file output.json --path_remove /local/path/ --path_replace_with /production/path/
```

## Arguments & Flags

| Argument / Flag | Description |
| --- | --- |
| `mmgis_url` | Base URL of the MMGIS server (e.g. `http://localhost:8888`). |
| `mmgis_token` | MMGIS Long-Term API Token authorized for STAC writes. |
| `collection_id` | Target pre-existing STAC collection ID. |
| `file_or_folder_path` | Path to a single `.tif` file or a directory of `.tif` files. |
| `-rm`, `--path_remove` | Prefix of the local file path to strip so asset `href` matches what TiTiler sees internally. |
| `-rp`, `--path_replace_with` | Replacement string used in place of `--path_remove` (defaults to `""`). |
| `-u`, `--upsert` | Allow overwriting existing STAC items with the same ID. |
| `-t`, `--time_from_fn` | Python `strptime` format matching the **entire filename including `.tif`** (e.g. `scene_%Y%m%d.tif`). |
| `-a`, `--fix_antimeridian` | Split/fix geometries that cross the ±180° antimeridian using `antimeridian` (use `create-stac-items2.py` in the same folder if you need corrected antimeridian `bbox` bounds). |
| `-r`, `--regex` | Present in `--help` but currently unimplemented for folder filtering. |
| `-o`, `--output-file` | Save generated STAC items to a JSON file instead of POSTing (all 4 positional arguments are still required). |

See [STAC & COG Processing](/MMGIS/data-processing/stac-and-cog/) and [STAC Manager](/MMGIS/configure/managers/stac/) for collection setup.
