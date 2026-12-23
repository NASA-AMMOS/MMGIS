---
title: Image Overlays
slug: layer-attachments/image-overlays
description: "Sublayer that projects a scaled, oriented orthographic image beneath each host point marker."
---

**Image Overlays** places a scaled and oriented image (such as a top-down rover footprint or nadir ortho) underneath each point marker in the host layer. Opacity is applied directly to the overlay elements and can be adjusted in the Layers tool.

- **Plugin ID:** `core-layerattachment-image-overlays`
- **Config Path:** `variables.markerAttachments.image`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 2D Map (`leaflet`)

## Configuration

| Field | Name | Type | Options / Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Places a scaled and oriented image under each point marker. |
| `path` | Image URL | text | — | URL to a (preferably) top-down north-facing orthographic image. |
| `pathProp` | Image URL Property | text | — | Dot-notated property path to a per-feature image URL (overrides `path`). |
| `initialVisibility` | Initial Visibility | checkbox | `false` | Whether the image overlay sublayer is visible on load. |
| `initialOpacity` | Initial Opacity | number | — | Initial overlay opacity (`0`–`1`), adjustable in the Layers tool. |
| `widthMeters` | Width in Meters | number | — | Real-world width of the image in meters used to calculate map scale. |
| `widthPixels` | Pixels Wide | number | — | Source image width in pixels. |
| `heightPixels` | Pixels High | number | — | Source image height in pixels. |
| `angleProp` | Angle Property | text | — | Dot-notated property path to the image rotation angle. |
| `angleUnit` | Angle Unit | dropdown | `deg`, `rad` | Unit of `angleProp`. |
| `show` | Shown | dropdown | `click`, `always` | `always` renders images under all markers; `click` shows on click (requires waypoint image interaction). |

## Example

```json
{
  "variables": {
    "markerAttachments": {
      "image": {
        "enabled": true,
        "path": "Data/rover_footprint.png",
        "initialVisibility": true,
        "initialOpacity": 0.85,
        "widthMeters": 3.0,
        "widthPixels": 512,
        "heightPixels": 512,
        "angleProp": "yaw",
        "angleUnit": "deg",
        "show": "always"
      }
    }
  }
}
```
