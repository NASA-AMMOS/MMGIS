---
title: Backends
slug: backends
sidebar:
  order: 1
description: "Overview of MMGIS core backend plugins, Express route registration, RBAC enforcement, and plugin authoring."
---

MMGIS backend features are modular **Backend plugins** (`plugins/core/backend/<PluginName>/`) loaded into the Express server at startup. Each plugin owns its REST routes, Sequelize models, permission declarations, and optional [MCP tools](/MMGIS/mcp/plugin-tools/).

| Guide | What It Covers |
| --- | --- |
| [Core Backend Plugins](/MMGIS/backends/core-plugins/) | Reference table of all 16 built-in backend plugins, their mount paths, and related docs. |
| [Authoring Backend Plugins](/MMGIS/backends/authoring/) | Plugin directory layout, `plugin.json` manifest, `s.authorize` / `defineRoute`, and MCP opt-in. |
