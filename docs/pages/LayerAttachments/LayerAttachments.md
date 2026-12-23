---
title: Layer Attachments
slug: layer-attachments
sidebar:
  order: 1
description: "Auxiliary visuals and decorations attached to host vector and query layers in 2D and 3D."
---

**Layer attachments** (`plugins/core/layerattachments/`) are auxiliary visuals built from a host layer's own data. They are configured under the host layer's `variables` (for example `variables.layerAttachments.*`, `variables.markerAttachments.*`, `variables.coordinateAttachments.*`, or `variables.pathAttachments.*`) and are created, toggled, restyled, and torn down with their host layer.

Attachments come in two shapes:
- **Sublayers:** Separate renderables listed under the host layer's composite controls in the Layers tool (individually toggleable).
- **Decorations:** Modifications to how the host layer renders its own features (such as orienting point markers along a bearing).

## Core Layer Attachments

| Attachment | Shape | Renderers | Config Path |
| --- | --- | --- | --- |
| [Bearing](/MMGIS/layer-attachments/bearing/) | Decoration | 2D Leaflet, 3D LithoSphere | `variables.markerAttachments.bearing` |
| [Coordinate Markers](/MMGIS/layer-attachments/coordinate-markers/) | Sublayer | 2D Leaflet | `variables.coordinateAttachments.marker` |
| [Image Overlays](/MMGIS/layer-attachments/image-overlays/) | Sublayer | 2D Leaflet | `variables.markerAttachments.image` |
| [Labels](/MMGIS/layer-attachments/labels/) | Sublayer | 2D Leaflet | `variables.layerAttachments.labels` |
| [Model](/MMGIS/layer-attachments/model/) | Sublayer | 3D LithoSphere | `variables.markerAttachments.model` |
| [Pairings](/MMGIS/layer-attachments/pairings/) | Sublayer | 2D Leaflet (+ Viewer PhotoSphere) | `variables.layerAttachments.pairings` |
| [Path Gradient](/MMGIS/layer-attachments/path-gradient/) | Sublayer (replaces host on 3D Globe) | 2D Leaflet, 3D Cesium | `variables.pathAttachments.gradient` |
| [Uncertainty Ellipses](/MMGIS/layer-attachments/uncertainty-ellipses/) | Sublayer | 2D Leaflet, 3D LithoSphere | `variables.markerAttachments.uncertainty` |

## Authoring Custom Layer Attachments

Scaffold an external layer-attachment plugin with the Plugin CLI:

```bash
npm run plugins -- create layerattachment MyAttachment --container my-plugins
```

Add a `README.md` (or `docs.md`) inside your plugin directory and it will automatically appear in this section and in the MCP docs reader. See [Layer Attachment Plugins](/MMGIS/plugins/types/layer-attachments/) for lifecycle details.
