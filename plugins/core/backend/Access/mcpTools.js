// MCP tools contributed by the Access backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.
// Read-only inspection tools so admins can audit roles, groups, and mission bindings.

function getAccessRouter() {
  return require("./routes/access");
}

module.exports = function buildAccessMcpTools(z, { invokeRouter }) {
  return [
    {
      name: "list_access_roles",
      description:
        "List MMGIS roles and their capability sets (e.g. superadmin, mission_admin, editor, viewer).",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, { req, routers }) {
        const router = (routers && routers.access) || getAccessRouter();
        return invokeRouter(router, {
          method: "GET",
          path: "/roles",
          baseUrl: "/api/access",
          sourceReq: req,
        });
      },
    },
    {
      name: "list_access_groups",
      description:
        "List MMGIS access groups and their members (requires groups.manage).",
      capability: "groups.manage",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, { req, routers }) {
        const router = (routers && routers.access) || getAccessRouter();
        return invokeRouter(router, {
          method: "GET",
          path: "/groups",
          baseUrl: "/api/access",
          sourceReq: req,
        });
      },
    },
    {
      name: "list_access_bindings",
      description:
        "List MMGIS role bindings (who has which role globally or on a specific mission; requires groups.manage). Optionally filter by mission, subjectType ('user' | 'group'), or subjectId.",
      capability: "groups.manage",
      mutating: false,
      missionArg: (args) => (args && args.mission ? args.mission : null),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z
          .string()
          .min(1)
          .optional()
          .describe("Optional mission name filter (matches scope 'mission:<name>' or 'global')"),
        subjectType: z
          .enum(["user", "group"])
          .optional()
          .describe("Optional filter by subject_type"),
        subjectId: z
          .string()
          .min(1)
          .optional()
          .describe("Optional filter by subject_id"),
      },
      async execute(args, { req, routers }) {
        const router = (routers && routers.access) || getAccessRouter();
        const res = await invokeRouter(router, {
          method: "GET",
          path: "/bindings",
          baseUrl: "/api/access",
          query: {
            ...(args.subjectType ? { subject_type: args.subjectType } : {}),
            ...(args.subjectId ? { subject_id: args.subjectId } : {}),
          },
          sourceReq: req,
        });
        if (res.status >= 400 || !args.mission || !Array.isArray(res.body?.body)) {
          return res;
        }
        const targetScope = `mission:${args.mission}`;
        const filtered = res.body.body.filter(
          (b) => b && (b.scope === targetScope || b.scope === "global")
        );
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            count: filtered.length,
            bindings: filtered,
          },
        };
      },
    },
  ];
};
