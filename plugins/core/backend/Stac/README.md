---
title: Stac
slug: backends/stac
description: "Backend plugin proxying and exposing STAC catalog queries, GeoJSON exports, and TiTiler/TiTiler-pgSTAC COG endpoints."
---

The **Stac** backend plugin (`plugins/core/backend/Stac/`) connects MMGIS to adjacent STAC, TiTiler, and TiTiler-pgSTAC services for browsing STAC collections and items, exporting footprints, and querying Cloud-Optimized GeoTIFF (COG) metadata, statistics, point values, and TileJSON.

- **Plugin ID:** `core-stac`
- **Mount Path:** `/api/stac`
- **MCP Support:** Yes (exposes STAC collection/item and TiTiler/TiTiler-pgSTAC inspection tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/stac/collections` | Lists STAC collections from the configured STAC API. |
| `GET /api/stac/collections/:collection/items` / `:itemId` | Queries STAC items in a collection or fetches a single item. |
| `GET /api/stac/collections/:collection/export` | Exports collection item footprints. |
| `GET /api/stac/titiler/cog/{info,statistics,point,tilejson}` | Queries TiTiler COG info, band statistics, point sampling, and TileJSON. |
| `GET /api/stac/titilerpgstac/collections/:collection/tilejson` | Fetches TiTiler-pgSTAC mosaic TileJSON for a STAC collection. |
| `GET /api/stac/titilerpgstac/collections/:collection/items/:itemId/{info,statistics,point}` | Inspects individual STAC items via TiTiler-pgSTAC. |

## Related Documentation

- [Adjacent Servers → STAC](/MMGIS/adjacent-servers/stac/)
- [Adjacent Servers → TiTiler](/MMGIS/adjacent-servers/titiler/)
- [Adjacent Servers → TiTiler-pgSTAC](/MMGIS/adjacent-servers/titiler-pgstac/)
- [Configure → STAC](/MMGIS/configure/pages/stac/)
