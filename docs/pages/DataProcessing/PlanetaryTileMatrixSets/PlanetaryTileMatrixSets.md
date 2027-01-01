---
title: Dynamic COG & STAC in Planetary Projections
slug: data-processing/planetary-tilematrixsets
sidebar:
  order: 12
description: "How to serve Cloud-Optimized GeoTIFFs and STAC collections through TiTiler in a non-Mercator planetary projection using OGC TileMatrixSet presets, including coverage limits, false eastings, and the URL allowlist."
---

Instead of pre-cutting static tiles, MMGIS can have [TiTiler](/MMGIS/adjacent-servers/titiler/) reproject [COGs and STAC collections](/MMGIS/data-processing/stac-and-cog/) on the fly into a planetary **TileMatrixSet**. This page covers what you need to know beyond the Web Mercator case. It uses `MoonSouthPolarSphere` as the example.

## How It Fits Together

1. TiTiler ships planetary TileMatrixSets (`MoonSouthPolarSphere`, `MarsGeographicSphere`, ...). Each defines a CRS, an origin, and a resolution per zoom level.
2. The mission projection on the **Coordinates** tab must describe **exactly that grid**.
3. Each COG or STAC layer must have the **same** TileMatrixSet set.

Your source COG does not need to be in the TileMatrixSet's CRS. It needs a valid embedded CRS on the same body; TiTiler does the reprojection. A COG with no CRS returns `200` and is drawn misplaced, because its coordinates are taken as already being in the preset's CRS. A COG on a different body returns `500`.

## Inspect a Preset Before Committing to It

List and inspect presets from the running TiTiler:

```bash
curl -s http://localhost:8888/titiler/tileMatrixSets
curl -s http://localhost:8888/titiler/tileMatrixSets/MoonSouthPolarSphere
```

From the response, note:

- `crs`: the projection, including any **false easting/northing**.
- `tileMatrices[0].pointOfOrigin`: the upper-left corner of the grid.
- `tileMatrices[0].cellSize`: meters per pixel at zoom 0.
- The `AREA` and `BBOX` in the CRS: the latitudes the preset is declared for.

### Which preset variant to choose

| Variant | Advice |
| --- | --- |
| `...Sphere` | The default choice. Seven Mars and Moon presets aligned in testing. |
| `...Ographic` | Works when the Proj4 String carries the ellipsoid (Mars: `+a=3396190 +b=3376200`). |
| `...NorthPolarOcentric`, `...SouthPolarOcentric` | Avoid. Tiles were `404` or misplaced; the pole sits on or outside the grid edge. |
| `...Coalesced` | Avoid. Tiles return `200` but imagery is misplaced. |

A wrong preset of the same body (for example the north polar preset for south polar data) fails silently: every tile is `200` and fully transparent.

### Coverage is limited

Polar presets cover only the polar cap. `MoonSouthPolarSphere` spans about 566 km on a side and is declared for latitudes from the pole to about 80.7°S. Tile requests for data that lies wholly outside the grid return `404` with `Tile(...) is outside bounds`. If you need a wider area (for example to 60°S), use [static tiles with your own extent](/MMGIS/data-processing/planetary-projections/) instead.

### Polar presets use a false easting and northing

`MoonSouthPolarSphere` and `MoonNorthPolarSphere` place the pole at `(200000, 200000)`, not `(0, 0)`. The offset differs by body (the Mars polar presets use `400000`), so read it from the `crs`. The mission PROJ string must include the same offsets:

```text
+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=200000 +y_0=200000 +a=1737400 +b=1737400 +units=m +no_defs
```

### Do not mix a preset with static tiles on another grid

A preset grid and a static tileset made with your own `--extentworld` (typically centered on `0, 0`) are two different grids. A mission has one grid, so pick one approach per mission, or cut the static tiles on the preset grid as shown next.

### Static tiles on a preset grid

Static tiles can share a preset's grid, so static and COG layers can be mixed in one mission.

1. Pick the static tileset's native zoom `z`. Its pixel size is `RES = cellSize ÷ 2^z`.
2. Warp the raster into the preset's projection, including the false easting, on the preset's extent.
3. Tile with the preset's corners as `--extentworld`.

