// MCP tools contributed by the Geodatasets backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getGeodatasetsRouter() {
  return require("./routes/geodatasets");
}

module.exports = function buildGeodatasetsMcpTools(z, { invokeRouter }) {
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
      async execute(args, { req, routers }) {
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
          ? filtered
          : filtered.map((e) => ({
              name: e.name,
              url: `geodatasets:${e.name}`,
              filename: e.filename || null,
              num_features: e.num_features ?? null,
              updated: e.updated || null,
              occurrences: e.occurrences || {},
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
  ];
};
