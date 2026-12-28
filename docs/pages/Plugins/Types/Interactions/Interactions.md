---
title: Interaction Plugins
slug: plugins/types/interactions
sidebar:
  order: 6
description: "Declarative map, feature, and cursor event-hook plugins that bind user actions to MMGIS behaviors."
---

**Interaction plugins** (`plugins/<container>/interactions/<InteractionName>/`) attach declarative event handlers to map, feature, and cursor lifecycle phases without hardcoding behavior into individual layer types or tools.

## Core Interaction Plugins

`ChemistryUse` · `CursorHide` · `CursorShow` · `DrawContextMenu` · `EventNotify` · `InfoOpen` · `InfoSilent` · `SearchUrl` · `Select` · `ViewerOpenPanel` · `ViewerUpdate` · `WaypointImage` · `WaypointModel`

See the [Interactions Reference](/MMGIS/plugins/interactions/) for per-interaction trigger phases and configuration options.

## Structure & Lifecycle

Each interaction directory provides a `plugin.json` manifest and a JavaScript handler registered with the interaction dispatcher:

- **Declarative phases** — Bind to click, hover, double-click, context-menu, or selection events across 2D Leaflet and 3D Globe features.
- **Composable per layer** — Missions wire multiple interactions onto a layer in [Configure → Tabs](/MMGIS/configure/tabs/) (**Layers** tab) so clicks can simultaneously select a feature, open the Info tool, and load media in the Viewer panel.
