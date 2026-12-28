---
title: Missions & Configuration
slug: core-concepts/missions
sidebar:
  order: 1
description: "How MMGIS organizes independent missions across versioned PostgreSQL configs, mission-local disk assets, site-wide shared resources, and Reference Mission blueprints."
---

The **Mission** is the top-level unit of organization in MMGIS. A single MMGIS instance can host any number of independent missions — each representing a planetary body, rover campaign, Earth science study, or operational exercise — with its own projection, layer tree, tools, theme, and access rules.

## Three Layers of Mission State

Every mission combines three cleanly separated layers of state:

| Layer | Storage Location | What Lives Here |
| --- | --- | --- |
| **Mission Configuration (Versioned JSON)** | PostgreSQL (`configs` table) | Initial view (`msv`), planetary radii, custom projection, nested layer tree, styling, enabled tools/components, time defaults, and UI look. |
| **Mission-Local Assets** | `Missions/<MissionName>/` on disk | Mission-specific tile pyramids (`Layers/`), GeoJSON, COGs, DEMs, 3D models, and media (`Data/`). Relative layer URLs resolve from this directory. |
| **Instance-Wide Shared Resources** | PostgreSQL / PostGIS & Adjacent Servers | `GeoDatasets` (PostGIS vector tables), `Datasets` (CSV tables), `STAC` collections, `Users & Access` bindings, `API Tokens`, `WebHooks`, and `General Options` — managed once and referenced by any mission. |

## Immutable Versioning & Lifecycle

- **Version History & Rollback:** Every Save in `/configure` (or via the Configure API / MCP) appends a new numbered version to the `configs` table rather than overwriting history. Administrators can inspect, compare, roll back, download, or upload `config.json` snapshots at any time.
- **Mission Visibility Status (`look.card.status`):** Missions on the landing page can be marked **`active`** (shown normally), **`archived`** (visually badged and separated), or **`hidden`** (accessible by direct URL only).
- **Safe Deletion:** Deleting a mission in `/configure` removes its database configuration records while leaving files under `Missions/<MissionName>/` untouched on disk so data is never accidentally destroyed.

## Reference Mission Blueprints

MMGIS ships with ready-to-import mission templates under `blueprints/Missions/` (including Earth, Lunar South Pole, and Mars variants) that demonstrate layer types, tools, projections, and sample data. Administrators can instantiate a working mission from a blueprint directly in `/configure` — see [Reference Mission Blueprints](/MMGIS/configure/blueprints/).

## Where to Configure Missions

- **Web Admin UI:** Use the [Configure Admin UI](/MMGIS/configure/) (`/configure`) for day-to-day mission authoring, layer management, and rollback.
- **Programmatic & AI Admin:** Automate mission updates through the [Configure API](/MMGIS/apis/configure/) or the native [MCP Server](/MMGIS/mcp/).
