// MCP tools contributed by the Stac backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getStacRouter() {
  return require("./routes/stac");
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

module.exports = function buildStacMcpTools(z, { invokeRouter, mcpPolicy }) {
  return [
    {
      name: "list_stac_collections",
      description:
        "List STAC collections available through MMGIS's STAC server (id, title, description, spatial/temporal extent, and mission layer occurrences) so you can wire 'stac-collection:<id>' URLs when configuring imagery or mosaic layers.",
      capability: "data.stac.read",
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
          .describe("Optional case-insensitive substring filter on collection id, title, or description"),
      },
      async execute(args, { req, cfg, routers }) {
        const router = (routers && routers.stac) || getStacRouter();
        const res = await invokeRouter(router, {
          method: "GET",
          path: "/collections",
          baseUrl: "/api/stac",
          query: {},
          sourceReq: req,
        });
        if (res.status >= 400 || !res.body) {
          if (res.status === 502) {
            return {
              status: 502,
              body: {
                status: "failure",
                code: "stac_unavailable",
                message:
                  "STAC service is unreachable or not configured in this MMGIS deployment (adjacent STAC FastAPI server returned 502).",
              },
            };
          }
          return res;
        }
        const raw = Array.isArray(res.body?.body?.collections)
          ? res.body.body.collections
          : Array.isArray(res.body?.collections)
            ? res.body.collections
            : null;
        if (!raw) return res;

        let collections = raw;
        if (args.query) {
          const q = args.query.toLowerCase();
          collections = collections.filter(
            (c) =>
              c &&
              ((c.id && String(c.id).toLowerCase().includes(q)) ||
                (c.title && String(c.title).toLowerCase().includes(q)) ||
                (c.description && String(c.description).toLowerCase().includes(q)))
          );
        }
        collections = collections.map((c) =>
          c && typeof c === "object" && c.occurrences
            ? { ...c, occurrences: filterOccurrences(c.occurrences, mcpPolicy, cfg) }
            : c
        );
        return {
          status: 200,
          body: {
            status: "success",
            count: collections.length,
            collections,
          },
        };
      },
    },
  ];
};
