---
title: Utils API
slug: apis/utils
description: "REST API reference for MMGIS health checks, GDAL raster profiles/stats/sampling, PROJ transforms, tile times, and SPICE utilities."
---

The **Utils API** (implemented by the [Utils Backend](/MMGIS/backends/utils/) plugin) provides operational health checks, GDAL raster analysis, coordinate system transformations, temporal tile discovery, and SPICE ephemeris queries under `/api/utils`.

## Health & Tiles

| Method & Endpoint | Purpose |
| --- | --- |
| `GET /api/utils/healthcheck` | Returns HTTP `200` when the Express server is healthy (public liveness probe). |
| `GET /api/utils/queryTilesetTimes` | Lists available timestamps for time-enabled tile pyramids. |
| `POST /api/utils/inspectTilePyramid` | Inspects local tile pyramid zoom levels and structure under `/Missions/`. |

## GDAL Raster & Terrain Analysis

| Method & Endpoint | Purpose |
| --- | --- |
| `POST /api/utils/getprofile` | Samples an elevation profile along a 2D coordinate path from a DEM raster. |
| `POST /api/utils/getbands` / `getminmax` | Queries band counts/metadata or min/max values for a raster under `/Missions/`. |
| `POST /api/utils/rasterMetadata` / `rasterStats` | Returns full GDAL metadata, CRS, bounds, and band statistics for a raster. |
| `POST /api/utils/sampleRasterPoints` | Samples raster pixel values at one or more `[lon, lat]` points. |
| `POST /api/utils/sampleSlopeAspect` | Computes terrain slope and aspect from a DEM at target coordinates. |

## Coordinates & SPICE

| Method & Endpoint | Purpose |
| --- | --- |
| `GET /api/utils/proj42wkt` | Converts a PROJ4 definition string into OGC WKT. |
| `POST /api/utils/transformCoordinates` | Transforms coordinates between source and destination PROJ4/EPSG definitions. |
| `POST /api/utils/ll2aerll` / `ll2aerll_bulk` | Computes azimuth, elevation, and range between observer and target points. |
| `POST /api/utils/chronice` | Converts mission spacecraft clock / UTC / ephemeris time formats. |
| `POST /api/utils/spiceKernelCoverage` / `spiceSunAngles` / `spiceVisibilityWindows` | Queries SPICE kernel coverage intervals, solar incidence angles, and target visibility windows. |

Many of these endpoints are also available to AI agents through the [MCP Server](/MMGIS/mcp/tools/).
