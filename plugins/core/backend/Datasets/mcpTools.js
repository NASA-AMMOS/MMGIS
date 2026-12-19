// MCP tools contributed by the Datasets backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getDatasetsRouter() {
  return require("./routes/datasets");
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

module.exports = function buildDatasetsMcpTools(z, { invokeRouter, mcpPolicy }) {
  return [
    {
      name: "list_datasets",
      description:
        "List tabular CSV datasets hosted in MMGIS (name, updated timestamp, and mission layer occurrences) so you can wire real 'datasets:<name>' links when configuring layers.",
      capability: "data.datasets.read",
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
          .describe("Optional case-insensitive substring filter on dataset name"),
      },
      async execute(args, { req, cfg, routers }) {
        const router = (routers && routers.datasets) || getDatasetsRouter();
        const res = await invokeRouter(router, {
          method: "POST",
          path: "/entries",
          baseUrl: "/api/datasets",
          body: {},
          sourceReq: req,
        });
        if (res.status >= 400 || !res.body) return res;
        if (res.body.status === "failure" && !res.body.message) {
          return {
            status: 200,
            body: { status: "success", count: 0, entries: [] },
          };
        }
        const rawEntries = Array.isArray(res.body?.body?.entries)
          ? res.body.body.entries
          : Array.isArray(res.body?.entries)
            ? res.body.entries
            : null;
        if (!rawEntries) return res;

        let entries = rawEntries;
        if (args.query) {
          const q = args.query.toLowerCase();
          entries = entries.filter(
            (e) => e && e.name && String(e.name).toLowerCase().includes(q)
          );
        }
        entries = entries.map((e) =>
          e && typeof e === "object" && e.occurrences
            ? { ...e, occurrences: filterOccurrences(e.occurrences, mcpPolicy, cfg) }
            : e
        );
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
      name: "search_dataset",
      description:
        "Search rows in a hosted MMGIS tabular dataset by exact column value match (returns up to 100 matching rows).",
      capability: "data.datasets.read",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        dataset: z.string().min(1).describe("Dataset name (from list_datasets)"),
        column: z.string().min(1).describe("Column name to filter on"),
        search: z.string().describe("Exact value to match in the specified column"),
      },
      async execute(args, { req, routers }) {
        const router = (routers && routers.datasets) || getDatasetsRouter();
        const queries = [
          {
            dataset: args.dataset,
            column: args.column,
            search: args.search,
          },
        ];
        const res = await invokeRouter(router, {
          method: "POST",
          path: "/get",
          baseUrl: "/api/datasets",
          body: { queries: JSON.stringify(queries) },
          sourceReq: req,
        });
        if (
          res.status < 400 &&
          Array.isArray(res.body?.body) &&
          res.body.body.length === 0
        ) {
          const listRes = await invokeRouter(router, {
            method: "POST",
            path: "/entries",
            baseUrl: "/api/datasets",
            body: {},
            sourceReq: req,
          });
          const entries = Array.isArray(listRes.body?.body?.entries)
            ? listRes.body.body.entries
            : [];
          const exists = entries.some((e) => e && e.name === args.dataset);
          if (!exists) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Dataset '${args.dataset}' not found. Call list_datasets to see available datasets.`,
              },
            };
          }
          return {
            status: 400,
            body: {
              status: "failure",
              message: `Query failed for dataset '${args.dataset}' on column '${args.column}'. Verify that column '${args.column}' exists.`,
            },
          };
        }
        // Omit internal PostgreSQL table name from MCP response.
        if (res.status < 400 && Array.isArray(res.body?.body)) {
          return {
            status: res.status,
            body: {
              ...res.body,
              body: res.body.body.map((item) => {
                if (!item || typeof item !== "object" || !("table" in item)) return item;
                const { table: _omitted, ...rest } = item;
                return rest;
              }),
            },
          };
        }
        return res;
      },
    },
  ];
};
