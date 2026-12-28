---
title: Velocity & Vector Fields
slug: data-processing/velocity
sidebar:
  order: 9
description: "Prepare velocity-JSON / GRIB2-JSON streamlines, GeoJSON particle fields, and GeoTIFF arrow rasters for MMGIS Velocity layers and Veloserver."
---

[Velocity Layers](/MMGIS/configure/layers/velocity/) animate wind, ocean current, ice drift, and atmospheric vector fields on the 2D Map in three modes: **Streamlines**, **Particles**, and **Arrows**.

## Supported Input Formats by Mode

| Velocity Mode | Expected Input Format | Backend / Notes |
| --- | --- | --- |
| **Streamlines** (`leaflet-velocity`) | **Velocity JSON** (2-element JSON array of U and V grid objects matching `grib2json` output) | Serve static `.json` from `/Missions/<Mission>/Data/` or dynamically convert NetCDF/GRIB2 on-the-fly via [Veloserver](/MMGIS/adjacent-servers/veloserver/) (`WITH_VELOSERVER=true`). |
| **Particles** (`Leaflet.Rain`) | **GeoJSON `FeatureCollection`** of corner/grid points carrying velocity vector properties | Place `.geojson` under `/Missions/<Mission>/Data/` or serve via API. |
| **Arrows** | **GeoTIFF** (2-band U/V or magnitude/direction raster) | Place `.tif` under `/Missions/<Mission>/Data/`. |

## Converting GRIB2 / NetCDF to Velocity JSON

For static streamline files (without Veloserver), convert GRIB2 files into the 2-component (`U` / `V`) `leaflet-velocity` JSON array using `grib2json`:

```bash
grib2json -d -n -o wind_streamlines.json input_wind.grib2
```

For multi-timestep NetCDF/GRIB2 archives, enable [Adjacent Servers → Veloserver](/MMGIS/adjacent-servers/veloserver/) so MMGIS queries velocity JSON slices dynamically by timestamp without pre-exporting every timestep.
