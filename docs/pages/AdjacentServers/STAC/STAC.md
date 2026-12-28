---
title: STAC (stac-fastapi)
slug: adjacent-servers/stac
sidebar:
  order: 1
description: "Configure and operate the stac-fastapi adjacent server proxied at /stac for SpatioTemporal Asset Catalog collections and item search."
---

**`stac-fastapi`** ([stac-utils/stac-fastapi](https://github.com/stac-utils/stac-fastapi)) provides an OGC/STAC-compliant catalog backed by PostgreSQL/pgSTAC for indexing imagery, rasters, and mission datasets.

## Proxy & Configuration

| Setting | Value |
| --- | --- |
| **MMGIS Proxy Route** | `https://{mmgis-domain}/stac` |
| **Enable Flag & Port** | `WITH_STAC=true`, `STAC_PORT=8881` |
| **Docker Service Host** | `stac-fastapi` (or `localhost` outside Docker) |
| **Local Env Template** | `/adjacent-servers/stac/.env.example` → `.env` (`POSTGRES_*`) |
| **RBAC Capabilities** | Reads require `data.stac.read` (plus `POST /search` and `POST /queryables` as read-only queries); mutating methods require `data.stac.write` |

## MMGIS Integration

- Managed in the UI under [Configure → STAC Manager](/MMGIS/configure/managers/stac/).
- Layers reference collections via `stac-collection:<collection-id>` (see [Layer URLs](/MMGIS/configure/formats/layer-urls/)).
- Paired with [TiTiler-pgSTAC](/MMGIS/adjacent-servers/titiler-pgstac/) for dynamic multi-item mosaic tiling.
