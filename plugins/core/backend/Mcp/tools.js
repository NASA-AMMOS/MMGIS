// Tool registry for the MMGIS MCP backend plugin.
// Every tool MUST declare an MMGIS capability from API/permissions/policy.js
// and a mutating boolean; assertToolDeclarations() verifies this at startup.
const policy = require("../../../../API/permissions/policy");
const logger = require("../../../../API/logger");
const mcpPolicy = require("./policy");
const { invokeRouter } = require("./invokeRouter");

function getConfigRouter() {
  return require("../Config/routes/configs");
}

function getConfigValidator() {
  return require("../Config/validate");
}

function principalLabel(principal) {
  if (!principal) return "unknown";
  return (
    principal.username ||
    (principal.provider && principal.subject
      ? `${principal.provider}:${principal.subject}`
      : principal.kind || "unknown")
  );
}

function extractMissionFromArgs(tool, args) {
  if (!tool.missionArg) return null;
  if (typeof tool.missionArg === "function") return tool.missionArg(args || {});
  const val = args ? args[tool.missionArg] : undefined;
  return val != null ? String(val) : null;
}

function buildToolDefinitions(z) {
  return [
    {
      name: "list_missions",
      description:
        "List MMGIS missions the caller is permitted to view (intersected with MCP_ALLOWED_MISSIONS if configured).",
      capability: "site.view",
      orCapabilities: ["mission.view"],
      mutating: false,
      missionArg: null,
      inputSchema: {},
      async execute(_args, { req, cfg, configRouter }) {
        const res = await invokeRouter(configRouter, {
          method: "GET",
          path: "/missions",
          sourceReq: req,
        });
        if (res.status >= 400) return res;
        if (
          cfg.allowedMissions !== null &&
          res.body &&
          Array.isArray(res.body.missions)
        ) {
          res.body = {
            ...res.body,
            missions: res.body.missions.filter((m) =>
              cfg.allowedMissions.includes(m)
            ),
          };
        }
        return res;
      },
    },
    {
      name: "get_mission_config",
      description:
        "Fetch the JSON configuration for an MMGIS mission (latest version by default, or a specific version number).",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        version: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional config version number"),
        full: z
          .boolean()
          .optional()
          .describe("When true, include full metadata wrapper"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "GET",
          path: "/get",
          query: {
            mission: args.mission,
            ...(args.version !== undefined ? { version: args.version } : {}),
            ...(args.full ? { full: "true" } : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "list_mission_versions",
      description:
        "List saved configuration versions and timestamps for an MMGIS mission.",
      capability: "mission.config.edit",
      mutating: false,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "GET",
          path: "/versions",
          query: { mission: args.mission },
          sourceReq: req,
        });
      },
    },
    {
      name: "validate_mission_config",
      description:
        "Validate a candidate MMGIS mission config JSON object without saving it.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit"],
      mutating: false,
      missionArg: null,
      inputSchema: {
        config: z
          .record(z.string(), z.any())
          .describe("Candidate MMGIS mission config JSON object"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/validate",
          body: { config: args.config },
          sourceReq: req,
        });
      },
    },
    {
      name: "upsert_mission_config",
      description:
        "Validate and save an updated configuration JSON for an existing MMGIS mission.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        config: z
          .record(z.string(), z.any())
          .describe("Full MMGIS mission config JSON object"),
        version: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("Optional version number to target"),
      },
      async execute(args, { req, configRouter, validateConfig }) {
        const validation = validateConfig(args.config);
        if (!validation.valid) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: "Config validation failed before upsert.",
              errors: validation.errors || [],
            },
          };
        }
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/upsert",
          body: {
            mission: args.mission,
            config: args.config,
            ...(args.version !== undefined ? { version: args.version } : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "add_layer",
      description:
        "Add a layer (or header) to an MMGIS mission configuration.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layer: z
          .record(z.string(), z.any())
          .describe("Layer definition object"),
        placement: z
          .object({
            path: z.string().optional(),
            index: z.number().int().optional(),
          })
          .optional()
          .describe("Optional placement path and index in layer tree"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/addLayer",
          body: {
            mission: args.mission,
            layer: args.layer,
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "update_layer",
      description:
        "Update an existing layer by UUID in an MMGIS mission configuration.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID"),
        layer: z
          .record(z.string(), z.any())
          .describe("Updated layer fields or object"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/updateLayer",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            layer: args.layer,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "remove_layer",
      description:
        "Remove a layer by UUID from an MMGIS mission configuration.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/removeLayer",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "update_initial_view",
      description:
        "Update the initial latitude, longitude, and zoom of an MMGIS mission.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        latitude: z.number().describe("Initial latitude"),
        longitude: z.number().describe("Initial longitude"),
        zoom: z.number().describe("Initial zoom level"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/updateInitialView",
          body: {
            mission: args.mission,
            latitude: args.latitude,
            longitude: args.longitude,
            zoom: args.zoom,
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "create_mission",
      description:
        "Create a new MMGIS mission (requires SuperAdmin and mission.create enabled in MCP_ALLOWED_CAPABILITIES).",
      capability: "mission.create",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("New mission name"),
        config: z
          .record(z.string(), z.any())
          .optional()
          .describe("Optional initial mission config JSON"),
        makedir: z.boolean().optional(),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/add",
          body: {
            mission: args.mission,
            ...(args.config ? { config: args.config } : {}),
            ...(args.makedir !== undefined ? { makedir: args.makedir } : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "clone_mission",
      description:
        "Clone an existing MMGIS mission to a new mission name (requires SuperAdmin and mission.create).",
      capability: "mission.create",
      mutating: true,
      missionArg: (args) => args.existingMission,
      inputSchema: {
        existingMission: z.string().min(1).describe("Source mission name"),
        cloneMission: z.string().min(1).describe("Destination mission name"),
        hasPaths: z.boolean().optional(),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/clone",
          body: {
            existingMission: args.existingMission,
            cloneMission: args.cloneMission,
            ...(args.hasPaths !== undefined ? { hasPaths: args.hasPaths } : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "rename_mission",
      description:
        "Rename an existing MMGIS mission (requires SuperAdmin and mission.manage).",
      capability: "mission.manage",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Current mission name"),
        newMission: z.string().min(1).describe("New mission name"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/rename",
          body: {
            mission: args.mission,
            newMission: args.newMission,
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "destroy_mission",
      description:
        "Permanently delete an MMGIS mission (requires SuperAdmin and mission.manage).",
      capability: "mission.manage",
      mutating: true,
      missionArg: "mission",
      inputSchema: {
        mission: z.string().min(1).describe("Mission name to delete"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/destroy",
          body: { mission: args.mission },
          sourceReq: req,
        });
      },
    },
  ];
}

function assertToolDeclarations(tools) {
  for (const t of tools) {
    if (!t.name || !t.capability || typeof t.mutating !== "boolean") {
      throw new Error(
        `MCP tool '${t.name || "<unnamed>"}' must declare name, capability, and mutating.`
      );
    }
    const allCaps = [t.capability].concat(t.orCapabilities || []);
    for (const cap of allCaps) {
      if (!policy.CAPABILITIES[cap]) {
        throw new Error(
          `MCP tool '${t.name}' declares unknown MMGIS capability '${cap}'.`
        );
      }
    }
  }
}

async function runTool(tool, args, { req, cfg, configRouter, validateConfig }) {
  const principal = req.principal;
  const actor = principalLabel(principal);
  const mission = extractMissionFromArgs(tool, args);

  if (!mcpPolicy.isToolAllowedByCeiling(tool, cfg)) {
    logger(
      "warn",
      `MCP ceiling denied tool=${tool.name} actor=${actor} readOnly=${cfg.readOnly}`,
      "Mcp",
      req
    );
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "mcp_ceiling_denied",
            message: cfg.readOnly && tool.mutating
              ? "MCP server is in read-only mode (MCP_READ_ONLY=true)."
              : `Tool '${tool.name}' is not allowed by MCP_ALLOWED_CAPABILITIES.`,
          }),
        },
      ],
    };
  }

  if (mission && !mcpPolicy.isMissionAllowedByCeiling(mission, cfg)) {
    logger(
      "warn",
      `MCP mission ceiling denied tool=${tool.name} mission=${mission} actor=${actor}`,
      "Mcp",
      req
    );
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "mcp_mission_denied",
            message: `Mission '${mission}' is not permitted by MCP_ALLOWED_MISSIONS.`,
          }),
        },
      ],
    };
  }

  const res = await tool.execute(args || {}, {
    req,
    cfg,
    configRouter: configRouter || getConfigRouter(),
    validateConfig: validateConfig || getConfigValidator(),
  });

  const isError =
    res.status >= 400 || (res.body && res.body.status === "failure");
  logger(
    isError ? "warn" : "info",
    `MCP tool=${tool.name} actor=${actor} mission=${mission || "-"} status=${res.status}`,
    "Mcp",
    req
  );

  return {
    isError,
    content: [
      {
        type: "text",
        text: JSON.stringify(res.body !== undefined ? res.body : { status: res.status }),
      },
    ],
  };
}

module.exports = {
  buildToolDefinitions,
  assertToolDeclarations,
  runTool,
  extractMissionFromArgs,
};
