---
title: MCP Server
slug: setup/mcp
sidebar:
  order: 5
  badge:
    text: New
    variant: note
description: "MMGIS includes a native Model Context Protocol (MCP) server inside the existing Express backend at ${ROOTPATH}/api/mcp (Streamable HTTP, stateless..."
---

MMGIS includes a native [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server inside the existing Express backend at `${ROOT_PATH}/api/mcp` (Streamable HTTP, stateless JSON-RPC). It is **disabled by default** and **read-only by default**, allowing site administrators and AI clients (such as Claude Code or Cursor) to inspect and manage MMGIS missions under the same RBAC permissions as the web UI.

:::caution[Safe Defaults & Write-Mode Guardrails]
`/api/mcp` ships with `MCP_ENABLED=false` and `MCP_READ_ONLY=true`. Before enabling writes (`MCP_READ_ONLY=false`), scope `MCP_ALLOWED_MISSIONS` and `MCP_ALLOWED_AUTH_PROVIDERS` and keep destructive SuperAdmin capabilities (`mission.create`, `mission.manage`, `options.manage`) out of `MCP_ALLOWED_CAPABILITIES` unless explicitly required.
:::

##### Contents

- [Security Model](#security-model)
- [Enabling `/api/mcp`](#enabling-apimcp)
- [Connecting Through an External Gateway (Recommended)](#connecting-through-an-external-gateway-recommended)
- [Available Tool Categories](#available-tool-categories)
- [Contributing MCP Tools from External Plugins](#contributing-mcp-tools-from-external-plugins)

## Security Model

Every MCP tool call is authorized by the **intersection** of three independent layers:

1. **MMGIS principal & RBAC:** The caller's resolved MMGIS identity (`oidc`, `proxy`, `token`, `session`, etc.) and mission/site capabilities. Every tool dispatches through the underlying Express route handler, so MMGIS route-level `authorize(...)` checks remain authoritative.
2. **Server-side MCP ceilings:** Environment variables cap what `/api/mcp` is allowed to do even for a SuperAdmin (`MCP_READ_ONLY`, `MCP_ALLOWED_CAPABILITIES`, `MCP_ALLOWED_MISSIONS`, `MCP_ALLOWED_AUTH_PROVIDERS`).
3. **Optional external gateway (e.g. `agentgateway`):** Performs OAuth/OIDC login, token validation, and coarse per-role tool allowlisting before forwarding to `/api/mcp`.

Unauthorized tools are hidden from `tools/list` and fail closed if invoked directly.

## Enabling `/api/mcp`

Configure the MCP environment variables in `.env` (see [Environment Variables](/MMGIS/setup/envs/) for full reference):

```bash
# Required to enable the endpoint (default: false)
MCP_ENABLED=true

# Default is true (hides all mutating tools even for SuperAdmins)
MCP_READ_ONLY=false

# Restrict which MMGIS capabilities may be exposed through MCP
MCP_ALLOWED_CAPABILITIES=["site.view","mission.view","mission.config.edit","mission.layer.edit","mission.create","mission.manage","data.geodatasets.read","data.datasets.read","data.stac.read","options.manage","groups.manage"]

# Optional: restrict MCP access to specific mission names
# MCP_ALLOWED_MISSIONS=["MarsDemo","EarthReference"]

# Recommended when fronting MMGIS with an OIDC/proxy gateway:
# Reject browser cookies and Long-Term Tokens on /api/mcp
MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]

# Optional per-principal rate limit (requests/min, default 120) and max body size (default 2mb)
MCP_RATE_LIMIT_MAX=120
MCP_MAX_BODY_SIZE=2mb
```

When using the core `oidc` auth provider for per-request Bearer JWTs on `/api/mcp`, set `OIDC_JWT_MCP_ONLY=true` if you want OIDC Bearer tokens accepted only on `/api/mcp` while keeping normal browser SSO elsewhere.

## Connecting Through an External Gateway (Recommended)

For team deployments, place an OIDC-aware MCP gateway (such as `agentgateway`) in front of MMGIS so desktop clients never hold static admin tokens:

1. Point the gateway's MCP backend target at `http://<mmgis-host>:8888/api/mcp` with Bearer JWT pass-through.
2. Set `MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]` (or `["proxy"]`) on MMGIS so `/api/mcp` only accepts gateway-authenticated principals.
3. Point Claude Code or another Streamable HTTP MCP client at your gateway URL (for example, `https://mcp.example.org/mcp/mmgis`).
4. Call `whoami` first to verify the resolved MMGIS identity, effective capabilities, and active server ceilings.

## Available Tool Categories

Tools are dynamically discovered from installed backend plugins:

- **Built-in (`Mcp`):** `whoami`
- **Mission & Configuration (`Config`):** `list_missions`, `get_mission_summary`, `get_mission_config`, `list_layers`, `get_layer`, `describe_config_options`, `validate_mission_config`, `list_mission_versions`, `add_layer`, `update_layer`, `remove_layer`, `update_initial_view`, `upsert_mission_config`, `rollback_mission_config`, `create_mission`, `rename_mission`, `get_general_options`, `update_general_options` (permanent mission deletion is intentionally excluded from MCP)
- **Geospatial Data (`Geodatasets`, `Datasets`, `Stac`):** `list_geodatasets`, `inspect_geodataset`, `intersect_geodataset`, `aggregate_geodataset`, `search_geodataset`, `validate_geodataset`, `list_datasets`, `search_dataset`, `list_stac_collections`
- **Shortener (`Shortener`):** `shorten_url`, `expand_url`
- **Access Auditing (`Access`):** `list_access_roles`, `list_access_groups`, `list_access_bindings` (read-only)
- **Utilities (`Utils`):** `healthcheck`, `query_tileset_times`, `inspect_tile_pyramid`, `get_elevation_profile`, `get_raster_bands`, `get_raster_minmax`, `inspect_raster_metadata`, `sample_raster_points`, `transform_coordinates`, `spice_ll2aerll`, `spice_ll2aerll_bulk`, `spice_chronice`, `proj4_to_wkt`, plus SuperAdmin & Data Admin diagnostics (`data.datasets.write`): `spice_kernel_coverage`, `spice_sun_angles`, `spice_visibility_windows`, `inspect_raster_stats`, `sample_slope_aspect`

Write tools support `dryRun: true` previews and `expectedVersion` optimistic concurrency checks; `rollback_mission_config` appends a new version without erasing history.

## Contributing MCP Tools from Plugins

Any backend plugin under `plugins/<container>/backend/<PluginName>/` can expose MCP tools without modifying core `server.js` by declaring `"mcp"` in its `plugin.json`. Two complementary styles are supported (and can be combined):

1. **Co-located 1-to-1 routes (`"routes"` + `API/routeBuilder.js`):** Use `defineRoute(router, { method, path, capability, handler, surfaces: { mcp: { ... } } })` right where the Express route is declared so HTTP `authorize()` and MCP share a single capability and stay in sync. Routes not exposed to MCP remain plain `router.get(...)`/`router.post(...)`.
2. **Composite tools (`"tools"`):** For multi-step or tree-transforming tools that don't map 1-to-1 to a single REST route (such as `Config/mcp/`), export a factory `(z, { invokeRouter, mcpPolicy }) => [...]`.

```json
{
  "id": "my-backend",
  "name": "MyBackend",
  "mcp": {
    "routes": "./routes/myRouter.js",
    "tools": "./mcp/index.js"
  }
}
```

Example co-located route in `routes/myRouter.js`:

```js
const { defineRoute } = require("../../../../../API/routeBuilder");

defineRoute(router, {
  method: "get",
  path: "/items",
  capability: "site.view",
  surfaces: {
    mcp: {
      name: "list_items",
      description: "List items managed by MyBackend.",
      mutating: false,
      inputSchema: (z) => ({
        query: z.string().optional().describe("Optional filter"),
      }),
    },
  },
  handler(req, res) {
    res.json({ status: "success", items: [] });
  },
});
```

Non-core plugin tool names are automatically prefixed with `<plugin-slug>_` to prevent naming collisions, and every declared `capability` is validated against `API/permissions/policy.js` at startup.