```bash
# MarsNorthPolarSphere, native zoom 3: 4419.417382415912 / 8
ULX=-159927.5629742816; ULY=965685.4249492367
LRX=971443.2869241918;  LRY=-165685.42494923668
RES=552.427172801989
PROJ="+proj=stere +lat_0=90 +lon_0=0 +k=1 +x_0=400000 +y_0=400000 +R=3396190 +units=m +no_defs"

gdalwarp -t_srs "$PROJ" -te $ULX $LRY $LRX $ULY -tr $RES $RES input.tif on_grid.tif

python auxiliary/gdal2customtiles/gdal2customtiles.py -p raster \
  --extentworld $ULX,$ULY,$LRX,$LRY,$RES \
  on_grid.tif Missions/MyMission/Layers/basemap
```

4. Add it as a Tile layer with Tile Format `tms` and **Maximum Native Zoom** `z`.
5. Check `tilemapresource.xml`: zoom 0 `units-per-pixel` must equal the preset's `cellSize`.

For an inset, warp only its own area with edges on the grid, keep the same four corners, and use its own pixel size as the fifth value.

Geographic and equidistant cylindrical presets are two tiles wide at zoom 0, but `gdal2customtiles.py` starts from a single tile, so its zoom 1 is the preset's zoom 0. Delete folder `0` and shift the rest down by one. Mercator and polar presets need no renaming.

```bash
cd Missions/MyMission/Layers/basemap
rm -r 0; for z in 1 2 3 4; do mv $z $((z-1)); done
```

:::caution
Keep the mission's **Origin Y** at the preset's top edge. **Auto-Populate Projection Fields** from the static tileset's `tilemapresource.xml` sets it to the bottom edge; static tiles still align, but COG requests then use negative row numbers and nothing lines up.
:::

## Configure the Mission

On the **Coordinates** tab, select the TileMatrixSet and click **Load from TileMatrixSet**, then **check every populated field** against the preset:

| Field | Expected for `MoonSouthPolarSphere` |
| --- | --- |
| Proj4 String | Polar stereographic with `+x_0=200000 +y_0=200000` (above) |
| Origin | `-79963.7814871418`, `482842.7124746194` |
| Zoom level / units per pixel | `0` / `2209.708691207964` |
| Bounds | The preset square in meters: min `-79963.78, -82842.71`, max `485721.64, 482842.71` |

Verified values for other presets. Each row aligned for COG Tile, COG Data, and STAC layers. Zoom level is `0` in every row, and bounds are `min X, min Y, max X, max Y`.

| Preset | Proj4 String | Origin X, Y | Units per pixel | Bounds |
| --- | --- | --- | --- | --- |
| `MarsGeographicSphere` | `+proj=longlat +a=3396190 +b=3396190 +no_defs` | `-180, 90` | `0.703125` | `-180, -90, 180, 90` |
| `MarsEquidistantCylindricalSphere` | `+proj=eqc +lat_ts=0 +lat_0=0 +lon_0=0 +x_0=0 +y_0=0 +a=3396190 +b=3396190 +units=m +no_defs` | `-10669445.554195119, 5334722.7770975595` | `41677.521696074684` | `-10669445.554195119, -5334722.7770975595, 10669445.554195119, 5334722.7770975595` |
| `MarsMercatorSphere`, `MarsWebMercatorSphere` | `+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +a=3396190 +b=3396190 +units=m +no_defs` | `-10669445.554195119, 10669445.554195119` | `83355.04339214937` | `-10669445.554195119, -10669445.554195119, 10669445.554195119, 10669445.554195119` |
| `MarsNorthPolarSphere` | `+proj=stere +lat_0=90 +lon_0=0 +k=1 +x_0=400000 +y_0=400000 +a=3396190 +b=3396190 +units=m +no_defs` | `-159927.5629742816, 965685.4249492367` | `4419.417382415912` | `-159927.5629742816, -165685.42494923668, 971443.2869241918, 965685.4249492367` |
| `MoonNorthPolarSphere` | `+proj=stere +lat_0=90 +lon_0=0 +k=1 +x_0=200000 +y_0=200000 +a=1737400 +b=1737400 +units=m +no_defs` | `-79963.7814871418, 482842.7124746194` | `2209.708691207964` | `-79963.7814871418, -82842.71247461939, 485721.643462097, 482842.7124746194` |

