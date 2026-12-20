---
title: Multi-Mission Geographic Information System
description: Web-based Spatial Data Infrastructure for Planetary Science Operations (NASA-AMMOS/MMGIS).
slug: ""
sidebar:
  label: Overview
  order: 0
---

**Spatial Data Infrastructure for Planetary Missions & Earth Science Operations** — built at NASA/JPL (AMMOS).

![MMGIS tri-renderer interface showing 2D map, 3D globe, and image viewer](/MMGIS/assets/images/Full_Example.png)

:::tip[Single Source of Truth for Humans & AI Agents]
Every page in this documentation site is read directly from `docs/pages/` — and is dynamically indexed by MMGIS's native [MCP Server](/MMGIS/setup/mcp/) (`list_docs`, `search_docs`, `read_doc`, and `mmgis://docs/*` resources), so human docs and AI-agent docs never drift out of sync.
:::

## Quick Start

```bash
git clone https://github.com/NASA-AMMOS/MMGIS.git
cd MMGIS
cp sample.env .env
docker compose up -d
```

- **Map & Viewer:** `http://localhost:8888`
- **Configure CMS:** `http://localhost:8888/configure`
- **OpenAPI / Swagger:** `http://localhost:8888/api/docs`
- **MCP Endpoint (optional):** `http://localhost:8888/api/mcp`

See [Installation](/MMGIS/setup/installation/) for local Node.js / PostGIS development setup and Reference Mission blueprints.

## Core Capabilities

| Area | What MMGIS Provides | Start Here |
| --- | --- | --- |
| **Tri-Renderer Interface** | Synchronized 2D Leaflet map, 3D Cesium/LithoSphere globe with tiled elevation, and high-resolution OpenSeadragon / Photosphere / 3D Model / PDF / Video viewer. | [Tools](/MMGIS/tools/layers/) |
| **11 Core Layer Types** | `Vector`, `Tile`, `VectorTile`, `3D Tiles`, `Data`, `Image`, `Model`, `Velocity`, `Video`, `Query`, and `Header` — plus extensible plugin layer types. | [Layers](/MMGIS/configure/layers/) |
| **Configure CMS & RBAC** | Browser-based mission authoring, versioned configs, GeoDatasets, Datasets, STAC collections, WebHooks, API Tokens, and capability-based access control. | [Configure](/MMGIS/configure/managers/) |
| **Geospatial Services** | PostGIS GeoDatasets, STAC catalogs, TiTiler COG dynamic tiling, TiPG vector tiles, custom planetary CRS/projections, and NAIF SPICE integration. | [Adjacent Servers](/MMGIS/setup/adjacent-servers/) |
| **Auth & Security** | Pluggable `AUTH_PROVIDERS` (Local, OIDC/JWT, LDAP, Proxy), per-route permission enforcement, and long-term API tokens. | [ENVs](/MMGIS/setup/envs/) · [Permissions](/MMGIS/contributing/permissions/) |
| **AI / MCP Administration** | Native Streamable HTTP MCP server with 54 tools, read-only default, mission/capability ceilings, dry-run validation, and live documentation search. | [MCP Server](/MMGIS/setup/mcp/) |

## Explore the Documentation

- **Setup & Operations:** [Installation](/MMGIS/setup/installation/) · [Environment Variables](/MMGIS/setup/envs/) · [Authentication](/MMGIS/setup/authentication/) · [Adjacent Servers](/MMGIS/setup/adjacent-servers/) · [MCP Server](/MMGIS/setup/mcp/)
- **Mission Authoring:** [Managers](/MMGIS/configure/managers/) · [Mission Tabs](/MMGIS/configure/tabs/) · [Layer Types](/MMGIS/configure/layers/) · [Data Formats & Layer URLs](/MMGIS/configure/formats/layer-urls/) · [SPICE](/MMGIS/configure/spice/)
- **APIs & Internals:** [Configure REST API](/MMGIS/apis/configure/) · [Backend API](/MMGIS/apis/backend/) · [GeoDatasets API](/MMGIS/apis/geodatasets/) · [JavaScript API](/MMGIS/apis/javascript/) · [Database Schema](/MMGIS/database/configuration/)
- **Extending MMGIS:** [Plugin Development](/MMGIS/contributing/development/) · [Auth Providers](/MMGIS/contributing/auth-providers/) · [Service Connections](/MMGIS/contributing/connections/) · [Permissions](/MMGIS/contributing/permissions/)

## Contacts & Community

- **Dr. Fred J. Calef III** — fred.calef@jpl.nasa.gov
- **Tariq K. Soliman** — tariq.k.soliman@jpl.nasa.gov
- **Community:** Join us on **[Slack](https://nasa-ammos.slack.com/archives/C076L0Q1P4H)** or open an issue on **[GitHub](https://github.com/NASA-AMMOS/MMGIS)**
