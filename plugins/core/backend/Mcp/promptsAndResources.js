// Read-only MCP Reference Resources, dynamic docs/pages/ ResourceTemplate, and Workflow Prompts.
const { readDoc } = require("./docsIndex");

const URL_CONVENTIONS_MD = `# MMGIS Data Sources & URL Conventions

| Source | Layer JSON \`url\` format | MCP tool identifier | Notes |
|---|---|---|---|
| **GeoDataset** (PostGIS vector) | \`geodatasets:<name>\` | Bare \`<name>\` | \`inspect_geodataset\` / \`validate_geodataset\` take \`name\`; \`search_geodataset\` / \`intersect_geodataset\` / \`aggregate_geodataset\` take \`layer\`. |
| **Dataset** (tabular CSV) | Bare \`<name>\` in \`variables.datasetLinks[].dataset\` (no \`datasets:\` prefix) | Bare \`<name>\` | Call \`list_datasets\` for columns & \`num_rows\`; \`search_dataset\` filters exact column matches or samples rows when \`column\`/\`search\` are omitted. |
| **STAC collection** | \`stac-collection:<id>\` | Bare \`<id>\` | Use \`list_stac_collections\`, \`search_stac_items\`, \`get_stac_item\`, and \`query_tileset_times\`. |
| **Local mission files** | Mission-relative (e.g. \`Layers/data.geojson\`, \`Layers/tiles/{z}/{x}/{y}.png\`) | \`/Missions/<Mission>/...\` | Raster/tile inspection tools always require paths starting with \`/Missions/<Mission>/...\`. |
| **Shortened URLs** | N/A | Bare code | \`shorten_url\` returns a bare code in \`body.url\`; open it in MMGIS as \`/?s=<code>\`. |
`;

const LAYER_EXAMPLES_MD = `# MMGIS Worked Layer Examples (\`add_layer\`)

Always pass \`dryRun: true\` first to verify \`placement.path\`, UUIDs, config validation, and read \`currentVersion\`, then re-run with \`expectedVersion\`.

## Vector layer (hosted GeoDataset)
\`\`\`json
{
  "mission": "MyMission",
  "placement": { "path": "Science" },
  "layer": {
    "name": "Landing Sites",
    "type": "vector",
    "url": "geodatasets:landing_sites",
    "visibility": true,
    "initialOpacity": 1
  },
  "expectedVersion": 1
}
\`\`\`

## Local TMS tile pyramid (from \`inspect_tile_pyramid\`)
Strip \`/Missions/<Mission>/\`, append \`/{z}/{x}/{y}<ext>\`, set \`tileformat: "tms"\` when \`tmsHint\` is true, and ensure \`maxZoom >= maxNativeZoom\`:
\`\`\`json
{
  "mission": "MyMission",
  "placement": { "path": "Basemaps" },
  "layer": {
    "name": "Local Basemap",
    "type": "tile",
    "url": "Layers/tiles/{z}/{x}/{y}.png",
    "tileformat": "tms",
    "minZoom": 2,
    "maxNativeZoom": 4,
    "maxZoom": 8,
    "visibility": true,
    "initialOpacity": 1
  },
  "expectedVersion": 2
}
\`\`\`

## Vector layer with \`time\`, \`dynamicStyle\` & \`datasetLinks\`
Reference tabular datasets by **bare name** (no \`datasets:\` prefix). For \`dynamicStyle\`, supported continuous ramps include \`viridis\`, \`plasma\`, \`inferno\`, \`magma\`, \`turbo\`, \`coolwarm\`:
\`\`\`json
{
  "mission": "MyMission",
  "layer": {
    "name": "Rover Telemetry Points",
    "type": "vector",
    "url": "geodatasets:rover_points",
    "time": { "enabled": true, "type": "requery", "endProp": "event_time", "format": "%Y-%m-%dT%H:%M:%SZ" },
    "variables": {
      "dynamicStyle": {
        "enabled": true,
        "rules": [
          { "property": "mag", "styleProp": "fillColor", "scale": "continuous", "colorRamp": "viridis" }
        ]
      },
      "datasetLinks": [
        { "dataset": "rover_telemetry", "column": "sol", "prop": "sol", "displayProp": "sol" }
      ]
    }
  },
  "expectedVersion": 1
}
\`\`\`

## STAC collection imagery layer
\`\`\`json
{
  "mission": "MyMission",
  "placement": { "path": "Imagery" },
  "layer": {
    "name": "HiRISE Mosaic",
    "type": "tile",
    "url": "stac-collection:hirise-mosaic",
    "minZoom": 0,
    "maxNativeZoom": 14,
    "maxZoom": 18
  },
  "expectedVersion": 3
}
\`\`\`
`;

