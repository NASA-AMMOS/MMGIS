---
title: Model
slug: layer-attachments/model
description: "3D Globe sublayer that places oriented 3D models (.glb, .gltf, .dae, .obj) at host point features."
---

**Model** renders a 3D model at each point feature of the host layer on the 3D Globe, oriented using per-feature yaw, pitch, roll, elevation, and scale properties. Supported formats are `.dae`, `.glb`, `.gltf`, and `.obj`.

- **Plugin ID:** `core-layerattachment-model`
- **Config Path:** `variables.markerAttachments.model`
- **Applicable Host Layers:** `vector`, `query`
- **Renderers:** 3D Globe (`lithosphere`) — globe only

## Configuration

| Field | Name | Type | Options / Default | Description |
| --- | --- | --- | --- | --- |
| `enabled` | Enabled | switch | `false` | Renders 3D models at point features on the 3D Globe. |
| `path` | Model URL | text | — | Path or URL to a `.dae`, `.glb`, `.gltf`, or `.obj` model. |
| `pathProp` | Model URL Property | text | — | Dot-notated property path to a per-feature model URL (overrides `path`). |
| `yawProp` / `yawUnit` / `invertYaw` | Yaw | text / dropdown / checkbox | `deg`, `rad` / `false` | Property path (or literal number) for yaw rotation, unit, and optional sign inversion. |
| `pitchProp` / `pitchUnit` / `invertPitch` | Pitch | text / dropdown / checkbox | `deg`, `rad` / `false` | Property path (or literal number) for pitch rotation, unit, and optional sign inversion. |
| `rollProp` / `rollUnit` / `invertRoll` | Roll | text / dropdown / checkbox | `deg`, `rad` / `false` | Property path (or literal number) for roll rotation, unit, and optional sign inversion. |
| `elevationProp` | Elevation Property | text | `0` | Property path (or literal number) for model elevation in meters. |
| `scaleProp` | Scale Property | text | `1` | Property path (or literal number) for uniform model scale. |
| `show` | Shown | dropdown | `click`, `always` | `always` renders at every point; `click` renders only on click. |
| `onlyLastN` | Only on Last N | number | `0` | `0` renders at all points; a positive integer `N` renders only for the last `N` points. |

## Example

```json
{
  "variables": {
    "markerAttachments": {
      "model": {
        "enabled": true,
        "path": "Data/rover.glb",
        "yawProp": "attitude.yaw",
        "yawUnit": "deg",
        "pitchProp": "attitude.pitch",
        "pitchUnit": "deg",
        "rollProp": "attitude.roll",
        "rollUnit": "deg",
        "show": "always",
        "onlyLastN": 1
      }
    }
  }
}
```
