---
title: populateMosaics.js
slug: scripts/populate-mosaics
sidebar:
  order: 12
description: "Populate panoramic mosaic image entries (properties.images) on rover waypoint GeoJSON features from a CSV table."
---

`auxiliary/populateMosaics/populateMosaics.js` joins a mosaic parameter CSV onto a rover waypoint GeoJSON file by matching `(sol, site, pos)` and appends panoramic `properties.images[]` entries formatted for the MMGIS [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/).

## Prerequisites

```bash
npm install csv-parser
```

## Usage

```bash
node auxiliary/populateMosaics/populateMosaics.js <input.geojson> <mosaic_params.csv> <url_prefix> <output.geojson>
```

| Argument | Description |
| --- | --- |
| `input.geojson` | Input GeoJSON where each feature has `properties.sol`, `properties.site`, and `properties.pos`. |
| `mosaic_params.csv` | CSV file with header `mos_name,rows,columns,azmin,azmax,elmin,elmax,elzero`. |
| `url_prefix` | Base URL/path prepended to `<mos_name>.jpg` for each image's `url` field. |
| `output.geojson` | Destination GeoJSON path with populated `properties.images[]` panoramic entries (`isPanoramic: true`). |
