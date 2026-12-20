---
title: Core Backend Plugins
slug: backends/core-plugins
sidebar:
  order: 1
description: "Catalog of all 16 built-in MMGIS backend plugins under plugins/core/backend/."
---

All 16 built-in backend plugins under `plugins/core/backend/` and the capabilities they provide:

| Plugin | Mount Path | Responsibility | Related Docs |
| --- | --- | --- | --- |
| **`Access`** | `/api/access` | Capability-based RBAC, role bindings, and effective-access inspection. | [Users & Access](/MMGIS/configure/managers/users-access/) · [Permissions](/MMGIS/contributing/permissions/) |
| **`Accounts`** | `/api/accounts` | Local user account administration. | [Auth Providers](/MMGIS/auth-providers/) |
| **`Broadcast`** | `/api/broadcast` | Real-time WebSocket notifications across connected clients. | [Backend API](/MMGIS/apis/backend/) |
| **`Config`** | `/api/configure` | Mission configuration CRUD, version history, layers, and Reference Mission blueprints. | [Configure API](/MMGIS/apis/configure/) |
| **`Datasets`** | `/api/datasets` | Tabular dataset upload, search, and row queries. | [Datasets Manager](/MMGIS/configure/managers/datasets/) |
| **`Draw`** | `/api/draw`, `/api/files` | Collaborative vector drawing files, features, histories, and publishing. | [Draw Tool](/MMGIS/tools/draw/) |
| **`GeneralOptions`** | `/api/configure/*GeneralOptions` | Site-wide MMGIS options and defaults. | [General Options](/MMGIS/configure/managers/general-options/) |
| **`Geodatasets`** | `/api/geodatasets` | PostGIS-backed spatial dataset ingestion, search, and MVT serving. | [GeoDatasets API](/MMGIS/apis/geodatasets/) |
| **`LongTermToken`** | `/api/longtermtoken` | Scoped API token creation, listing, and revocation. | [API Tokens](/MMGIS/configure/managers/keys/) |
| **`Mcp`** | `/api/mcp` | Native Streamable HTTP MCP server (`/api/mcp`) and dynamic docs reader. | [MCP Server](/MMGIS/mcp/) |
| **`Shortener`** | `/api/shortener` | Short URL creation and lookup for deep links. | [Deep Linking](/MMGIS/miscellaneous/deep-linking/) |
| **`Sightline`** | `/api/sightline` | Terrain line-of-sight visibility computation. | [Sightline Tool](/MMGIS/tools/sightline/) |
| **`Stac`** | `/api/stac` | STAC catalog and collection proxy/management routes. | [STAC Manager](/MMGIS/configure/managers/stac/) |
| **`Users`** | `/api/users` | Current-user session, login, logout, and signup endpoints. | [Auth Providers](/MMGIS/auth-providers/) |
| **`Utils`** | `/api/utils` | Geospatial utilities (GDAL/SPICE queries, coordinate transforms, tile inspection, healthcheck). | [Backend API](/MMGIS/apis/backend/) |
| **`Webhooks`** | `/api/webhooks`, `/api/testwebhooks` | Outbound HTTP webhooks triggered by mission and data events. | [WebHooks Manager](/MMGIS/configure/managers/webhooks/) |
