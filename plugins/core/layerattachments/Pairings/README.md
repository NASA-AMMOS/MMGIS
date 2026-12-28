---
title: Pairings
slug: layer-attachments/pairings
description: "Sublayer that links matching features across layers with map connecting lines and Viewer PhotoSphere vectors."
---

**Pairings** links features in the host layer to matching features in one or more target layers using a shared property value. On the 2D map it draws connecting lines between paired features; in the Viewer PhotoSphere it computes and draws the azimuth-elevation relationship between pairs. It automatically redraws whenever a paired layer is toggled.

- **Plugin ID:** `core-layerattachment-pairings`
- **Config Path:** `variables.layerAttachments.pairings`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`), plus Viewer PhotoSphere integration

## Configuration

| Field | Name | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Enables cross-layer feature pairing lines and PhotoSphere azimuth-elevation links. |
| `initialVisibility` | Initial Visibility | checkbox | `false` | Whether the pairing line sublayer is initially on. |
| `layers` | Layers with which to Pair | textarray | — | Comma-separated list of target layer names or UUIDs. |
| `pairProp` | Pair Property | text | — | Dot-notated property path shared by this layer and all paired layers; features pair when values match. |
| `layerAzProp` | Layer Azimuth Property | text | — | Optional property path for feature azimuth (computed from lon/lat/elev if unset). |
| `layerElProp` | Layer Elevation Property | text | — | Optional property path for feature elevation angle (computed from lon/lat/elev if unset). |
| `originOffsetOrder` | Origin Offset Order | textarray | — | XYZ axis order and signs for `properties.images[].originOffset` (values: `X`, `-X`, `Y`, `-Y`, `Z`, `-Z`, e.g. `X,Y,-Z`). |
| `style.color` | Pairing Line Color | colorpicker | — | Stroke color of connecting lines. |
| `style.weight` | Pairing Line Weight | number | — | Stroke thickness of connecting lines in pixels. |

## Example

```json
{
  "variables": {
    "layerAttachments": {
      "pairings": {
        "enabled": true,
        "initialVisibility": true,
        "layers": ["Targets"],
        "pairProp": "site_id",
        "originOffsetOrder": ["X", "Y", "-Z"],
        "style": {
          "color": "#38bdf8",
          "weight": 2
        }
      }
    }
  }
}
```
