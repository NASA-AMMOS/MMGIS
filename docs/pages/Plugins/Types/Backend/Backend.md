---
title: Backend Plugins
slug: plugins/backend
sidebar:
  order: 2
description: "Express backend plugins registering REST routes, Sequelize models, RBAC permissions, and optional MCP tools."
---

**Backend plugins** (`plugins/<container>/backend/<PluginName>/`) extend the MMGIS Express server with REST endpoints, PostgreSQL/PostGIS Sequelize models, background jobs, WebSocket hooks, and optional [MCP tools](/MMGIS/mcp/plugin-tools/).

## Core Backend Plugins

`Access` · `Accounts` · `Broadcast` · `Config` · `Datasets` · `Draw` · `GeneralOptions` · `Geodatasets` · `LongTermToken` · `Mcp` · `Shortener` · `Sightline` · `Stac` · `Users` · `Utils` · `Webhooks`

## Standard Layout

```text
plugins/<container>/backend/<PluginName>/
├── plugin.json    # Plugin id, mount path, optional "mcp" routes/tools manifest
├── plugin.js      # Lifecycle hooks & Express router registration
├── routes/        # Express route handlers (using s.authorize / defineRoute)
└── models/        # Optional Sequelize models
```

:::caution[Mandatory Permission Declarations]
Every backend route must explicitly declare its permission via `s.authorize(capability, resolver)` (or `defineRoute` in `API/routeBuilder.js`). Never use legacy `ensureAdmin` or `stopGuests` helpers in new routes. See [Permissions](/MMGIS/contributing/permissions/).
:::
