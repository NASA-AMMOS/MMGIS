---
title: Multi-Mission Geographic Information System
description: Web-based Spatial Data Infrastructure for Planetary Science Operations (NASA-AMMOS/MMGIS).
slug: ""
sidebar:
  label: Overview
  order: 0
---

Web-based Mapping for Earth, Lunar and Planetary Visualization, Research, Science, Planning and Operations.

<div align="center">
  <a href="https://ammos.nasa.gov/media/NASA-AMMOS-MMGIS.mp4" target="_blank" rel="noopener noreferrer">
    <img src="/MMGIS/assets/images/NASA-AMMOS-MMGIS-frame0.png" alt="MMGIS Demo Video — click to watch" width="100%" />
  </a>
  <p><em>Click to watch the demo video.</em></p>
</div>

<p align="center" class="mmgis-badges">
  <a href="https://doi.org/10.5281/zenodo.21779898"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.21779898.svg" alt="DOI" /></a>
  <a href="https://opensource.org/licenses/Apache-2.0"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" alt="License: Apache 2.0" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg" alt="Node.js >= 22" /></a>
  <a href="https://www.postgresql.org/"><img src="https://img.shields.io/badge/PostgreSQL-16%2B-336791.svg" alt="PostgreSQL 16+" /></a>
  <a href="https://github.com/NASA-AMMOS/MMGIS/issues"><img src="https://img.shields.io/github/issues/NASA-AMMOS/MMGIS" alt="GitHub Issues" /></a>
  <a href="https://github.com/NASA-AMMOS/MMGIS/commits/master"><img src="https://img.shields.io/github/last-commit/NASA-AMMOS/MMGIS" alt="GitHub Last Commit" /></a>
  <a href="https://github.com/NASA-AMMOS/MMGIS/stargazers"><img src="https://img.shields.io/github/stars/NASA-AMMOS/MMGIS?style=social" alt="GitHub Stars" /></a>
</p>

A free, open source and easily configurable solution for GIS on the web. Run MMGIS via a prebuilt Docker image on your server and use the Configure page to set up a new mission map to get started. You completely own your data too and are responsible for any data processing (with a variety of [Auxiliary Scripts](/MMGIS/scripts/) and organization methods provided to help jump off from).

## Mapping Together

MSL Curiosity Rover · InSight · Mars 2020 Perseverance Rover · Mars Helicopter (Ingenuity) · EMIT · MAIA · BioSCape · FireSense · Lunar VIPER · MGViz · SHIFT · FROZON · Where is the Rover · and more!

:::tip[Single Source of Truth for Humans & AI Agents]
Every page in this documentation site is read directly from `docs/pages/` — and is dynamically indexed by MMGIS's native [MCP Server](/MMGIS/mcp/) (`list_docs`, `search_docs`, `read_doc`, and `mmgis://docs/*` resources), so human docs and AI-agent docs never drift out of sync.
:::

## Quick Start (Docker Deployment)

