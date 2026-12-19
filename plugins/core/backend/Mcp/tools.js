// Tool registry for the MMGIS MCP backend plugin.
// Every tool MUST declare an MMGIS capability from API/permissions/policy.js
// and a mutating boolean; assertToolDeclarations() verifies this at startup.
const policy = require("../../../../API/permissions/policy");
const logger = require("../../../../API/logger");
const mcpPolicy = require("./policy");
const { invokeRouter } = require("./invokeRouter");

const CORE_LAYER_TYPES = [
  "vector",
  "tile",
  "data",
  "model",
  "image",
  "vectortile",
  "velocity",
  "video",
  "header",
  "query",
];

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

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

function hasForbiddenKeys(val, depth = 0) {
  if (!val || typeof val !== "object" || depth > 25) return false;
  if (Array.isArray(val)) return val.some((item) => hasForbiddenKeys(item, depth + 1));
  for (const key of Object.keys(val)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys(val[key], depth + 1)) return true;
  }
  return false;
}

function extractMissionsFromArgs(tool, args) {
  if (!tool.missionArg) return [];
  if (typeof tool.missionArg === "function") {
    const res = tool.missionArg(args || {});
    if (Array.isArray(res)) return res.filter((m) => m != null && String(m) !== "").map(String);
    return res != null && String(res) !== "" ? [String(res)] : [];
  }
  const val = args ? args[tool.missionArg] : undefined;
  return val != null && String(val) !== "" ? [String(val)] : [];
}

function extractMissionFromArgs(tool, args) {
  const list = extractMissionsFromArgs(tool, args);
  return list.length > 0 ? list[0] : null;
}

function flattenLayers(layers, parentPath = "", out = []) {
  if (!Array.isArray(layers)) return out;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    const sublayers = Array.isArray(layer.sublayers) ? layer.sublayers : [];
    out.push({
      name: layer.name || null,
      uuid: layer.uuid || null,
      type: layer.type || null,
      path: parentPath || null,
      visibility: Boolean(layer.visibility),
      sublayerCount: sublayers.length,
    });
    if (sublayers.length > 0) {
      const nextPath = parentPath ? `${parentPath}.${layer.name || ""}` : String(layer.name || "");
      flattenLayers(sublayers, nextPath, out);
    }
  }
  return out;
}

function findLayerByUuid(layers, targetUuid, parentPath = "") {
  if (!Array.isArray(layers)) return null;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    if (layer.uuid === targetUuid) {
      return { layer, path: parentPath || null };
    }
    if (Array.isArray(layer.sublayers) && layer.sublayers.length > 0) {
      const nextPath = parentPath ? `${parentPath}.${layer.name || ""}` : String(layer.name || "");
      const found = findLayerByUuid(layer.sublayers, targetUuid, nextPath);
      if (found) return found;
    }
  }
  return null;
}

async function fetchFullMissionConfig(mission, { req, configRouter }) {
  return invokeRouter(configRouter, {
    method: "GET",
    path: "/get",
    query: { mission, full: "true" },
    sourceReq: req,
  });
}

function extractVersionNumber(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (typeof fullRes.body.version === "number") return fullRes.body.version;
  if (fullRes.body.config && typeof fullRes.body.config.version === "number") {
    return fullRes.body.config.version;
  }
  return null;
}

function extractConfigObject(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (fullRes.body.config && typeof fullRes.body.config === "object") {
    return fullRes.body.config;
  }
  if (typeof fullRes.body === "object" && (fullRes.body.msv || fullRes.body.layers)) {
    return fullRes.body;
  }
  return null;
}

async function checkExpectedVersion(mission, expectedVersion, ctx) {
  if (expectedVersion === undefined) return null;
  const fullRes = await fetchFullMissionConfig(mission, ctx);
  if (fullRes.status >= 400) return fullRes;
  const currentVersion = extractVersionNumber(fullRes);
  if (currentVersion !== null && currentVersion !== expectedVersion) {
    return {
      status: 409,
      body: {
        status: "failure",
        code: "version_conflict",
        message: `Expected mission '${mission}' to be at version ${expectedVersion}, but current version is ${currentVersion}. Re-read the mission config before retrying.`,
        expectedVersion,
        currentVersion,
      },
    };
  }
  return null;
}

