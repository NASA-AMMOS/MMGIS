// Composite progressive-read and layer-tree MCP tools.
const populateUUIDs = require("../uuids");
const {
  discoverInstalledLayerTypes,
  projectConfigFields,
  flattenLayers,
  findLayerByUuid,
  extractVersionNumber,
  extractConfigObject,
  isMissionReadFailure,
  normalizeReadFailure,
  deepMergePreview,
  validateLayerValues,
  computeConfigDiff,
  createConfigRuntimeHelpers,
} = require("./helpers");

function findHeaderContainer(layers, dotPath) {
  if (!dotPath || dotPath === "") return layers;
  const parts = String(dotPath).split(".").filter(Boolean);
  let current = layers;
  for (const part of parts) {
    if (!Array.isArray(current)) return null;
    const match = current.find((l) => l && l.name === part && l.type === "header");
    if (!match) return null;
    if (!Array.isArray(match.sublayers)) match.sublayers = [];
    current = match.sublayers;
  }
  return current;
}

function detachLayerByUuid(layers, uuid) {
  if (!Array.isArray(layers)) return null;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l && l.uuid === uuid) {
      layers.splice(i, 1);
      return l;
    }
    if (l && Array.isArray(l.sublayers)) {
      const removed = detachLayerByUuid(l.sublayers, uuid);
      if (removed) return removed;
    }
  }
  return null;
}

function detachLayerObject(layers, target) {
  if (!Array.isArray(layers)) return null;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l === target) {
      layers.splice(i, 1);
      return l;
    }
    if (l && Array.isArray(l.sublayers)) {
      const removed = detachLayerObject(l.sublayers, target);
      if (removed) return removed;
    }
  }
  return null;
}

function insertIntoContainer(container, layer, index) {
  if (
    typeof index === "number" &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= container.length
  ) {
    container.splice(index, 0, layer);
  } else {
    container.push(layer);
  }
}

