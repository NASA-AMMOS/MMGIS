---
title: Core Backend Plugins
slug: backends/core-plugins
sidebar:
  order: 1
description: "Catalog of all 16 built-in MMGIS backend plugins under plugins/core/backend/."
---

All 16 built-in backend plugins under `plugins/core/backend/` and the capabilities they provide:

| Plugin | Responsibility | Related Docs |
| --- | --- | --- |
| **`Access`** | Capability-based RBAC, role bindings, and effective-access inspection. | [Users & Access](/MMGIS/configure/managers/users-access/) · [Permissions](/MMGIS/contributing/permissions/) |
| **`Accounts`** | Local user account administration. | [Auth Providers](/MMGIS/auth-providers/) |
| **`Broadcast`** | Real-time WebSocket notifications across connected clients. | [Backend API](/MMGIS/apis/backend/) |
| **`Config`** | Mission configuration CRUD, version history, layers, and Reference Mission blueprints. | [Configure API](/MMGIS/apis/configure/) |
| **`Datasets`** | Tabular dataset upload, search, and row queries. | [Datasets Manager](/MMGIS/configure/managers/datasets/) |
| **`Draw`** | Collaborative vector drawing files, features, histories, and publishing. | [Draw Tool](/MMGIS/tools/draw/) |
| **`GeneralOptions`** | Site-wide MMGIS options and defaults. | [General Options](/MMGIS/configure/managers/general-options/) |
| **`Geodatasets`** | PostGIS-backed spatial dataset ingestion, search, and MVT serving. | [GeoDatasets API](/MMGIS/apis/geodatasets/) |
| **`LongTermToken`** | Scoped API token creation, listing, and revocation. | [API Tokens](/MMGIS/configure/managers/keys/) |
| **`Mcp`** | Native Streamable HTTP MCP server (`/api/mcp`) and dynamic docs reader. | [MCP Server](/MMGIS/mcp/) |
| **`Shortener`** | Short URL creation and lookup for deep links. | [Deep Linking](/MMGIS/miscellaneous/deep-linking/) |
| **`Sightline`** | Terrain line-of-sight visibility computation. | [Sightline Tool](/MMGIS/tools/sightline/) |
| **`Stac`** | STAC catalog and collection proxy/management routes. | [STAC Manager](/MMGIS/configure/managers/stac/) |
| **`Users`** | Current-user session, login, logout, and signup endpoints. | [Auth Providers](/MMGIS/auth-providers/) |
| **`Utils`** | Geospatial utilities (GDAL/SPICE queries, coordinate transforms, tile inspection, healthcheck). | [Backend API](/MMGIS/apis/backend/) |
| **`Webhooks`** | Outbound HTTP webhooks triggered by mission and data events. | [WebHooks Manager](/MMGIS/configure/managers/webhooks/) |
