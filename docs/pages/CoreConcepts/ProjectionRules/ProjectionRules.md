---
title: What Must Be in Which Coordinate System
slug: core-concepts/projection-rules
sidebar:
  order: 10
description: "Reference for which MMGIS layer types must be pre-projected into the mission's custom projection, which stay in longitude/latitude, and how TMS and XYZ tile ordering apply."
---

A mission with a [custom projection](/MMGIS/miscellaneous/custom-projections/) mixes data that must already be in that projection with data that must not be. This page is the quick reference.

## The Short Version

- **Static raster and DEM tiles** must be cut in the mission projection, on the mission's tile grid.
- **Vectors** stay in longitude/latitude degrees. MMGIS projects them when drawing.
- **Bounding boxes, initial view, Sites, and deep links** are longitude/latitude degrees too.
- **COG and STAC layers** are reprojected on the fly by TiTiler into the `TileMatrixSet` set on the layer, which must describe the same grid as the mission projection.

## By Layer Type

| Data | Coordinates required | Reprojected by MMGIS? | Tile order |
| --- | --- | --- | --- |
| [Tile](/MMGIS/configure/layers/tile/) layer, static tiles | Mission projection, mission tile grid (`--extentworld`) | No | `tms` for `gdal2customtiles.py` output |
| [Data](/MMGIS/configure/layers/data/) layer, static RGBA DEM tiles | Mission projection, same grid as the basemap | No | `tms` for `gdal2customtiles.py` output |
| [Vector](/MMGIS/configure/layers/vector/) layer (GeoJSON) | Longitude/latitude degrees on the mission body | Yes, at draw time | n/a |
| Tile layer from a **COG** | Any CRS GDAL can read, on the same body as the mission | Yes, by TiTiler, into the layer's `TileMatrixSet` | XYZ: set Tile Format to `wmts`, or turn on **Use TiTiler** |
| Data layer from a **COG** | Any CRS GDAL can read, on the same body as the mission | Yes, by TiTiler, into the layer's `TileMatrixSet` | Handled automatically |
| Tile layer from a **STAC** collection | Any CRS GDAL can read (see the [planetary CRS note](/MMGIS/data-processing/planetary-tilematrixsets/#stac-collections)) | Yes, by TiTiler-pgSTAC, into the layer's `TileMatrixSet` | Handled automatically |
| Elevation readout DEM (Coordinates tab **DEM URL**) | GeoTIFF with its CRS embedded | Sampled at the hovered location | n/a |
| Vector layer from a **geodataset** (`geodatasets:<name>`) | Longitude/latitude degrees | Yes, at draw time | n/a |
| Query layer results | Longitude/latitude degrees in the index | Yes, at draw time | n/a |
| Tile layer from a **WMS** (Tile Format `wms`) | The WMS server must serve the mission's CRS code | By the WMS server | n/a |
| Vector Tile layer, static `.pbf` tiles | Mission projection, mission tile grid | No | XYZ with negative rows; see below |
| Vector Tile layer from a **geodataset** | Not supported in a custom projection | n/a | n/a |
| Image layer, GeoTIFF | Longitude/latitude, tagged `EPSG:4326` | Yes, in the browser | n/a |
| Image layer (PNG/JPEG) and Video layer with a bounding box | Picture already drawn in the mission projection; box given as two lon/lat corners | No, it is not warped | n/a |
| Model and 3D Tiles layers | Longitude/latitude/elevation position; Globe only | n/a | n/a |

The COG and STAC rows apply to Tile and Data layers only. The Image layer reads a GeoTIFF in the browser and has different limits, described below. Time filtering (local or requery) works the same in any projection.

## Rules That Catch People Out

### Vectors are always degrees

GeoJSON coordinates are read as `[longitude, latitude]`. There is no CRS detection: a GeoJSON written in projected meters is read as degrees, and no warning is shown. Depending on the projection the features disappear, or draw as long lines and shards radiating across the whole map. A `crs` member in the file is ignored. Convert to a geographic CRS for your body with `ogr2ogr` before loading (see [Prepare Vectors](/MMGIS/data-processing/planetary-projections/#6-prepare-vectors-leave-them-in-longitudelatitude)).

The same holds for geodataset-backed Vector layers, Query results, and Velocity data. The two exceptions are static vector tiles, which must be cut in the mission projection, and Image-layer GeoTIFFs.

### One tile grid per mission

The projection's bounds, origin, and zoom-0 resolution on the **Coordinates** tab define a single grid. Every static tileset must be generated with the same `--extentworld` corner values, and with a pixel size that is a power-of-two multiple of the basemap's. A tileset cut on a different grid still draws, but shifted or at the wrong scale.

### TMS versus XYZ

`gdal2customtiles.py` writes **TMS** tiles (row 0 at the bottom). Set the layer's Tile Format to `tms`; with `wmts` the layer is blank and its requests return `404`.

Tiles served by TiTiler are XYZ (row 0 at the top). MMGIS forces this for STAC layers, for Data layers (which ignore Tile Format), and for COG Tile layers with **Use TiTiler** turned on. A COG Tile layer with Use TiTiler off uses whatever Tile Format is set, so set it to `wmts`; with `tms` the tile rows are drawn in swapped positions.

In MMGIS, `wmts` simply means XYZ row order, not an OGC WMTS endpoint. `wms` is a separate third option.

### The PROJ string, radii, and data must agree

The PROJ string on the **Coordinates** tab and the CRS your tiles were cut in must have the same radius (`+R=` or `+a=`/`+b=`) and the same false easting/northing (`+x_0`, `+y_0`). A wrong radius draws vectors at the wrong scale relative to the tiles; a wrong false easting/northing offsets them.

The mission radii on the **Home** tab do not move data on the map. They are used, together with the PROJ string, for the scale bar and for distances and areas in the Measure, Info, and Viewshed tools, so keep both on the same body.

### COG and STAC layers default to Web Mercator

A COG or STAC layer with no `TileMatrixSet` requests `WebMercatorQuad` tiles, which do not fit a custom projection. What you see depends on the setup:

- A COG in a non-Earth CRS returns `500` with `Cannot find coordinate operations from 'EPSG:3857'`.
- In a mission whose origin is the bottom-left corner (filled from a `tilemapresource.xml`), the requests have negative row numbers and TiTiler returns `200` with empty tiles, so the layer is blank with no error.
- A STAC layer returns `200` and draws warped imagery in the wrong place.

In every case the request URL contains `/tiles/WebMercatorQuad/`; check for that in the Network tab. Set the planetary `TileMatrixSet` that matches the mission. See [Dynamic COG & STAC in Planetary Projections](/MMGIS/data-processing/planetary-tilematrixsets/).

### Bounding boxes are two corners, not a longitude/latitude range

The Tile layer **Bounding Box**, Image (PNG/JPEG) and Video boxes, and the mission's max bounds are `[minLng, minLat, maxLng, maxLat]` in degrees. MMGIS projects the two corner points and uses the straight-sided rectangle between them in the mission projection. It does not draw the curved longitude/latitude region.

- A box in projected meters makes a Tile layer request no tiles, with no error.
- A box whose two corners fall on the same row or column after projection collapses and shows nothing. Around a pole, a "natural" box such as latitude `-90` to `-84`, longitude `-180` to `180` collapses to a line.
- For a square around a pole, give two diagonally opposite points on the same parallel, for example `-84, -45` and `-84, 135`.
- For a picture or video already drawn in the mission projection with extent `xmin, ymin, xmax, ymax`, convert `(xmin, ymin)` and `(xmax, ymax)` to longitude/latitude and enter those:
  ```bash
  echo "xmin ymin" | gdaltransform -s_srs "<mission PROJ string>" -t_srs "+proj=longlat +R=<radius> +no_defs"
  ```
- A PNG or video that is itself in longitude/latitude cannot be placed correctly; it is not warped.

### Image-layer GeoTIFFs must not be in the mission projection

The Image layer reprojects a GeoTIFF in the browser, and needs a numeric EPSG code it knows. A longitude/latitude GeoTIFF tagged `EPSG:4326` is drawn and reprojected correctly; degrees are treated as degrees on the mission body. A GeoTIFF in the mission's own projection, or in a planetary geographic CRS with no EPSG code, draws nothing and logs `GeoRasterLayer ran into an issue reprojecting`.

Warp to lon/lat with `gdalwarp`, or if the pixels are already lon/lat on the body, retag with `gdal_edit.py -a_srs EPSG:4326`. For data already in the mission projection, use a COG Tile layer instead.

### WMS needs a server that knows the mission CRS

A Tile layer with Tile Format `wms` sends `SRS=` (or `CRS=` for 1.3.0) set to the exact text of the **EPSG Code** field and a `BBOX` in projected meters on the mission grid. No tiling or `--extentworld` is needed, but the WMS server must recognise that code as that projection. A server that only offers `EPSG:4326` and `EPSG:3857` cannot be used. This was tested against a small local WMS only.

### Geodataset vector tiles and dynamic extent

Geodatasets store geometry as longitude/latitude, so a Vector layer on `geodatasets:<name>` works. Two geodataset features do not:

- **Vector Tile layers from a geodataset** are cut for Web Mercator only. In a custom projection the requests return `200` with empty tiles and nothing is drawn. Use a Vector layer, or static vector tiles.
- **Dynamic extent** sends the lon/lat of two screen corners as the filter box. In a polar view that box misses most of the screen, and the layer comes back empty. Leave dynamic extent off in polar and other non-cylindrical projections.

### Static vector tiles must be cut on the mission grid

Static `.pbf` tiles are the one case where vectors must be projected. MMGIS requests them in XYZ order with negative row numbers, because the mission origin is the bottom-left corner. A pyramid cut with `ogr2ogr -f MVT` and a custom `TILING_SCHEME` on the mission grid rendered correctly in testing, but only after renaming each row to `y - 2^z`. Treat this as experimental until it is a supported path.

### Models, 3D Tiles, and Velocity

Model and 3D Tiles layers exist only on the 3D Globe; see [3D Globe](/MMGIS/miscellaneous/custom-projections/#3d-globe-in-a-custom-projection). Velocity layers take a longitude/latitude grid and draw, but flow direction has not been verified in a custom projection.

## Related

- [Preprocessing Data for a Custom Projection](/MMGIS/data-processing/planetary-projections/): worked Lunar South Pole example.
- [Projection Troubleshooting](/MMGIS/core-concepts/projection-troubleshooting/).