The recommended way to deploy MMGIS is with Docker Compose and the pre-built GitHub Container Registry image ([`ghcr.io/nasa-ammos/mmgis`](https://github.com/NASA-AMMOS/MMGIS/pkgs/container/mmgis)):

1. Copy `docker-compose.sample.yml` to `docker-compose.yml` and fill out your services/volumes, pointing the `mmgis` service image to the pre-built GitHub Docker image (`ghcr.io/nasa-ammos/mmgis:latest` or a pinned release tag).
2. Copy `sample.env` to `.env` and fill in your environment variables (`DB_NAME`, `DB_USER`, `DB_PASS`, `SECRET`, `SITE_ACCESS`, `AUTH_PROVIDERS`, etc. — see [Environment Variables](/MMGIS/setup/envs/)).
3. Start the stack:

```bash
cp docker-compose.sample.yml docker-compose.yml
cp sample.env .env
# Edit docker-compose.yml (set image: ghcr.io/nasa-ammos/mmgis:latest) and .env
docker compose up -d
```

- **Map & Viewer:** `http://localhost:8888`
- **Configure CMS:** `http://localhost:8888/configure`
- **OpenAPI / Swagger:** `http://localhost:8888/api/docs`
- **MCP Endpoint (optional):** `http://localhost:8888/api/mcp`

See [Installation](/MMGIS/setup/installation/) for building custom images (required when installing external [Plugins](/MMGIS/plugins/cli/)), local Node.js / PostGIS development setup, and Reference Mission blueprints.

## Core Capabilities

| Area | What MMGIS Provides | Start Here |
| --- | --- | --- |
| **Tri-Renderer Interface** | Synchronized 2D Leaflet map, 3D Cesium/LithoSphere globe with tiled elevation, and high-resolution OpenSeadragon / Photosphere / 3D Model / PDF / Video viewer. | [Tools](/MMGIS/tools/layers/) |
| **11 Core Layer Types** | `Vector`, `Tile`, `VectorTile`, `3D Tiles`, `Data`, `Image`, `Model`, `Velocity`, `Video`, `Query`, and `Header` — plus extensible plugin layer types. | [Layers](/MMGIS/configure/layers/) |
| **Configure CMS & RBAC** | Browser-based mission authoring, versioned configs, GeoDatasets, Datasets, STAC collections, WebHooks, API Tokens, and capability-based access control. | [Configure](/MMGIS/configure/managers/) |
| **Geospatial Services** | PostGIS GeoDatasets, STAC catalogs, TiTiler COG dynamic tiling, TiPG vector tiles, custom planetary CRS/projections, and NAIF SPICE integration. | [Adjacent Servers](/MMGIS/adjacent-servers/) |
| **Auth & Security** | Pluggable `AUTH_PROVIDERS` (Local, OIDC/JWT, LDAP, Proxy), per-route permission enforcement, and long-term API tokens. | [ENVs](/MMGIS/setup/envs/) · [Permissions](/MMGIS/contributing/permissions/) |
| **AI / MCP Administration** | Native Streamable HTTP MCP server with 54 tools, read-only default, mission/capability ceilings, dry-run validation, and live documentation search. | [MCP Server](/MMGIS/mcp/) |

## Explore the Documentation

- **Setup & Operations:** [Installation](/MMGIS/setup/installation/) · [Environment Variables](/MMGIS/setup/envs/) · [Authentication](/MMGIS/setup/authentication/) · [Adjacent Servers](/MMGIS/adjacent-servers/) · [MCP Server](/MMGIS/mcp/)
- **Mission Authoring:** [Managers](/MMGIS/configure/managers/) · [Mission Tabs](/MMGIS/configure/tabs/) · [Layer Types](/MMGIS/configure/layers/) · [Data Formats & Layer URLs](/MMGIS/configure/formats/layer-urls/) · [SPICE](/MMGIS/configure/spice/)
- **APIs & Internals:** [Configure REST API](/MMGIS/apis/configure/) · [Backend API](/MMGIS/apis/backend/) · [GeoDatasets API](/MMGIS/apis/geodatasets/) · [JavaScript API](/MMGIS/apis/javascript/)
- **Extending MMGIS:** [Plugin Development](/MMGIS/contributing/development/) · [Auth Providers](/MMGIS/contributing/auth-providers/) · [Service Connections](/MMGIS/contributing/connections/) · [Permissions](/MMGIS/contributing/permissions/)

## Contacts & Community

- **Dr. Fred J. Calef III** — fred.calef@jpl.nasa.gov
- **Tariq K. Soliman** — tariq.k.soliman@jpl.nasa.gov
- **Community:** Join us on **[Slack](https://nasa-ammos.slack.com/archives/C076L0Q1P4H)** or open an issue on **[GitHub](https://github.com/NASA-AMMOS/MMGIS)**
