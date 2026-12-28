---
title: Config
slug: backends/config
description: "Core backend plugin managing mission configurations, version history, layers, initial views, and validation."
---

The **Config** backend plugin (`plugins/core/backend/Config/`) owns mission configuration persistence (`configs` table), versioned snapshots, layer CRUD, mission cloning/renaming, schema validation, and Reference Mission blueprint saving.

- **Plugin ID:** `core-config` (`required: true`)
- **Mount Path:** `/api/configure`
- **MCP Support:** Yes (exposes mission, version, layer, initial view, validation, and general options MCP tools; `destroy` is intentionally excluded from MCP)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/configure/missions` | Lists all missions accessible to the caller. |
| `GET /api/configure/get` | Fetches a mission configuration (latest or specific version). |
| `GET /api/configure/versions` | Lists saved configuration version history for a mission. |
| `POST /api/configure/add` / `upsert` | Creates a new mission or saves a new configuration version. |
| `POST /api/configure/clone` / `rename` / `destroy` | Clones, renames, or permanently removes a mission. |
| `POST /api/configure/addLayer` / `updateLayer` / `removeLayer` | Targeted layer-tree mutations with automatic UUID validation. |
| `POST /api/configure/updateInitialView` | Updates a mission's initial map latitude, longitude, and zoom. |
| `POST /api/configure/validate` | Validates a mission configuration JSON against MMGIS constraints. |
| `GET /api/configure/export` | Exports mission configuration JSON. |
| `GET /api/configure/getGeneralOptions` / `POST /api/configure/updateGeneralOptions` | Reads or updates site-wide general options. |
| `POST /api/configure/reference-mission/save-to-base` | Saves a Reference Mission back into its blueprint template (dev mode). |

## Related Documentation

- [Configure Overview](/MMGIS/configure/)
- [Reference Mission Blueprints](/MMGIS/configure/blueprints/)
- [MCP Tools](/MMGIS/mcp/tools/)
