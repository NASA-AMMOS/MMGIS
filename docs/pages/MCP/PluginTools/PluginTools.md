---
title: Contributing Plugin MCP Tools
slug: mcp/plugin-tools
sidebar:
  order: 4
description: "Expose co-located 1-to-1 Express routes or composite MCP tools from external MMGIS backend plugins via plugin.json."
---

Any backend plugin under `plugins/<container>/backend/<PluginName>/` can expose MCP tools without modifying core `server.js` by declaring `"mcp"` in its `plugin.json`.

## Two Complementary Patterns

1. **Co-located 1-to-1 routes (`"routes"` + `API/routeBuilder.js`):** Use `defineRoute(router, { method, path, capability, handler, surfaces: { mcp: { ... } } })` right where the Express route is declared so HTTP `authorize()` and MCP share a single capability and stay in sync. Routes not exposed to MCP remain plain `router.get(...)`/`router.post(...)`.
2. **Composite tools (`"tools"`):** For multi-step or tree-transforming tools that do not map 1-to-1 to a single REST route (such as `Config/mcp/`), export a factory `(z, { invokeRouter, mcpPolicy }) => [...]`.

## Manifest Example

```json title="plugin.json"
{
  "id": "my-backend",
  "name": "MyBackend",
  "mcp": {
    "routes": "./routes/myRouter.js",
    "tools": "./mcp/index.js",
    "routerKey": "router",
    "baseUrl": "/api/mybackend"
  }
}
```

`"routes"` may be a string or an array of route-module paths; `"routerKey"` (optional, defaults to the plugin's first alias or lowercased plugin name) and `"baseUrl"` (optional) override the exported router key and mount path used by `invokeRouter`.

## Co-Located Route Example

```js title="routes/myRouter.js"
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

:::note[Automatic Namespacing & Validation]
Non-core plugin tool names are automatically prefixed with `<plugin-slug>_` (with non-alphanumeric characters normalized to `_`) to prevent naming collisions, and every declared `capability` is validated against `API/permissions/policy.js` at startup.
:::
