---
title: Vector Tiles
slug: data-processing/vector-tiles
sidebar:
  order: 5
description: "Serve PostGIS MVT tiles natively via geodatasets:, generate static Mapbox Vector Tiles with tippecanoe, resolve TileJSON endpoints, or connect TiPG."
---

Use [Vector Tile Layers](/MMGIS/configure/layers/vector-tile/) when rendering large vector datasets (hundreds of thousands to millions of features) that would be too heavy as raw GeoJSON.

## 1. Native PostGIS MVT via GeoDatasets (Easiest — Zero Extra Services)

MMGIS natively serves Mapbox Vector Tiles (`ST_AsMVTGeom`) directly from any uploaded GeoDataset without requiring TiPG or `tippecanoe`:
1. Upload your `.geojson` or `.ndgeojson` in [Configure → Managers → GeoDatasets](/MMGIS/configure/managers/geodatasets/).
2. Create a **Vector Tile** layer and set its **URL** to `geodatasets:<name>` (rewritten internally to `/api/geodatasets/get?layer=<name>&type=mvt&x={x}&y={y}&z={z}`).

## 2. Static MVT / `.pbf` Directories with `tippecanoe`

Install `tippecanoe` (`brew install tippecanoe` or build from source) and generate a directory of uncompressed Mapbox Vector Tiles (`.pbf` / `.mvt`, XYZ north-down Y order):

```bash
tippecanoe \
  -e output_mvt/ \
  --no-tile-compression \
  -Z 0 -z 14 \
  -l my_layer \
  input.geojson
```

- Use `--no-tile-compression` when serving statically from `/Missions/<Mission>/Layers/<Layer>/` (unless your reverse proxy sets `Content-Encoding: gzip`).
- Point the **Vector Tile** layer URL to `Layers/<Layer>/{z}/{x}/{y}.pbf` (or `.mvt`).
- **Required Styling (`style.vtLayer`, `vtId`, `vtKey`):** Any MVT sublayer not explicitly listed in `style.vtLayer` renders invisible (`HIDDEN_STYLE`). In Configure, set **Vector Tile Feature Unique Id Key** (`vtId`) and add `style.vtLayer` in Raw Variables:

```json
{
  "vtId": "id",
  "vtKey": "name",
  "style": {
    "vtLayer": {
      "my_layer": {
        "fillColor": "#6366f1",
        "fillOpacity": 0.4,
        "color": "#a5b4fc",
        "weight": 1
      }
    }
  }
}
```

- **3D Extrusion:** Set `extrudeHeightProperty` on the layer to extrude polygon features by a numeric height attribute on the 3D Globe.
- **Point Geometry Caveat:** For dense point MVT tilesets that trigger renderer issues, buffer points into tiny polygons or serve via a GeoDataset.

## 3. External PostGIS Vector Tiles via TiPG

With `WITH_TIPG=true` ([Adjacent Servers → TiPG](/MMGIS/adjacent-servers/tipg/)), TiPG exposes PostGIS tables in its configured database as OGC Features and MVT vector tiles. Note that by default `docker-compose.sample.yml` sets TiPG's `POSTGRES_DBNAME=mmgis-stac` (not MMGIS's main `DB_NAME` where GeoDatasets live); point `POSTGRES_DBNAME` at your target PostGIS database if serving custom tables via TiPG.

## 4. External TileJSON Providers

For third-party vector tile providers with versioned or rotating TileJSON URLs (such as OpenFreeMap), resolve the concrete `{z}/{x}/{y}` template with [`resolve-tile-url.js`](/MMGIS/scripts/resolve-tile-url/):

```bash
node auxiliary/resolve-tile-url/resolve-tile-url.js --info https://tiles.openfreemap.org/planet
```
