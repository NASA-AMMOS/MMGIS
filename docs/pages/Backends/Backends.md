---
title: Backends
slug: backends
sidebar:
  order: 1
description: "Overview of all 16 MMGIS core backend plugins, Express route registration, RBAC enforcement, and plugin authoring."
---

MMGIS backend features are modular **Backend plugins** (`plugins/core/backend/<PluginName>/`) loaded into the Express server at startup. Each plugin owns its REST routes, Sequelize models, permission declarations, and optional [MCP tools](/MMGIS/mcp/plugin-tools/).

## Core Backend Plugins

| Plugin | Mount Path | Required | MCP | Purpose |
| --- | --- | --- | --- | --- |
| [Access](/MMGIS/backends/access/) | `/api/access` | Yes | Yes | RBAC groups, memberships, role bindings, and effective permissions. |
| [Accounts](/MMGIS/backends/accounts/) | `/api/accounts` | Yes | No | Admin user account lifecycle, defaults, password resets, and relinking. |
| [Broadcast](/MMGIS/backends/broadcast/) | `/api/broadcast` | No | No | Real-time WebSocket layer update fan-out. |
| [Config](/MMGIS/backends/config/) | `/api/configure` | Yes | Yes | Mission configurations, versions, layers, validation, and blueprints. |
| [Datasets](/MMGIS/backends/datasets/) | `/api/datasets` | No | Yes | Tabular CSV dataset ingestion, search, and download. |
| [Draw](/MMGIS/backends/draw/) | `/api/draw`, `/api/files` | No | No | Collaborative GeoJSON drawing files, feature edits, history, and publishing. |
| [GeneralOptions](/MMGIS/backends/general-options/) | `/api/generaloptions` | No | Via Config | Site-wide MMGIS general configuration options model. |
| [Geodatasets](/MMGIS/backends/geodatasets/) | `/api/geodatasets` | No | Yes | PostGIS GeoJSON vector tables, MVT tiles, intersections, and stats. |
| [LongTermToken](/MMGIS/backends/long-term-token/) | `/api/longtermtoken` | No | No | Long-lived API bearer token generation and revocation. |
| [Mcp](/MMGIS/backends/mcp/) | `/api/mcp` | No | Host | Native Streamable HTTP Model Context Protocol server. |
| [Shortener](/MMGIS/backends/shortener/) | `/api/shortener` | No | Yes | Deep-link URL shortening and expansion. |
| [Sightline](/MMGIS/backends/sightline/) | `/api/sightline` | No | No | Python SPICE & DEM horizon profiles, sightmaps, and visibility. |
| [Stac](/MMGIS/backends/stac/) | `/api/stac` | No | Yes | STAC catalog queries and TiTiler / TiTiler-pgSTAC COG proxies. |
| [Users](/MMGIS/backends/users/) | `/api/users` | Yes | No | User models, session inspection, and logout. |
| [Utils](/MMGIS/backends/utils/) | `/api/utils` | No | Yes | Health checks, GDAL raster profiles/stats, PROJ transforms, and SPICE utils. |
| [Webhooks](/MMGIS/backends/webhooks/) | `/api/webhooks` | No | No | Outbound HTTP webhook configuration, testing, and dispatch. |

## Authoring Custom Backends

See [Authoring Backend Plugins](/MMGIS/backends/authoring/) for directory layout, `plugin.json`, `s.authorize` / `defineRoute`, MCP opt-in, and automatic plugin `README.md` / `docs.md` discovery.
