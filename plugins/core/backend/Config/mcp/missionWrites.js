// Composite mission-level write MCP tools (`upsert_mission_config`, `rollback_mission_config`).
const {
  flattenLayers,
  findLayerByUuid,
  extractVersionNumber,
  extractConfigObject,
  isMissionReadFailure,
  normalizeReadFailure,
  canonicalJson,
  createConfigRuntimeHelpers,
} = require("./helpers");

module.exports = function buildMissionWriteTools(z, { invokeRouter, mcpPolicy }) {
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
        const msvMission =
          typeof args.config?.msv?.mission === "string"
            ? args.config.msv.mission.trim()
            : "";
        if (msvMission && msvMission !== args.mission) {
          return {
            status: 400,
            body: {
              status: "failure",
              code: "mission_mismatch",
              message: `config.msv.mission '${msvMission}' must match target mission '${args.mission}'.`,
            },
          };
        }
        const folderName =
          typeof args.config?.msv?.missionFolderName === "string"
            ? args.config.msv.missionFolderName.trim()
            : "";
        if (folderName && !mcpPolicy.isMissionAllowedByCeiling(folderName, ctx.cfg)) {
          return {
            status: 403,
            body: {
              status: "failure",
              code: "mcp_mission_denied",
              message: `config.msv.missionFolderName '${folderName}' is not permitted by MCP_ALLOWED_MISSIONS.`,
            },
          };
        }

        const validation = resolveValidator(ctx)(args.config);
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
          const denied = await assertMissionCapability(
            ctx,
            "mission.config.edit",
            args.mission
          );
          if (denied) return denied;
          const currentRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(currentRes)) {
            return normalizeReadFailure(currentRes, args.mission);
          }
          const currentCfg = extractConfigObject(currentRes) || {};
          const beforeCount = flattenLayers(currentCfg.layers || []).length;
          const afterCount = flattenLayers(args.config.layers || []).length;
          const allKeys = Array.from(
            new Set([...Object.keys(currentCfg), ...Object.keys(args.config)])
          );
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
                topLevelKeysChanged: allKeys.filter(
                  (k) => canonicalJson(currentCfg[k]) !== canonicalJson(args.config[k])
                ),
              },
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: { mission: args.mission, config: args.config },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "rollback_mission_config",
      description:
        "Roll back an MMGIS mission's configuration to a previously saved version number (use list_mission_versions first). Appends a new version and preserves history. Supports dryRun: true to return currentVersion and a layer-level diff (addedLayers, removedLayers, modifiedLayers with changedFields, topLevelKeysChanged) against the target version without modifying the mission.",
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
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const denied = await assertMissionCapability(ctx, "mission.config.edit", args.mission);
          if (denied) return denied;
          const [currentRes, targetRes] = await Promise.all([
            fetchFullMissionConfig(args.mission, ctx),
            invokeRouter(resolveRouter(ctx), {
              method: "GET",
              path: "/get",
              baseUrl: "/api/configure",
              query: { mission: args.mission, version: args.version, full: "true" },
              sourceReq: ctx.req,
            }),
          ]);
          if (isMissionReadFailure(targetRes)) {
            return normalizeReadFailure(targetRes, args.mission);
          }
          const currentCfg = extractConfigObject(currentRes) || {};
          const targetCfg = extractConfigObject(targetRes) || {};
          const curLayers = flattenLayers(currentCfg.layers || []);
          const tgtLayers = flattenLayers(targetCfg.layers || []);
          const curById = new Map(curLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l]));
          const tgtById = new Map(tgtLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l]));
          const addedLayers = tgtLayers
            .filter((l) => !curById.has(l.uuid || `${l.path}.${l.name}`))
            .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
          const removedLayers = curLayers
            .filter((l) => !tgtById.has(l.uuid || `${l.path}.${l.name}`))
            .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
          const modifiedLayers = [];
          for (const l of tgtLayers) {
            const key = l.uuid || `${l.path}.${l.name}`;
            if (!curById.has(key)) continue;
            const curFull = findLayerByUuid(currentCfg.layers || [], l.uuid)?.layer;
            const tgtFull = findLayerByUuid(targetCfg.layers || [], l.uuid)?.layer;
            const { sublayers: _curSub, ...curOwn } = curFull || {};
            const { sublayers: _tgtSub, ...tgtOwn } = tgtFull || {};
            if (canonicalJson(curOwn) === canonicalJson(tgtOwn)) continue;
            const layerKeys = Array.from(
              new Set([...Object.keys(curOwn), ...Object.keys(tgtOwn)])
            );
            const changedFields = layerKeys.filter(
              (k) => canonicalJson(curOwn[k]) !== canonicalJson(tgtOwn[k])
            );
            modifiedLayers.push({
              name: l.name,
              uuid: l.uuid,
              type: l.type,
              path: l.path,
              changedFields,
            });
          }
          const allKeys = Array.from(
            new Set([...Object.keys(currentCfg), ...Object.keys(targetCfg)])
          );
          const topLevelKeysChanged = allKeys.filter(
            (k) => canonicalJson(currentCfg[k]) !== canonicalJson(targetCfg[k])
          );
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              mission: args.mission,
              currentVersion: extractVersionNumber(currentRes),
              targetVersion: args.version,
              currentLayerCount: curLayers.length,
              targetLayerCount: tgtLayers.length,
              addedLayers,
              removedLayers,
              modifiedLayers,
              topLevelKeysChanged,
            },
          };
        }

        // Verify the historical target config doesn't point to a mission folder outside MCP_ALLOWED_MISSIONS
        if (ctx && ctx.cfg && ctx.mcpPolicy && Array.isArray(ctx.cfg.allowedMissions)) {
          const targetRes = await invokeRouter(resolveRouter(ctx), {
            method: "GET",
            path: "/get",
            baseUrl: "/api/configure",
            query: { mission: args.mission, version: args.version, full: "true" },
            sourceReq: ctx.req,
          });
          if (!isMissionReadFailure(targetRes)) {
            const targetCfg = extractConfigObject(targetRes) || {};
            const targetFolder =
              targetCfg?.msv?.missionFolderName || targetCfg?.msv?.mission;
            if (
              targetFolder &&
              typeof targetFolder === "string" &&
              !ctx.mcpPolicy.isMissionAllowedByCeiling(targetFolder, ctx.cfg)
            ) {
              return {
                status: 403,
                body: {
                  status: "failure",
                  code: "mission_not_allowed",
                  message: `Rollback target references mission folder '${targetFolder}', which is outside MCP_ALLOWED_MISSIONS.`,
                },
              };
            }
          }
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: { mission: args.mission, version: args.version },
          sourceReq: ctx.req,
        });
        const enriched = await attachStructuredVersion(res, args.mission, ctx, {
          restoredVersion: args.version,
        });
        if (enriched && enriched.body && typeof enriched.body === "object") {
          const { newlyAddedUUIDs: _drop, ...cleanBody } = enriched.body;
          return { ...enriched, body: cleanBody };
        }
        return enriched;
      },
    },
  ];
};
