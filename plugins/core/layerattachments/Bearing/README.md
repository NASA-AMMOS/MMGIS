---
title: Bearing
slug: layer-attachments/bearing
description: "Decoration that rotates host point markers clockwise from north using a feature heading property."
---

**Bearing** points a host layer's point markers in a direction read from a feature property (clockwise from north). Because it decorates the host layer's markers directly rather than drawing a separate sublayer, it does not appear in the layer's Composite Layers toggle list.

- **Plugin ID:** `core-layerattachment-bearing`
- **Config Path:** `variables.markerAttachments.bearing`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`), 3D Globe (`lithosphere`)

## Configuration

| Field | Name | Type | Options / Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Rotates point markers (or Icon/Marker Icon shapes) clockwise from north; overrides the layer's shape dropdown unless custom shapes are enabled. |
| `angleProp` | Angle Property | text | — | Dot-notated property path to the rotation angle (e.g. `headings.yaw`). |
| `angleUnit` | Angle Unit | dropdown | `deg`, `rad` | Unit of the angle value in `angleProp`. |
| `color` | Color | colorpicker | — | Color for the directional arrow on default directional-circle markers. |
| `useCustomShape` | Use Custom Marker Shapes | checkbox | `false` | Keeps the layer's Style tab `Shape` dropdown active instead of forcing `DIRECTIONAL-CIRCLE`. |

## Example

```json
{
  "variables": {
    "markerAttachments": {
      "bearing": {
        "enabled": true,
        "angleProp": "headings.yaw",
        "angleUnit": "deg",
        "color": "#ff9800",
        "useCustomShape": false
      }
    }
  }
}
```
