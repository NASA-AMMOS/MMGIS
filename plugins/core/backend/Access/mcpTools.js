// MCP tools contributed by the Access backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.
// Read-only inspection tools so admins can audit roles, groups, and mission bindings.

function getAccessRouter() {
  return require("./routes/access");
}

module.exports = function buildAccessMcpTools(z, { invokeRouter, mcpPolicy }) {
  return [
    {
      name: "list_access_roles",
      description:
        "List MMGIS roles and their capability sets (e.g. superadmin, data_admin, mission_admin, layer_editor, viewer).",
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
      async execute(args, { req, cfg, routers }) {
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
        if (res.status >= 400 || !Array.isArray(res.body?.body)) {
          return res;
        }
        let rows = res.body.body;
        if (cfg && cfg.allowedMissions !== null) {
          rows = rows.filter((b) => {
            if (!b) return false;
            if (b.scope_type === "global" || b.scope === "global") return true;
            const bMission =
              b.mission ||
              b.scope_value ||
              (typeof b.scope === "string" && b.scope.startsWith("mission:")
                ? b.scope.slice("mission:".length)
                : null);
            return bMission ? mcpPolicy.isMissionAllowedByCeiling(bMission, cfg) : false;
          });
        }
        if (args.mission) {
          const targetScope = `mission:${args.mission}`;
          rows = rows.filter((b) => {
            if (!b) return false;
            if (b.scope_type === "global" || b.scope === "global") return true;
            if (b.mission === args.mission) return true;
            if (b.scope_type === "mission" && b.scope_value === args.mission) return true;
            return b.scope === targetScope;
          });
        }

        // Best-effort enrichment of subject_name (group name / username) so
        // callers do not have to guess who numeric subject_id values refer to.
        const groupNames = new Map();
        if (rows.some((b) => b && b.subject_type === "group")) {
          try {
            const gRes = await invokeRouter(router, {
              method: "GET",
              path: "/groups",
              baseUrl: "/api/access",
              sourceReq: req,
            });
            const groups = Array.isArray(gRes.body?.body) ? gRes.body.body : [];
            for (const g of groups) {
              if (g && g.id != null) groupNames.set(String(g.id), g.name || g.external_name || null);
            }
          } catch (_) {
            // Optional enrichment
          }
        }
        const userNames = new Map();
        const userIds = Array.from(
          new Set(
            rows
              .filter((b) => b && b.subject_type === "user" && /^\d+$/.test(String(b.subject_id)))
              .map((b) => Number(b.subject_id))
          )
        );
        if (userIds.length > 0 && !(routers && routers.access)) {
          try {
            const { User } = require("../Users/models/user");
            const users = await User.findAll({
              where: { id: userIds },
              attributes: ["id", "username"],
              raw: true,
            });
            for (const u of users) {
              userNames.set(String(u.id), u.username);
            }
          } catch (_) {
            // Optional enrichment (skipped when DB unavailable in unit tests)
          }
        }

        const enriched = rows.map((b) => {
          if (!b || typeof b !== "object") return b;
          const sid = String(b.subject_id);
          const subjectName =
            b.subject_type === "group"
              ? groupNames.get(sid) || null
              : b.subject_type === "user"
                ? userNames.get(sid) || null
                : null;
          return subjectName ? { ...b, subject_name: subjectName } : b;
        });

        return {
          status: 200,
          body: {
            status: "success",
            ...(args.mission ? { mission: args.mission } : {}),
            count: enriched.length,
            bindings: enriched,
          },
        };
      },
    },
  ];
};
