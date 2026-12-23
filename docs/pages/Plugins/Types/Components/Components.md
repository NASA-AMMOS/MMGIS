---
title: Component Plugins
slug: plugins/types/components
sidebar:
  order: 5
description: "Persistent MMGIS UI component plugins (such as Search and OperationsClock) mounted in the application workspace."
---

**Component plugins** (`plugins/<container>/components/<ComponentName>/`) render persistent workspace UI widgets directly on the MMGIS chrome — unlike sidebar [Tool Plugins](/MMGIS/plugins/tools/), which open and close exclusively inside the left tool panel.

## Core Component Plugins

`OperationsClock` · `Search`

See the [Components Reference](/MMGIS/plugins/components/) for usage and configuration of each core component.

## Structure & Lifecycle

Each component directory provides a `plugin.json` manifest and a frontend module that mounts into the workspace when enabled for a mission under [Configure → Tabs](/MMGIS/configure/tabs/) (**Components** tab):

- **`plugin.json`** — Declares `type: "component"`, display metadata, and optional Configure schema fields.
- **Lifecycle module** — Initializes persistent UI controls, subscribes to MMGIS singletons (`L_`, `Map_`, `Globe_`, `TimeControl`), and tears down cleanly on mission switch.
