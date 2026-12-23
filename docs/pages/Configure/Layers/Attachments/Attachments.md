---
layout: page
title: Layer Attachments
permalink: /configure/layers/attachments
parent: Layers
grand_parent: Configure
---

# Layer Attachments

**Layer attachments** (`plugins/core/layerattachments/`) are auxiliary visuals built from a host layer's own data. They are configured under the host layer's `variables` (for example `variables.markerAttachments.*`) and are created, toggled, restyled, and torn down with their host layer.

Attachments come in two shapes:
- **Sublayers:** separate renderables listed under the host layer's composite controls in the Layers tool (individually toggleable).
- **Decorations:** modifications to how the host layer renders its own features (such as orienting markers along a bearing).

## Core Layer Attachments

| Plugin | Purpose |
|---|---|
| **Bearing** | Decoration that rotates host point markers to match a heading/bearing property. |
| **CoordinateMarkers** | Draws coordinate markers/ticks derived from feature geometry or properties. |
| **ImageOverlays** | Projects top-down ortho images (e.g., rover footprints) onto the map at point features (`variables.markerAttachments.image`). |
| **Labels** | Renders text labels next to host layer features from feature properties. |
| **Model** | Places 3D models (`.glb`, `.gltf`, `.dae`, `.obj`) at point features on the 3D Globe (`variables.markerAttachments.model`). |
| **Pairings** | Draws connecting lines linking features in the host layer to paired features in another layer. |
| **PathGradient** | Colors line/traverse paths along a continuous property gradient. |
| **UncertaintyEllipses** | Renders positional uncertainty ellipses around point features in 2D and 3D (`variables.markerAttachments.uncertainty`). |

For authoring custom external layer-attachment plugins (`npm run plugins -- create layerattachment <Name> --container <container>`), see [`plugins/core/layerattachments/README.md`](https://github.com/NASA-AMMOS/MMGIS/blob/development/plugins/core/layerattachments/README.md).
