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
| **Enable Flag & Port** | `WITH_TITILER_PGSTAC=true`, `TITILER_PGSTAC_PORT=8884` |
| **Docker Service Host** | `titiler-pgstac` (or `localhost` outside Docker) |
| **Local Env Template** | `/adjacent-servers/titiler-pgstac/.env.example` → `.env` (`PGUSER`, `PGPASSWORD`, `PGHOST`, `PGPORT`) |
| **RBAC Capabilities** | Reads require `data.stac.read` (plus `POST /searches/register` as a mosaic search registration); mutating methods require `data.stac.write` |

## Security & Expression Validation

`/titilerpgstac` validates query-string `expression` parameters (`req.query.expression`) through `validateTitilerExpression` so dynamic mosaic band-math stays restricted to safe mathematical operators.
