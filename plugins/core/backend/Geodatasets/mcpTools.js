// MCP tools contributed by the Geodatasets backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getGeodatasetsRouter() {
  return require("./routes/geodatasets");
}

function filterOccurrences(occurrences, mcpPolicy, cfg) {
  if (!occurrences || typeof occurrences !== "object" || !cfg || cfg.allowedMissions === null) {
    return occurrences;
  }
  const filtered = {};
  for (const [mission, refs] of Object.entries(occurrences)) {
    if (mcpPolicy.isMissionAllowedByCeiling(mission, cfg)) {
      filtered[mission] = refs;
    }
  }
  return filtered;
}

module.exports = function buildGeodatasetsMcpTools(z, { invokeRouter, mcpPolicy }) {
  return [
    {
      name: "list_geodatasets",
      description:
        "List hosted PostGIS geodatasets available in MMGIS (name, feature count, updated timestamp, and mission layer occurrences) so you can wire real 'geodatasets:<name>' URLs when configuring vector layers.",
      capability: "data.geodatasets.read",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on geodataset name or filename"),
        includeFieldStats: z
          .boolean()
          .optional()
          .describe("When true, include full field_stats and properties_type metadata (default false for compact output)"),
      },
      async execute(args, { req, cfg, routers }) {
        const router = (routers && routers.geodatasets) || getGeodatasetsRouter();
        const res = await invokeRouter(router, {
          method: "POST",
          path: "/entries",
          baseUrl: "/api/geodatasets",
          body: {},
          sourceReq: req,
        });
        if (res.status >= 400 || !res.body) return res;
        // Legacy /api/geodatasets/entries returns HTTP 200 { status: "failure" } with no
        // message when the geodatasets table has zero rows; normalize to an empty list.
        if (res.body.status === "failure" && !res.body.message) {
          return {
            status: 200,
            body: {
              status: "success",
              count: 0,
              entries: [],
            },
          };
        }
        const rawEntries = Array.isArray(res.body?.body?.entries)
          ? res.body.body.entries
          : Array.isArray(res.body?.entries)
            ? res.body.entries
            : null;
        if (!rawEntries) return res;

        let filtered = rawEntries;
        if (args.query) {
          const q = args.query.toLowerCase();
          filtered = filtered.filter(
            (e) =>
              (e.name && e.name.toLowerCase().includes(q)) ||
              (e.filename && e.filename.toLowerCase().includes(q))
          );
        }

        const entries = args.includeFieldStats
          ? filtered.map((e) =>
              e && typeof e === "object" && e.occurrences
                ? { ...e, occurrences: filterOccurrences(e.occurrences, mcpPolicy, cfg) }
                : e
            )
          : filtered.map((e) => ({
              name: e.name,
              url: `geodatasets:${e.name}`,
              filename: e.filename || null,
              num_features: e.num_features ?? null,
              updated: e.updated || null,
              occurrences: filterOccurrences(e.occurrences || {}, mcpPolicy, cfg),
            }));

        return {
          status: 200,
          body: {
            status: "success",
            count: entries.length,
            entries,
          },
        };
      },
    },
    {
      name: "inspect_geodataset",
      description:
        "Inspect a hosted PostGIS geodataset's property schema, dataset-wide field statistics (min/max/avg/types), and optional sample GeoJSON features so you can configure accurate layer styles, variables, and labels.",
      capability: "data.geodatasets.read",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        name: z.string().min(1).describe("Geodataset name (from list_geodatasets)"),
        sampleLimit: z
          .number()
          .int()
          .min(0)
          .max(10)
          .optional()
          .describe("Optional number of sample features to include (0–10, default 3)"),
      },
      async execute(args, { req, routers }) {
        const router = (routers && routers.geodatasets) || getGeodatasetsRouter();
        const schemaRes = await invokeRouter(router, {
          method: "GET",
          path: "/schema",
          baseUrl: "/api/geodatasets",
          query: { layers: args.name },
          sourceReq: req,
        });
        if (schemaRes.status >= 400 || !schemaRes.body) return schemaRes;

        const limit = args.sampleLimit ?? 3;
        let sampleFeatures = [];
        if (limit > 0) {
          const sampleRes = await invokeRouter(router, {
            method: "GET",
            path: "/get",
            baseUrl: "/api/geodatasets",
            query: { layer: args.name, limit: String(limit) },
            sourceReq: req,
          });
          if (sampleRes.status < 400 && Array.isArray(sampleRes.body?.features)) {
            sampleFeatures = sampleRes.body.features.slice(0, limit);
          }
        }

        const schema = schemaRes.body.schema || {};
        const fieldStats =
          (schemaRes.body.field_stats && schemaRes.body.field_stats[args.name]) ||
          schemaRes.body.field_stats ||
          {};
        if (
          Object.keys(schema).length === 0 &&
          Object.keys(fieldStats).length === 0 &&
          sampleFeatures.length === 0
        ) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Geodataset '${args.name}' not found or has no features.`,
            },
          };
        }

        return {
          status: 200,
          body: {
            status: "success",
            name: args.name,
            url: `geodatasets:${args.name}`,
            schema,
            field_stats: fieldStats,
            sampleCount: sampleFeatures.length,
            sampleFeatures,
          },
        };
      },
    },
  ];
};