function buildToolDefinitions(z) {
  return [
    {
      name: "whoami",
      description:
        "Inspect the caller's resolved MMGIS identity, held MMGIS capabilities, and active MCP server ceilings (readOnly, allowedMissions, allowedCapabilities). Useful for diagnosing why a tool or mission is unavailable.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit", "mission.layer.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, { req, cfg }) {
        const p = req.principal || {};
        return {
          status: 200,
          body: {
            status: "success",
            identity: {
              authenticated: Boolean(p.authenticated),
              kind: p.kind || "anonymous",
              authSource: mcpPolicy.resolveRequestAuthSource(req),
              username: p.username || null,
              provider: p.provider || null,
              subject: p.subject || null,
              linkedUser: p.kind === "user" && p.userId != null,
            },
            capabilities: policy.capabilitiesOf(p),
            mcpCeiling: {
              readOnly: cfg.readOnly,
              allowedCapabilities: cfg.allowedCapabilities,
              allowedMissions: cfg.allowedMissions,
              allowedAuthProviders: cfg.allowedAuthProviders,
            },
          },
        };
      },
    },
    {
      name: "list_missions",
      description:
        "List MMGIS missions the caller is permitted to view (intersected with MCP_ALLOWED_MISSIONS if configured).",
      capability: "site.view",
      orCapabilities: ["mission.view"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      name: "get_mission_summary",
      description:
        "Fetch a compact summary of an MMGIS mission (latest version, initial view/msv, enabled tools, layer counts by type, and top-level headers) without dumping the entire config JSON. Prefer this and list_layers/get_layer over get_mission_config to save context tokens.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (fullRes.status >= 400) return fullRes;
        const cfgObj = extractConfigObject(fullRes) || {};
        const flat = flattenLayers(cfgObj.layers || []);
        const layerCountsByType = {};
        for (const l of flat) {
          const t = l.type || "unknown";
          layerCountsByType[t] = (layerCountsByType[t] || 0) + 1;
        }
        const tools = Array.isArray(cfgObj.tools)
          ? cfgObj.tools.map((t) => ({ name: t.name, on: t.on !== false }))
          : [];
        const topLevelHeaders = (cfgObj.layers || [])
          .filter((l) => l && l.type === "header")
          .map((l) => ({ name: l.name, uuid: l.uuid }));
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            msv: cfgObj.msv || null,
            look: cfgObj.look
              ? {
                  missionname: cfgObj.look.missionname,
                  pagename: cfgObj.look.pagename,
                }
              : null,
            totalLayers: flat.length,
            layerCountsByType,
            topLevelHeaders,
            tools,
          },
        };
      },
    },
    {
      name: "list_layers",
      description:
        "List layers in an MMGIS mission as a compact flat array of { name, uuid, type, path, visibility, sublayerCount }. Optionally filter by layer type, substring query on name/uuid, or header path prefix.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        type: z
          .string()
          .min(1)
          .optional()
          .describe(`Optional filter by MMGIS layer type (core types: ${CORE_LAYER_TYPES.join(", ")}; custom layertype plugins also supported)`),
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on layer name or UUID"),
        path: z
          .string()
          .optional()
          .describe("Optional dot-separated header path prefix (e.g. 'Imagery' or 'Imagery.Basemaps')"),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (fullRes.status >= 400) return fullRes;
        const cfgObj = extractConfigObject(fullRes) || {};
        let layers = flattenLayers(cfgObj.layers || []);
        if (args.type) {
          layers = layers.filter((l) => l.type === args.type);
        }
        if (args.query) {
          const q = args.query.toLowerCase();
          layers = layers.filter(
            (l) =>
              (l.name && l.name.toLowerCase().includes(q)) ||
              (l.uuid && l.uuid.toLowerCase().includes(q))
          );
        }
        if (args.path) {
          const p = args.path;
          layers = layers.filter(
            (l) => l.path === p || (l.path && l.path.startsWith(`${p}.`))
          );
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            count: layers.length,
            layers,
          },
        };
      },
    },
    {
      name: "get_layer",
      description:
        "Fetch the full JSON definition of a single layer by its UUID in an MMGIS mission, along with its dot-separated header path and current mission config version.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Layer UUID (from list_layers)"),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (fullRes.status >= 400) return fullRes;
        const cfgObj = extractConfigObject(fullRes) || {};
        const found = findLayerByUuid(cfgObj.layers || [], args.layerUUID);
        if (!found) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Layer '${args.layerUUID}' not found in mission '${args.mission}'.`,
            },
          };
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            path: found.path,
            layer: found.layer,
          },
        };
      },
    },
    {
      name: "get_mission_config",
      description:
        "Fetch the complete JSON configuration for an MMGIS mission (latest version by default, or a specific version number >= 0). Note: mission configs can be large (100+ KB); prefer get_mission_summary, list_layers, and get_layer when exploring.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        version: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional config version number (0 or greater)"),
        full: z
          .boolean()
          .optional()
          .describe("When true, include full metadata wrapper (version, updated, config)"),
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
      orCapabilities: ["mission.view"],
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
        "Validate and save a new version of the full configuration JSON for an existing MMGIS mission. Supports expectedVersion for optimistic concurrency control and dryRun to preview validation/diff without saving. To revert to a historical version, use rollback_mission_config instead.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        config: z
          .record(z.string(), z.any())
          .describe("Full MMGIS mission config JSON object"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard: fail with 409 if the mission's latest version differs"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, validate and return a change summary without persisting"),
      },
      async execute(args, ctx) {
        const { req, cfg, configRouter, validateConfig } = ctx;
        const folderName =
          args.config &&
          args.config.msv &&
          typeof args.config.msv.missionFolderName === "string"
            ? args.config.msv.missionFolderName.trim()
            : "";
        if (
          folderName &&
          !mcpPolicy.isMissionAllowedByCeiling(folderName, cfg)
        ) {
          return {
            status: 403,
            body: {
              status: "failure",
              code: "mcp_mission_denied",
              message: `config.msv.missionFolderName '${folderName}' is not permitted by MCP_ALLOWED_MISSIONS.`,
            },
          };
        }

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

        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const currentRes = await fetchFullMissionConfig(args.mission, ctx);
          const currentCfg = extractConfigObject(currentRes) || {};
          const beforeCount = flattenLayers(currentCfg.layers || []).length;
          const afterCount = flattenLayers(args.config.layers || []).length;
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              valid: true,
              mission: args.mission,
              currentVersion: extractVersionNumber(currentRes),
              summary: {
                layerCountBefore: beforeCount,
                layerCountAfter: afterCount,
                topLevelKeysChanged: Object.keys(args.config).filter(
                  (k) => JSON.stringify(currentCfg[k]) !== JSON.stringify(args.config[k])
                ),
              },
            },
          };
        }

        return invokeRouter(configRouter, {
          method: "POST",
          path: "/upsert",
          body: {
            mission: args.mission,
            config: args.config,
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "rollback_mission_config",
      description:
        "Roll back an MMGIS mission's configuration to a previously saved version number (use list_mission_versions first). Supports dryRun to inspect the target version before rolling back.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        version: z
          .number()
          .int()
          .nonnegative()
          .describe("Historical version number to restore (>= 0)"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current latest version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the rollback target without modifying the mission"),
      },
      async execute(args, ctx) {
        const { req, configRouter } = ctx;
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const targetRes = await invokeRouter(configRouter, {
            method: "GET",
            path: "/get",
            query: { mission: args.mission, version: args.version, full: "true" },
            sourceReq: req,
          });
          if (targetRes.status >= 400) return targetRes;
          const targetCfg = extractConfigObject(targetRes) || {};
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              mission: args.mission,
              targetVersion: args.version,
              targetLayerCount: flattenLayers(targetCfg.layers || []).length,
            },
          };
        }

        return invokeRouter(configRouter, {
          method: "POST",
          path: "/upsert",
          body: {
            mission: args.mission,
            version: args.version,
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "add_layer",
      description:
        `Add a new layer (or header group) to an MMGIS mission. Core layer.type values: ${CORE_LAYER_TYPES.join(", ")} (custom layertype plugins are also accepted). Required fields depend on type (at minimum: name, type; tile/vector/data/model/image layers typically also need url; header layers can hold sublayers). Use placement.path as dot-separated header names (e.g. "Imagery.Basemaps") and optional placement.index to position the layer.`,
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layer: z
          .object({
            name: z.string().min(1).describe("Display name of the layer"),
            type: z
              .string()
              .min(1)
              .describe(`MMGIS layer type (core: ${CORE_LAYER_TYPES.join(" | ")}, or any installed layertype plugin)`),
          })
          .passthrough()
          .describe("Layer definition object (name and type required; additional type-specific fields like url, visibility, initialOpacity, style are preserved)"),
        placement: z
          .object({
            path: z
              .string()
              .optional()
              .describe("Dot-separated header names (e.g. 'Imagery.Basemaps'); omit for root level"),
            index: z
              .number()
              .int()
              .nonnegative()
              .optional()
              .describe("0-based insertion index within the target parent"),
          })
          .optional()
          .describe("Optional placement path and index in layer tree"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the addition without persisting"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const { req, configRouter } = ctx;
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "add_layer",
              mission: args.mission,
              layer: args.layer,
              placement: args.placement || null,
            },
          };
        }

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
        "Update an existing layer by UUID in an MMGIS mission. Note: MMGIS deep-merges provided fields into the existing layer (arrays may be merged/concatenated by the underlying handler; call get_layer first if replacing nested arrays). Supports optional placement to move the layer.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID (from list_layers)"),
        layer: z
          .record(z.string(), z.any())
          .describe("Partial or full layer fields to update"),
        placement: z
          .object({
            path: z
              .string()
              .optional()
              .describe("Optional new dot-separated header path to move the layer to"),
            index: z.number().int().nonnegative().optional(),
          })
          .optional(),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, show the current layer and proposed patch without saving"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const { req, configRouter } = ctx;
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (fullRes.status >= 400) return fullRes;
          const cfgObj = extractConfigObject(fullRes) || {};
          const found = findLayerByUuid(cfgObj.layers || [], args.layerUUID);
          if (!found) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Layer '${args.layerUUID}' not found in mission '${args.mission}'.`,
              },
            };
          }
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "update_layer",
              mission: args.mission,
              layerUUID: args.layerUUID,
              before: found.layer,
              patch: args.layer,
              placement: args.placement || null,
            },
          };
        }

        return invokeRouter(configRouter, {
          method: "POST",
          path: "/updateLayer",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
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
      name: "remove_layer",
      description:
        "Remove a layer by UUID from an MMGIS mission. Warning: removing a 'header' layer also removes all of its nested sublayers; use get_layer or dryRun=true first to inspect what will be removed.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, show the layer (and any sublayers) that would be removed without deleting"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const { req, configRouter } = ctx;
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (fullRes.status >= 400) return fullRes;
          const cfgObj = extractConfigObject(fullRes) || {};
          const found = findLayerByUuid(cfgObj.layers || [], args.layerUUID);
          if (!found) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Layer '${args.layerUUID}' not found in mission '${args.mission}'.`,
              },
            };
          }
          const nested = flattenLayers(found.layer.sublayers || []);
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "remove_layer",
              mission: args.mission,
              target: {
                name: found.layer.name,
                uuid: found.layer.uuid,
                type: found.layer.type,
                path: found.path,
              },
              nestedSublayersRemoved: nested.length,
              nestedSublayers: nested,
            },
          };
        }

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
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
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
        "Clone an existing MMGIS mission to a new mission name (requires SuperAdmin and mission.create). Both existingMission and cloneMission must be allowed by MCP_ALLOWED_MISSIONS if configured.",
      capability: "mission.create",
      mutating: true,
      missionArg: (args) => [args.existingMission, args.cloneMission],
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        existingMission: z.string().min(1).describe("Source mission name"),
        cloneMission: z.string().min(1).describe("Destination mission name"),
        hasPaths: z
          .boolean()
          .optional()
          .describe("When true, rewrite mission asset paths to the cloned mission folder"),
      },
      async execute(args, { req, configRouter }) {
        return invokeRouter(configRouter, {
          method: "POST",
          path: "/clone",
          body: {
            existingMission: args.existingMission,
            cloneMission: args.cloneMission,
            ...(args.hasPaths !== undefined
              ? { hasPaths: String(Boolean(args.hasPaths)) }
              : {}),
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "rename_mission",
      description:
        "Rename an existing MMGIS mission (requires SuperAdmin and mission.manage). Both mission and newMission must be allowed by MCP_ALLOWED_MISSIONS if configured.",
      capability: "mission.manage",
      mutating: true,
      missionArg: (args) => [args.mission, args.newMission],
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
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
            newName: args.newMission,
          },
          sourceReq: req,
        });
      },
    },
    {
      name: "destroy_mission",
      description:
        "Permanently delete an MMGIS mission (requires SuperAdmin and mission.manage). This action is irreversible; confirmMission MUST exactly equal mission.",
      capability: "mission.manage",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name to permanently delete"),
        confirmMission: z
          .string()
          .min(1)
          .describe("Must exactly match `mission` to confirm permanent deletion"),
      },
      async execute(args, { req, configRouter }) {
        if (args.confirmMission !== args.mission) {
          return {
            status: 400,
            body: {
              status: "failure",
              code: "confirmation_required",
              message: `Confirmation mismatch: pass confirmMission="${args.mission}" to permanently delete mission '${args.mission}'.`,
            },
          };
        }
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
  const missions = extractMissionsFromArgs(tool, args);
  const mission = missions[0] || null;

  if (hasForbiddenKeys(args)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "invalid_arguments",
            message: "Tool arguments contain forbidden object keys.",
          }),
        },
      ],
    };
  }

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

  for (const m of missions) {
    if (!mcpPolicy.isMissionAllowedByCeiling(m, cfg)) {
      logger(
        "warn",
        `MCP mission ceiling denied tool=${tool.name} mission=${m} actor=${actor}`,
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
              message: `Mission '${m}' is not permitted by MCP_ALLOWED_MISSIONS.`,
            }),
          },
        ],
      };
    }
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
  CORE_LAYER_TYPES,
  buildToolDefinitions,
  assertToolDeclarations,
  runTool,
  extractMissionFromArgs,
  extractMissionsFromArgs,
  flattenLayers,
  findLayerByUuid,
};
