---
title: Sightline
slug: backends/sightline
description: "Backend plugin running Python SPICE and DEM terrain scripts for horizon profiles, sightmaps, and visibility analysis."
---

The **Sightline** backend plugin (`plugins/core/backend/Sightline/`) invokes bundled Python scripts (`HorizonProfile.py`, `sightmap.py`, `visibility.py`) using DEMs and SPICE kernels to compute terrain horizon profiles, line-of-sight maps, and target visibility windows.

- **Plugin ID:** `core-sightline`
- **Mount Path:** `/api/sightline`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/sightline/horizonprofile` | Computes an azimuth-elevation terrain horizon profile from an observer point. |
| `POST /api/sightline/sightmap` | Generates a 2D line-of-sight visibility raster from observer coordinates. |
| `POST /api/sightline/visibility` | Evaluates observer-to-target visibility windows against terrain and SPICE ephemerides. |

## Related Documentation

- [Sightline Tool](/MMGIS/tools/sightline/)
