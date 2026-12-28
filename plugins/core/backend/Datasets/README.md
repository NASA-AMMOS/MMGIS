---
title: Datasets
slug: backends/datasets
description: "Backend plugin for uploading, storing, searching, and downloading tabular CSV datasets in PostgreSQL."
---

The **Datasets** backend plugin (`plugins/core/backend/Datasets/`) manages tabular CSV datasets stored in PostgreSQL (`datasets` metadata table plus per-dataset `d{n}_dataset` tables) for lookup by layers, tools, and external integrations.

- **Plugin ID:** `core-datasets`
- **Mount Path:** `/api/datasets`
- **MCP Support:** Yes (exposes dataset listing, lookup, and search tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/datasets/entries` | Lists registered datasets and their metadata. |
| `POST /api/datasets/get` | Queries rows from a dataset by key/column match. |
| `POST /api/datasets/search` | Searches across dataset columns. |
| `POST /api/datasets/upload` / `recreate` | Uploads or replaces a CSV dataset table. |
| `GET /api/datasets/download` | Downloads a dataset as CSV. |

## Related Documentation

- [Datasets API](/MMGIS/apis/datasets/)
- [Configure → Datasets](/MMGIS/configure/pages/datasets/)
