---
title: Path Gradient
slug: layer-attachments/path-gradient
description: "Hotline gradient sublayer that colors traverse paths continuously by a feature or per-coordinate property."
---

**Path Gradient** renders a continuous "hotline" color gradient along a host layer's path to visualize how a numeric property (such as tilt, elevation, temperature, or slip) varies along a traverse. On the 3D Globe (Cesium) it replaces the host layer's line geometry directly so the gradient primitive is not drawn underneath an opaque host stroke.

- **Plugin ID:** `core-layerattachment-path-gradient`
- **Config Path:** `variables.pathAttachments.gradient`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`), 3D Globe (`cesium`)

## Configuration

| Field | Name | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Renders a hotline color gradient along the path (pairs well with `Hide Main Features` in Miscellaneous). |
| `colorWithProp` | Color With Property | text | — | Dot-notated property path for the default numeric metric to visualize. |
| `dropdownColorWithProp` | Dropdown Color With Properties | textarray | — | Additional property paths users can switch between in the Layers tool (`colorWithProp` is added automatically). |
| `colorRamp` | Color Ramp | textarray | — | Ordered list of CSS colors from min value (first) to max value (last). |
| `weight` | Weight | number | — | Line thickness in pixels. |
| `connectAllPoints` | Connect all Points | checkbox | `false` | Connects sequential `Point` features in file order into a gradient path; otherwise expects Enhanced GeoJSON per-coordinate properties. |

## Example

```json
{
  "variables": {
    "pathAttachments": {
      "gradient": {
        "enabled": true,
        "colorWithProp": "tilt_deg",
        "dropdownColorWithProp": ["tilt_deg", "elevation_m"],
        "colorRamp": ["#22c55e", "#eab308", "#ef4444"],
        "weight": 4,
        "connectAllPoints": false
      }
    }
  }
}
```
