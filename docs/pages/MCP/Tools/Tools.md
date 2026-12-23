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

## Mission & Configuration (`Config`, `Broadcast`)

- **Reads (`mission.view`):** `list_missions`, `get_mission_summary`, `get_mission_config`, `list_layers`, `search_layers`, `get_layer`, `describe_config_options`, `validate_mission_config`, `get_general_options` (`site.view`)
- **Layer & Config Edits (`mission.layer.edit` / `mission.config.edit`):** `list_mission_versions`, `add_layer`, `update_layer`, `remove_layer`, `move_layer`, `batch_layer_edits`, `update_initial_view`, `upsert_mission_config`, `rollback_mission_config`, `broadcast_layer_update`
- **Mission Lifecycle & Site Options (`mission.create`, `mission.manage`, `options.manage`):** `create_mission`, `rename_mission`, `update_general_options`

:::note[Safe Mutation Semantics]
Write tools support `dryRun: true` previews and `expectedVersion` optimistic concurrency checks. `rollback_mission_config` appends a new version without erasing history, and permanent mission deletion (`destroy`) is intentionally excluded from MCP.
:::

## Geospatial Data (`Geodatasets`, `Datasets`, `Stac`, `TiTiler`)

- **GeoDatasets — Read (`data.geodatasets.read`):** `list_geodatasets`, `inspect_geodataset`, `intersect_geodataset`, `aggregate_geodataset`, `search_geodataset`, `validate_geodataset`
- **GeoDatasets — Write (`data.geodatasets.write`):** `create_geodataset`, `append_geodataset`, `recompute_geodataset_stats`, `convert_geodataset_properties`, `delete_geodataset` *(requires `confirmName === name`)*
- **Datasets — Read (`data.datasets.read`):** `list_datasets`, `search_dataset` *(supports exact column matching or no-filter row sampling)*
- **Datasets — Write (`data.datasets.write`):** `recreate_dataset` *(supports `mode: "full" | "append"`)*
- **STAC — Read (`data.stac.read`):** `list_stac_collections`, `search_stac_items`, `get_stac_item`
- **STAC — Write (`data.stac.write`, off by default):** `create_stac_collection`, `update_stac_collection`, `delete_stac_collection`, `upsert_stac_items`, `delete_stac_item`
- **TiTiler & TiTiler-pgSTAC (`site.view`, when enabled):** `titiler_cog_info`, `titiler_cog_bounds`, `titiler_cog_statistics`, `titiler_cog_point`, `titiler_colormaps`, `titiler_pgstac_collection_info`, `titiler_pgstac_collection_statistics`, `titiler_pgstac_collection_point`

## Shortener & Access Auditing (`Shortener`, `Access`)

- **Shortener (`site.view`; `shorten_url` is mutating and hidden for read-only tokens):** `shorten_url`, `expand_url`
- **Access (read-only, `groups.manage` / `site.view`):** `list_access_roles`, `list_access_groups`, `list_access_bindings`

## Utilities & Diagnostics (`Utils`)

- **General & Spatial Compute:** `healthcheck`, `query_tileset_times`, `inspect_tile_pyramid`, `get_elevation_profile`, `get_raster_bands`, `get_raster_minmax`, `inspect_raster_metadata`, `sample_raster_points`, `transform_coordinates`, `spice_ll2aerll`, `spice_ll2aerll_bulk`, `spice_chronice`, `proj4_to_wkt`
- **Mission Directory Listing (`mission.files.list`, SuperAdmin-only, MCP-only, off by default):** `list_mission_files` *(streaming `opendir`, scan/time/limit budgets, auto-skips numeric TMS tile pyramids, enforces `MCP_MISSION_FILES_ALLOWED_EXTENSIONS`)*
- **SuperAdmin & Data Admin Diagnostics (`data.datasets.write`):** `spice_kernel_coverage`, `spice_sun_angles`, `spice_visibility_windows`, `inspect_raster_stats`, `sample_slope_aspect`

## Built-In Reference Resources & Workflow Prompts

- **Reference Resources:** `mmgis://reference/url-conventions`, `mmgis://reference/layer-examples` (plus every `mmgis://docs/<slug>` documentation page)
- **Workflow Prompts:** `add_layer_workflow`, `spatial_qa_geodataset`, `inspect_raster_or_tiles`
