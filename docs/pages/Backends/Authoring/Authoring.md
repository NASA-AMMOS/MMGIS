---
title: Authoring Backend Plugins
slug: backends/authoring
sidebar:
  order: 2
description: "How to structure, authorize, and scaffold custom MMGIS backend plugins with optional MCP tool exposure."
---

Custom backend plugins live under `plugins/<container>/backend/<PluginName>/` and can be scaffolded with the [Plugin CLI](/MMGIS/plugins/cli/):

```bash
npm run plugins -- create backend MyPlugin --container my-org--mmgis-plugins
```

## Standard Layout

```text
plugins/<container>/backend/<PluginName>/
├── plugin.json    # Plugin id, mount path, optional npm/Python deps, optional MCP manifest
├── plugin.js      # Lifecycle hooks & Express router registration
├── routes/        # Express route handlers using s.authorize / defineRoute
└── models/        # Optional Sequelize models
```

## Mandatory Permission Declarations

:::caution[Always Declare Route Permissions]
Every backend route must explicitly declare its permission via `s.authorize(capability, resolver)` (or `defineRoute` in `API/routeBuilder.js`). Never use deprecated `ensureAdmin` or `stopGuests` helpers in new routes. See [Backend Permissions](/MMGIS/contributing/permissions/).
:::

## Optional MCP Tool Exposure

Backend plugins can expose selected routes as native `/api/mcp` tools using `defineRoute(..., { surfaces: { mcp: { ... } } })` — ordinary REST routes remain ordinary REST routes unless they opt in. See [Contributing Plugin MCP Tools](/MMGIS/mcp/plugin-tools/).
