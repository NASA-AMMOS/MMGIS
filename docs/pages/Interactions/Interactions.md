---
title: Interaction Plugins
slug: plugins/interactions
sidebar:
  order: 6
description: "Declarative map, feature, cursor, and viewer event hook plugins wired into MMGIS lifecycle phases."
---

**Interaction plugins** (`plugins/<container>/interactions/<InteractionName>/`) replace legacy monolithic layer [Kinds](/MMGIS/configure/kinds/) with a composable pipeline executed whenever a user clicks, hovers, or mouses out of a feature.

## Execution Phases

Each interaction runs in one of three ordered phases:

| Phase | When It Runs | Core Examples |
| --- | --- | --- |
| `preamble` | Always before the layer's configured behavior | `Select`, `CursorShow`, `CursorHide` |
| `main` | Chosen per layer in Configure (or via `kindAlias` / `defaultInteractions`) | `InfoOpen`, `WaypointImage`, `WaypointModel`, `ViewerOpenPanel`, `DrawContextMenu`, `ChemistryUse` |
| `postamble` | Always after the main phase (unless suppressed) | `InfoSilent`, `ViewerUpdate`, `SearchUrl`, `EventNotify` |

## Core Interaction Plugins

| Plugin | Role |
| --- | --- |
| **Select** | Highlights and selects the clicked feature (`preamble`). |
| **InfoOpen** | Sends feature metadata to the Info tool and opens the Info panel (suppresses `InfoSilent`). |
| **InfoSilent** | Sends feature metadata to the Info tool without forcing the panel open. |
| **ViewerOpenPanel** | Opens the Viewer panel whenever it is hidden and zooms to the clicked feature. |
| **ViewerUpdate** | Updates the Viewer panel with the clicked feature's media target. |
| **WaypointImage** | Displays a top-down ortho image attachment on clicked waypoint point features. |
| **WaypointModel** | Displays a 3D model attachment on clicked waypoint point features on the Globe. |
| **DrawContextMenu** | Opens the Draw tool edit/context panel for published Draw features. |
| **ChemistryUse** | Queries linked chemistry dataset rows for the clicked feature. |
| **SearchUrl** | Updates URL/search parameters when a feature is selected. |
| **EventNotify** | Dispatches a `newActiveFeature` `CustomEvent` on `document` for external listeners. |
| **CursorShow** / **CursorHide** | Shows or hides hover cursor feedback on interactive features (`preamble`, `hover` / `mouseout`). |

Scaffold a custom interaction plugin with `npm run plugins -- create interaction <Name> --container <container>` (see [Installing & Managing Plugins (CLI)](/MMGIS/plugins/cli/)).
