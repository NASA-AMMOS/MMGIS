---
title: Components
slug: configure/tabs/components
sidebar:
  order: 5
description: "Enable and configure page-level MMGIS component plugins such as Search and OperationsClock."
---

The **Components** tab appears in Configure whenever one or more component plugins are registered (`plugins/core/components/` or external component plugins). Unlike sidebar [Tools](/MMGIS/configure/tabs/tools/), components render persistent UI widgets directly on the map workspace.

## Core Components

| Component | Purpose |
| --- | --- |
| **Search** | Top-bar geocoding and layer-feature search bar across configured searchable layers. |
| **OperationsClock** | Configurable interval-based time-range button bar (past intervals, today, future intervals) docked at the bottom center of the screen for operations workflows. See [OperationsClock](/MMGIS/plugins/components/operations-clock/). |

## Configuring Components

1. Toggle a component **On** or **Off** for the active mission.
2. Expand its configuration form (generated automatically from the plugin's `plugin.json` `config` schema) to set mission-specific parameters.
3. Click **Save** in the bottom SaveBar to persist changes into the mission configuration.

For building custom component plugins, see [Component Plugins](/MMGIS/plugins/components/).
