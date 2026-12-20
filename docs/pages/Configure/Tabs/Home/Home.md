---
title: Home
slug: configure/tabs/home
sidebar:
  order: 2
description: "Configure a mission's initial view, planetary radii, version history, import/export, and lifecycle actions."
---

The **Home** tab manages a mission's core metadata, initial map view, planetary radii, configuration version history, and mission lifecycle operations.

## Initial View & Planetary Parameters

| Setting | Description |
| --- | --- |
| **Initial Latitude** | Starting map latitude in decimal degrees. |
| **Initial Longitude** | Starting map longitude in decimal degrees. |
| **Initial Zoom** | Starting [zoom level](https://wiki.openstreetmap.org/wiki/Zoom_levels). |
| **Initial Site** | Optional site code that overrides the default initial view and visible layers (requires the [Sites Tool](/MMGIS/tools/sites/) to be enabled and configured). |
| **Planet Radius Major** | Equatorial radius of the planetary body in meters (used for geodesic calculations and 3D rendering). |
| **Planet Radius Minor** | Polar radius of the planetary body in meters. |
| **Zoom Level of Map Scale** | Preferred default zoom level used when tools cannot infer an ideal zoom; also adds a quick-zoom button above the scale bar. |

## Landing Page Card

Configure the mission's card appearance on the MMGIS landing page (`look.card.*`), including display description, preview imagery, and ordering.

## Configuration History & Mission Lifecycle

From the Home tab you can:
- **Restore a previous version:** Roll back the active mission configuration to any saved historical snapshot.
- **Download / Upload JSON:** Export the current configuration as `config.json` or upload a modified JSON file.
- **Clone / Rename / Delete:** Duplicate a mission, rename it, or delete the mission configuration (deleting a mission does not erase files under `/Missions/`).
- **Reference Mission Blueprints:** Create a working mission from a blueprint variant under `blueprints/Missions/` (such as Earth or Lunar South Pole) or save changes back to the base blueprint in development mode. See [Reference Mission Blueprints](/MMGIS/configure/blueprints/).
