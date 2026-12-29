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
| `POST /api/datasets/get` | Runs up to 100 queries. Each returns the rows where `column` equals `search`, or all rows when `column` is omitted, with `limit` (default 100, max 10,000) and `offset`. |
| `POST /api/datasets/search` | Returns the rows of dataset `layer` where column `key` equals `value`, with `limit` (default 5,000, max 10,000). |
| `POST /api/datasets/upload` / `recreate` | Uploads or replaces a CSV dataset table. |
| `GET /api/datasets/download` | Downloads a dataset as CSV. |

## Query Behavior

- Column names (`column`, `key`) are checked against the dataset's actual columns. An unknown name is rejected by `/search` and skipped by `/get`.
- Values are compared as text, so `"12"` matches a numeric `12` and a non-numeric value on a numeric column returns no rows.
- Rows are returned in `id` order as plain row objects.

## Related Documentation

- [Datasets API](/MMGIS/apis/datasets/)
- [Configure → Datasets](/MMGIS/configure/pages/datasets/)
