---
title: Time Control & Temporal Data
slug: core-concepts/time-control
sidebar:
  order: 7
description: "How MMGIS's mission-wide TimeControl timeline and OperationsClock drive temporal tile pyramids, vectors, PostGIS GeoDatasets, and STAC collections."
---

Planetary and Earth science operations unfold over time as well as space. MMGIS provides a mission-wide **TimeControl** state (`startTime`, `endTime`, and `currentTime`) paired with the optional **OperationsClock** component so operators can scrub, filter, and animate multi-temporal datasets in sync.

## How Time State Works

- **Global Time Window:** `TimeControl` maintains an active start/end time range (fixed UTC timestamps or relative rolling windows) and optional live/follow refresh. Per-mission defaults and UI visibility are configured under [Configure → Tabs](/MMGIS/configure/tabs/) (**Time** tab).
- **OperationsClock:** The [OperationsClock](/MMGIS/plugins/components/operations-clock/) component provides a configurable interval-based time-range bar (`-2`, `-1 week`, `today`, `+1 week`, `+2`, plus a date picker) for quick operational time navigation.
- **Shareable Time State:** Active time bounds serialize directly into [Deep Links](/MMGIS/miscellaneous/deep-linking/) (`startTime`, `endTime`) so shared URLs open to the exact temporal slice.

## Three Temporal Layer Patterns

Layers opt into `TimeControl` using one of three patterns depending on their data source:

| Pattern | How It Works | Best For |
| --- | --- | --- |
| **Time-Indexed Tile Pyramids** | Tile URLs embed `{starttime}` / `{endtime}` placeholders (or range folders and tag suffixes) to swap pre-baked tilesets as the timeline moves. | Baked planetary/Earth basemaps and orbital observation snapshots. See [Time Tiles](/MMGIS/configure/formats/time-tiles/). |
| **Temporal Vectors & GeoDatasets** | Vector features filter client-side by start/end timestamp properties, or server-side via PostGIS `geodatasets:` time-window queries. | Rover traverses, event catalogs, spacecraft tracks, and sensor footprints. |
| **Temporal STAC Collections** | Dynamic STAC / COG layers query `stac-fastapi` and `TiTiler-pgSTAC` for items intersecting the active window — enabling live time-filtered mosaics, [Identifier](/MMGIS/tools/identifier/) time-series plots, and [Animation](/MMGIS/tools/animation/) frame export. | Large satellite archives and recurring Earth/planetary raster acquisitions. |

## Further Reading

- [Time-Enabled Data Processing](/MMGIS/data-processing/time/) — step-by-step guide to preparing temporal rasters, vectors, and STAC items.
- [Time Tiles Format](/MMGIS/configure/formats/time-tiles/) — URL templates, ISO-8601 formatting, and range-matching rules.
