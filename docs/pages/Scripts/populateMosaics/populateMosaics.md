---
title: populateMosaics.js
slug: scripts/populate-mosaics
sidebar:
  order: 12
description: "Populate panoramic mosaic image entries (properties.images) on MSL-style rover waypoint GeoJSON features from a CSV table."
---

`auxiliary/populateMosaics/populateMosaics.js` joins a mosaic parameter CSV onto a rover waypoint GeoJSON file by matching `(sol, site, pos)` and appends panoramic `properties.images[]` entries formatted for the MMGIS [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/).

## Prerequisites

Install `csv-parser` inside `auxiliary/populateMosaics/` (or with `--no-save` so the repo's root `package.json` is not modified):

```bash
npm install --no-save csv-parser
```

## Usage

```bash
node auxiliary/populateMosaics/populateMosaics.js <input.geojson> <mosaic_params.csv> <url_prefix/> <output.geojson>
```

| Argument | Description |
| --- | --- |
| `input.geojson` | Input GeoJSON where waypoint features carry `properties.sol`, `properties.site`, and `properties.pos`. |
| `mosaic_params.csv` | CSV file with header `mos_name,rows,columns,azmin,azmax,elmin,elmax,elzero`. |
| `url_prefix/` | Base URL/path prepended directly to `<mos_name>.jpg` (**must include a trailing `/`**). |
| `output.geojson` | Destination GeoJSON path with populated `properties.images[]` entries (`isPanoramic: true`). |

## Important Constraints

:::caution[Hardcoded MSL `mos_name` Character Offsets]
`populateMosaics.js` parses `sol`, `site`, and `pos` from fixed character positions in `mos_name`:

- `sol` = `mos_name.substr(7, 4)` (characters 7–10)
- `site` = `mos_name.substr(15, 3)` (characters 15–17)
- `pos` = `mos_name.substr(24, 4)` (characters 24–27)

Example valid `mos_name`: `N_L000_0123_EDR005CYL_S_0042` (`sol=123`, `site=5`, `pos=42`).

Non-conforming names parse as `NaN_NaN_NaN` and will **not** match valid waypoints — and can inadvertently attach to any GeoJSON feature missing `sol`/`site`/`pos`.
:::

- **One mosaic per `(sol, site, pos)`:** Multiple CSV rows sharing the same `(sol, site, pos)` overwrite each other (the last CSV row wins).
- **Hardcoded `.jpg` & trailing `/`:** Image URLs are built via `url_prefix + mos_name + ".jpg"`, so omit `.jpg` in `mos_name` and always include a trailing `/` on `url_prefix`.
