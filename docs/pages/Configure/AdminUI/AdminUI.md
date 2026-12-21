---
title: Configure Admin UI
slug: configure
sidebar:
  order: 1
description: "How the MMGIS Configure Admin UI (/configure) works, how missions are structured and versioned, and how to manage tabs, blueprints, and site-wide data managers."
---

The **Configure Admin UI** (`/configure`) is MMGIS's built-in web-based administration and mission authoring application. It is a standalone React application (`configure/`) served directly by the MMGIS backend that lets administrators create, organize, version, and manage missions without hand-editing raw JSON files or restarting the server.

:::note[Admin Authentication Always Required]
Access to `/configure` and `/api/configure/*` always requires an authenticated administrator session (`SuperAdmin` or mission-scoped `Admin`), even on public deployments where `SITE_ACCESS=public`.
:::

## How Missions Are Organized

An MMGIS instance can host any number of independent **missions** (each representing a planetary body, campaign, instrument, or regional Earth study). Every mission combines three layers of state:

| Layer | Where It Lives | What It Holds |
| --- | --- | --- |
| **Mission Configuration (Versioned JSON)** | PostgreSQL (`configs` table) | Initial view, planetary radii, custom projection, nested layer tree, styling, enabled tools/components, time defaults, and UI theme. Every save appends a new numbered version rather than overwriting history. |
| **Mission Data Files** | `/Missions/<MissionName>/` on disk (or object storage / external URLs) | Mission-local tile pyramids (`/Layers/`), GeoJSON, COGs, DEMs, 3D models, and media (`/Data/`). Relative layer URLs resolve from `/Missions/<MissionName>/`. |
| **Site-Wide Shared Resources** | PostgreSQL / PostGIS & Adjacent Servers | Uploaded `Datasets` (CSV tables), `GeoDatasets` (PostGIS vector tables), `STAC` collections, `API Tokens`, `Users & Access` bindings, `WebHooks`, and `General Options` — managed globally and referenced by any mission. |

### Mission Visibility & Lifecycle

- **Mission Status (`look.card.status`):** Control how a mission appears on the MMGIS landing page:
  - **`active`** — Listed normally on the landing page.
  - **`archived`** — Grouped under *Archived Missions* (or hidden if *Hide Archived Missions* is enabled in General Options) while remaining accessible by URL.
  - **`hidden`** — Shown only inside `/configure`, while still reachable by direct URL and cross-mission layer references.
- **Version History & Rollback:** Every click of **Save** in the bottom Save Bar creates an immutable configuration version. From the **Home** tab, administrators can roll back to any previous version, download/upload `config.json`, or clone/rename/delete a mission.
- **Safe Deletion:** Deleting a mission in `/configure` removes its database configuration records, **not** its files under `/Missions/` on disk.

## Managing Missions in `/configure`

The Configure UI is split into two navigation scopes:

1. **Per-Mission [Tabs](/MMGIS/configure/tabs/)** *(top bar, scoped to the selected mission)*:
   - **Home** — Mission status, initial lat/lon/zoom, planetary radii, landing card, version rollback, JSON import/export, and lifecycle actions.
   - **Layers** — Drag-and-drop nested layer tree (`Header` groups + 11 layer types), layer styling, data shaders, interactions, and layer attachments.
   - **Tools** & **Components** — Enable/disable sidebar tools and persistent workspace widgets (`Search`, `OperationsClock`) and configure their per-mission options.
   - **Coordinates**, **Time**, and **User Interface** — Custom planetary projections, coordinate readouts, global time bar defaults, branding, and tri-renderer panel toggles (2D Map, 3D Globe, Viewer Panel).
   - Field-level documentation for `Home`, `Coordinates`, `Time`, and `User Interface` is embedded **inline inside the Configure UI** via `configure/src/metaconfigs/tab-*-config.json`.
2. **Site-Wide [Managers](/MMGIS/configure/managers/)** *(left sidebar, shared across the entire MMGIS instance)*:
   - Manage `Datasets`, `GeoDatasets`, `STAC` collections, `API Tokens`, `Users & Access` RBAC roles, `WebHooks`, and `General Options`.

## Bootstrapping & Programmatic Administration

- **[Reference Mission Blueprints](/MMGIS/configure/blueprints/):** Spin up a complete, ready-to-explore sample mission (Earth, Lunar South Pole, etc.) directly from `/configure`, or save an authored mission back to a blueprint during development.
- **Programmatic & AI Administration:** Everything managed through `/configure` is backed by the [Configure API](/MMGIS/apis/configure/) and can also be administered safely through MMGIS's native [MCP Server](/MMGIS/mcp/) with schema validation and versioned conflict checks.

## Related Sections

| Section | What It Covers |
| --- | --- |
| [Reference Mission Blueprints](/MMGIS/configure/blueprints/) | Create sample missions from built-in blueprints and author new blueprint variants. |
| [Tabs](/MMGIS/configure/tabs/) | Overview of all 7 per-mission tabs (`Home`, `Layers`, `Tools`, `Components`, `Coordinates`, `Time`, `User Interface`). |
| [Managers](/MMGIS/configure/managers/) | Global site-wide managers: Datasets, GeoDatasets, STAC, API Tokens, Users & Access, WebHooks, General Options. |
| [SPICE](/MMGIS/configure/spice/) | NAIF SPICE kernel setup and planetary ephemeris queries. |
