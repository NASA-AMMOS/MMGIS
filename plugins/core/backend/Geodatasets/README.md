---
title: Geodatasets
slug: backends/geodatasets
description: "Backend plugin for PostGIS-backed GeoJSON vector tables, MVT tile serving, spatial queries, and statistics."
---

The **Geodatasets** backend plugin (`plugins/core/backend/Geodatasets/`) stores GeoJSON feature collections in PostGIS (`geodatasets` registry plus `g{n}_geodataset` spatial tables), serving GeoJSON queries, Mapbox Vector Tiles (MVT), spatial intersections, property statistics, and schema inspection.

- **Plugin ID:** `core-geodatasets`
- **Mount Path:** `/api/geodatasets`
- **MCP Support:** Yes (exposes listing, querying, searching, schema inspection, and append/recreate tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/geodatasets/entries` | Lists registered geodatasets and their metadata. |
| `GET /api/geodatasets/get/:layer` | Fetches GeoJSON features or MVT tiles (`type=mvt`) with bbox, time, and property filters. |
| `POST /api/geodatasets/search` | Searches features across a geodataset by property or spatial filter. |
| `POST /api/geodatasets/intersect` | Returns features intersecting a supplied GeoJSON geometry. |
| `GET /api/geodatasets/schema` / `aggregations` / `bulk_aggregations` | Inspects property schemas and summary statistics. |
| `POST /api/geodatasets/recreate/:name` / `append/:name` | Creates, replaces, or appends GeoJSON features into a PostGIS table. |
| `DELETE /api/geodatasets/remove/:name` | Deletes a geodataset and drops its PostGIS table. |
| `GET /api/geodatasets/validate/:name` | Validates a geodataset table's geometry and schema integrity. |
| `POST /api/geodatasets/recompute_stats/:name` / `convert_properties/:name` | Recomputes cached statistics or converts JSONB property types. |

## Related Documentation

- [GeoDatasets API](/MMGIS/apis/geodatasets/)
- [Configure → GeoDatasets](/MMGIS/configure/pages/geodatasets/)
