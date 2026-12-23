---
title: Draw
slug: backends/draw
description: "Backend plugin powering collaborative GeoJSON drawing files, versioned feature edits, aggregations, and publishing."
---

The **Draw** backend plugin (`plugins/core/backend/Draw/`) persists multi-user vector drawing files, individual GeoJSON features, edit histories for undo/restore, spatial aggregations, and published snapshots (`user_files`, `user_features`, `file_histories`, `published`, `published_store`).

- **Plugin ID:** `core-draw`
- **Mount Path:** `/api/draw` (plus `/api/files` for file management routes)
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/draw/add` / `edit` / `remove` | Adds, updates, or deletes features inside a draw file. |
| `POST /api/draw/merge` / `split` / `replace` | Geometry operations across drawn features. |
| `POST /api/draw/undo` / `sendtofront` / `sendtoback` | Undo history and z-order operations. |
| `POST /api/draw/aggregations` | Computes summary aggregations over drawn features. |
| `POST /api/files/getfiles` / `getfile` / `make` / `change` / `restore` | Lists, reads, creates, updates metadata for, or restores draw files. |
| `GET /api/files/compile` / `POST /api/files/publish` | Compiles and publishes lead/collaborative draw layers. |

## Related Documentation

- [Draw Tool](/MMGIS/tools/draw/)
- [Draw & Files API](/MMGIS/apis/draw/)
