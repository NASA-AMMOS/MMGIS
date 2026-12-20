---
title: TiTiler-pgSTAC
slug: adjacent-servers/titiler-pgstac
sidebar:
  order: 3
description: "Configure the TiTiler-pgSTAC adjacent server at /titilerpgstac for dynamic STAC collection and search-based raster mosaics."
---

**TiTiler-pgSTAC** ([stac-utils/titiler-pgstac](https://github.com/stac-utils/titiler-pgstac)) renders dynamic raster mosaics directly from pgSTAC searches and collections indexed by [STAC (`stac-fastapi`)](/MMGIS/adjacent-servers/stac/).

## Proxy & Configuration

| Setting | Value |
| --- | --- |
| **MMGIS Proxy Route** | `https://{mmgis-domain}/titilerpgstac` |
| **Enable Flag** | `WITH_TITILER_PGSTAC=true` |
| **Docker Service Host** | `titiler-pgstac` (or `localhost` outside Docker) |
| **Local Env Template** | `/adjacent-servers/titiler-pgstac/.env.example` → `.env` (`PGUSER`, `PGPASSWORD`, `PGHOST`, `PGPORT`) |
| **RBAC Capabilities** | Reads require `titiler-pgstac.read`; mutating methods require `titiler-pgstac.write` |

## Security & Expression Validation

`/titilerpgstac` validates query-string `expression` parameters (`req.query.expression`) through `validateTitilerExpression` so dynamic mosaic band-math stays restricted to safe mathematical operators.
