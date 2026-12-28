---
title: Draw & Files API
slug: apis/draw
description: "REST API reference for creating and managing collaborative Draw files, GeoJSON features, history, aggregations, and publishing."
---

The **Draw & Files API** (implemented by the [Draw Backend](/MMGIS/backends/draw/) plugin) exposes endpoints under `/api/files` and `/api/draw` for managing collaborative GeoJSON drawing files, editing features with full undo history, running aggregations, and publishing lead layers.

All endpoints require an authenticated session or Bearer token with appropriate mission/draw capabilities. Full request/response schemas are also available interactively at `/api-docs` on a running MMGIS server.

## File Management (`/api/files`)

| Method & Endpoint | Purpose |
| --- | --- |
| `POST /api/files/getfiles` | Lists draw files visible to the caller (filterable by `mission`, `public`, `intent`, `owner`). |
| `POST /api/files/getfile` | Fetches a single draw file and its GeoJSON features (supports optional time and bounding-box filters). |
| `POST /api/files/make` | Creates a new draw file (`file_name`, `file_description`, `intent`, `public`, `mission`). |
| `POST /api/files/change` | Updates file metadata (name, description, tags, folders, visibility). |
| `POST /api/files/restore` | Restores a file to a previous history timestamp. |
| `GET /api/files/compile` | Compiles features across files matching a mission/intent filter. |
| `POST /api/files/publish` | Publishes lead/collaborative draw files into the published store. |

## Feature Operations (`/api/draw`)

| Method & Endpoint | Purpose |
| --- | --- |
| `POST /api/draw/add` | Adds a new GeoJSON feature to a draw file (`file_id`, `feature`). |
| `POST /api/draw/edit` | Updates geometry or properties of an existing feature (`file_id`, `feature_id`, `feature`). |
| `POST /api/draw/remove` | Removes a feature from a draw file. |
| `POST /api/draw/merge` / `split` / `replace` | Performs multi-feature geometry merge, polygon split, or bulk replacement. |
| `POST /api/draw/undo` | Reverts the most recent edit on a draw file. |
| `POST /api/draw/sendtofront` / `sendtoback` | Adjusts feature rendering z-order. |
| `POST /api/draw/aggregations` | Computes summary property aggregations over features in a draw file. |
