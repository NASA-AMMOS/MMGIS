---
layout: page
title: Components
permalink: /configure/components
parent: Configure
nav_order: 5
---

# Components

**Component plugins** (`plugins/core/components/`) are page-level UI widgets initialized once when a mission loads (unlike sidebar Tools, they have no toolbar toggle or open/close lifecycle). They are enabled and configured in the **Components** tab of `/configure`.

## Core Components

| Component | Description |
|---|---|
| **Search** | Global Feature Search bar for querying features across configured vector/GeoDataset layers and jumping directly to matches on the map and globe. |
| **OperationsClock** | Persistent mission operations clock widget supporting UTC, spacecraft/planetary time (such as Mars Sol / LMST), and configurable clock readouts. |

For authoring custom component plugins (`npm run plugins -- create component <Name> --container <container>`), see [`plugins/core/components/README.md`](https://github.com/NASA-AMMOS/MMGIS/blob/development/plugins/core/components/README.md).
