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
        "List layers in a mission as a compact flat array (includes non-null url, demtileurl, tileformat, sourceType, queryEndpoint) with optional type/tileformat/externalOnly/query/path/missingField/includeHeaders filters, `fields` projection (omits null values), and `limit`.",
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
        type: z.string().min(1).optional().describe("Layer type filter"),
        tileformat: z
          .enum(["tms", "wmts", "wms"])
          .optional()
          .describe("Filter tile/data layers by tileformat ('tms', 'wmts', 'wms')"),
        externalOnly: z
          .boolean()
          .optional()
          .describe("When true, return only layers whose url, demtileurl, or query.endpoint uses http(s)://"),
        query: z.string().optional().describe("Substring filter on name/UUID"),
        path: z.string().optional().describe("Header path prefix (e.g. 'Imagery')"),
        fields: z
          .array(z.string().min(1))
          .max(30)
          .optional()
          .describe(
            "Extra dot-path fields to include (nulls omitted; e.g. ['throughTileServer','demparser','attribution','query.endpoint'])"
          ),
        missingField: z.string().min(1).optional().describe("Filter to layers missing this dot-path field"),
        includeHeaders: z.boolean().optional().describe("Exclude 'header' groups when false (default true)"),
        limit: z.number().int().positive().max(500).optional().describe("Max layers to return"),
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
        if (args.tileformat) {
          const tf = args.tileformat.toLowerCase();
          layers = layers.filter((l) => (l.tileformat || "").toLowerCase() === tf);
        }
        if (args.externalOnly === true) {
          const isExt = (v) => typeof v === "string" && /^https?:\/\//i.test(v.trim());
          layers = layers.filter(
            (l) => isExt(l.url) || isExt(l.demtileurl) || isExt(l.queryEndpoint)
          );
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
        "Search layers across accessible missions in one call with type/query/path/missingField/includeHeaders filters, `fields` projection, and `limit` (returns searchedMissions/skippedMissions if truncated).",
      capability: "mission.view",
      mutating: false,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        missions: z.array(z.string().min(1)).max(50).optional().describe("Subset of mission names"),
        type: z.string().min(1).optional().describe("Layer type filter"),
        tileformat: z
          .enum(["tms", "wmts", "wms"])
          .optional()
          .describe("Filter tile/data layers by tileformat ('tms', 'wmts', 'wms')"),
        externalOnly: z
          .boolean()
          .optional()
          .describe("When true, return only layers whose url, demtileurl, or query.endpoint uses http(s)://"),
        query: z.string().optional().describe("Substring filter on name/UUID"),
        path: z.string().optional().describe("Header path prefix"),
        fields: z
          .array(z.string().min(1))
          .max(30)
          .optional()
          .describe(
            "Extra dot-path fields to include (nulls omitted; e.g. ['throughTileServer','demparser','attribution','query.endpoint'])"
          ),
        missingField: z.string().min(1).optional().describe("Filter to layers missing this dot-path field"),
        includeHeaders: z.boolean().optional().describe("Exclude 'header' groups when false (default true)"),
        limit: z.number().int().positive().max(500).optional().describe("Max matches across missions (default 50)"),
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
          if (args.tileformat) {
            const tf = args.tileformat.toLowerCase();
            layers = layers.filter((l) => (l.tileformat || "").toLowerCase() === tf);
          }
          if (args.externalOnly === true) {
            const isExt = (v) => typeof v === "string" && /^https?:\/\//i.test(v.trim());
            layers = layers.filter(
              (l) => isExt(l.url) || isExt(l.demtileurl) || isExt(l.queryEndpoint)
            );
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
        "Fetch a layer by UUID with its header path and mission version. Pass `fields` or `includeSublayers: false` for compact output.",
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
        layerUUID: z.string().min(1).optional().describe("Layer UUID"),
        uuid: z.string().min(1).optional().describe("Alias for layerUUID"),
        fields: z.array(z.string().min(1)).max(50).optional().describe("Dot-path fields to project"),
        includeSublayers: z.boolean().optional().describe("Omit sublayers when false (default true)"),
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
      description: `Add a layer or header (${layerTypesDoc}). Supports placement.path, expectedVersion, and dryRun. See mmgis://reference/url-conventions and layer-examples for required fields.`,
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
            name: z.string().min(1).describe("Layer display name"),
            type: z.string().min(1).describe("Layer type"),
          })
          .passthrough()
          .describe("Layer object (name, type; non-header layers require url/demtileurl/query.endpoint; tile/data also require minZoom, maxNativeZoom, maxZoom)"),
        placement: z
          .object({
            path: z.string().optional().describe("Dot-separated header path (omit for root)"),
            index: z.number().int().nonnegative().optional().describe("0-based insertion index"),
          })
          .optional(),
        expectedVersion: z.number().int().nonnegative().optional().describe("Optimistic concurrency guard"),
        dryRun: z.boolean().optional().describe("Validate without saving"),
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
            ...(args.expectedVersion !== undefined
              ? { expectedVersion: args.expectedVersion }
              : {}),
          },
          sourceReq: ctx.req,
        });
        const enriched = await attachStructuredVersion(res, args.mission, ctx);
        if (
          enriched.status < 400 &&
          enriched.body &&
          typeof enriched.body === "object" &&
          enriched.body.status === "success" &&
          Array.isArray(enriched.body.newlyAddedUUIDs)
        ) {
          const matched =
            enriched.body.newlyAddedUUIDs.find(
              (u) => u && u.name === args.layer.name && u.uuid
            ) ||
            (enriched.body.newlyAddedUUIDs.length === 1
              ? enriched.body.newlyAddedUUIDs[0]
              : null);
          if (matched && matched.uuid) {
            return {
              ...enriched,
              body: {
                ...enriched.body,
                addedLayerUUID: matched.uuid,
              },
            };
          }
        }
        return enriched;
      },
    },
    {
      name: "update_layer",
      description:
        "Update a layer by UUID. Deep-merges objects; arrays replace by default (arrayStrategy='replace'|'concat'). Supports placement, expectedVersion, and dryRun.",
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
        layerUUID: z.string().min(1).describe("Target layer UUID"),
        layer: z.record(z.string(), z.any()).describe("Layer fields to update"),
        arrayStrategy: z.enum(["replace", "concat"]).optional().describe("Array merge: 'replace' (default) or 'concat'"),
        placement: z
          .object({
            path: z.string().optional().describe("New header dot-path"),
            index: z.number().int().nonnegative().optional(),
          })
          .optional(),
        expectedVersion: z.number().int().nonnegative().optional().describe("Optimistic concurrency guard"),
        dryRun: z.boolean().optional().describe("Validate and preview without saving"),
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
            ...(args.expectedVersion !== undefined
              ? { expectedVersion: args.expectedVersion }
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
        "Remove a layer by UUID (removing a header also removes its sublayers; use dryRun=true to preview).",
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
        expectedVersion: z.number().int().nonnegative().optional().describe("Optimistic concurrency guard"),
        dryRun: z.boolean().optional().describe("Preview without deleting"),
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
            ...(args.expectedVersion !== undefined
              ? { expectedVersion: args.expectedVersion }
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
        "Move or reorder a layer (or header+sublayers) to placement.path/index in one save. Supports expectedVersion and dryRun.",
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
        layerUUID: z.string().min(1).describe("Layer UUID"),
        placement: z.object({
          path: z.string().describe("Header dot-path ('' for root)"),
          index: z.number().int().nonnegative().optional().describe("0-based index (omit to append)"),
        }),
        expectedVersion: z.number().int().nonnegative().optional().describe("Optimistic concurrency guard"),
        dryRun: z.boolean().optional().describe("Preview without saving"),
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
            ...(args.expectedVersion !== undefined
              ? { expectedVersion: args.expectedVersion }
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
        "Apply 1–50 layer ops (add/update/move/remove) in one atomic version save. Supports expectedVersion and dryRun.",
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
              op: z.enum(["add", "update", "move", "remove"]),
              layerUUID: z.string().min(1).optional().describe("Required for update/move/remove"),
              layer: z.record(z.string(), z.any()).optional().describe("Layer object (add) or patch (update)"),
              placement: z
                .object({
                  path: z.string().optional().describe("Header path ('' for root)"),
                  index: z.number().int().nonnegative().optional(),
                })
                .optional(),
              arrayStrategy: z.enum(["replace", "concat"]).optional().describe("Default 'replace'"),
            })
          )
          .min(1)
          .max(50),
        expectedVersion: z.number().int().nonnegative().optional().describe("Optimistic concurrency guard"),
        dryRun: z.boolean().optional().describe("Validate and return diff without saving"),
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
            ...(args.expectedVersion !== undefined
              ? { expectedVersion: args.expectedVersion }
              : {}),
          },
          sourceReq: ctx.req,
        });
        const batchNewlyAdded = Array.isArray(diff.addedLayers)
          ? diff.addedLayers
              .filter((l) => l && l.uuid)
              .map((l) => ({ name: l.name, uuid: l.uuid }))
          : [];
        return attachStructuredVersion(res, args.mission, ctx, {
          appliedCount: summary.length,
          operations: summary,
          diff,
          ...(batchNewlyAdded.length > 0 ? { newlyAddedUUIDs: batchNewlyAdded } : {}),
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
        const enriched = await attachStructuredVersion(res, args.mission, ctx);
        if (
          enriched.status < 400 &&
          enriched.body &&
          typeof enriched.body === "object" &&
          enriched.body.status === "success"
        ) {
          return {
            ...enriched,
            body: {
              ...enriched.body,
              view: [String(args.latitude), String(args.longitude), String(args.zoom)],
            },
          };
        }
        return enriched;
      },
    },
  ];
};
