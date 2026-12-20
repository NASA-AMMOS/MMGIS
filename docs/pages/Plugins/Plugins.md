---
title: Plugin System
slug: plugins
sidebar:
  order: 0
description: "Unified MMGIS plugin architecture supporting 8 plugin types: tools, backend modules, layer types, layer attachments, components, interactions, auth providers, and service connections."
---

MMGIS uses a unified plugin architecture under `/plugins/` where built-in capabilities live in `plugins/core/<type>/` and organization-specific or third-party plugins drop into `plugins/<container>/<type>/` (automatically gitignored).

:::note[Core Modules Are Plugins Too]
Much of MMGIS's built-in functionality — including its core **Tools**, **Layer Types**, **Layer Attachments**, **Backends**, **Auth Providers**, **Components**, and **Interactions** — is implemented as plugins under `plugins/core/` using the exact same manifest and lifecycle contracts available to external plugins.
:::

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

## Installing External Plugins (`MMGIS-Plugins`)

Official community and mission-specific plugins (such as `Chemistry`, `Isochrone`, and additional tools/backends) live in **[NASA-AMMOS/MMGIS-Plugins](https://github.com/NASA-AMMOS/MMGIS-Plugins)**, which is pre-registered as `MMGIS-Plugins` in `plugin-cli/registries.json`.

Use the built-in **[Plugin CLI](/MMGIS/plugins/cli/)** (`npm run plugins -- <command>`) to install, filter, enable/disable, update, or scaffold plugins:

```bash
# Install the official NASA-AMMOS/MMGIS-Plugins repository
npm run plugins -- install MMGIS-Plugins

# Install only specific plugins from a repo (leaving others disabled)
npm run plugins -- install MMGIS-Plugins --only Chemistry,Isochrone

# Install from any Git URL or local directory (add --link to symlink for dev)
npm run plugins -- install https://github.com/<org>/<repo>.git
npm run plugins -- install ../my-local-plugins --link

# Inspect installed plugins and validate manifests
npm run plugins -- list
npm run plugins -- validate
```

## Automatic Plugin Documentation

Both the **Starlight documentation site** and the **MCP docs reader** (`list_docs`, `search_docs`, `read_doc`, `mmgis://docs/<slug>`) automatically discover documentation placed directly inside any plugin directory (`plugins/<container>/<type>/<Name>/`):

- Add a **`README.md`** (case-insensitive, e.g. `readme.md`) or **`docs.md`** (takes precedence if you want user-facing docs separate from a developer `README.md`) in the plugin's top-level directory alongside `plugin.json`.
- YAML frontmatter (`title`, `slug`, `description`) is optional — if omitted, MMGIS synthesizes it automatically from `plugin.json` (`display_name` / `name`, `description`) and groups the page under the matching section in the **Plugins** sidebar category (`Tools`, `Layer Types`, `Layer Attachments`, `Backends`, `Auth Providers`, `Components`, `Interactions`, or `Service Connections`).
- External plugins (`container !== "core"`) automatically receive an `External` badge in the sidebar.

:::tip[Full Plugin CLI & Development Guides]
See the [Plugin CLI Reference](/MMGIS/plugins/cli/) for all commands (`install`, `enable`/`disable`, `create`, `activate`, `validate`, `deps`, `registry`), and [Plugin Development](/MMGIS/contributing/development/) for authoring and testing conventions.
:::
