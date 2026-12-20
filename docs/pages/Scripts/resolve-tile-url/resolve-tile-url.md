---
title: resolve-tile-url.js
slug: scripts/resolve-tile-url
sidebar:
  order: 8
description: "Resolve rotating or versioned TileJSON endpoints to concrete {z}/{x}/{y} vector tile URLs for MMGIS layers."
---

`auxiliary/resolve-tile-url/resolve-tile-url.js` resolves vector tile source URLs from TileJSON metadata endpoints (such as OpenFreeMap's rotating planet URLs) into concrete `{z}/{x}/{y}` template URLs ready for MMGIS `vectortile` or `vectortile3d` layer configurations.

## Usage

```bash
# Print the resolved {z}/{x}/{y} tile URL
node auxiliary/resolve-tile-url/resolve-tile-url.js https://tiles.openfreemap.org/planet

# Print full TileJSON metadata (zoom range, bounds, attribution, and sample layers)
node auxiliary/resolve-tile-url/resolve-tile-url.js --info https://tiles.openfreemap.org/planet
```

## Options

| Flag | Description |
| --- | --- |
| `--info` | Display full TileJSON metadata (`Format`, `Tile URL`, `Min Zoom`, `Max Zoom`, `Name`, `Description`, `Attribution`, `Bounds`, `Center`, and sampled vector layer names). |
| `--help` | Show CLI usage and exit. |

If the input URL already contains `{z}`, `{x}`, and `{y}` placeholders, the script prints it directly without fetching metadata.
