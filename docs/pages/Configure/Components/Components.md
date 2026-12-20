---
title: Components
slug: configure/components
sidebar:
  order: 7
description: "For authoring custom component plugins (npm run plugins -- create component <Name> --container <container>), see plugins/core/components/README.md."
---

**Component plugins** (`plugins/core/components/`) are page-level UI widgets initialized once when a mission loads (unlike sidebar Tools, they have no toolbar toggle or open/close lifecycle). They are enabled and configured in the **Components** tab of `/configure`.

## Core Components

| Component | Description |
|---|---|
| **Search** | Global Feature Search bar for querying features across configured vector/GeoDataset layers and jumping directly to matches on the map and globe. |
| **OperationsClock** | Interval-based time-range selector widget (`-2`, `-1`, `today`, `+1`, `+2` buttons, date picker, and tooltips) configurable with `pastInterval`, `futureInterval`, `pastUnit`, `futureUnit`, `liveRefreshInterval`, and `useInitialStartTime`. |

For authoring custom component plugins (`npm run plugins -- create component <Name> --container <container>`), see [`plugins/core/components/README.md`](https://github.com/NASA-AMMOS/MMGIS/blob/development/plugins/core/components/README.md).