function registerMcpResourcesAndPrompts(
  server,
  z,
  ResourceTemplate = null,
  registeredToolNames = null
) {
  const hasTool = (name) => !registeredToolNames || registeredToolNames.has(name);
  server.registerResource(
    "mmgis-url-conventions",
    "mmgis://reference/url-conventions",
    {
      title: "MMGIS Data Sources & URL Conventions",
      description:
        "Reference table mapping GeoDatasets, Datasets, STAC collections, local mission files, and short URLs to their exact MMGIS URL prefixes and MCP tool parameter conventions.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: URL_CONVENTIONS_MD,
        },
      ],
    })
  );

  if (hasTool("add_layer")) {
    server.registerResource(
      "mmgis-layer-examples",
      "mmgis://reference/layer-examples",
      {
        title: "MMGIS Worked Layer JSON Examples",
        description:
          "Worked add_layer payloads for vector (geodatasets:), local TMS tile pyramids, and STAC collection layers with dryRun and expectedVersion.",
        mimeType: "text/markdown",
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: "text/markdown",
            text: LAYER_EXAMPLES_MD,
          },
        ],
      })
    );
  }

  // Expose all Markdown docs & plugin READMEs via a single MCP ResourceTemplate
  // (mmgis://docs/{+slug}) so resources/list stays compact while any doc URI
  // discovered via list_docs/search_docs can be read directly via resources/read.
  if (ResourceTemplate) {
    server.registerResource(
      "mmgis-doc",
      new ResourceTemplate("mmgis://docs/{+slug}", { list: undefined }),
      {
        title: "MMGIS Documentation Page",
        description:
          "Read any MMGIS documentation page or core plugin README by slug (discover slugs via list_docs or search_docs, e.g. mmgis://docs/setup/quick-start).",
        mimeType: "text/markdown",
      },
      async (uri, variables) => {
        const rawSlug = Array.isArray(variables?.slug)
          ? variables.slug.join("/")
          : String(variables?.slug || "");
        const result = readDoc({ path: rawSlug, maxChars: 200000 });
        if (!result || !result.found) {
          throw new Error(
            (result && result.error) ||
              `MMGIS documentation page not found: ${rawSlug}`
          );
        }
        const body = String(result.content || "").trim();
        const text =
          body && !body.startsWith("# ") ? `# ${result.title}\n\n${body}` : body;
        return {
          contents: [
            {
              uri: uri.href,
              mimeType: "text/markdown",
              text,
            },
          ],
        };
      }
    );
  }

  if (hasTool("add_layer") && hasTool("get_mission_summary")) {
    server.registerPrompt(
      "add_layer_workflow",
    {
      title: "Add a Layer to an MMGIS Mission",
      description:
        "Step-by-step workflow to inspect a mission, validate a new layer with dryRun, and persist it with optimistic concurrency.",
      argsSchema: {
        mission: z.string().min(1).describe("Target MMGIS mission name"),
        layerType: z
          .string()
          .optional()
          .describe("Optional MMGIS layer type (e.g. vector, tile, data, image, header)"),
        dataSource: z
          .string()
          .optional()
          .describe("Optional data source hint (e.g. geodataset name, STAC collection ID, or mission-relative path)"),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Add a new${args.layerType ? ` '${args.layerType}'` : ""} layer to MMGIS mission '${args.mission}'${args.dataSource ? ` backed by '${args.dataSource}'` : ""}.`,
              "Follow this workflow:",
              `1. Call get_mission_summary(mission="${args.mission}") to read the current version and top-level headers.`,
              `2. If needed, call list_layers(mission="${args.mission}") and describe_config_options(section="layertype:${args.layerType || "vector"}") to verify exact header paths and layer fields.`,
              "3. Wire layer.url using MMGIS conventions ('geodatasets:<name>', 'stac-collection:<id>', or mission-relative paths like 'Layers/tiles/{z}/{x}/{y}.png').",
              "4. Call add_layer with dryRun: true and expectedVersion first to verify placement.path, UUIDs, and config validation.",
              "5. Once dryRun succeeds, call add_layer with dryRun: false and expectedVersion to persist.",
            ].join("\n"),
          },
        },
      ],
    })
  );
  }

  if (hasTool("validate_geodataset")) {
  server.registerPrompt(
    "spatial_qa_geodataset",
    {
      title: "Run Spatial QA on a GeoDataset",
      description:
        "Audit a PostGIS GeoDataset for invalid geometries, SRID mismatches, and inverted [lat, lon] coordinates.",
      argsSchema: {
        geodataset: z
          .string()
          .min(1)
          .describe("Bare GeoDataset name (without 'geodatasets:' prefix)"),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Audit the MMGIS GeoDataset '${args.geodataset}' for geometry and coordinate issues:`,
              `1. Call validate_geodataset(name="${args.geodataset}") to check ST_IsValid, null/empty geometries, bbox ([minX, minY, maxX, maxY]), SRIDs, and outOfLatRangeCount / outOfLonRangeCount.`,
              `2. Call inspect_geodataset(name="${args.geodataset}") to review feature count, schema, numeric stats, and sample features.`,
              `3. If outOfLatRangeCount > 0 (inverted [lat, lon] coordinates), call search_geodataset(layer="${args.geodataset}", minx=-180, maxx=180, miny=-180, maxy=-90) and/or miny=90, maxy=180 to isolate offending features.`,
              "4. Report all defects with feature IDs, properties, and coordinates.",
            ].join("\n"),
          },
        },
      ],
    })
  );
  }

  if (hasTool("inspect_tile_pyramid") || hasTool("inspect_raster_metadata")) {
  server.registerPrompt(
    "inspect_raster_or_tiles",
    {
      title: "Inspect Mission Raster, Tile Pyramid, or Remote COG",
      description:
        "Choose the right inspection tools for a local mission raster, local tile pyramid, or TiTiler COG.",
      argsSchema: {
        mission: z.string().min(1).describe("Target MMGIS mission name"),
        path: z
          .string()
          .min(1)
          .describe("Mission path (e.g. '/Missions/<Mission>/Layers/dem.tif' or '/Missions/<Mission>/Layers/tiles') or COG URL"),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Inspect '${args.path}' for mission '${args.mission}':`,
              "- For a local tile pyramid directory under /Missions/...: call inspect_tile_pyramid and report zoomLevels, minZoom, maxNativeZoom, extensions, tmsHint, and the corresponding mission-relative add_layer url.",
              "- For a local GeoTIFF/DEM under /Missions/...: call inspect_raster_metadata and inspect_raster_stats (and sample_slope_aspect for DEM terrain metrics).",
              "- For a remote COG URL (when TiTiler tools are available): call titiler_cog_info and titiler_cog_statistics.",
            ].join("\n"),
          },
        },
      ],
    })
  );
  }
}

module.exports = { registerMcpResourcesAndPrompts };
