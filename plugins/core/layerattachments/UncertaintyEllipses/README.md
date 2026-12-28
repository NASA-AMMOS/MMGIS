---
title: Uncertainty Ellipses
slug: layer-attachments/uncertainty-ellipses
description: "Sublayer that renders 2D positional uncertainty ellipses and 3D vertical curtains around host point features."
---

**Uncertainty Ellipses** draws positional uncertainty ellipses around each point feature in the host layer using X/Y semi-axis and rotation properties. On the 2D map it draws polygon ellipses; on the 3D Globe (LithoSphere) it draws a clamped surface and vertical curtain.

- **Plugin ID:** `core-layerattachment-uncertainty-ellipses`
- **Config Path:** `variables.markerAttachments.uncertainty`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`), 3D Globe (`lithosphere`)

## Configuration

| Field | Name | Type | Options / Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Enables the positional uncertainty ellipse sublayer. |
| `initialVisibility` | Initial Visibility | checkbox | `false` | Whether the uncertainty sublayer is initially visible. |
| `strokeColor` / `opacity` / `weight` | 2D Stroke | colorpicker / number / number | `black` | Stroke color, opacity (`0`–`1`), and border weight on the 2D map. |
| `color` / `fillOpacity` | 2D Fill | colorpicker / number | `white` | Fill color and fill opacity (`0`–`1`) on the 2D map. |
| `color3d` | 3D Color | textarray | — | Color (or two-stop vertical gradient, e.g. `rgba(0,0,0,0), #26A8FF`) for the 3D vertical curtain. |
| `opacity3d` | 3D Opacity | number | — | Fill opacity (`0`–`1`) for the 3D vertical curtain. |
| `depth3d` | 3D Depth | number | `2` | Height/depth in meters of the 3D vertical curtain. |
| `xAxisProp` / `yAxisProp` | X-Axis & Y-Axis Properties | text | — | Dot-notated property paths for the ellipse's X and Y semi-axis radii. |
| `axisUnit` | Axis Unit | dropdown | `meters`, `kilometers` | Unit of `xAxisProp` and `yAxisProp`. |
| `angleProp` / `angleUnit` | Rotation | text / dropdown | `deg`, `rad` | Property path and unit for ellipse orientation. |

## Example

```json
{
  "variables": {
    "markerAttachments": {
      "uncertainty": {
        "enabled": true,
        "initialVisibility": true,
        "strokeColor": "#38bdf8",
        "opacity": 0.9,
        "color": "#38bdf8",
        "fillOpacity": 0.2,
        "weight": 1,
        "xAxisProp": "sigma_x",
        "yAxisProp": "sigma_y",
        "axisUnit": "meters",
        "angleProp": "sigma_angle",
        "angleUnit": "deg"
      }
    }
  }
}
```
