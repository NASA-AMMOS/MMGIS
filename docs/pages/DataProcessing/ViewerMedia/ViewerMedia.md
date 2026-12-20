---
title: Viewer Media & Panoramas
slug: data-processing/viewer-media
sidebar:
  order: 7
description: "Prepare Deep Zoom Images (DZI), equirectangular panoramas, rover mosaics, videos, and PDFs for the MMGIS Viewer Panel."
---

Prepare high-resolution imagery, 360° panoramas, videos, and documents for the [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/) (`properties.images[]` on GeoJSON features) and [Video Layers](/MMGIS/configure/layers/video/).

## 1. Deep Zoom Images (`.dzi`) for Gigapixel Imagery

Large scientific images (e.g. rover Mastcam/NAVCAM mosaics or microscopic imagery) should be tiled into **Deep Zoom Image** pyramids for OpenSeadragon:

```bash
# Using libvips (fast, low memory)
vips dzsave input_mosaic.tif output_name --suffix .jpg[Q=85]
```

This creates `output_name.dzi` alongside `output_name_files/`. Reference `output_name.dzi` in a feature's `properties.images[].url` with `isDZI: true`.

## 2. Panoramas & Rover Mosaics

- **Equirectangular panoramas:** Save as standard 2:1 JPEG/PNG (e.g. `4096×2048` or `8192×4096`) and set `isPanoramic: true` in `properties.images[]`.
- **Rover mosaic tables:** Use [`populateMosaics.js`](/MMGIS/scripts/populate-mosaics/) to join a mosaic parameter CSV (`mos_name,rows,columns,azmin,azmax,elmin,elmax,elzero`) onto waypoint GeoJSON features by `(sol, site, pos)`.

## 3. Video & PDFs

- **Video:** Encode to H.264/MP4 (`-movflags +faststart`) or WebM so browsers can seek immediately without downloading the full file.
- **PDFs:** Place under `/Missions/<Mission>/Data/` and reference in `properties.images[]` to open inline in the Viewer panel.
