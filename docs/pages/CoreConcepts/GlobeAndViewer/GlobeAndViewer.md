---
title: Tri-Renderer Workspace (Map, Globe & Viewer)
slug: miscellaneous/globe-and-viewer
sidebar:
  order: 2
description: "Architecture and configuration of MMGIS's synchronized tri-renderer workspace: 2D Leaflet Map, 3D Globe (LithoSphere and Cesium), and Viewer panel."
---

MMGIS uses a synchronized **tri-renderer workspace** combining the primary **2D Leaflet Map** with two optional, resizable side panels: the **3D Globe** (right) and the **Viewer Panel** (left). Camera position, cursor coordinates, and selected features stay synchronized across active panes. Both side panels are toggled per mission under [Configure → Tabs](/MMGIS/configure/tabs/) (**User Interface** tab).

## 3D Globe

The 3D Globe renders planetary terrain, imagery tiles, 3D Tiles, vector overlays, and model attachments in three dimensions.

### Globe Engines
- **LithoSphere:** Lightweight Three.js-based planetary globe tailored for non-Earth bodies, custom planetary radii, custom projections, and rover-scale 3D models (`.glb`, `.gltf`, `.dae`, `.obj`) and uncertainty curtains.
- **Cesium:** High-detail 3D geospatial engine supporting 3D Tilesets, terrain meshes, and draped hotline gradients (such as the [Path Gradient](/MMGIS/layer-attachments/path-gradient/) attachment).

### Elevation / DEM Tiles
To render 3D topography on the Globe, attach a DEM tileset URL to a tile layer in Configure. DEMs can be encoded into MMGIS-compatible 4-band PNG elevation tiles using `auxiliary/1bto4b/rasterstotiles1bto4b.py` (see [Auxiliary Scripts](/MMGIS/scripts/)).

## Viewer Panel

The left-hand **Viewer Panel** displays high-resolution imagery, panoramas, 3D models, videos, radargrams, and PDFs attached to clicked vector features via `properties.images[]`.

| Media Type | Configuration Key | Renderer |
| --- | --- | --- |
| Standard Image / GIF | `"type": "image"` | Native image / OpenSeadragon |
| Deep Zoom Image (DZI) | `"isDZI": true` (`.xml` URL) | OpenSeadragon tiled pyramid |
| Panoramic PhotoSphere | `"isPanoramic": true` + `rows`, `columns`, `azmin`, `azmax`, `elmin`, `elmax`, `elzero` | Interactive 360° spherical viewer (supports [Pairings](/MMGIS/layer-attachments/pairings/) azimuth-elevation overlays) |
| 3D Model | `"isModel": true` (`.obj`, `.dae` + optional `texture`) | Interactive Three.js model viewer |
| Video | `"type": "video"` (`.mp4`, `.webm`) | Native HTML5 video player |
| Document | `"type": "document"` (`.pdf`) | Embedded PDF viewer |
| Radargram | `"type": "radargram"` + `mode`, `topElev`, `depth`, `length` | Image + [Curtain Tool](/MMGIS/tools/curtain/) subsurface integration |

### Example `properties.images` Entry

```json
{
  "properties": {
    "name": "Sol 1384 Station",
    "images": [
      {
        "name": "Navcam Panorama",
        "url": "Data/Mosaics/sol1384_pano.jpg",
        "isPanoramic": true,
        "rows": 1753,
        "columns": 6666,
        "azmin": 96.73,
        "azmax": 48.55,
        "elmin": -75.05,
        "elmax": 6.95,
        "elzero": 149.58,
        "originOffset": [-0.675, -0.578, -1.946]
      }
    ]
  }
}
```

## Viewer Graphs

