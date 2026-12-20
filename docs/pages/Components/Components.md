---
title: Component Plugins
slug: plugins/components
sidebar:
  order: 5
description: "Persistent MMGIS UI chrome component plugins such as Search and OperationsClock."
---

**Component plugins** (`plugins/<container>/components/<ComponentName>/`) are page-level UI widgets initialized once when a mission loads and mounted directly inside the MMGIS application chrome (unlike sidebar Tools, they have no toolbar toggle or open/close lifecycle). They are enabled and configured in the **Components** tab of `/configure`.

## Core Components

| Component | Description |
| --- | --- |
| **Search** | Global Feature Search bar for querying features across configured vector/GeoDataset layers and jumping directly to matches on the map and globe. |
| **OperationsClock** | Interval-based time-range selector widget (`-2`, `-1`, `today`, `+1`, `+2` buttons, date picker, and tooltips) configurable with `pastInterval`, `futureInterval`, `pastUnit`, `futureUnit`, `liveRefreshInterval`, and `useInitialStartTime`. |

Scaffold a custom component plugin with `npm run plugins -- create component <Name> --container <container>` (see [Installing & Managing Plugins (CLI)](/MMGIS/plugins/cli/)).