For any other preset, use `tileMatrices[0]`: `min X = origin X`, `max Y = origin Y`, `max X = origin X + cellSize × 256 × matrixWidth`, and `min Y = origin Y − cellSize × 256 × matrixHeight`. Copy the origin from the preset rather than computing it from the false easting; polar grids are not exactly centered on the pole.

:::caution[Known issue: projected presets load as geographic]
**Load from TileMatrixSet** currently fills a `+proj=longlat` string and `-180/-90/180/90` bounds for projected presets (polar stereographic, Mercator, Web Mercator, equidistant cylindrical), and does not apply the false easting. Saved as loaded, vectors collapse onto one spot and imagery is drawn at the wrong scale. Geographic presets such as `MoonGeographicSphere` load correctly. Until this is fixed, correct the Proj4 String and Bounds by hand as shown above. Origin and units per pixel are loaded correctly.

Presets ending in `Ocentric` load a projected string, but it is still wrong: the false easting is missing and the bounds are centered on `0, 0`. All ellipsoidal presets lose their flattening (`+b` is set equal to `+a`).
:::

The button also overwrites both planet radii on the **Home** tab with the preset's sphere radius and writes `PLANETARY:<preset>` into **EPSG Code**. Nothing is stored until you save the mission, so reloading the page discards a bad load.

## Configure the Layer

On a [Tile](/MMGIS/configure/layers/tile/) layer:

- **Source Type:** `COG`, with a URL such as `Data/hillshade.tif`.
- **Tile Matrix Set:** the same preset as the mission. Left empty, the layer requests `WebMercatorQuad`.
- **Tile Format:** `wmts`, or turn on **Use TiTiler**, which forces XYZ ordering whatever Tile Format says. With Use TiTiler off and `tms` selected, the tile rows are drawn in swapped positions.
- **Maximum Native Zoom:** `curl -s "http://localhost:8888/titiler/cog/<preset>/tilejson.json?url=<path>"` returns a `maxzoom` that is a good starting value. The map stops at zoom 20 even when a preset defines more levels.

**Apply to TiTiler Layers** on the Coordinates tab sets the selected TileMatrixSet on COG Tile layers, and on STAC Tile layers whose URL starts with `stac-collection:`. It skips Data layers, and STAC layers where you chose `stac-collection` as the Source Type and entered only the collection name; those then draw in the wrong place with no error. Check that the number of layers in the confirmation message is what you expect, set **Tile Matrix Set** by hand on any that were skipped, then save.

[Data](/MMGIS/configure/layers/data/) layers also read a `tileMatrixSet` value for COG sources, but the Data layer form has no field for it and **Apply to TiTiler Layers** skips Data layers. Add `"tileMatrixSet": "MoonSouthPolarSphere"` to the layer in the mission's configuration JSON; otherwise the Data layer requests `WebMercatorQuad`. On the **Home** tab, download the current configuration JSON, add the line next to `demtileurl`, and upload it again. The value survives later saves in Configure and also works for Data layers with a STAC source.

:::caution[Polar COG Data layers draw one flat color]
In polar presets, a Data layer with the Colorize shader drew a single color, because its automatic range stayed at `0`/`0`. Geographic and Mercator presets were fine. In the map's Layers tool, open the layer's settings, set **Dynamic** to **Off** under Data Shader, and enter **Min Value** and **Max Value**. There is no Configure field for these, so each user must do it.
:::

### Remote COGs

- With the sample allowlist only `https://` URLs are accepted; `http://`, `s3://`, and `/vsicurl/` URLs return `403`.
- On a COG Tile layer the URL is not encoded, so a signed URL with several query parameters loses everything after the first `&`.
- TiTiler tiles are sent with `cache-control: public, max-age=3600`. After you overwrite a COG in place, browsers can keep showing old tiles for up to an hour. Clear the cache or give the new file a new name.

### Identifier on non-Earth COGs

The Identifier tool's point query on a non-Earth COG fails with `Cannot find coordinate operations from 'EPSG:4326'` and shows no value. Setting `PROJ_IGNORE_CELESTIAL_BODY=YES` in `adjacent-servers/titiler/.env` fixed the query in testing. With that variable set, a COG layer with no Tile Matrix Set draws misplaced imagery instead of returning `500`, so set the Tile Matrix Set on every layer first.

### 3D Globe

