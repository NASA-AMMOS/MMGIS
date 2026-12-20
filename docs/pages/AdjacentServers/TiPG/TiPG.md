---
title: TiPG
slug: adjacent-servers/tipg
sidebar:
  order: 4
description: "Configure the TiPG adjacent server at /tipg for dynamic OGC Features and Mapbox Vector Tiles (MVT) from PostGIS tables."
---

**TiPG** ([developmentseed/tipg](https://github.com/developmentseed/tipg)) serves OGC API Features and Mapbox Vector Tiles (MVT) directly from PostGIS tables and functions.

## Proxy & Configuration

| Setting | Value |
| --- | --- |
| **MMGIS Proxy Route** | `https://{mmgis-domain}/tipg` |
| **Enable Flag** | `WITH_TIPG=true` |
| **Docker Service Host** | `tipg` (or `localhost` outside Docker) |
| **Local Env Template** | `/adjacent-servers/tipg/.env.example` → `.env` (`POSTGRES_*`) |
| **RBAC Capabilities** | Reads require `tipg.read`; mutating methods require `tipg.write` |

Use TiPG vector tile endpoints in MMGIS [Vector Tile layers](/MMGIS/configure/layers/vector-tile/).
