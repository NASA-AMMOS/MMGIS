---
title: Preprocessing Data for a Custom Projection
slug: data-processing/planetary-projections
sidebar:
  order: 11
description: "End-to-end walkthrough for preparing rasters, DEMs, and vectors for a non-Mercator planetary projection in MMGIS, using a Lunar South Pole polar stereographic mission as the worked example."
---

This walkthrough takes a Lunar South Pole dataset from source files to an aligned MMGIS map using **static tiles**. The same steps apply to any other custom projection: swap the PROJ string, radius, and extents. They have also been run for a Mars north polar stereographic mission and a global Moon equirectangular mission. Check your source DEM's data type and scale first (step 2).

For the rules behind each step, see [What Must Be in Which Coordinate System](/MMGIS/core-concepts/projection-rules/). For dynamic COG/STAC tiling instead of static tiles, see [Dynamic COG & STAC in Planetary Projections](/MMGIS/data-processing/planetary-tilematrixsets/).

## Before You Start

:::tip[Want a working example first?]
The **Lunar South Pole** Reference Mission is a ready-made custom-projection mission. In Configure, click **New Mission**, choose the Lunar South Pole variant, and open its **Coordinates** tab to see every field filled in (`IAU2000:30120`, bounds `-1095700, -1095600, 1095600, 1095700`, origin `-1095700, -1095600`, zoom `0`, `12800` units per pixel, layers in `tms`). Its grid is different from the one built below, so do not mix its tiles with this walkthrough's. See [Blueprints](/MMGIS/configure/blueprints/).
:::

- GDAL command-line tools and Python `osgeo.gdal` bindings built against the same NumPy major version. The repository's `python-environment.yml` provides a matching set.
- A mission created in [Configure](/MMGIS/configure/) with the correct body radii (choosing **The Moon** when creating the mission sets `1737400` for both). The New Mission list offers Earth, Mars, and the Moon; for any other body, type the radii on the **Home** tab.

:::caution[Check your Python environment]
If `gdal2customtiles.py` prints `A module that was compiled using NumPy 1.x cannot be run in NumPy 2.x` or `_ARRAY_API not found`, your GDAL bindings and NumPy do not match. The script may still finish, but switch to a matching environment before trusting the output.
:::

## 1. Pick One Projection and Write It Down

Everything in the mission shares one PROJ string. For a spherical Moon, south polar stereographic:

```text
+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=0 +y_0=0 +R=1737400 +units=m +no_defs
```

Confirm GDAL accepts it:

```bash
gdalsrsinfo -o proj4 "+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=0 +y_0=0 +R=1737400 +units=m +no_defs"
```

Use the same body radius here as the mission radii on the **Home** tab. The PROJ string controls where data is drawn; the mission radii are used for the scale bar and for distances and areas in the tools.

An invalid or empty PROJ string is accepted by Configure, but the mission then never gets past the loading splash, so always run this check first.

MMGIS does no latitude conversion. With a spherical string (`+R=`), vector latitudes must be planetocentric. Small differences in the string (`+lat_ts`, `+k`, an ellipsoid instead of a sphere, `+lon_0`) shift data by kilometers, so copy the string from the source data's own CRS where you can.

## 2. Reproject Rasters and DEMs Into That Projection

Skip this step for files already in the projection (check with `gdalinfo`). Otherwise warp them, pinning the extent (`-te`) and pixel size (`-tr`) so the output grid is predictable:

```bash
PROJ="+proj=stere +lat_0=-90 +lon_0=0 +k=1 +x_0=0 +y_0=0 +R=1737400 +units=m +no_defs"

gdalwarp -t_srs "$PROJ" \
  -te -900000 -900000 900000 900000 -tr 4000 4000 \
  -ot Float32 -r bilinear -dstnodata -32768 \
  input_dem.tif dem_spole.tif
```

- `-te` is `xmin ymin xmax ymax` in projected meters.
- `-ot Float32` converts integer DEMs (MOLA and LOLA are `Int16`); `gdal2customtiles.py --dem` refuses anything else. Set an explicit nodata value with `-dstnodata`. Imagery does not need `-ot`.
- Source data on a slightly different sphere or central meridian (for example MOLA at `R=3396000`, `lon_0=180`) needs no extra flags; only the target string has to match the mission.
- Warping a global grid to or past a pole prints many `PROJ: stere: Invalid latitude` lines. They are harmless.
- Derive imagery products such as a hillshade **after** warping: `gdaldem hillshade dem_spole.tif hillshade_spole.tif`.

:::caution[DEMs that store scaled values]
Run `gdalinfo` on the source DEM and look for `Scale` and `Offset`. MMGIS ignores that metadata and uses the raw pixel values, so a LOLA DEM with `Scale 0.5` reads twice the true height. Bake the scale into the pixels before tiling or using the file for the elevation readout:

```bash
gdal_calc.py -A dem_spole.tif --calc="A*0.5" --type=Float32 \
  --NoDataValue=-32768 --outfile=dem_spole_m.tif
```

`gdal_translate -unscale` also applies the offset, which for LOLA turns heights into radii.
:::