COG Tile layers do not draw on the 3D Globe. Vectors, STAC collection layers, and static tiles cut on the preset grid do. If users need the Globe, use a STAC collection layer or add a [static basemap on the preset grid](#static-tiles-on-a-preset-grid).

### STAC collections

A STAC [Tile](/MMGIS/configure/layers/tile/) layer (`stac-collection:<collection>`) takes the same **Tile Matrix Set**. Two extra steps are needed when the items are in a non-Earth CRS, because PROJ refuses to transform between celestial bodies:

- `create-stac-items.py` fails with `Cannot find coordinate operations from ... to 'EPSG:4326'`. Run it with `PROJ_IGNORE_CELESTIAL_BODY=YES` set in the environment.
- TiTiler-pgSTAC returns `500` with the same message for every tile. Set `PROJ_IGNORE_CELESTIAL_BODY=YES` for TiTiler-pgSTAC:
  - **Non-Docker:** add it on its own line in `adjacent-servers/titiler-pgstac/.env` and restart MMGIS, which starts the adjacent servers. The example file has no newline at the end, so appending with `echo ... >>` joins it to the `TILEMATRIXSET_DIRECTORY` line and breaks both settings.
  - **Docker:** add it under `environment:` of the `titiler-pgstac` service in `docker-compose.yml`, then run `docker compose up -d titiler-pgstac`.

The item's `href` must be a path TiTiler-pgSTAC can open, so rewrite the path when ingesting. The collection must already exist.

```bash
# Non-Docker, from the repository root
PROJ_IGNORE_CELESTIAL_BODY=YES python auxiliary/stac/create-stac-items/create-stac-items.py \
  http://localhost:8888 <token> <collection> Missions/MyMission/Data/image.tif \
  -u -rm Missions/ -rp ../../Missions/

# Docker, from the host
PROJ_IGNORE_CELESTIAL_BODY=YES python auxiliary/stac/create-stac-items/create-stac-items.py \
  http://localhost:8888 <token> <collection> /host/path/Missions/MyMission/Data/image.tif \
  -u -rm /host/path/Missions/ -rp /Missions/
```

Other STAC setup errors:

- `422` listing only the built-in TileMatrixSet ids: TiTiler-pgSTAC did not load the planetary presets. Check the `TILEMATRIXSET_DIRECTORY` line in its `.env`.
- "Error occurred while trying to proxy" on `/stac`: the database user and password in `adjacent-servers/stac/.env` and `adjacent-servers/titiler-pgstac/.env` are empty.

## Allow TiTiler to Read Local Mission Files

`TITILER_ALLOWED_URL_PATTERNS` must match the path MMGIS sends to TiTiler for a mission-relative COG. That path differs by install type:

| Install | Path sent to TiTiler | Pattern to include |
| --- | --- | --- |
| Docker | `/Missions/<mission>/...` | `"^/Missions/(?!.*\\.\\.).*$"` |
| Non-Docker (`npm start`) | `../../Missions/<mission>/...` | `"^\\.\\./\\.\\./Missions/(?!.*\\.\\.).*$"` |

The sample `.env` only includes the Docker pattern. On a non-Docker install, local COG layers return `403 Forbidden` until you add the second pattern and restart MMGIS. The MMGIS server reads this value at startup and checks the URL before passing the request on, so it belongs in the main `.env`, not in TiTiler's:

```bash
TITILER_ALLOWED_URL_PATTERNS='["^https://(?!.*\\.\\.)(?!.*\\x00).*$", "^/Missions/(?!.*\\.\\.).*$", "^\\.\\./\\.\\./Missions/(?!.*\\.\\.).*$"]'
```

Both rows of the table were verified, the Docker row in a running container. A path that passes the allowlist but does not exist (including `/Missions/...` on a non-Docker install) returns `500` with `No such file or directory`. Enter the COG as a plain mission-relative path with Source Type `COG`; do not prefix the URL with `COG:`.

See [ENVs](/MMGIS/setup/envs/#titiler_allowed_url_patterns).

## Verify

1. Request one tile directly and confirm `200` with image content:
   ```bash
   curl -s -o tile.png -w "%{http_code}\n" \
     "http://localhost:8888/titiler/cog/tiles/MoonSouthPolarSphere/1/0/0.png?url=<path as in the table above>"
   ```
2. Load a lon/lat GeoJSON of known features and confirm they sit on those features in the COG layer.

Problems? See [Projection Troubleshooting](/MMGIS/core-concepts/projection-troubleshooting/).
