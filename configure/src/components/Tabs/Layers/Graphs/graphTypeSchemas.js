// Schema metadata for all 15 built-in MMGIS Viewer ECharts graph types.
// Mirrors src/essence/Basics/Viewer_/graph/types/<id>/<id>.json for Configure's GraphsEditor.

export const GRAPH_TYPE_SCHEMAS = {
  scatter: {
    id: "scatter",
    label: "Scatter / Bubble",
    description:
      "XY scatter plot with optional bubble sizing, continuous/categorical color mapping, and brushing.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "xField", label: "X Field", type: "text", placeholder: "e.g. depth_m or $lon" },
      { key: "yField", label: "Y Field", type: "text", placeholder: "e.g. confidence or mag" },
      { key: "sizeField", label: "Bubble Size Field (optional)", type: "text", placeholder: "e.g. mag" },
      { key: "seriesField", label: "Series / Category Field (optional)", type: "text", placeholder: "e.g. reading_type" },
      { key: "colorField", label: "Continuous Color Field (visualMap)", type: "text", placeholder: "e.g. temp_delta" },
      { key: "centerAt", label: "Diverging Scale Center (optional)", type: "number", placeholder: "e.g. 0" },
      { key: "labelField", label: "Tooltip Label Field", type: "text", placeholder: "e.g. name" },
    ],
  },
  line: {
    id: "line",
    label: "Line / Time-Series",
    description:
      "Line chart supporting numeric, categorical, and continuous time-series axes with TimeControl window markers.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "xField", label: "X / Time Field", type: "text", placeholder: "e.g. timestamp or sol" },
      { key: "yField", label: "Primary Y Field", type: "text", placeholder: "e.g. temp_c" },
      { key: "yFields", label: "Additional Y Fields (comma-separated)", type: "csv", placeholder: "e.g. temp_c, pressure_hpa" },
      { key: "seriesField", label: "Series Split Field (optional)", type: "text", placeholder: "e.g. station_id" },
      { key: "timeField", label: "Start Time Field (auto-detected if time-enabled)", type: "text", placeholder: "e.g. time" },
      { key: "endTimeField", label: "End Time Field (optional)", type: "text", placeholder: "e.g. end_time" },
      { key: "smooth", label: "Smooth Curves", type: "checkbox" },
      { key: "area", label: "Filled Area", type: "checkbox" },
    ],
  },
  bar: {
    id: "bar",
    label: "Bar Chart",
    description:
      "Vertical or horizontal bar chart with optional groupBy aggregation, stacking, and active feature highlighting.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "xField", label: "Category / X Field", type: "text", placeholder: "e.g. reading_type" },
      { key: "yField", label: "Value / Y Field", type: "text", placeholder: "e.g. depth_m" },
      { key: "yFields", label: "Multi Y Fields (comma-separated)", type: "csv", placeholder: "e.g. min_m, max_m" },
      { key: "groupBy", label: "Group By Field (aggregation)", type: "text", placeholder: "e.g. island" },
      {
        key: "aggregate",
        label: "Aggregation",
        type: "select",
        options: ["", "count", "sum", "mean", "min", "max"],
      },
      { key: "horizontal", label: "Horizontal Bars", type: "checkbox" },
      { key: "stack", label: "Stacked Bars", type: "checkbox" },
    ],
  },
  histogram: {
    id: "histogram",
    label: "Histogram",
    description:
      "Binned frequency distribution with optional fixed binWidth and multi-selection comparison.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "valueField", label: "Numeric Value Field", type: "text", placeholder: "e.g. mag or depth_m" },
      { key: "binWidth", label: "Fixed Bin Width (optional)", type: "number", placeholder: "e.g. 0.2" },
      { key: "bins", label: "Target Bin Count", type: "number", placeholder: "e.g. 12" },
    ],
  },
  boxplot: {
    id: "boxplot",
    label: "Boxplot",
    description:
      "Min / Q1 / Median / Q3 / Max distribution summary grouped by an optional category field.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "categoryField", label: "Category Field (optional)", type: "text", placeholder: "e.g. reading_type" },
      { key: "valueField", label: "Numeric Value Field", type: "text", placeholder: "e.g. depth_m" },
    ],
  },
  heatmap: {
    id: "heatmap",
    label: "Heatmap",
    description:
      "2D matrix heatmap over X/Y categories or time vs. depth/sensor with continuous color ramp.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "xField", label: "X Axis Field", type: "text", placeholder: "e.g. sol" },
      { key: "yField", label: "Y Axis Field", type: "text", placeholder: "e.g. sensor" },
      { key: "valueField", label: "Cell Value Field", type: "text", placeholder: "e.g. temp_c" },
      { key: "centerAt", label: "Diverging Scale Center (optional)", type: "number", placeholder: "e.g. 0" },
    ],
  },
  pie: {
    id: "pie",
    label: "Pie / Donut",
    description:
      "Categorical composition chart (counts or aggregated values) with slice-to-map highlighting.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "categoryField", label: "Category Field", type: "text", placeholder: "e.g. iucn_status" },
      { key: "valueField", label: "Value Field (blank = count)", type: "text", placeholder: "e.g. occurrences" },
      {
        key: "aggregate",
        label: "Aggregation",
        type: "select",
        options: ["", "count", "sum", "mean"],
      },
      { key: "donut", label: "Donut Style", type: "checkbox" },
    ],
  },
  treemap: {
    id: "treemap",
    label: "Treemap",
    description:
      "Hierarchical or categorical area breakdown supporting flat rows, hierarchyFields, or tree JSON.",
    supportedSources: ["geojson", "dataset", "geodataset", "tree"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "hierarchyFields", label: "Hierarchy Fields (comma-separated)", type: "csv", placeholder: "e.g. kingdom, class, species" },
      { key: "treeUrl", label: "Or Tree JSON URL", type: "text", placeholder: "e.g. Data/tree.json" },
      { key: "categoryField", label: "Flat Category Field (if not hierarchical)", type: "text", placeholder: "e.g. family" },
      { key: "valueField", label: "Value Field (optional)", type: "text", placeholder: "e.g. count" },
      { key: "colorField", label: "Color Category Field", type: "text", placeholder: "e.g. iucn_status" },
    ],
  },
  polar: {
    id: "polar",
    label: "Polar / Rose Diagram",
    description:
      "Compass-aligned directional rose diagram binning 0-360° angles into sectors (wind, aspect, strike).",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "angleField", label: "Angle Field (0–360°)", type: "text", placeholder: "e.g. WDIR" },
      { key: "valueField", label: "Magnitude / Weight Field (optional)", type: "text", placeholder: "e.g. WSPD" },
      { key: "sectors", label: "Compass Sectors", type: "number", placeholder: "16" },
    ],
  },
  radar: {
    id: "radar",
    label: "Radar / Spider",
    description:
      "Multi-axis comparison of numeric attributes across selected or layer features.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "yFields", label: "Axis Fields (comma-separated)", type: "csv", placeholder: "e.g. WSPD, WVHT, PRES, ATMP, WTMP" },
      { key: "labelField", label: "Feature Label Field", type: "text", placeholder: "e.g. station_name" },
    ],
  },
  parallel: {
    id: "parallel",
    label: "Parallel Coordinates",
    description:
      "Multi-attribute parallel coordinates with interactive axis brushing synced to the map.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: true,
    fields: [
      { key: "dimensions", label: "Dimensions (comma-separated)", type: "csv", placeholder: "e.g. WSPD, WVHT, PRES, ATMP, WTMP" },
      { key: "colorField", label: "Color Field (optional)", type: "text", placeholder: "e.g. WTMP" },
    ],
  },
  tree: {
    id: "tree",
    label: "Tree / Radial Phylogenetic Tree",
    description:
      "Radial or orthogonal tree with root-to-leaf ancestor path and clade-subtree Map highlighting.",
    supportedSources: ["tree", "geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "treeUrl", label: "Tree JSON URL (for source=tree)", type: "text", placeholder: "e.g. Data/phylo_tree.json" },
      { key: "hierarchyFields", label: "Or Tabular Hierarchy Fields (comma-separated)", type: "csv", placeholder: "e.g. kingdom, class, order, species" },
      { key: "nodeIdField", label: "Feature-to-Node ID Field", type: "text", placeholder: "e.g. taxon_id" },
      { key: "colorField", label: "Node Color Category Field", type: "text", placeholder: "e.g. iucn_status" },
      {
        key: "layout",
        label: "Tree Layout",
        type: "select",
        options: ["radial", "orthogonal"],
      },
    ],
  },
  sunburst: {
    id: "sunburst",
    label: "Sunburst",
    description:
      "Concentric hierarchical rings from tree JSON or tabular hierarchyFields with drill-down.",
    supportedSources: ["geojson", "dataset", "geodataset", "tree"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "hierarchyFields", label: "Hierarchy Fields (comma-separated)", type: "csv", placeholder: "e.g. kingdom, class, family, species" },
      { key: "treeUrl", label: "Or Tree JSON URL", type: "text", placeholder: "e.g. Data/tree.json" },
      { key: "valueField", label: "Weight Field (optional)", type: "text", placeholder: "e.g. occurrences" },
      { key: "nodeIdField", label: "Node ID Field", type: "text", placeholder: "e.g. species" },
      { key: "colorField", label: "Color Category Field", type: "text", placeholder: "e.g. iucn_status" },
    ],
  },
  sankey: {
    id: "sankey",
    label: "Sankey Flow",
    description:
      "Multi-stage categorical flow diagram linking ordered stageFields or source/target pairs.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "stageFields", label: "Ordered Stage Fields (comma-separated)", type: "csv", placeholder: "e.g. island, habitat, iucn_status" },
      { key: "sourceField", label: "Or Source Field", type: "text", placeholder: "e.g. source" },
      { key: "targetField", label: "Or Target Field", type: "text", placeholder: "e.g. target" },
      { key: "valueField", label: "Flow Weight Field (optional)", type: "text", placeholder: "e.g. count" },
    ],
  },
  "image-overlay": {
    id: "image-overlay",
    label: "Image Overlay / Backbone",
    description:
      "Pre-rendered domain diagram or phylogenetic backbone image with coordinate-mapped points and paths.",
    supportedSources: ["geojson", "dataset", "geodataset"],
    supportedScopes: ["layer", "viewport", "feature"],
    defaultScope: "layer",
    supportsComparison: false,
    fields: [
      { key: "imageUrl", label: "Backbone Image URL", type: "text", placeholder: "e.g. Data/backbone.png" },
      { key: "xField", label: "X Coordinate Field", type: "text", placeholder: "e.g. plot_x" },
      { key: "yField", label: "Y Coordinate Field", type: "text", placeholder: "e.g. plot_y" },
      { key: "nodeIdField", label: "Node ID Field", type: "text", placeholder: "e.g. taxon_id" },
    ],
  },
};

export const GRAPH_TYPE_OPTIONS = Object.values(GRAPH_TYPE_SCHEMAS).map((s) => ({
  id: s.id,
  label: s.label,
}));

export const SOURCE_LABELS = {
  geojson: "GeoJSON (Layer)",
  dataset: "Dataset (/api/datasets)",
  geodataset: "Geodataset (PostGIS)",
  tree: "Tree JSON",
};

export const SCOPE_LABELS = {
  layer: "Layer (all features)",
  viewport: "Viewport (map bounds)",
  feature: "Feature (clicked only)",
};

export const TEMPORAL_OPTIONS = [
  { value: "none", label: "None" },
  { value: "snapshot", label: "Snapshot" },
  { value: "range", label: "Range" },
  { value: "over-time", label: "Over Time" },
];
