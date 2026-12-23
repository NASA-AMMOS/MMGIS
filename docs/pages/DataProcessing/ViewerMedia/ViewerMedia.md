---
title: Viewer Media & Panoramas
slug: data-processing/viewer-media
sidebar:
  order: 7
description: "Prepare Deep Zoom Images (DZI), equirectangular panoramas, rover mosaics, 3D models, videos, and PDFs for the MMGIS Viewer Panel and Video layers."
---

Prepare high-resolution imagery, 360° panoramas, 3D models, videos, and PDFs for the [Viewer Panel](/MMGIS/miscellaneous/globe-and-viewer/) (`properties.images[]` on GeoJSON features) and [Video Layers](/MMGIS/configure/layers/video/).

## `properties.images[]` Media Schema

Each feature can attach one or more media items in `properties.images[]` (relative URLs resolve against `layer.options.metadata.base_url` and `/Missions/<Mission>/`):

| Media Type | Required Fields / Extension | Notes |
| --- | --- | --- |
| **Standard Image** | `url` (`.jpg`, `.png`, etc.) | Default OpenSeadragon image viewer. |
| **Deep Zoom (DZI)** | `url` ending in **`.xml`** | See `.dzi` → `.xml` rename note below. |
| **Panorama / Mosaic** | `isPanoramic: true` + `rows`, `columns`, `azmin`, `azmax`, `elmin`, `elmax` | Emits both a `[Panoramic]` photosphere entry and a flat 2D OpenSeadragon entry. Optional `originOffset` for Pairings. |
| **3D Model** | `isModel: true` + `url` (`.glb`, `.gltf`, `.obj`, `.dae`) | Optional `texture` URL for `.obj`. No Draco/KTX2. |
| **Video** | `url` ending in `.mp4` or `.webm` | Detected by file extension (`isVideo` is derived automatically). |
| **Animated GIF** | `url` ending in `.gif` | Detected by file extension. |
| **PDF Document** | `url` ending in `.pdf` | Detected by file extension (rendered via `react-pdf`). |
| **Radargram** | `type: "radargram"` + `mode`, `topElev`, `depth`, `length` | Paired with the [Curtain Tool](/MMGIS/tools/curtain/). |

Optional fields: `name` (dropdown label), `master` (primary image for Measure/profile), `values`.

## 1. Deep Zoom Images (DZI) for Gigapixel Imagery

Tile large mosaics into Deep Zoom pyramids with `libvips`, then **rename the `.dzi` descriptor to `.xml`** (keep `<name>_files/` alongside it):

```bash
vips dzsave input_mosaic.tif output_name --suffix .jpg[Q=85]
mv output_name.dzi output_name.xml
```

:::caution[Use `.xml` Extension for DZI Descriptors]
`L_.propertiesToImages()` does not forward an `isDZI` boolean; `Viewer_` triggers OpenSeadragon DZI mode when the URL ends in `.xml`. Referencing `.dzi` directly will attempt to render the XML file as a plain image and fail.
:::

## 2. Equirectangular Panoramas & Rover Mosaics

`Photosphere.js` requires **all 6** geometry fields (`columns`, `rows`, `azmin`, `azmax`, `elmin`, `elmax`) with no defaults — setting only `isPanoramic: true` produces a blank canvas:

```json
{
  "name": "360 Panorama",
  "url": "Data/pano_4096x2048.jpg",
  "isPanoramic": true,
  "columns": 4096,
  "rows": 2048,
  "azmin": 0,
  "azmax": 360,
  "elmin": -90,
  "elmax": 90
}
```

For MSL-formatted rover mosaic CSV tables, see [`populateMosaics.js`](/MMGIS/scripts/populate-mosaics/).

## 3. Video (Viewer Panel & 2D Video Layers)

Encode videos with web-compatible pixel format and `faststart` metadata so browsers seek immediately:

```bash
# H.264 MP4 (broadest browser support)
ffmpeg -i input.mov -c:v libx264 -pix_fmt yuv420p -movflags +faststart output.mp4

# VP9 WebM
ffmpeg -i input.mov -c:v libvpx-vp9 -b:v 2M output.webm
```

For [Video Layers](/MMGIS/configure/layers/video/) overlaid directly on the map:
- **2D Leaflet map only** (not rendered on the 3D Globe).
- Supports `.mp4` and `.webm` only; always muted by default.
- Requires `boundingBox` (`[minLng, minLat, maxLng, maxLat]`) in Configure or the layer will not render.
