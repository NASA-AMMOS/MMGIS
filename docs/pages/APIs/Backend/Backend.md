---
title: Backend API
slug: apis/backend
sidebar:
  order: 4
description: "MMGIS exposes a full interactive OpenAPI / Swagger UI at /api/docs on any running MMGIS server (backed by docs/mmgis-openapi.json). For dedicated..."
---

MMGIS exposes a full interactive OpenAPI / Swagger UI at **`/api/docs`** on any running MMGIS server (backed by `docs/mmgis-openapi.json`). For dedicated walkthroughs, see [Configure REST API](/MMGIS/apis/configure) and [GeoDatasets API](/MMGIS/apis/geodatasets).

## Core Backend Route Families

Every route declares its required RBAC capability via `authorize(...)` (see [Backend Permissions](/MMGIS/contributing/permissions)).

| Base Path | Backend Plugin / Module | Summary |
|---|---|---|
| `/api/access` | `Access` | Caller permissions (`/me`), RBAC roles, groups, group membership, role bindings, effective access audits, and manageable missions. |
| `/api/accounts` | `Accounts` | SuperAdmin account management: list/update/remove users, default settings, external identity relinking (`allowRelink`, `cancelRelink`, `recheckLinked`), and password-reset link generation. |
| `/api/auth` & `/api/auth/<provider>` | `plugins/core/auth/*` | Enabled provider discovery (`GET /api/auth`) and provider endpoints (`local`, `ldap`, `oidc`), including `/login`, `/signup`, `/resetPassword`, and `/callback`. (`proxy` mounts no HTTP routes; logout is `POST /api/users/logout`.) |
| `/api/broadcast` | `Broadcast` | Real-time layer refresh broadcasts (`POST /layerUpdate`) when `ENABLE_MMGIS_WEBSOCKETS=true`. |
| `/api/configure` | `Config` | Mission CRUD, versioned configuration reads/writes, per-layer edits, validation, general options, and reference mission blueprints. See [Configure REST API](/MMGIS/apis/configure). |
| `/api/connections` | `API/connections` | Per-user external service connections (`GET /`, `GET /:id/connect`, `GET /:id/callback`, `POST /:id/disconnect`). |
| `/api/datasets` | `Datasets` | Tabular CSV dataset upload, listing, and exact-match column search. |
| `/api/draw` | `Draw` | Vector drawing feature operations (`add`, `edit`, `remove`, `undo`, `merge`, `split`, history, publishing). |
| `/api/files` | `Draw` | Draw file lifecycle (`getfiles`, `getfile`, `make`, `remove`, `restore`, `change`, `modifykeyword`, `compile`, `publish`, `gethistory`). |
| `/api/geodatasets` | `Geodatasets` | PostGIS vector layer queries, GeoJSON/MVT serving, intersections, aggregations, schema, validation, and ingestion. See [GeoDatasets API](/MMGIS/apis/geodatasets). |
| `/api/longtermtoken` | `LongTermToken` | Scoped long-term API token generation, listing, and revocation. |
| `/api/mcp` | `Mcp` | Native Model Context Protocol (MCP) Streamable HTTP endpoint (opt-in via `MCP_ENABLED=true`). See [MCP Server](/MMGIS/setup/mcp). |
| `/api/shortener` | `Shortener` | Shortened deep-link creation (`/shorten`) and expansion (`/expand`). |
| `/api/sightline` | `Sightline` | Line-of-sight and terrain visibility analysis (`POST /sightmap`, `POST /visibility`, `POST /horizonprofile`). |
| `/api/stac` | `Stac` | STAC collection/item management helpers when `WITH_STAC=true`. |
| `/api/users` | `Users` | Session checks (`GET /logged_in`, `POST /logout`) and legacy aliases for `/api/auth/local/*`. |
| `/api/utils` | `Utils` | Geospatial compute utilities: DEM elevation profiles, raster bands/minmax/metadata/stats/slope-aspect, tile pyramid inspection, coordinate transforms, `proj42wkt`, and SPICE ephemeris/coverage/sun-angle/visibility tools. |
| `/api/webhooks` & `/api/testwebhooks` | `Webhooks` | Outbound Draw webhook configuration (`save`, `entries`, `config`) and development test receivers. |
