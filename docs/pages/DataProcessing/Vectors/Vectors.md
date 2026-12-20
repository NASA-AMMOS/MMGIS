---
title: Vectors & GeoDatasets
slug: data-processing/vectors
sidebar:
  order: 4
description: "Prepare GeoJSON, newline-delimited GeoJSON, Shapefiles, and GeoPackages for MMGIS Vector layers and PostgreSQL/PostGIS GeoDatasets."
---

Prepare point, line, and polygon vector data for [Vector Layers](/MMGIS/configure/layers/vector/) (static files) or [GeoDatasets](/MMGIS/configure/managers/geodatasets/) (PostGIS-backed queryable vector tables).

## 1. Convert Shapefiles, GeoPackages & KML to WGS84 GeoJSON

MMGIS expects GeoJSON coordinates in geographic longitude/latitude (`EPSG:4326`, or your mission's planetary geographic CRS):

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 -lco COORDINATE_PRECISION=6 output.geojson input.shp
```

- Keep coordinate precision reasonable (`6` decimal places ≈ 0.1 m on Earth) to shrink payload sizes.
- For per-feature MMGIS styling (`style` properties, annotations, icons), see [Enhanced GeoJSON](/MMGIS/configure/formats/enhanced-geojson/) and [Vector Styling](/MMGIS/configure/formats/vector-styling/).

## 2. Large Vector Files: `.ndgeojson` or GeoDatasets

For datasets with tens of thousands of features:
- **Newline-delimited GeoJSON:** Convert a `FeatureCollection` into `.ndgeojson` with [`geojson2ndgeojson.js`](/MMGIS/scripts/geojson2ndgeojson/) for streaming ingestion.
- **GeoDatasets (recommended for searchable/editable vectors):** Upload the GeoJSON via [Configure → Managers → GeoDatasets](/MMGIS/configure/managers/geodatasets/) or the [GeoDatasets API](/MMGIS/apis/geodatasets/), then reference it in any Vector layer with `geodatasets:<name>` (see [Layer URLs](/MMGIS/configure/formats/layer-urls/)).
- **Millions of features:** Generate MVT vector tiles instead — see [Vector Tiles](/MMGIS/data-processing/vector-tiles/).
