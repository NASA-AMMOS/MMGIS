---
title: Projection Troubleshooting
slug: core-concepts/projection-troubleshooting
sidebar:
  order: 11
description: "Symptoms, causes, and fixes for common problems when running MMGIS in a custom or planetary projection: blank maps, misplaced vectors, missing tiles, TiTiler 403s, and misaligned layers."
---

Symptoms seen when setting up a [custom projection](/MMGIS/miscellaneous/custom-projections/), with the cause and the fix. Open the browser's developer tools **Network** tab first: many of these are visible there as failed tile requests. Several are not: the requests succeed, or none are sent, and the picture is simply blank or misplaced. Those are collected under [Silent Failures](#silent-failures).

## Map and Configuration

### Vectors collapse onto one spot and imagery is the wrong size after "Load from TileMatrixSet"

**Cause:** For projected presets the helper fills a geographic `+proj=longlat` string and degree bounds alongside a meter-based origin.

**Fix:** On the **Coordinates** tab, replace the Proj4 String and Bounds with the preset's real projection, including any false easting/northing. See [Configure the Mission](/MMGIS/data-processing/planetary-tilematrixsets/#configure-the-mission).

### The mission never gets past the loading splash

**Symptom:** The MMGIS splash stays forever. The console shows an uncaught error naming the EPSG code, or `No projection definition for code ...`.

**Cause:** The Proj4 String is empty or invalid. Configure accepts the save without checking it.

**Fix:** Correct the string in Configure. Validate it first with `gdalsrsinfo "<string>"`.

### The map opens on empty space

**Cause:** The initial view on the **Home** tab is still at `0, 0`, which can be far outside a polar grid.

**Fix:** Set the initial latitude/longitude inside your data (for example `-90, 0` for a south polar mission) and a low zoom. Tile requests succeed in this case; zoom out to find the data. If the mission has a Sites tool, check the first site's zoom as well.

### Vectors are uniformly scaled or offset relative to the tiles

**Cause:** The PROJ string does not match the tiles: a wrong radius scales vectors about the projection center, and a missing or extra `+x_0`/`+y_0` offsets them.

**Fix:** Compare the Proj4 String with `gdalsrsinfo -o proj4 your_raster.tif`.

### Vectors drift from the imagery with distance from the projection center

**Cause:** A small difference in the PROJ string: an ellipsoid instead of a sphere, an added `+lat_ts`, or planetographic latitudes in the GeoJSON with a spherical string. On the Moon, `+lat_ts=-71` moves a point at 80°S by about 8 km. A wrong `+lon_0` rotates vectors around the pole instead.

**Fix:** The same `gdalsrsinfo` comparison. MMGIS does no latitude conversion; with `+R=` the vectors must be planetocentric.

### The map is at half or double scale

**Cause:** **At zoom level** and **units per pixel** are one value pair. `1 / 8000` where `0 / 8000` is correct draws the map at half scale with one quadrant stretched over the whole extent; `0 / 4000` draws it twice too large. `1 / 4000` is the same as `0 / 8000`.

**Fix:** Take both from the same `<TileSet>` line of the basemap's `tilemapresource.xml`.

### A saved change does not show in the map

**Cause:** An open map tab does not pick up a saved configuration.

