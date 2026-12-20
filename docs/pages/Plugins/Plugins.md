---
title: Plugins
slug: plugins
sidebar:
  order: 0
description: "Unified MMGIS plugin architecture supporting 8 plugin types: tools, backend modules, layer types, layer attachments, components, interactions, auth providers, and service connections."
---

MMGIS uses a unified plugin architecture under `/plugins/` where built-in capabilities live in `plugins/core/<type>/` and organization-specific or third-party plugins drop into `plugins/<container>/<type>/` (automatically gitignored).

Every plugin declares a `plugin.json` manifest so MMGIS can discover, validate, load, and document it without modifying core `server.js` or frontend bootstraps.

## Supported Plugin Types

| Plugin Type | Directory | Purpose | Core Examples |
| --- | --- | --- | --- |
| [Tools](/MMGIS/plugins/tools/) | `plugins/<container>/tools/` | Interactive sidebar tools operating across 2D Map, 3D Globe, and Viewer. | `Layers`, `Draw`, `Measure`, `Identifier`, `Viewshed`, `Animation` |
| [Backend](/MMGIS/plugins/backend/) | `plugins/<container>/backend/` | Express API routes, Sequelize models, WebSocket handlers, and MCP tools. | `Config`, `Geodatasets`, `Datasets`, `Draw`, `Stac`, `Mcp`, `Utils` |
| [Layer Types](/MMGIS/plugins/layertypes/) | `plugins/<container>/layertypes/` | Custom map/globe/viewer data renderers and Configure CMS forms. | `Tile`, `Vector`, `VectorTile`, `ThreeDTiles`, `Data`, `Model`, `Velocity` |
| [Layer Attachments](/MMGIS/plugins/layerattachments/) | `plugins/<container>/layerattachments/` | Visual overlays and enrichments attached to existing layers. | `Labels`, `ImageOverlays`, `PathGradient`, `UncertaintyEllipses`, `Bearing` |
| [Components](/MMGIS/plugins/components/) | `plugins/<container>/components/` | Persistent UI widgets mounted in the MMGIS chrome. | `Search`, `OperationsClock` |
| [Interactions](/MMGIS/plugins/interactions/) | `plugins/<container>/interactions/` | Declarative event hooks wired to map/feature/cursor lifecycle phases. | `Select`, `InfoOpen`, `ViewerOpenPanel`, `DrawContextMenu` |
| [Auth Providers](/MMGIS/plugins/auth/) | `plugins/<container>/auth/` | Pluggable login & token authentication providers (`AUTH_PROVIDERS`). | `Local`, `Oidc`, `Proxy`, `Ldap` |
| [Service Connections](/MMGIS/plugins/connections/) | `plugins/<container>/connections/` | Outbound third-party credentials (e.g. NASA Earthdata) used by tools/backends. | External org-specific connectors |

:::tip[Building External Plugins]
Place external plugin repositories under `plugins/<your-org>/` (for example `plugins/MMGIS-Plugins/`). See [Plugin Development](/MMGIS/contributing/development/) for scaffolding, CI, and bundling conventions.
:::
