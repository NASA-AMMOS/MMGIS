---
title: Installing & Managing Plugins (CLI)
slug: plugins/cli
sidebar:
  order: 1
  label: Installing & CLI
description: "Reference for the MMGIS Plugin CLI (npm run plugins -- <command>) to install NASA-AMMOS/MMGIS-Plugins, manage plugin state, scaffold new plugins, and validate manifests."
---

The **MMGIS Plugin CLI** (`npm run plugins -- <command>`, alias `npm run plugin -- <command>` or `node plugin-cli/cli.js <command>`) manages installing, enabling/disabling, updating, scaffolding, activating, and validating MMGIS plugins.

:::caution[Security, Verification & Custom Docker Builds]
- **Non-official plugin sources:** Plugins run code directly inside the MMGIS backend (Express/Node.js) and frontend. Only install plugins from sources you trust — the responsibility is on the **builder and deployer** to audit, test, and verify any non-official plugin before deploying to production.
- **Pre-built Docker images:** You **cannot** use the pre-built GitHub Container Registry (`ghcr.io`) MMGIS Docker image when using custom or external plugins. Install your plugins with the CLI first and build your own Docker image (`docker build -t mmgis .`) so plugin code and npm/Python dependencies are bundled into the image.
:::

## Quick Start with `MMGIS-Plugins`

The official external plugin collection at **[NASA-AMMOS/MMGIS-Plugins](https://github.com/NASA-AMMOS/MMGIS-Plugins)** is pre-registered in `plugin-cli/registries.json` under the short name `MMGIS-Plugins`:

```bash
# Install all plugins from NASA-AMMOS/MMGIS-Plugins
npm run plugins -- install MMGIS-Plugins

# Install and enable only selected plugins
npm run plugins -- install MMGIS-Plugins --only Chemistry,Isochrone

# Pull updates for all installed plugin repositories
npm run plugins -- update

# Remove an installed plugin repository
npm run plugins -- uninstall MMGIS-Plugins
```

External repositories are installed into `plugins/<org>--<repo>/` (for example `plugins/NASA-AMMOS--MMGIS-Plugins/`), which is automatically gitignored. Enable/disable state is persisted in `plugins/plugin-state.json`.

## Commands

| Command | Description |
| --- | --- |
| `list` | List all discovered plugins (core and external) with enabled/disabled status. |
| `install <git-url\|path\|name>` | Install a plugin repo by Git URL, local directory path, or registered short name (`--only`, `--link`). |
| `uninstall <repo-name>` | Remove an installed external plugin repository (cannot uninstall `core`). |
| `enable <plugin-id>` | Enable a disabled plugin. |
| `disable <plugin-id>` | Disable an optional plugin (required core plugins cannot be disabled). |
| `enable-all` | Enable all plugins (use `--container <name>` to scope to one repository). |
| `disable-all` | Disable all non-required plugins (use `--container <name>` to scope). |
| `update [repo-name]` | Pull the latest commits for one or all installed Git plugin repositories. |
| `create <type> <Name>` | Scaffold a new plugin (`tool`, `backend`, `component`, `interaction`, `layertype`, `layerattachment`). |
| `destroy <plugin-id>` | Delete a plugin directory (prompts for confirmation unless `--force` is passed). |
| `activate` | Regenerate `src/pre/*.js` frontend plugin registries without a full Webpack build. |
| `validate` | Validate all plugin `plugin.json` manifests, references, and stale `src/pre/` registrations. |
| `deps` | Display plugin dependency graph and detect conflicts or missing dependencies. |
| `info <plugin-id>` | Print detailed manifest, version, and dependency metadata for a plugin. |
| `registry add <git-url>` | Register a Git repository URL in `plugin-cli/registries.json`. |
| `registry remove <name>` | Remove a registered repository by short name. |
| `registry list` | List all registered plugin repositories. |

## Flags

| Flag | Applies To | Description |
| --- | --- | --- |
| `--only <names>` | `install` | Comma-separated plugin names to keep enabled; disables the rest from that repo. |
| `--link` | `install` | Symlink a local directory instead of copying (falls back to junction on Windows). |
| `--container <name>` | `create`, `enable-all`, `disable-all` | Target plugin container directory name. |
| `--extends <typeId>` | `create layertype` | Inherit a built-in layer type renderer and override only one surface. |
| `--force` | `create`, `destroy` | Allow scaffolding into `core` or skip delete confirmation prompts. |
| `--json` | All commands | Output machine-readable JSON. |
| `--no-color` | All commands | Disable ANSI color output (also respects `NO_COLOR`). |
| `--tier`, `--description`, `--license`, `--author` | `registry add` | Optional metadata saved alongside a registered repository. |

## Plugin IDs

Commands that target a single plugin (`enable`, `disable`, `info`, `destroy`) accept either:

- **Full ID:** `<container>/<type>/<name>` (e.g. `core/tools/Draw`, `NASA-AMMOS--MMGIS-Plugins/tools/Chemistry`)
- **Short name:** `<name>` (matches the first discovered plugin with that name)

## Scaffolding & Local Development

```bash
# Scaffold a new external tool or backend plugin
npm run plugins -- create tool SpectralAnalysis --container my-plugins
npm run plugins -- create backend DataIngest --container my-plugins

# Scaffold a layer type that extends an existing built-in renderer
npm run plugins -- create layertype CustomVector --extends vector --container my-plugins

# Link a local plugin repository during active development
npm run plugins -- install ../my-plugins --link

# Regenerate frontend plugin imports & validate manifests
npm run plugins -- activate
npm run plugins -- validate
```

:::note[Plugin Dependencies]
Plugin npm dependencies declared in `plugin.json` are resolved and installed automatically during `npm install` (or manually via `npm run plugins:install`). If a plugin declares Python dependencies, run `npm run build` and install the generated `plugin-python-requirements.txt` / `plugin-conda-deps.txt` files as described in [Installation](/MMGIS/setup/installation/).
:::