module.exports = function buildLayerTools(z, { invokeRouter }) {
  const installedLayerTypes = discoverInstalledLayerTypes();
  const layerTypesDoc =
    installedLayerTypes.length > 0
      ? installedLayerTypes.join(", ")
      : "any installed layertype plugin";

  const {
    resolveRouter,
    resolveValidator,
    fetchFullMissionConfig,
    checkExpectedVersion,
    attachStructuredVersion,
    assertMissionCapability,
  } = createConfigRuntimeHelpers(invokeRouter);

  return [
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
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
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
            time: cfgObj.time || null,
            look: cfgObj.look
              ? { missionname: cfgObj.look.missionname, pagename: cfgObj.look.pagename }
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
        "List layers in an MMGIS mission as a compact flat array of { name, uuid, type, path, visibility, sublayerCount }. Optionally filter by layer type, substring query on name/uuid, header path prefix, or missingField (e.g. 'description'), include extra dot-path fields via `fields` (e.g. ['description', 'url']), and cap results with `limit`.",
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
          .describe("Optional filter by layer type (e.g. 'vector', 'tile', 'header')"),
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on layer name or UUID"),
        path: z
          .string()
          .optional()
          .describe("Optional dot-separated header path prefix (e.g. 'Imagery' or 'Imagery.Basemaps')"),
        fields: z
          .array(z.string().min(1))
          .max(30)
          .optional()
          .describe(
            "Optional list of extra layer property dot-paths to include on each item under `fields` (e.g. ['description', 'url', 'style.color'])."
          ),
        missingField: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional dot-path field name; when set, return only layers where that field is missing, null, or blank (e.g. 'description')."
          ),
        includeHeaders: z
          .boolean()
          .optional()
          .describe("Set to false to exclude 'header' folder groups (default true)."),
        limit: z
          .number()
          .int()
          .positive()
          .max(500)
          .optional()
          .describe("Optional maximum number of matching layers to return."),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const cfgObj = extractConfigObject(fullRes) || {};
        let layers = flattenLayers(cfgObj.layers || [], "", [], {
          extraFields: args.fields,
          missingField: args.missingField,
        });
        if (args.includeHeaders === false) {
          layers = layers.filter((l) => l.type !== "header");
        }
        if (args.type) layers = layers.filter((l) => l.type === args.type);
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
        const totalMatching = layers.length;
        const truncated =
          typeof args.limit === "number" && totalMatching > args.limit;
        if (truncated) {
          layers = layers.slice(0, args.limit);
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            count: layers.length,
            ...(truncated ? { totalMatching, truncated: true } : {}),
            layers,
          },
        };
      },
    },
    {
      name: "search_layers",
      description:
        "Search layers across all accessible MMGIS missions in a single call (respecting RBAC and MCP_ALLOWED_MISSIONS). Ideal for cross-mission audits like 'list 10 layers missing a description' without fanning out per-mission get_mission_config calls. Stops early once `limit` matches are found.",
      capability: "mission.view",
      mutating: false,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        missions: z
          .array(z.string().min(1))
          .max(50)
          .optional()
          .describe("Optional subset of mission names to search (still intersected with accessible missions)."),
        type: z
          .string()
          .min(1)
          .optional()
          .describe("Optional filter by layer type (e.g. 'vector', 'tile', 'header')"),
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on layer name or UUID"),
        path: z
          .string()
          .optional()
          .describe("Optional dot-separated header path prefix (e.g. 'Imagery' or 'Imagery.Basemaps')"),
        fields: z
          .array(z.string().min(1))
          .max(30)
          .optional()
          .describe(
            "Optional list of extra layer property dot-paths to include on each item under `fields` (e.g. ['description', 'url'])."
          ),
        missingField: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional dot-path field name; when set, return only layers where that field is missing, null, or blank (e.g. 'description')."
          ),
        includeHeaders: z
          .boolean()
          .optional()
          .describe("Set to false to exclude 'header' folder groups (default true)."),
        limit: z
          .number()
          .int()
          .positive()
          .max(500)
          .optional()
          .describe("Maximum number of matching layers to return across all missions (default 50)."),
      },
      async execute(args, ctx) {
        const router = resolveRouter(ctx);
        const listRes = await invokeRouter(router, {
          method: "GET",
          path: "/missions",
          baseUrl: "/api/configure",
          query: {},
          sourceReq: ctx.req,
        });
        if (isMissionReadFailure(listRes) || !Array.isArray(listRes.body?.missions)) {
          return {
            status: listRes?.status >= 400 ? listRes.status : 500,
            body: {
              status: "failure",
              message: listRes?.body?.message || "Failed to list missions.",
            },
          };
        }
        let targetMissions = listRes.body.missions;
        if (ctx.cfg && ctx.cfg.allowedMissions !== null) {
          targetMissions = targetMissions.filter((m) =>
            ctx.cfg.allowedMissions.includes(m)
          );
        }
        if (Array.isArray(args.missions)) {
          const requested = new Set(args.missions);
          targetMissions = targetMissions.filter((m) => requested.has(m));
        }

        const cap = typeof args.limit === "number" ? args.limit : 50;
        const results = [];
        let truncated = false;
        const searchedMissions = [];

        for (let i = 0; i < targetMissions.length; i++) {
          const mission = targetMissions[i];
          if (results.length >= cap) {
            truncated = true;
            break;
          }
          searchedMissions.push(mission);
          const fullRes = await fetchFullMissionConfig(mission, ctx);
          if (isMissionReadFailure(fullRes)) continue;
          const cfgObj = extractConfigObject(fullRes) || {};
          let layers = flattenLayers(cfgObj.layers || [], "", [], {
            extraFields: args.fields,
            missingField: args.missingField,
          });
          if (args.includeHeaders === false) {
            layers = layers.filter((l) => l.type !== "header");
          }
          if (args.type) layers = layers.filter((l) => l.type === args.type);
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
          for (const layer of layers) {
            if (results.length >= cap) {
              truncated = true;
              break;
            }
            results.push({ mission, ...layer });
          }
        }

        const skippedMissions = targetMissions.slice(searchedMissions.length);

        return {
          status: 200,
          body: {
            status: "success",
            count: results.length,
            missionsSearched: searchedMissions.length,
            missionsTotal: targetMissions.length,
            ...(truncated
              ? {
                  truncated: true,
                  searchedMissions,
                  skippedMissions,
                }
              : {}),
            layers: results,
          },
        };
      },
    },
    {
      name: "get_layer",
      description:
        "Fetch the JSON definition of a single layer by its UUID in an MMGIS mission, along with its dot-separated header path and current mission config version. Pass `fields` to project specific properties or `includeSublayers: false` to omit nested sublayers on header groups.",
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
        layerUUID: z.string().min(1).optional().describe("Layer UUID (from list_layers)"),
        uuid: z.string().min(1).optional().describe("Alias for layerUUID"),
        fields: z
          .array(z.string().min(1))
          .max(50)
          .optional()
          .describe("Optional dot-path fields to project from the layer object (e.g. ['name', 'type', 'description', 'url'])."),
        includeSublayers: z
          .boolean()
          .optional()
          .describe("Set to false to omit nested `sublayers` from the returned layer object (default true)."),
      },
      async execute(args, ctx) {
        const targetUuid = args.layerUUID || args.uuid;
        if (!targetUuid) {
          return {
            status: 400,
            body: { status: "failure", message: "Either 'layerUUID' or 'uuid' is required." },
          };
        }
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const cfgObj = extractConfigObject(fullRes) || {};
        const found = findLayerByUuid(cfgObj.layers || [], targetUuid);
        if (!found) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Layer '${targetUuid}' not found in mission '${args.mission}'.`,
            },
          };
        }
        const sublayerCount = Array.isArray(found.layer.sublayers)
          ? found.layer.sublayers.length
          : 0;
        let layerOut = found.layer;
        if (args.includeSublayers === false && layerOut && typeof layerOut === "object") {
          layerOut = { ...layerOut };
          delete layerOut.sublayers;
        }
        if (Array.isArray(args.fields) && args.fields.length > 0) {
          layerOut = projectConfigFields(layerOut, args.fields);
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            path: found.path,
            ...(args.includeSublayers === false ? { sublayerCount } : {}),
            layer: layerOut,
          },
        };
      },
    },
    {
      name: "add_layer",
      description: `Add a layer or header to an MMGIS mission. Types: ${layerTypesDoc}. Required: header (name,type); tile/vectortile/image (+url,minZoom,maxNativeZoom,maxZoom); data (+demtileurl,minZoom,maxNativeZoom,maxZoom); vector/velocity/3dtiles (+url); query (+query.endpoint); model (+url,position,rotation,scale); video (+url,boundingBox). URLs: 'geodatasets:<name>', 'stac-collection:<id>', 'http(s)://...', or mission-relative 'Layers/...'. Supports placement.path, expectedVersion, and dryRun.`,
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
            type: z.string().min(1).describe(`MMGIS layer type (installed: ${layerTypesDoc})`),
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
          .describe("Optional optimistic concurrency guard on current mission version (read from get_mission_summary or list_layers)"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, check expectedVersion, resolve placement.path, validate config/UUIDs, and return currentVersion without persisting"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        if (args.dryRun) {
          const denied = await assertMissionCapability(
            ctx,
            "mission.config.edit",
            args.mission
          );
          if (denied) return denied;
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
          const currentVersion = extractVersionNumber(fullRes);
          const clonedConfig = JSON.parse(
            JSON.stringify(extractConfigObject(fullRes) || {})
          );
          if (!Array.isArray(clonedConfig.layers)) clonedConfig.layers = [];

          let targetArray = clonedConfig.layers;
          const rawPath = args.placement?.path;
          if (rawPath && typeof rawPath === "string") {
            const segments = rawPath.split(".").filter(Boolean);
            for (const seg of segments) {
              const header = targetArray.find((l) => l && l.name === seg);
              if (!header) {
                return {
                  status: 400,
                  body: {
                    status: "failure",
                    code: "placement_not_found",
                    message: `Path specified in 'placement.path' not found in 'layers': ${rawPath}.`,
                    currentVersion,
                  },
                };
              }
              if (header.sublayers == null && header.type === "header") {
                header.sublayers = [];
              }
              if (!Array.isArray(header.sublayers)) {
                return {
                  status: 400,
                  body: {
                    status: "failure",
                    code: "placement_not_found",
                    message: `Target '${seg}' in 'placement.path' (${rawPath}) is not a header group with sublayers.`,
                    currentVersion,
                  },
                };
              }
              targetArray = header.sublayers;
            }
          }

          const rawIdx = args.placement?.index;
          const resolvedIndex =
            rawIdx == null
              ? targetArray.length
              : Math.max(0, Math.min(rawIdx, targetArray.length));

          const clonedLayer = JSON.parse(JSON.stringify(args.layer));
          if (clonedLayer.uuid != null) {
            clonedLayer.proposed_uuid = clonedLayer.uuid;
          }
          targetArray.splice(resolvedIndex, 0, clonedLayer);

          const { newlyAddedUUIDs } = populateUUIDs(clonedConfig);
          const badUUIDs = newlyAddedUUIDs
            .filter((i) => i && "replacesBadUUID" in i)
            .map((i) => i.replacesBadUUID);
          if (badUUIDs.length > 0) {
            return {
              status: 400,
              body: {
                status: "failure",
                code: "bad_uuids",
                message: "There are duplicate or bad UUIDs.",
                badUUIDs,
                currentVersion,
              },
            };
          }

          const warnings = validateLayerValues(clonedLayer);
          const validation = resolveValidator(ctx)(clonedConfig);
          if (!validation.valid) {
            return {
              status: 400,
              body: {
                status: "failure",
                code: "validation_failed",
                message: "Configuration object is invalid.",
                errors: validation.errors || [],
                ...(warnings.length > 0 ? { warnings } : {}),
                currentVersion,
              },
            };
          }

          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "add_layer",
              mission: args.mission,
              currentVersion,
              valid: true,
              ...(warnings.length > 0 ? { warnings } : {}),
              layer: args.layer,
              placement: {
                path: rawPath || null,
                index: resolvedIndex,
              },
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/addLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layer: args.layer,
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "update_layer",
      description:
        "Update an existing layer by UUID in an MMGIS mission. Deep-merges provided object fields into the existing layer; array fields (e.g. variables.dynamicStyle.rules, tags) are replaced by default (arrayStrategy='replace') or appended when arrayStrategy='concat'. Supports optional placement to move the layer.",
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
        layerUUID: z.string().min(1).describe("Target layer UUID (the 'uuid' field from list_layers or add_layer's newlyAddedUUIDs)"),
        layer: z.record(z.string(), z.any()).describe("Partial or full layer fields to update"),
        arrayStrategy: z
          .enum(["replace", "concat"])
          .optional()
          .describe(
            "How to merge array fields (e.g. variables.dynamicStyle.rules, tags): 'replace' (default) overwrites arrays with the provided value; 'concat' appends to existing arrays."
          ),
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
        const isMoveOrUuidChange =
          args.placement != null ||
          (args.layer &&
            args.layer.uuid != null &&
            String(args.layer.uuid) !== String(args.layerUUID));
        if (
          isMoveOrUuidChange &&
          ctx.cfg &&
          Array.isArray(ctx.cfg.allowedCapabilities) &&
          !ctx.cfg.allowedCapabilities.includes("mission.config.edit")
        ) {
          return {
            status: 403,
            body: {
              status: "failure",
              code: "mcp_ceiling_denied",
              message:
                "Moving a layer or changing its UUID requires 'mission.config.edit', which is not allowed by MCP_ALLOWED_CAPABILITIES.",
            },
          };
        }

        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        const arrayStrategy = args.arrayStrategy || "replace";

        if (args.dryRun) {
          const denied = await assertMissionCapability(
            ctx,
            "mission.layer.edit",
            args.mission
          );
          if (denied) return denied;
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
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
          const mergedAfter = deepMergePreview(found.layer, args.layer, {
            arrayStrategy,
          });
          const warnings = validateLayerValues(mergedAfter);
          const currentVersion = extractVersionNumber(fullRes);

          const clonedConfig = JSON.parse(JSON.stringify(cfgObj));
          const clonedFound = findLayerByUuid(clonedConfig.layers || [], args.layerUUID);
          if (clonedFound && clonedFound.layer) {
            for (const key of Object.keys(clonedFound.layer)) {
              delete clonedFound.layer[key];
            }
            Object.assign(clonedFound.layer, JSON.parse(JSON.stringify(mergedAfter)));
            if (args.layer && args.layer.uuid != null) {
              clonedFound.layer.proposed_uuid = args.layer.uuid;
            }
          }

          if (args.placement && typeof args.placement.path === "string" && args.placement.path.trim()) {
            const rawPath = args.placement.path;
            const segments = rawPath.split(".").filter(Boolean);
            let targetArray = Array.isArray(clonedConfig.layers) ? clonedConfig.layers : [];
            for (const seg of segments) {
              const header = targetArray.find((l) => l && l.name === seg);
              if (!header) {
                return {
                  status: 400,
                  body: {
                    status: "failure",
                    code: "placement_not_found",
                    message: `Path specified in 'placement.path' not found in 'layers': ${rawPath}.`,
                    currentVersion,
                  },
                };
              }
              if (header.sublayers == null && header.type === "header") {
                header.sublayers = [];
              }
              if (!Array.isArray(header.sublayers)) {
                return {
                  status: 400,
                  body: {
                    status: "failure",
                    code: "placement_not_found",
                    message: `Target '${seg}' in 'placement.path' (${rawPath}) is not a header group with sublayers.`,
                    currentVersion,
                  },
                };
              }
              targetArray = header.sublayers;
            }
          }

          if (args.layer && args.layer.uuid != null) {
            const { newlyAddedUUIDs } = populateUUIDs(clonedConfig);
            const badUUIDs = newlyAddedUUIDs
              .filter(
                (i) =>
                  i &&
                  "replacesBadUUID" in i &&
                  i.replacesBadUUID === args.layer.uuid
              )
              .map((i) => i.replacesBadUUID);
            if (badUUIDs.length > 0) {
              return {
                status: 400,
                body: {
                  status: "failure",
                  code: "bad_uuids",
                  message: "There are duplicate or bad UUIDs.",
                  badUUIDs,
                  currentVersion,
                },
              };
            }
          }

          const validation = resolveValidator(ctx)(clonedConfig);
          if (!validation.valid) {
            return {
              status: 400,
              body: {
                status: "failure",
                code: "validation_failed",
                message: "Updated layer failed mission config validation; no changes were saved.",
                errors: validation.errors || [],
                ...(warnings.length > 0 ? { warnings } : {}),
                currentVersion,
                uuid: args.layerUUID,
                layerUUID: args.layerUUID,
                before: found.layer,
                after: mergedAfter,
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
              currentVersion,
              valid: true,
              uuid: args.layerUUID,
              layerUUID: args.layerUUID,
              arrayStrategy,
              ...(warnings.length > 0 ? { warnings } : {}),
              before: found.layer,
              patch: args.layer,
              after: mergedAfter,
              placement: args.placement || null,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/updateLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            layer: args.layer,
            arrayStrategy,
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx, { uuid: args.layerUUID });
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
        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        if (args.dryRun) {
          const denied = await assertMissionCapability(
            ctx,
            "mission.layer.edit",
            args.mission
          );
          if (denied) return denied;
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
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
              currentVersion: extractVersionNumber(fullRes),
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

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/removeLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "move_layer",
      description:
        "Move or reorder an existing layer (including a header and its sublayers) to a new placement.path and/or placement.index in a single version save. Supports expectedVersion and dryRun.",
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
        layerUUID: z.string().min(1).describe("UUID of the layer to move"),
        placement: z
          .object({
            path: z
              .string()
              .describe("Destination header dot-path ('' for root, or 'Header' / 'Parent.Child')"),
            index: z
              .number()
              .int()
              .nonnegative()
              .optional()
              .describe("0-based insertion index within destination container (omit to append)"),
          })
          .describe("Destination placement"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, validate destination placement and preview move without saving"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        const denied = await assertMissionCapability(
          ctx,
          "mission.config.edit",
          args.mission
        );
        if (denied) return denied;

        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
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

        const nextCfg = JSON.parse(JSON.stringify(cfgObj));
        if (!Array.isArray(nextCfg.layers)) nextCfg.layers = [];
        const destBeforeDetach = findHeaderContainer(nextCfg.layers, args.placement.path);
        if (!destBeforeDetach) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: `Destination placement.path '${args.placement.path}' does not match any header in mission '${args.mission}'.`,
            },
          };
        }
        // Prevent moving a header into itself or its own descendant
        const detached = detachLayerByUuid(nextCfg.layers, args.layerUUID);
        const destAfterDetach = findHeaderContainer(nextCfg.layers, args.placement.path);
        if (!destAfterDetach) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: `Cannot move layer '${found.layer.name}' into itself or one of its own sublayers ('${args.placement.path}').`,
            },
          };
        }
        insertIntoContainer(destAfterDetach, detached, args.placement.index);

        const validator = resolveValidator(ctx);
        const check = validator(nextCfg);
        if (!check.valid) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: "Move would produce an invalid mission configuration.",
              errors: check.errors || [],
            },
          };
        }

        if (args.dryRun) {
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "move_layer",
              mission: args.mission,
              currentVersion: extractVersionNumber(fullRes),
              uuid: args.layerUUID,
              name: detached.name,
              fromPath: found.path,
              toPlacement: args.placement,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            config: nextCfg,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx, { uuid: args.layerUUID });
      },
    },
    {
      name: "batch_layer_edits",
      description:
        "Apply multiple layer operations (add, update, move, remove) to a mission in a single atomic version save. Validates the resulting mission config before saving. Supports expectedVersion and dryRun.",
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
        operations: z
          .array(
            z.object({
              op: z
                .enum(["add", "update", "move", "remove"])
                .describe("Operation type"),
              layerUUID: z
                .string()
                .min(1)
                .optional()
                .describe("Target layer UUID (required for update, move, remove)"),
              layer: z
                .record(z.string(), z.any())
                .optional()
                .describe("Layer definition (required for add) or partial patch (required for update)"),
              placement: z
                .object({
                  path: z
                    .string()
                    .optional()
                    .describe("Header dot-path ('' for root)"),
                  index: z.number().int().nonnegative().optional(),
                })
                .optional()
                .describe("Placement for add, move, or optional relocation during update"),
              arrayStrategy: z
                .enum(["replace", "concat"])
                .optional()
                .describe("Array merge strategy for 'update' (default: 'replace')"),
            })
          )
          .min(1)
          .max(50)
          .describe("Ordered list of 1–50 layer operations to apply atomically"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, apply operations in memory, validate, and return diff + warnings without saving"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        const denied = await assertMissionCapability(
          ctx,
          "mission.config.edit",
          args.mission
        );
        if (denied) return denied;

        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const beforeCfg = extractConfigObject(fullRes) || {};
        const nextCfg = JSON.parse(JSON.stringify(beforeCfg));
        if (!Array.isArray(nextCfg.layers)) nextCfg.layers = [];

        const warnings = [];
        const summary = [];

        for (let i = 0; i < args.operations.length; i++) {
          const item = args.operations[i];
          if (item.op === "add") {
            if (!item.layer || typeof item.layer !== "object") {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (add): 'layer' object is required.`,
                },
              };
            }
            const toAdd = JSON.parse(JSON.stringify(item.layer));
            populateUUIDs({ layers: [toAdd] });
            const destPath = (item.placement && item.placement.path) || "";
            const container = findHeaderContainer(nextCfg.layers, destPath);
            if (!container) {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (add): placement.path '${destPath}' not found.`,
                },
              };
            }
            insertIntoContainer(
              container,
              toAdd,
              item.placement ? item.placement.index : undefined
            );
            for (const w of validateLayerValues(toAdd)) {
              warnings.push(`operations[${i}] (${toAdd.name || toAdd.uuid}): ${w}`);
            }
            summary.push({ op: "add", uuid: toAdd.uuid, name: toAdd.name, path: destPath });
          } else if (item.op === "update") {
            if (!item.layerUUID || !item.layer || typeof item.layer !== "object") {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (update): 'layerUUID' and 'layer' patch are required.`,
                },
              };
            }
            const found = findLayerByUuid(nextCfg.layers, item.layerUUID);
            if (!found) {
              return {
                status: 404,
                body: {
                  status: "failure",
                  message: `operations[${i}] (update): Layer '${item.layerUUID}' not found.`,
                },
              };
            }
            const merged = deepMergePreview(found.layer, item.layer, {
              arrayStrategy: item.arrayStrategy || "replace",
            });
            Object.keys(found.layer).forEach((k) => delete found.layer[k]);
            Object.assign(found.layer, merged);
            const effectiveUuid = found.layer.uuid || item.layerUUID;
            if (item.placement) {
              const detached = detachLayerObject(nextCfg.layers, found.layer);
              if (!detached) {
                return {
                  status: 404,
                  body: {
                    status: "failure",
                    message: `operations[${i}] (update): Layer '${effectiveUuid}' could not be detached for move.`,
                  },
                };
              }
              const destPath = item.placement.path || "";
              const container = findHeaderContainer(nextCfg.layers, destPath);
              if (!container) {
                return {
                  status: 400,
                  body: {
                    status: "failure",
                    message: `operations[${i}] (update): destination placement.path '${destPath}' not found or inside moved header.`,
                  },
                };
              }
              insertIntoContainer(container, detached, item.placement.index);
            }
            for (const w of validateLayerValues(found.layer)) {
              warnings.push(`operations[${i}] (${found.layer.name || effectiveUuid}): ${w}`);
            }
            summary.push({ op: "update", uuid: effectiveUuid, name: found.layer.name });
          } else if (item.op === "move") {
            if (!item.layerUUID || !item.placement) {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (move): 'layerUUID' and 'placement' are required.`,
                },
              };
            }
            const detached = detachLayerByUuid(nextCfg.layers, item.layerUUID);
            if (!detached) {
              return {
                status: 404,
                body: {
                  status: "failure",
                  message: `operations[${i}] (move): Layer '${item.layerUUID}' not found.`,
                },
              };
            }
            const destPath = item.placement.path || "";
            const container = findHeaderContainer(nextCfg.layers, destPath);
            if (!container) {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (move): destination placement.path '${destPath}' not found or inside moved header.`,
                },
              };
            }
            insertIntoContainer(container, detached, item.placement.index);
            summary.push({ op: "move", uuid: item.layerUUID, name: detached.name, path: destPath });
          } else if (item.op === "remove") {
            if (!item.layerUUID) {
              return {
                status: 400,
                body: {
                  status: "failure",
                  message: `operations[${i}] (remove): 'layerUUID' is required.`,
                },
              };
            }
            const detached = detachLayerByUuid(nextCfg.layers, item.layerUUID);
            if (!detached) {
              return {
                status: 404,
                body: {
                  status: "failure",
                  message: `operations[${i}] (remove): Layer '${item.layerUUID}' not found.`,
                },
              };
            }
            summary.push({ op: "remove", uuid: item.layerUUID, name: detached.name });
          }
        }

        const validate = resolveValidator(ctx);
        const validation = validate(nextCfg);
        if (!validation.valid) {
          return {
            status: 400,
            body: {
              status: "failure",
              code: "validation_failed",
              message: "Batched layer edits failed mission config validation; no changes were saved.",
              errors: validation.errors,
              ...(warnings.length > 0 ? { warnings } : {}),
            },
          };
        }

        // Normalize a copy of beforeCfg through validate() too so default-backfilled fields
        // on untouched layers cancel out while still reflecting post-validation values in nextCfg.
        // Guard with try/catch so repairing an invalid legacy config never blocks the batch.
        let diffBaseline = beforeCfg;
        try {
          const beforeBaseline = JSON.parse(JSON.stringify(beforeCfg));
          validate(beforeBaseline);
          diffBaseline = beforeBaseline;
        } catch (_baselineErr) {
          diffBaseline = beforeCfg;
        }
        const diff = computeConfigDiff(diffBaseline, nextCfg);

        const currentVersion = extractVersionNumber(fullRes);

        if (args.dryRun) {
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "batch_layer_edits",
              mission: args.mission,
              currentVersion,
              appliedCount: summary.length,
              operations: summary,
              diff,
              ...(warnings.length > 0 ? { warnings } : {}),
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            config: nextCfg,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx, {
          appliedCount: summary.length,
          operations: summary,
          diff,
          ...(warnings.length > 0 ? { warnings } : {}),
        });
      },
    },
    {
      name: "update_initial_view",
      description:
        "Update the initial latitude, longitude, and zoom of an MMGIS mission. Supports expectedVersion for optimistic concurrency and dryRun to preview before saving.",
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
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the view change without saving"),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(args.mission, args.expectedVersion, ctx);
        if (conflict) return conflict;

        if (args.dryRun) {
          const denied = await assertMissionCapability(
            ctx,
            "mission.config.edit",
            args.mission
          );
          if (denied) return denied;
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
          const cfgObj = extractConfigObject(fullRes) || {};
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "update_initial_view",
              mission: args.mission,
              currentVersion: extractVersionNumber(fullRes),
              before: cfgObj.msv?.view || null,
              after: [String(args.latitude), String(args.longitude), String(args.zoom)],
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/updateInitialView",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            latitude: args.latitude,
            longitude: args.longitude,
            zoom: args.zoom,
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
  ];
};
