---
layout: page
title: Interactions
permalink: /configure/interactions
parent: Configure
nav_order: 3
---

# Interactions

**Interaction plugins** (`plugins/core/interactions/`) replace legacy monolithic layer [Kinds](/MMGIS/configure/kinds) with a composable pipeline executed whenever a user clicks, hovers, or mouses out of a feature.

## Execution Phases

Each interaction runs in one of three ordered phases:

| Phase | When It Runs | Core Examples |
|---|---|---|
| `preamble` | Always before the layer's configured behavior | `Select` |
| `main` | Chosen per layer in Configure (or via `kindAlias` / `defaultInteractions`) | `InfoOpen`, `WaypointImage`, `WaypointModel`, `ViewerOpenPanel`, `DrawContextMenu`, `ChemistryUse` |
| `postamble` | Always after the main phase (unless suppressed) | `InfoSilent`, `ViewerUpdate`, `SearchUrl`, `EventNotify`, `CursorShow`, `CursorHide` |

## Core Interaction Plugins

| Plugin | Role |
|---|---|
| **Select** | Highlights and selects the clicked feature (`preamble`). |
| **InfoOpen** | Sends feature metadata to the Info tool and opens the Info panel (suppresses `InfoSilent`). |
| **InfoSilent** | Sends feature metadata to the Info tool without forcing the panel open. |
| **ViewerOpenPanel** | Opens the Viewer panel when a feature with associated imagery/media is clicked. |
| **ViewerUpdate** | Updates the Viewer panel with the clicked feature's media target. |
| **WaypointImage** | Displays a top-down ortho image attachment on clicked waypoint point features. |
| **WaypointModel** | Displays a 3D model attachment on clicked waypoint point features on the Globe. |
| **DrawContextMenu** | Opens the Draw tool edit/context panel for published Draw features. |
| **ChemistryUse** | Queries linked chemistry dataset rows for the clicked feature. |
| **SearchUrl** | Updates URL/search parameters when a feature is selected. |
| **EventNotify** | Emits feature interaction events to external listeners (`mmgisAPI`). |
| **CursorShow** / **CursorHide** | Shows or hides hover cursor feedback on interactive features. |

For authoring custom interaction plugins (`npm run plugins -- create interaction <Name> --container <container>`), see [`plugins/core/interactions/README.md`](https://github.com/NASA-AMMOS/MMGIS/blob/development/plugins/core/interactions/README.md).
