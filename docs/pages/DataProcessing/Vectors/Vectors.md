---
title: Vectors & GeoDatasets
slug: data-processing/vectors
sidebar:
  order: 4
description: "Prepare GeoJSON, KML, newline-delimited GeoJSON, Shapefiles, and GeoPackages for MMGIS Vector layers and PostgreSQL/PostGIS GeoDatasets."
---

Prepare point, line, and polygon vector data for [Vector Layers](/MMGIS/configure/layers/vector/) (static files) or [GeoDatasets](/MMGIS/configure/managers/geodatasets/) (PostGIS-backed queryable vector tables).

## Which Vector Format Should I Pick?

| Dataset Size / Needs | Recommended Approach | Configure URL |
| --- | --- | --- |
| `< ~10,000` features, static file | **GeoJSON** (`.geojson`) or native **`.kml`** under `/Missions/<Mission>/Data/` | `Data/my_layer.geojson` or `Data/my_layer.kml` |
| Searchable, editable, temporal, or `10k–200k` features | **GeoDataset** (upload `.geojson` or `.ndgeojson` in Configure → GeoDatasets) | `geodatasets:<name>` |
| `> ~100,000` features / high-density geometries | **Vector Tiles** (native `geodatasets:<name>` MVT or `tippecanoe` `.pbf`) | See [Vector Tiles](/MMGIS/data-processing/vector-tiles/) |

## 1. Convert Shapefiles & GeoPackages to WGS84 GeoJSON

MMGIS expects GeoJSON coordinates in geographic longitude/latitude (`EPSG:4326`, or your mission's planetary geographic CRS). Note that **`.kml` files are natively auto-converted on load** by Vector layers — no pre-conversion is required.

For Shapefiles, GeoPackages, or other OGR formats (`apt install gdal-bin` / `brew install gdal`):

```bash
ogr2ogr -f GeoJSON -t_srs EPSG:4326 -lco COORDINATE_PRECISION=6 output.geojson input.shp
```

- Keep coordinate precision reasonable (`6` decimal places ≈ 0.1 m on Earth) to shrink payload sizes.
- For per-feature MMGIS styling (`style` properties, annotations, icons), see [Enhanced GeoJSON](/MMGIS/configure/formats/enhanced-geojson/) and [Vector Styling](/MMGIS/configure/formats/vector-styling/).

## 2. Large Vector Files: GeoDatasets & `.ndgeojson`

:::note[Where `.ndgeojson` Is Used]
Static **Vector** layer URLs only parse standard GeoJSON `FeatureCollection` (or `.kml`) — they do **not** stream `.ndgeojson`. Use `.ndgeojson` when uploading large files into **Configure → Managers → GeoDatasets** (or feeding `tippecanoe`).
:::

Convert a large GeoJSON `FeatureCollection` to newline-delimited GeoJSON using either GDAL or MMGIS's bundled script:

```bash
# Option A: GDAL (zero Node.js dependencies)
ogr2ogr -of GeoJSONSeq output.ndgeojson input.geojson

# Option B: Bundled Node.js helper
node auxiliary/geojson2ndgeojson/geojson2ndgeojson.js input.geojson
```

Upload the `.geojson` or `.ndgeojson` file via [Configure → Managers → GeoDatasets](/MMGIS/configure/managers/geodatasets/) or the [GeoDatasets API](/MMGIS/apis/geodatasets/), then reference it in any Vector (or Vector Tile) layer with `geodatasets:<name>` (see [Layer URLs](/MMGIS/configure/formats/layer-urls/)).
