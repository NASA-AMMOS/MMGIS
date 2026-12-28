---
title: Coordinate Markers
slug: layer-attachments/coordinate-markers
description: "Sublayer that renders a marker at every vertex of Enhanced GeoJSON features with coord_properties."
---

**Coordinate Markers** places a marker at every coordinate pair of every feature in the host layer. Features must use MMGIS's Enhanced GeoJSON format with `coord_properties` defined (globally or per-feature) to name coordinate array members beyond `[lon, lat, elevation]`.

- **Plugin ID:** `core-layerattachment-coordinate-markers`
- **Config Path:** `variables.coordinateAttachments.marker`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`)

## Configuration

| Field | Name | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Draws a marker at every coordinate of every feature using `coord_properties`. |
| `initialVisibility` | Initial Visibility | checkbox | `false` | Whether the coordinate marker sublayer is visible on load (toggleable in the Layers tool). |
| `color` | Color | colorpicker | — | Stroke/border color for each marker. |
| `opacity` | Opacity | number | — | Stroke/border opacity (`0`–`1`). |
| `fillColor` | Fill Color | colorpicker | — | Fill color for each marker. |
| `fillOpacity` | Fill Opacity | number | — | Fill opacity (`0`–`1`). |
| `weight` | Weight | number | — | Stroke thickness in pixels. |
| `radius` | Radius | number | — | Marker radius in pixels. |

## Example

```json
{
  "variables": {
    "coordinateAttachments": {
      "marker": {
        "enabled": true,
        "initialVisibility": true,
        "color": "#ffffff",
        "fillColor": "#3b82f6",
        "fillOpacity": 0.9,
        "weight": 1,
        "radius": 4
      }
    }
  }
}
```
