---
title: Reference Mission Blueprints
slug: configure/blueprints
sidebar:
  order: 2
description: "Bootstrap sample missions from built-in Reference Mission blueprints (Earth, Lunar South Pole, Mars) and author new mission blueprint variants."
---

**Blueprints** under `blueprints/Missions/` are self-contained mission templates shipped with MMGIS containing a complete `config.*.json`, sample layer assets, and optional GeoDatasets for one-click bootstrapping from Configure.

## Built-In Variants

| Variant Key | Mission Name | Body | Projection | Summary |
| --- | --- | --- | --- | --- |
| `default` | `Reference-Mission` | Earth | `EPSG:3857` (Web Mercator) | Full-featured Earth demo with 20+ layers and 14 tools |
| `Lunar-SouthPole` | `Reference-Mission-Lunar-SouthPole` | Moon | `IAU2000:30120` (South Polar Stereographic) | Lunar south pole mission with basemap tiles |
| `Mars` | `Reference-Mission-Mars` | Mars | Planetary Mars CRS | Mars mission template with SightlineTool (Sol observers) |

## Creating a Reference Mission

1. Open `/configure` and click **New Mission**.
2. Check **Setup Reference Mission Demo**.
3. Choose a variant (`Earth Default`, `Lunar South Pole`, or `Mars`).
4. Click **Make Mission**.

If the mission already exists, creating it again refreshes it to the latest blueprint version.

## Iterating on Blueprints (Development Mode)

When running with `NODE_ENV=development`, opening a Reference Mission's **Home** tab in Configure reveals two blueprint actions:

- **Save to Base Blueprint** — Writes the mission's current configuration back to `blueprints/Missions/<Variant>/config.*.json`.
- **Load from Template** — Resets the live mission configuration back to the repository blueprint.

## Adding a New Variant

1. Create a folder under `blueprints/Missions/Reference-Mission-<Variant>/` containing `config.reference-mission-<variant>.json`, `Layers/`, and optional `Geodatasets/` or `Data/` directories.
2. Register the variant in `REFERENCE_MISSION_VARIANTS` inside `plugins/core/backend/Utils/missionTemplates.js`.
3. Verify creation from Configure → **New Mission** → **Setup Reference Mission Demo**.

See `blueprints/README.md` in the repository for the complete variant schema and asset layout conventions.
