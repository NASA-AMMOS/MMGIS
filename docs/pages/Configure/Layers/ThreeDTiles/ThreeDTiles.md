---
title: 3D Tiles
slug: configure/layers/3dtiles
description: "The 3D Tiles layer type (type: \"3dtiles\", plugins/core/layertypes/ThreeDTiles/) streams OGC 3D Tiles tilesets (tileset.json referencing b3dm, i3dm,..."
---

The **3D Tiles** layer type (`type: "3dtiles"`, `plugins/core/layertypes/ThreeDTiles/`) streams OGC 3D Tiles tilesets (`tileset.json` referencing `b3dm`, `i3dm`, `pnts`, or `glTF` content such as photogrammetry meshes, point clouds, or extruded buildings) onto the 3D Globe.

- **Renderer support:** Globe-only (`cesium`, `lithosphere`). Not rendered on the 2D Leaflet map.
- **Time support:** Not time-enabled.

## Configuration Fields

| Field | Type | Default | Description |
|---|---|---|---|
| `name` | string | *(required)* | Display name of the layer. |
| `type` | string | `"3dtiles"` | Layer type identifier. |
| `url` | string | *(required)* | URL to a 3D Tiles `tileset.json` endpoint (HTTP/HTTPS or mission-relative path). |
| `visibility` | boolean | `false` | Initial visibility when the mission loads. |
| `maximumScreenSpaceError` | number | `16` | Level-of-detail quality threshold; lower values increase detail at higher GPU cost. |
| `maximumMemoryUsage` | number | `512` | Maximum GPU memory budget in MB for this tileset. |
| `heightOffset` | number | `0` | Vertical offset in meters to align the tileset relative to terrain. |
| `tileStyle.color` | string | `""` | Optional Cesium 3D Tiles style color expression (e.g., `color('#ffffff', 0.8)`). |
| `tileStyle.show` | string | `""` | Optional Cesium 3D Tiles style show expression to filter features (e.g., `${Height} > 10`). |

## Example Layer JSON

```json
{
  "name": "Site Photogrammetry Mesh",
  "type": "3dtiles",
  "url": "https://example.org/tilesets/site/tileset.json",
  "visibility": false,
  "maximumScreenSpaceError": 16,
  "maximumMemoryUsage": 512,
  "heightOffset": 0,
  "tileStyle": {
    "color": "",
    "show": ""
  }
}
```
