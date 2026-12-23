---
title: Utils
slug: backends/utils
description: "Backend plugin providing health checks, GDAL raster sampling/profiles/stats, coordinate transforms, tile time queries, and SPICE utilities."
---

The **Utils** backend plugin (`plugins/core/backend/Utils/`) provides general-purpose geospatial and operational endpoints covering health checks, GDAL elevation profiles and raster statistics, PROJ coordinate transformations, time-enabled tile discovery, and SPICE ephemeris queries.

- **Plugin ID:** `core-utils`
- **Mount Path:** `/api/utils`
- **MCP Support:** Yes (exposes raster metadata/sampling/stats/slope-aspect, tile pyramid inspection, coordinate transforms, and SPICE coverage/sun-angle/visibility tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/utils/healthcheck` | Lightweight liveness check for reverse proxies and orchestrators. |
| `GET /api/utils/queryTilesetTimes` | Discovers available timestamps for time-enabled tile layers. |
| `POST /api/utils/getprofile` / `getbands` / `getminmax` | Extracts elevation profiles, band metadata, and min/max ranges from DEMs/rasters. |
| `POST /api/utils/rasterMetadata` / `rasterStats` / `sampleRasterPoints` / `sampleSlopeAspect` | Inspects raster metadata, statistics, point values, and terrain slope/aspect. |
| `POST /api/utils/inspectTilePyramid` | Inspects local tile pyramid zoom levels and structure under `/Missions/`. |
| `GET /api/utils/proj42wkt` / `POST /api/utils/transformCoordinates` | Converts PROJ4 strings to WKT and transforms coordinates between CRSs. |
| `POST /api/utils/ll2aerll` / `ll2aerll_bulk` / `chronice` | Azimuth-elevation-range and mission time conversion helpers. |
| `POST /api/utils/spiceKernelCoverage` / `spiceSunAngles` / `spiceVisibilityWindows` | Queries SPICE kernel time coverage, solar incidence angles, and visibility windows. |

## Related Documentation

- [Utils API](/MMGIS/apis/utils/)
- [MCP Tools](/MMGIS/mcp/tools/)
