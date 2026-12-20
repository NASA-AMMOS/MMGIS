---
title: 3D Models & 3D Tiles
slug: data-processing/3d
sidebar:
  order: 6
description: "Prepare glTF/GLB, OBJ, Collada, and OGC 3D Tiles (tileset.json) assets for MMGIS 3D Globe Model and 3D Tiles layers."
---

MMGIS renders 3D assets on the 3D Globe through [Model Layers](/MMGIS/configure/layers/model/), [3D Tiles Layers](/MMGIS/configure/layers/3dtiles/), and [Model Layer Attachments](/MMGIS/layer-attachments/model/).

## Globe Engine Compatibility

| 3D Asset / Layer | Supported Globe Engine | Supported File Formats |
| --- | --- | --- |
| [Model Layer](/MMGIS/configure/layers/model/) | **LithoSphere only** | `.glb`, `.gltf`, `.dae`, `.obj` (no `.mtl`) |
| [Model Layer Attachment](/MMGIS/layer-attachments/model/) | **LithoSphere only** | `.glb`, `.gltf`, `.dae`, `.obj` |
| [3D Tiles Layer](/MMGIS/configure/layers/3dtiles/) | **Cesium only** | OGC 3D Tiles 1.0 & 1.1 (`tileset.json` + `.b3dm`, `.i3dm`, `.pnts`, `.cmpt`, `.glb`) |
| [Viewer Panel ModelViewer](/MMGIS/data-processing/viewer-media/) | Viewer Panel (Three.js) | `.glb`, `.gltf`, `.dae`, `.obj` (uses `properties.images[].texture` instead of `.mtl`) |

## 1. Individual 3D Models (`.glb`, `.gltf`, `.obj`, `.dae`)

- **Prefer `.glb` (binary glTF 2.0):** Self-contained textures, compact size, and supported in both LithoSphere and the Viewer Panel.
- Keep model origin centered at `(0, 0, 0)` in meters with Y-up (glTF standard).
- **Rotation conventions:**
  - **Model Layer:** `rotation.x` (pitch), `rotation.y` (yaw, negated in LithoSphere), and `rotation.z` (roll) are specified in **radians** (Euler order `YXZ`).
  - **Model Layer Attachment:** `yawProp`, `pitchProp`, `rollProp` support `deg` or `rad` (default `rad`) with `invertYaw`/`invertPitch`/`invertRoll`.
  - **`.obj` materials:** Model Layers do not load `.mtl` sidecar files; the Viewer Panel applies a single `texture` URL from `properties.images[].texture` instead of `.mtl`.

:::caution[Do Not Use Draco or KTX2 Compression for LithoSphere / Viewer Panel]
`lithosphere` and the Viewer Panel's `ModelViewer` instantiate `THREE.GLTFLoader` without `DRACOLoader` or `KTX2Loader`. Models compressed with Draco geometry or KTX2/Basis textures will fail to load there (only Cesium 3D Tiles decodes Draco/KTX2). Optimize `.glb` files without Draco/KTX2 using standard JPEG/PNG/WebP textures:

```bash
npx @gltf-transform/cli optimize input.glb output.glb --compress false --texture-compress webp
```
:::

Place models under `/Missions/<Mission>/Data/` and reference them by relative path (e.g. `Data/rover.glb`).

## 2. Large Photogrammetry & Point Clouds (OGC 3D Tiles)

For city-scale meshes, rover terrain meshes, or large LiDAR point clouds, package your data as an **OGC 3D Tiles** hierarchy (`tileset.json` + `.b3dm` / `.pnts` / `.glb` tiles) and use **Cesium** as your Globe engine:

- Place the generated tileset directory under `/Missions/<Mission>/Layers/<Tileset>/`.
- Create a **3D Tiles** layer pointing at `Layers/<Tileset>/tileset.json`.
- **Planetary bodies & `heightOffset`:** Verify the tileset's ECEF bounding volume matches the mission's configured major/minor radii (see [Custom Planetary Projections & CRS](/MMGIS/miscellaneous/custom-projections/)). Note that Cesium's `heightOffset` translates along the tileset's local Z-axis (`Cartesian3(0, 0, heightOffset)`), which is only vertical (surface-normal up) when the tileset root transform is in local ENU coordinates.
