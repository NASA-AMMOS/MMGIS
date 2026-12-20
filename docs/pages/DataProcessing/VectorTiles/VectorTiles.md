---
title: Vector Tiles
slug: data-processing/vector-tiles
sidebar:
  order: 5
description: "Generate Mapbox Vector Tiles (MVT/PBF), resolve TileJSON endpoints, or serve live PostGIS vector tiles via TiPG for MMGIS."
---

Use [Vector Tile Layers](/MMGIS/configure/layers/vector-tile/) when rendering large vector datasets (hundreds of thousands to millions of features) that would be too heavy as raw GeoJSON.

## 1. Static MVT / `.pbf` Directories with `tippecanoe`

Generate a directory of uncompressed or gzipped Mapbox Vector Tiles (`.pbf`) directly from GeoJSON or `.ndgeojson`:

```bash
tippecanoe \
  -e output_mvt/ \
  --no-tile-compression \
  -Z 0 -z 14 \
  -l my_layer \
  input.geojson
```

- Use `--no-tile-compression` when serving tiles statically from `/Missions/<Mission>/Layers/<Layer>/` (unless your reverse proxy sets `Content-Encoding: gzip`).
- Point the MMGIS **Vector Tile** layer URL to `Layers/<Layer>/{z}/{x}/{y}.pbf`.

## 2. Dynamic PostGIS Vector Tiles via TiPG

With `WITH_TIPG=true` ([Adjacent Servers → TiPG](/MMGIS/adjacent-servers/tipg/)), PostGIS tables and GeoDatasets are exposed automatically as OGC Features and MVT vector tiles without pre-building `.pbf` files.

## 3. External TileJSON Providers

For third-party vector tile providers with versioned or rotating TileJSON URLs (such as OpenFreeMap), resolve the concrete `{z}/{x}/{y}` template with [`resolve-tile-url.js`](/MMGIS/scripts/resolve-tile-url/):

```bash
node auxiliary/resolve-tile-url/resolve-tile-url.js --info https://tiles.openfreemap.org/planet
```
