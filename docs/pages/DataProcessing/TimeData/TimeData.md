---
title: Time-Enabled Data
slug: data-processing/time
sidebar:
  order: 10
description: "Prepare time-indexed tile pyramids, temporal GeoJSON/GeoDatasets, and time-stamped STAC collections for MMGIS Time Control."
---

MMGIS's [Time Control](/MMGIS/configure/tabs/time/) filters layers across time using three data patterns depending on whether your dataset is static tiles, vectors, or dynamic STAC imagery.

## 1. Static Time-Indexed Tile Pyramids (`/{t}/`)

Organize pre-rendered tile pyramids into ISO-8601 UTC timestamp directories (replacing colons `:` with underscores `_`):

```text
Missions/<Mission>/Layers/DustStorm/
├── 2026-01-01T00_00_00Z/{z}/{x}/{y}.png
├── 2026-01-02T00_00_00Z/{z}/{x}/{y}.png
└── 2026-01-03T00_00_00Z/{z}/{x}/{y}.png
```

Point a **Tile** layer's URL at `Layers/DustStorm/{t}/{z}/{x}/{y}.png` and enable **Time** on the layer in Configure. Range directories (`<start>-to-<end>`) and tag suffixes (`--Tag`) are also supported — see [Configure → Formats → Time Tiles](/MMGIS/configure/formats/time-tiles/).

## 2. Temporal Vectors & GeoDatasets

- **Local Vector GeoJSON:** Add an ISO-8601 timestamp string (e.g. `"2026-01-15T12:00:00Z"`) or Unix epoch milliseconds property on each feature, then set **Time Type = `Local`** and configure the **Start / End Time Property** in Configure.
- **GeoDatasets:** Store start/end timestamps as feature properties in your uploaded `.geojson`/`.ndgeojson` so MMGIS can filter features server-side over time windows.

## 3. Temporal STAC Collections (Dynamic Time-Series Rasters)

For multi-date satellite/orbital COGs, ingest items with timestamps using [`create-stac-items.py`](/MMGIS/scripts/create-stac-items/) (`--time_from_fn`, matching the full filename including `.tif`, e.g. `--time_from_fn "scene_%Y%m%d.tif"`):

```bash
python auxiliary/stac/create-stac-items/create-stac-items.py \
  "http://localhost:8888" <mmgis_token> <collection_id> /path/to/cogs \
  --upsert --time_from_fn "scene_%Y%m%d.tif" \
  --path_remove /host/path/to/MMGIS/ --path_replace_with /
```

Wire the collection to a **Tile** layer (`Source Type = stac-collection`) and enable **Time** on the layer. Both Time Control scrubbing and the [Identifier Tool](/MMGIS/tools/identifier/) STAC Time Series chart work directly on `stac-collection:` layers.