## 3. Decide the World Extent

`gdal2customtiles.py --extentworld` defines the tile grid that every tileset in the mission must share. It takes `ulx,uly,lrx,lry,pixel_resolution`: upper-left X/Y, lower-right X/Y, then the **native pixel size of the raster being tiled**.

Read the corners from your largest (basemap) raster:

```bash
gdalinfo hillshade_spole.tif
# Pixel Size = (4000.0,-4000.0)
# Upper Left  ( -900000.000,  900000.000)
# Lower Right (  900000.000, -900000.000)
```

That gives `--extentworld -900000,900000,900000,-900000,4000`.

:::caution
The script's own `--help` text lists the order as `minx,maxx,miny,maxy,pixelsize`. That is wrong; following it fails with `ZeroDivisionError`. The order above is what the script reads. The script also does not check the raster's CRS against the extent: a raster with no CRS, or one in degrees, tiles without any warning and then shows blank in MMGIS. Confirm the CRS with `gdalinfo` before tiling.
:::

The extent does not have to be square. A non-square extent works as long as the Coordinates tab values come from that tileset's `tilemapresource.xml`.

Rules for additional datasets in the same mission:

- **Reuse the same four corner values** for every tileset, even when a raster covers only a small part of the area.
- **Change only the fifth value** to that raster's own pixel size.
- Keep pixel sizes **power-of-two multiples** of the basemap's (for example 4000 m and 500 m). Zoom levels halve the resolution at each step, so a 500 m raster lands exactly three zoom levels below a 4000 m one. The tiler accepts any pixel size, but a tileset cut at, say, 3000 m draws at the wrong scale on a 4000 m grid. Resample rasters that do not fit this ladder with `gdalwarp -tr`.

## 4. Tile the Imagery

```bash
python auxiliary/gdal2customtiles/gdal2customtiles.py -p raster \
  --extentworld -900000,900000,900000,-900000,4000 \
  hillshade_spole.tif Missions/MyMission/Layers/hillshade
```

A higher-resolution inset over the same grid:

```bash
python auxiliary/gdal2customtiles/gdal2customtiles.py -p raster \
  --extentworld -900000,900000,900000,-900000,500 \
  detail_500m.tif Missions/MyMission/Layers/detail
```

Each output folder contains `{z}/{x}/{y}.png` tiles in **TMS** order and a `tilemapresource.xml` describing the grid. Keep the default TMS output: `--xyz` writes no `tilemapresource.xml` and its rows did not line up in testing. Zoom folders can hold more tiles than 2^z per side, so do not use tile counts to check a tileset.

## 5. Tile the DEM (Optional)

```bash
python auxiliary/gdal2customtiles/gdal2customtiles.py -p raster \
  --extentworld -900000,900000,900000,-900000,4000 --dem \
  dem_spole.tif Missions/MyMission/Layers/dem
```

`--dem` writes 32×32 RGBA-encoded tiles. Tile area that falls outside the raster is written as elevation `0`, not as nodata; with a shader this shows as a flat band in the color for 0 m above and to the right of your data. DEM tiles are 32 pixels wide, so at the same map zoom a Data layer is 8 times coarser than imagery, and the DEM's `tilemapresource.xml` lists zoom-0 units per pixel 8 times the basemap's. See [DEMs](/MMGIS/data-processing/dems/) for tile-size and seam-matching caveats. Also copy the Float32 GeoTIFF itself to `Missions/MyMission/Data/dem_spole.tif` for the elevation readout in step 8.

## 6. Prepare Vectors: Leave Them in Longitude/Latitude

Do **not** project GeoJSON into meters. MMGIS reads GeoJSON coordinates as longitude/latitude degrees on the mission body and projects them at draw time.

```bash
ogr2ogr -f GeoJSON -t_srs "+proj=longlat +R=1737400 +no_defs" \
  -lco COORDINATE_PRECISION=6 features.geojson input.shp
```

This relies on the input declaring its own CRS, as a Shapefile with a `.prj` does. A GeoJSON has no reliable CRS of its own, so GDAL assumes Earth degrees and the conversion fails. For such inputs, state the source projection with `-s_srs`:

```bash
ogr2ogr -f GeoJSON -s_srs "$PROJ" -t_srs "+proj=longlat +R=1737400 +no_defs" \
  features.geojson features_in_meters.geojson
```

Other things to know about vectors:

- **Longitude range:** `0–360` and `-180–180` longitudes draw in the same place. The coordinate bar always reports `-180–180`.
- **Positive-west longitudes** are not detected and mirror features east-west. Convert to positive-east first.
- **Features crossing ±180°** in a global projection draw as a streak across the whole map. Split them at the meridian before loading.
- **Long edges are straight lines in the projection.** A two-vertex line along a parallel draws as a chord, and a ring with few vertices as a polygon with flat sides. Densify in the projected CRS before converting, for example `ogr2ogr -segmentize 5000 ...`.
- **Uploading to a geodataset** follows the same rule: upload longitude/latitude. A file in meters is accepted without warning.

## 7. Configure the Projection

In Configure, open the mission's **Coordinates** tab:

1. In the **Projection** section, turn on **Enabled**.
2. **EPSG Code:** any identifier, for example `IAU2000:30120` or `MOON_SOUTH_POLE`.
3. **Proj4 String** (labeled with a proj4 version number in the form): the string from step 1.
4. **Path to Basemap tilemapresource.xml or ArcGIS MapServer:** `Layers/hillshade/tilemapresource.xml` (your basemap imagery tileset, relative to the mission folder), then click **Auto-Populate Projection Fields From tilemapresource.xml or ArcGIS MapServer**. A toast confirms "Projection fields populated."; a wrong path gives "Failed to populate projection fields: HTTP 404". Do not point it at a `--dem` tileset: it loads without warning and gives 8 times the resolution. Bounds, origin, zoom level, and units per pixel fill in from the file. For this walkthrough they are `-900000, -900000, 900000, 900000`, origin `-900000, -900000`, zoom `0`, and `8000`.
5. Save.

On the **Home** tab, set the initial view to latitude `-90`, longitude `0`, and a low zoom. The initial view, Sites, and URL parameters are always longitude/latitude degrees, never projected meters. For a large extent, pick the zoom at which the data fills the screen; at zoom `0` a global map can be under 200 pixels wide. If the mission has a Sites tool, its first site's zoom can override the initial zoom.

The origin filled in here is the **bottom-left** corner of the grid, which is what static `tms` tiles need. A mission that also uses COG or STAC layers needs the top-left origin instead; see [Mixing static tiles with a preset](/MMGIS/data-processing/planetary-tilematrixsets/#static-tiles-on-a-preset-grid).

To fill these fields by hand instead, see [Custom Projections](/MMGIS/miscellaneous/custom-projections/#setting-bounds-origin-and-resolution-by-hand).

## 8. Add the Layers

| Layer | Type | Key settings |
| --- | --- | --- |
| Basemap | [Tile](/MMGIS/configure/layers/tile/) | URL `Layers/hillshade/{z}/{x}/{y}.png`, Tile Format `tms`. Click the layer's **Populate Fields From tilemapresource.xml or from cog/info** button to fill Minimum Zoom, Maximum Native Zoom, Maximum Zoom, and Bounding Box. Then raise **Maximum Zoom** to the deepest zoom of any inset |
| Inset | [Tile](/MMGIS/configure/layers/tile/) | URL `Layers/detail/{z}/{x}/{y}.png`, Tile Format `tms` |
| DEM tiles | [Data](/MMGIS/configure/layers/data/) | **Data Tile URL** `Layers/dem/{z}/{x}/{y}.png`, plus a shader (for example Colorize) with the DEM's nodata value listed in No Data Values. Without a shader the layer draws the raw encoded bytes as colored noise |
| Features | [Vector](/MMGIS/configure/layers/vector/) | URL `Data/features.geojson` |

Requests for inset tiles outside the inset's footprint return `404`; that is expected.

The layer's Populate button sets Maximum Zoom equal to Maximum Native Zoom. A layer switches off above its Maximum Zoom, so a basemap left that way disappears when you zoom into a deeper inset, and a layer whose Maximum Zoom is below the initial view zoom is blank with no tile requests at all.

:::caution[Data layer draws one flat color]
In testing, a Colorize Data layer in polar and equirectangular missions drew a single color because its automatic range stayed at `0`/`0`. In the map's Layers tool, open the layer's settings, set **Dynamic** to **Off** under Data Shader, and type **Min Value** and **Max Value** from `gdalinfo -stats`. Configure has no field for these, so each user sets them.
:::

For the coordinate bar, on the **Coordinates** tab under **Displayed Coordinates**, enable **Primary Projection** and **Elevation**, and set the elevation **DEM URL** to `Data/dem_spole.tif`. Primary Projection gives meters in the mission projection; in the map, users pick it from the coordinate-type menu, where it is named after its Display Name (by default *Projected (Easting, Northing)*). Do not use the separate **Easting, Northing** switch for this: its values are radius × longitude and radius × latitude, not the mission projection, and will not match GDAL. See [coordinate types](/MMGIS/miscellaneous/custom-projections/#which-coordinate-types-follow-the-projection).

The elevation readout is the nearest pixel, not interpolated. A wrong DEM URL makes the elevation silently disappear from the bar.

## 9. Verify Alignment

Do not rely on the map "looking right". Check with known points:

1. Add a few lon/lat points at named features (for example Shackleton at `129.78, -89.67`) to your GeoJSON and confirm they sit on those features in the basemap.
2. Zoom from the basemap into the inset and confirm features do not shift at the boundary.
3. Hover a point and compare the elevation readout with GDAL:
   ```bash
   gdallocationinfo -valonly -geoloc dem_spole.tif <easting> <northing>
   ```
   Use the easting and northing from the **Primary Projection** readout.
4. Keep a small lon/lat GeoJSON with the pole, the central meridian, and one named feature in the mission while you add layers. It makes any misplaced layer obvious at a glance.

If any check fails, see [Projection Troubleshooting](/MMGIS/core-concepts/projection-troubleshooting/).
