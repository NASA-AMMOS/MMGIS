---
title: Tri-Renderer Workspace (Map, Globe & Viewer)
slug: miscellaneous/globe-and-viewer
sidebar:
  order: 2
description: "Architecture and configuration of MMGIS's synchronized tri-renderer workspace: 2D Leaflet Map, 3D Globe (LithoSphere and Cesium), and Viewer panel."
---

MMGIS uses a synchronized **tri-renderer workspace** combining the primary **2D Leaflet Map** with two optional, resizable side panels: the **3D Globe** (right) and the **Viewer Panel** (left). Camera position, cursor coordinates, and selected features stay synchronized across active panes. Both side panels are toggled per mission under [Configure → Tabs](/MMGIS/configure/tabs/) (**User Interface** tab).

## 3D Globe

The 3D Globe renders planetary terrain, imagery tiles, 3D Tiles, vector overlays, and model attachments in three dimensions.

### Globe Engines
- **LithoSphere:** Lightweight Three.js-based planetary globe tailored for non-Earth bodies, custom planetary radii, custom projections, and rover-scale 3D models (`.glb`, `.gltf`, `.dae`, `.obj`) and uncertainty curtains.
- **Cesium:** High-detail 3D geospatial engine supporting 3D Tilesets, terrain meshes, and draped hotline gradients (such as the [Path Gradient](/MMGIS/layer-attachments/path-gradient/) attachment).

### Elevation / DEM Tiles
To render 3D topography on the Globe, attach a DEM tileset URL to a tile layer in Configure. DEMs can be encoded into MMGIS-compatible 4-band PNG elevation tiles using `auxiliary/1bto4b/rasterstotiles1bto4b.py` (see [Auxiliary Scripts](/MMGIS/scripts/)).

## Viewer Panel

The left-hand **Viewer Panel** displays high-resolution imagery, panoramas, 3D models, videos, radargrams, and PDFs attached to clicked vector features via `properties.images[]`.

| Media Type | Configuration Key | Renderer |
| --- | --- | --- |
| Standard Image / GIF | `"type": "image"` | Native image / OpenSeadragon |
| Deep Zoom Image (DZI) | `"isDZI": true` (`.xml` URL) | OpenSeadragon tiled pyramid |
| Panoramic PhotoSphere | `"isPanoramic": true` + `rows`, `columns`, `azmin`, `azmax`, `elmin`, `elmax`, `elzero` | Interactive 360° spherical viewer (supports [Pairings](/MMGIS/layer-attachments/pairings/) azimuth-elevation overlays) |
| 3D Model | `"isModel": true` (`.obj`, `.dae` + optional `texture`) | Interactive Three.js model viewer |
| Video | `"type": "video"` (`.mp4`, `.webm`) | Native HTML5 video player |
| Document | `"type": "document"` (`.pdf`) | Embedded PDF viewer |
| Radargram | `"type": "radargram"` + `mode`, `topElev`, `depth`, `length` | Image + [Curtain Tool](/MMGIS/tools/curtain/) subsurface integration |

### Example `properties.images` Entry

```json
{
  "properties": {
    "name": "Sol 1384 Station",
    "images": [
      {
        "name": "Navcam Panorama",
        "url": "Data/Mosaics/sol1384_pano.jpg",
        "isPanoramic": true,
        "rows": 1753,
        "columns": 6666,
        "azmin": 96.73,
        "azmax": 48.55,
        "elmin": -75.05,
        "elmax": 6.95,
        "elzero": 149.58,
        "originOffset": [-0.675, -0.578, -1.946]
      }
    ]
  }
}
```
