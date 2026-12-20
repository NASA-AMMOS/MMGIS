---
title: Tool Catalog & Docs Reader
slug: mcp/tools
sidebar:
  order: 2
description: "Complete catalog of MMGIS MCP tools across Config, GeoDatasets, Datasets, STAC, Shortener, Access, Utils, and the live docs/pages/ reader."
---

MCP tools are dynamically discovered at startup from installed backend plugins and filtered per caller by MMGIS RBAC + server ceilings.

## Built-In Tools & Dynamic Documentation Reader (`Mcp`)

- **`whoami`** — Returns the caller's resolved MMGIS identity, effective capabilities, and active MCP ceilings.
- **`list_docs`** — Lists the folder hierarchy, titles, slugs, and descriptions directly from `docs/pages/`.
- **`search_docs`** — Full-text keyword search across `docs/pages/` with ranked snippets.
- **`read_doc`** — Reads any documentation page by path, slug, `/MMGIS/...` URL, or `#anchor` heading slice.
- **Dynamic MCP Resources (`mmgis://docs/<slug>`)** — Every Markdown page in `docs/pages/` is also registered as a `text/markdown` MCP resource so human docs and AI-agent docs never drift.

## Mission & Configuration (`Config`)

`list_missions` · `get_mission_summary` · `get_mission_config` · `list_layers` · `get_layer` · `describe_config_options` · `validate_mission_config` · `list_mission_versions` · `add_layer` · `update_layer` · `remove_layer` · `update_initial_view` · `upsert_mission_config` · `rollback_mission_config` · `create_mission` · `rename_mission` · `get_general_options` · `update_general_options`

:::note[Safe Mutation Semantics]
Write tools support `dryRun: true` previews and `expectedVersion` optimistic concurrency checks. `rollback_mission_config` appends a new version without erasing history, and permanent mission deletion (`destroy`) is intentionally excluded from MCP.
:::

## Geospatial Data (`Geodatasets`, `Datasets`, `Stac`)

- **GeoDatasets:** `list_geodatasets`, `inspect_geodataset`, `intersect_geodataset`, `aggregate_geodataset`, `search_geodataset`, `validate_geodataset`
- **Datasets:** `list_datasets`, `search_dataset`
- **STAC:** `list_stac_collections`, `search_stac_items`, `get_stac_item`

## Shortener & Access Auditing (`Shortener`, `Access`)

- **Shortener:** `shorten_url`, `expand_url`
- **Access (read-only):** `list_access_roles`, `list_access_groups`, `list_access_bindings`

## Utilities & Diagnostics (`Utils`)

- **General & Spatial Compute:** `healthcheck`, `query_tileset_times`, `inspect_tile_pyramid`, `get_elevation_profile`, `get_raster_bands`, `get_raster_minmax`, `inspect_raster_metadata`, `sample_raster_points`, `transform_coordinates`, `spice_ll2aerll`, `spice_ll2aerll_bulk`, `spice_chronice`, `proj4_to_wkt`
- **SuperAdmin & Data Admin Diagnostics (`data.datasets.write`):** `spice_kernel_coverage`, `spice_sun_angles`, `spice_visibility_windows`, `inspect_raster_stats`, `sample_slope_aspect`