**Fix:** Reload the tab. The configuration and static tiles are not cached. TiTiler tiles are cached for an hour; see [Remote COGs](/MMGIS/data-processing/planetary-tilematrixsets/#remote-cogs).

### The scale bar is wrong but layers align

**Cause:** The mission radii on the **Home** tab are for a different body.

**Fix:** Set the major and minor radius to your body's. If layers are also misaligned, fix the PROJ string first; its radius changes the scale bar too.

## Static Tiles

### Tiles return 404 at some zoom levels or outside part of the map

**Cause:** Usually expected. A tileset only contains tiles where its raster has data, and only up to its native zoom.

**Fix:** Set the layer's **Max Native Zoom** to the highest zoom folder in the tileset so MMGIS upscales instead of requesting deeper tiles. If it is set higher, the layer goes blank when you zoom past the last folder. Investigate other 404s only if tiles are missing where data should exist.

### A static tile layer is blank, every tile returns 404, and rows are negative

**Symptom:** Requests use negative row numbers (for example `.../1/0/-2.png`).

**Cause:** Tile Format is `wmts` but `gdal2customtiles.py` writes TMS.

**Fix:** Set Tile Format to `tms`. This setting only matters for Tile layers with a URL or COG source; Data layers and STAC layers pick the row order themselves.

If every tile is `404` but the row numbers are positive, check instead that **Origin X** and **Origin Y** are not swapped, that Max Native Zoom is not too high, and that the raster was tiled in the right CRS. `gdal2customtiles.py` tiles a raster with no CRS, or one in degrees, without warning.

### `gdal2customtiles.py` fails with ZeroDivisionError or IndexError

**Cause:** `--extentworld` is in the wrong order or has four values instead of five. The script's `--help` text gives the wrong order.

**Fix:** Use `ulx,uly,lrx,lry,pixel_resolution`. See [Decide the World Extent](/MMGIS/data-processing/planetary-projections/#3-decide-the-world-extent).

### Two tile layers do not line up with each other

**Cause:** They were tiled with different `--extentworld` corner values (one appears shifted), or with pixel sizes that are not power-of-two multiples of each other (one appears at the wrong scale).

**Fix:** Re-tile with identical corner values and resample to a compatible pixel size. See [Decide the World Extent](/MMGIS/data-processing/planetary-projections/#3-decide-the-world-extent).

### "Auto-Populate Projection Fields" fills unexpected numbers

**Cause:** The path points at a tileset that is not your basemap, such as a `--dem` tileset. Those use 32-pixel tiles, so their zoom-0 units per pixel is 8 times the basemap's and the map draws at the wrong scale.

**Fix:** Point the path at the basemap imagery tileset's `tilemapresource.xml`. A message of "Failed to populate projection fields: HTTP 404" means the path, which is relative to the mission folder, is wrong.

### `gdal2customtiles.py` prints a NumPy traceback

**Symptom:** `A module that was compiled using NumPy 1.x cannot be run in NumPy 2.x` or `AttributeError: _ARRAY_API not found`, possibly followed by a run that still completes.

**Cause:** The GDAL Python bindings were built against a different NumPy major version.

**Fix:** Use an environment with matching versions, such as the one defined by the repository's `python-environment.yml`.

### A basemap disappears when zooming into an inset

**Cause:** The basemap's **Maximum Zoom** equals its Maximum Native Zoom, which is what the layer's Populate button sets. A layer switches off above its Maximum Zoom.

**Fix:** Raise the basemap's Maximum Zoom to the deepest zoom of any inset.

## Vectors

### Vector features are missing or scattered in the wrong places

**Cause:** The GeoJSON is in projected meters. MMGIS reads coordinates as longitude/latitude degrees and does not warn.

**Fix:** Convert to geographic coordinates on your body:

```bash
ogr2ogr -f GeoJSON \
  -s_srs "+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=0 +y_0=0 +R=1737400 +units=m +no_defs" \
  -t_srs "+proj=longlat +R=1737400 +no_defs" out.geojson in.geojson
```

`-s_srs` is the projection the file is currently in. Without it, GDAL assumes a GeoJSON is in Earth degrees and the conversion fails.

### Features are mirrored, streak across the map, or have flat sides

- **Mirrored east-west:** the file uses positive-west longitudes. Convert to positive-east. `0–360` longitudes are fine as they are.
- **A streak across the whole map:** a feature crosses ±180° in a global projection. Split it at the meridian.
- **Lines flung across the map:** latitude and longitude are swapped. GeoJSON is `[longitude, latitude]`.
- **Parallels drawn as chords, circles as polygons:** edges are straight lines in the projection. Densify the geometry before loading.

### A Vector Tile layer or dynamic-extent layer from a geodataset is empty

**Cause:** Geodataset vector tiles are cut for Web Mercator only, and dynamic extent filters by a lon/lat box that does not fit a polar view. Both return `200` with no features.

**Fix:** Use a plain Vector layer on the geodataset with dynamic extent off. See [Geodataset vector tiles and dynamic extent](/MMGIS/core-concepts/projection-rules/#geodataset-vector-tiles-and-dynamic-extent).

### An Image layer GeoTIFF draws nothing

**Symptom:** Console shows `GeoRasterLayer ran into an issue reprojecting`.

**Cause:** The GeoTIFF is in the mission projection or a planetary CRS with no EPSG code.

**Fix:** Use a longitude/latitude GeoTIFF tagged `EPSG:4326`. See [Image-layer GeoTIFFs](/MMGIS/core-concepts/projection-rules/#image-layer-geotiffs-must-not-be-in-the-mission-projection).

## COG and STAC (TiTiler)

### COG tiles return 403 "URL parameter must match one of the configured TITILER_ALLOWED_URL_PATTERNS"

**Cause:** The allowlist does not match the path MMGIS sends. On a non-Docker install that path starts with `../../Missions/`, which the sample patterns reject.

**Fix:** Add the pattern for your install type. See [Allow TiTiler to Read Local Mission Files](/MMGIS/data-processing/planetary-tilematrixsets/#allow-titiler-to-read-local-mission-files).

### A COG or STAC layer is blank and requests go to `WebMercatorQuad`

**Symptom:** COG layers return `500` with `Cannot find coordinate operations from 'EPSG:3857' to ...`, or, in a mission with a bottom-left origin, `200` with empty tiles at negative row numbers. STAC layers running with `PROJ_IGNORE_CELESTIAL_BODY=YES` return `200`/`204` and draw warped imagery in the wrong place.

**Cause:** The layer has no TileMatrixSet, so it defaults to `WebMercatorQuad`.

**Fix:** Set the mission's TileMatrixSet on the layer. **Apply to TiTiler Layers** skips Data layers and some STAC layers, so check each one. See [Configure the Layer](/MMGIS/data-processing/planetary-tilematrixsets/#configure-the-layer).

### COG tiles return 404 "Tile(...) is outside bounds"

**Cause:** The data lies outside the preset's coverage.

**Fix:** Check the preset's extent, or use static tiles with your own extent. See [Coverage is limited](/MMGIS/data-processing/planetary-tilematrixsets/#coverage-is-limited).

### A COG Tile layer shows its tile rows in swapped positions

**Cause:** Tile Format is `tms` and **Use TiTiler** is off. TiTiler serves XYZ tiles.

**Fix:** Set Tile Format to `wmts`, or turn on Use TiTiler.

### COG tiles return 500 "No such file or directory"

**Cause:** The path passed the allowlist but does not exist from TiTiler's working directory. This includes `/Missions/...` on a non-Docker install, and a URL written with a `COG:` prefix.

**Fix:** Use Source Type `COG` with a plain mission-relative path such as `Data/image.tif`.

### STAC tiles return 500 "Cannot find coordinate operations from ... to 'EPSG:4326'"

**Cause:** The items are in a non-Earth CRS and PROJ refuses to transform between celestial bodies.

**Fix:** Add `PROJ_IGNORE_CELESTIAL_BODY=YES` on its own line in `adjacent-servers/titiler-pgstac/.env` and restart MMGIS (for Docker, add it to the `titiler-pgstac` service's environment). See [STAC collections](/MMGIS/data-processing/planetary-tilematrixsets/#stac-collections).

### A Data layer draws colored noise, or a flat band outside the DEM

**Cause:** Without a shader, MMGIS shows the raw encoded elevation bytes. Static `--dem` tiles also fill tile area outside the raster with elevation `0` rather than nodata.

**Fix:** Add a Colorize shader and list the DEM's nodata value in No Data Values; otherwise nodata is painted with the lowest ramp color. Add `0` as well only if your terrain has no real zero elevations.

### A Data layer draws one flat color everywhere

**Cause:** The shader's automatic range stayed at `0`/`0`. Seen with static DEM tiles in polar and equirectangular missions and with COG Data layers in polar presets.

**Fix:** In the map's Layers tool, open the layer's settings, set **Dynamic** to **Off** under Data Shader, and enter **Min Value** and **Max Value** from `gdalinfo -stats`.

### The elevation readout is double, or missing

**Cause:** Double (or otherwise scaled): the DEM stores scaled values and MMGIS ignores the `Scale`/`Offset` metadata. Missing: the **DEM URL** is wrong; the request returns `400` and the value silently drops from the coordinate bar.

**Fix:** Bake the scale into the pixels (see [step 2](/MMGIS/data-processing/planetary-projections/#2-reproject-rasters-and-dems-into-that-projection)), and point DEM URL at a GeoTIFF relative to the mission folder.

### The TileMatrixSet dropdown is disabled in Configure

**Cause:** MMGIS was started without `WITH_TITILER=true`.

**Fix:** Set `WITH_TITILER=true`, copy `adjacent-servers/titiler/.env.example` to `.env`, and restart. See [Adjacent Servers](/MMGIS/adjacent-servers/).

## Silent Failures

These return `200`, or send no requests at all, so the Network tab shows nothing wrong.

| Mistake | What you see |
| --- | --- |
| Wrong preset of the same body (north polar for south polar data) | All tiles `200`, fully transparent |
| COG with no CRS | `200`, imagery drawn misplaced |
| Preset TileMatrixSet on a layer in a static-grid mission | `200`, imagery stretched over the wrong area |
| Origin set to the top-left corner for `tms` static tiles | All `200`, imagery one tile row below the vectors |
| Bounds smaller than the tileset, with a correct origin | Imagery displaced |
| Layer Maximum Zoom below the current zoom | Layer blank, no tile requests |
| Tile layer Bounding Box given in meters | Layer blank, no tile requests |
| STAC layer skipped by **Apply to TiTiler Layers** | `200`, imagery warped in the wrong place |

For the first three, run `gdalinfo` on the COG, confirm it has a CRS, and confirm the layer's TileMatrixSet equals the mission's. For static tiles, the origin is the `tilemapresource.xml` origin (min X, min Y); for presets it is the top-left corner.

## Still Stuck?

Work through [Verify Alignment](/MMGIS/data-processing/planetary-projections/#9-verify-alignment) with three or four known lon/lat points. Which layer disagrees with the points tells you whether the problem is in the projection settings, the tiles, or the vectors.
