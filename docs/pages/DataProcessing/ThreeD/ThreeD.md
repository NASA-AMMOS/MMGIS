---
title: 3D Models & 3D Tiles
slug: data-processing/3d
sidebar:
  order: 6
description: "Prepare glTF/GLB, OBJ, Collada, and OGC 3D Tiles (tileset.json) assets for MMGIS 3D Globe Model and 3D Tiles layers."
---

MMGIS renders 3D assets on the 3D Globe (LithoSphere / Cesium) through [Model Layers](/MMGIS/configure/layers/model/), [3D Tiles Layers](/MMGIS/configure/layers/3dtiles/), and [Model Layer Attachments](/MMGIS/layer-attachments/model/).

## 1. Individual 3D Models (`.glb`, `.gltf`, `.obj`, `.dae`)

- **Prefer `.glb` (binary glTF 2.0):** Self-contained textures, compact size, and fastest parsing in both Three.js (LithoSphere) and Cesium.
- Keep model origin centered at `(0, 0, 0)` in meters with Y-up (glTF standard) so latitude/longitude/elevation placement and heading/pitch/roll rotations align predictably.
- Optimize large meshes with `gltf-transform` (Draco geometry compression + WebP/KTX2 textures) before placing under `/Missions/<Mission>/Data/`.

## 2. Large Photogrammetry & Point Clouds (OGC 3D Tiles)

For city-scale meshes, rover terrain meshes, or massive LiDAR point clouds, package your data as an **OGC 3D Tiles** hierarchy (`tileset.json` + `.b3dm` / `.pnts` / `.glb` tiles):
- Place the generated directory under `/Missions/<Mission>/Layers/<Tileset>/`.
- Create a **3D Tiles** layer pointing at `Layers/<Tileset>/tileset.json`.
- For non-Earth planetary bodies, verify the tileset's ECEF bounding volume matches the mission's configured major/minor radii (see [Custom Planetary Projections & CRS](/MMGIS/miscellaneous/custom-projections/)).
