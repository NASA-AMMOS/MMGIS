---
title: Tool Plugins
slug: plugins/tools
sidebar:
  order: 1
description: "Interactive MMGIS sidebar tool plugins implementing make() and destroy() lifecycles across the 2D map, 3D globe, and Viewer."
---

**Tool plugins** (`plugins/<container>/tools/<ToolName>/`) add interactive analysis, inspection, and authoring tools to the MMGIS toolbar.

## Core Tool Plugins

`Animation` · `Curtain` · `Draw` · `Identifier` · `Info` · `Layers` · `Legend` · `Measure` · `Sightline` · `Sites` · `Viewshed`

See the [Tools Reference](/MMGIS/tools/) for end-user and Configure usage of each core tool.

## Structure & Lifecycle

Each tool directory provides a `plugin.json` manifest and a JavaScript module implementing:

- **`make()`** — Called when the user opens the tool; mounts UI into the tool panel and attaches map/globe/viewer listeners.
- **`destroy()`** — Called when the user closes or switches tools; unmounts UI and cleans up event listeners and temporary layers.

Tools can also declare `"connections"` in `plugin.json` when they depend on an outbound [Service Connection](/MMGIS/plugins/connections/), and configure per-mission options in [Configure → Tabs](/MMGIS/configure/tabs/) (**Tools** tab).