Vector layers can plot their data as interactive charts in the Viewer Panel. Graphs are drawn with [Apache ECharts](https://echarts.apache.org/) and stay linked to the map: hovering or selecting a point in a chart highlights the matching feature, and hovering or selecting a feature on the map highlights it in the chart.

Graphs are set up per vector layer in Configure, on the layer's **Graphs** tab:

- **Custom Graphs** (`variables.customGraphsEnabled`) lists the layer in the Viewer's **Graphs** tab and lets users build their own charts from the layer's properties.
- **Configured Graphs** (`variables.graphs`) is a list of prebuilt charts that every user sees.

### Chart Types

| `chartType` | Plots | Main fields |
| --- | --- | --- |
| `line` | A value along an axis or over time | `xField`, `yField`, `seriesField` |
| `scatter` | Two numeric properties against each other | `xField`, `yField`, `colorField`, `sizeField`, `labelField` |
| `bar` | A count or aggregate per category | `groupBy`, `yField`, `aggregate`, `seriesField` |
| `histogram` | The distribution of one numeric property | `valueField`, `bins` |
| `boxplot` | Quartiles of a numeric property per category | `valueField`, `groupBy` |
| `heatmap` | An aggregate over two categorical or binned axes | `xField`, `yField`, `valueField`, `aggregate` |
| `parallel` | Several numeric properties side by side | `dimensions`, `colorField` |
| `sunburst` | A hierarchy of categories | `hierarchyFields`, `valueField` |
| `sankey` | Flows between categories | `stageFields`, or `sourceField` and `targetField` |

### Scope

`scope` sets which features a graph reads:

| `scope` | Features plotted |
| --- | --- |
| `layer` (default) | Every feature in the layer |
| `viewport` | Features inside the current map view; the graph refreshes when a pan or zoom ends |
| `feature` | The selected feature only, for example its array property or linked dataset rows |

### Data Sources

A graph reads the layer's own GeoJSON or geodataset features by default. Two options change where the rows come from:

- `arrayProperty` expands an array of row objects stored on each feature. `$coord_properties` expands the per-vertex values of an [Enhanced GeoJSON](/MMGIS/configure/formats/enhanced-geojson/) feature, and `_dataset.results` uses the rows loaded through the layer's `datasetLinks`.
- `dataset` queries a table from **Manage Datasets** directly. `joinKey` is the dataset column to filter on and `featureJoinKey` is the feature property holding the value to match. `idField` ties chart rows back to map features.

Field pickers also accept the virtual fields `$lon`, `$lat`, `$depth` and `$id` (from the feature geometry and id) and `$vertexIndex` (with `$coord_properties`).

### Defaults

- `aggregate` defaults to `mean` when a value field is set and to `count` otherwise.
- `bins` is chosen automatically (5 to 15, from the row count) when left empty, and is capped at 50.
- `colorRamp` defaults to `viridis`.

### Time

On a time-enabled layer, `temporalMode` controls how the current time filters a graph: `over-time` plots rows chronologically, `range` keeps rows overlapping the current time window, `snapshot` keeps rows active at the current time, and `none` ignores time. Time changes refresh the graph after a short pause, so playing or dragging the time slider does not redraw on every tick.

### Brushing

`enableBrush` (scatter, bar and histogram) lets users drag-select points or bars in the chart; the matching features are selected on the map.

### ECharts Overrides

`echartsOverrides` is a JSON object deep-merged into the generated ECharts option, for custom styling, axes or annotations. MMGIS bundles only the ECharts modules its chart types use (`src/essence/Basics/Viewer_/graph/echartsCore.js`); an override that needs another series type or component must have that module registered there first.

### Example `variables.graphs` Entry

```json
{
  "variables": {
    "customGraphsEnabled": true,
    "graphs": [
      {
        "id": "depth-vs-temperature",
        "title": "Depth vs Temperature",
        "chartType": "scatter",
        "scope": "viewport",
        "xField": "temperature",
        "yField": "depth",
        "colorField": "phylum",
        "invertY": true,
        "enableBrush": true
      }
    ]
  }
}
```

The Earth [Reference Mission](/MMGIS/configure/blueprints/) includes example layers for each data source.
