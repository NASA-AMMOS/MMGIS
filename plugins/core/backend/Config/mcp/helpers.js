// Shared helpers for Config composite MCP tools.
const path = require("node:path");
const { discoverPlugins } = require("../../../../../API/pluginDiscovery");
const policy = require("../../../../../API/permissions/policy");
const { resolvers } = require("../../../../../API/permissions/authorize");

const PLUGINS_ROOT = path.resolve(__dirname, "../../../..");
const FORBIDDEN_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function discoverInstalledLayerTypes() {
  const found = discoverPlugins(PLUGINS_ROOT, "layertypes", "plugin.json", {
    loggerCategory: "Mcp",
  });
  const ids = found
    .map((p) => p.manifest?.typeId || p.name?.toLowerCase())
    .filter(Boolean);
  return Array.from(new Set(ids)).sort();
}

function getConfigRouter() {
  return require("../routes/configs");
}

function getConfigValidator() {
  return require("../validate");
}

function getByDotPath(obj, dotPath) {
  if (!obj || typeof obj !== "object" || typeof dotPath !== "string") return undefined;
  const parts = dotPath.split(".").filter(Boolean);
  if (parts.length === 0) return undefined;
  let cur = obj;
  for (const part of parts) {
    if (FORBIDDEN_MERGE_KEYS.has(part)) return undefined;
    if (cur == null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, part)) {
      return undefined;
    }
    cur = cur[part];
  }
  return cur;
}

function isFieldMissing(obj, dotPath) {
  const val = getByDotPath(obj, dotPath);
  if (val === undefined || val === null) return true;
  if (typeof val === "string" && val.trim() === "") return true;
  return false;
}

function buildFieldTrie(fields) {
  const root = Object.create(null);
  if (!Array.isArray(fields)) return root;
  for (const raw of fields) {
    if (typeof raw !== "string") continue;
    const parts = raw
      .split(".")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) continue;
    if (parts.some((p) => FORBIDDEN_MERGE_KEYS.has(p))) continue;
    let node = root;
    for (let i = 0; i < parts.length; i++) {
      const key = parts[i];
      if (node[key] === true) break;
      if (i === parts.length - 1) {
        node[key] = true;
      } else {
        if (!node[key] || typeof node[key] !== "object") {
          node[key] = Object.create(null);
        }
        node = node[key];
      }
    }
  }
  return root;
}

const OMIT_FIELD = Symbol("OMIT_FIELD");

function mergeFieldTries(a, b) {
  if (a === true || b === true) return true;
  const out = Object.create(null);
  for (const key of Object.keys(a)) {
    out[key] = a[key];
  }
  for (const key of Object.keys(b)) {
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      out[key] = mergeFieldTries(out[key], b[key]);
    } else {
      out[key] = b[key];
    }
  }
  return out;
}

function applyFieldTrie(val, trie, isLayerNode = false) {
  if (trie === true) return val;
  if (val === null || typeof val !== "object") return OMIT_FIELD;
  if (Array.isArray(val)) {
    const projected = [];
    for (const item of val) {
      const next = applyFieldTrie(item, trie, isLayerNode);
      if (next !== OMIT_FIELD) projected.push(next);
    }
    return projected;
  }
  const out = {};
  for (const key of Object.keys(trie)) {
    if (Object.prototype.hasOwnProperty.call(val, key)) {
      const childIsLayer = key === "layers" || key === "sublayers";
      let childTrie = trie[key];
      if (isLayerNode && key === "sublayers" && childTrie !== true) {
        const inherited = Object.create(null);
        for (const k of Object.keys(trie)) {
          if (k !== "sublayers") inherited[k] = trie[k];
        }
        childTrie = mergeFieldTries(inherited, childTrie);
      }
      const next = applyFieldTrie(val[key], childTrie, childIsLayer);
      if (next !== OMIT_FIELD) {
        out[key] = next;
      }
    }
  }
  if (
    isLayerNode &&
    !Object.prototype.hasOwnProperty.call(trie, "sublayers") &&
    Array.isArray(val.sublayers) &&
    val.sublayers.length > 0
  ) {
    out.sublayers = val.sublayers
      .map((sub) => applyFieldTrie(sub, trie, true))
      .filter((sub) => sub !== OMIT_FIELD);
  }
  return out;
}

function projectConfigFields(obj, fields) {
  if (!obj || typeof obj !== "object" || !Array.isArray(fields) || fields.length === 0) {
    return obj;
  }
  const trie = buildFieldTrie(fields);
  if (Object.keys(trie).length === 0) return {};
  const projected = applyFieldTrie(obj, trie, false);
  return projected === OMIT_FIELD ? {} : projected;
}

function flattenLayers(layers, parentPath = "", out = [], opts = null) {
  if (!Array.isArray(layers)) return out;
  const extraFields =
    opts && Array.isArray(opts.extraFields)
      ? opts.extraFields.filter(
          (f) =>
            typeof f === "string" &&
            f.trim().length > 0 &&
            !f.split(".").some((p) => FORBIDDEN_MERGE_KEYS.has(p))
        )
      : null;
  const missingField = opts && typeof opts.missingField === "string" ? opts.missingField.trim() : null;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    const sublayers = Array.isArray(layer.sublayers) ? layer.sublayers : [];
    const includeThis = !missingField || isFieldMissing(layer, missingField);
    if (includeThis) {
      const entry = {
        name: layer.name || null,
        uuid: layer.uuid || null,
        type: layer.type || null,
        path: parentPath || null,
        visibility: Boolean(layer.visibility),
        sublayerCount: sublayers.length,
        ...(typeof layer.url === "string" && layer.url ? { url: layer.url } : {}),
        ...(typeof layer.demtileurl === "string" && layer.demtileurl
          ? { demtileurl: layer.demtileurl }
          : {}),
        ...(typeof layer.tileformat === "string" && layer.tileformat
          ? { tileformat: layer.tileformat }
          : {}),
        ...(typeof layer.sourceType === "string" && layer.sourceType
          ? { sourceType: layer.sourceType }
          : {}),
        ...(layer.query && typeof layer.query.endpoint === "string" && layer.query.endpoint
          ? { queryEndpoint: layer.query.endpoint }
          : {}),
      };
      if (extraFields && extraFields.length > 0) {
        const projected = {};
        for (const f of extraFields) {
          const val = getByDotPath(layer, f);
          if (val !== undefined && val !== null) {
            projected[f] = val;
          }
        }
        entry.fields = projected;
      }
      out.push(entry);
    }
    if (sublayers.length > 0) {
      const nextPath = parentPath ? `${parentPath}.${layer.name || ""}` : String(layer.name || "");
      flattenLayers(sublayers, nextPath, out, opts);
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

function extractVersionNumber(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (typeof fullRes.body.version === "number") return fullRes.body.version;
  if (typeof fullRes.body.config?.version === "number") {
    return fullRes.body.config.version;
  }
  return null;
}

function extractConfigObject(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (fullRes.body.status === "failure") return null;
  if (fullRes.body.config && typeof fullRes.body.config === "object") {
    return fullRes.body.config;
  }
  if (typeof fullRes.body === "object" && (fullRes.body.msv || fullRes.body.layers)) {
    return fullRes.body;
  }
  return null;
}

function isMissionReadFailure(res) {
  return !res || res.status >= 400 || (res.body && res.body.status === "failure");
}

function normalizeReadFailure(res, mission) {
  if (!res) {
    return {
      status: 404,
      body: { status: "failure", message: `Mission '${mission}' not found.` },
    };
  }
  if (res.status >= 400) return res;
  const msg = res.body?.message || `Mission '${mission}' not found.`;
  return {
    status: /not found/i.test(msg) ? 404 : 400,
    body: { ...(res.body || {}), status: "failure", message: msg },
  };
}

function canonicalJson(val) {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(val[k])}`).join(",")}}`;
}

function deepMergePreview(base, patch, options = {}) {
  if (!base || typeof base !== "object" || Array.isArray(base)) return patch;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const arrayStrategy = options.arrayStrategy || "concat";
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (FORBIDDEN_MERGE_KEYS.has(k)) continue;
    if (Array.isArray(out[k]) && Array.isArray(v)) {
      out[k] = arrayStrategy === "replace" ? v.slice() : out[k].concat(v);
    } else if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      out[k] &&
      typeof out[k] === "object" &&
      !Array.isArray(out[k])
    ) {
      out[k] = deepMergePreview(out[k], v, options);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function computeConfigDiff(fromCfg, toCfg) {
  const safeFrom = fromCfg && typeof fromCfg === "object" ? fromCfg : {};
  const safeTo = toCfg && typeof toCfg === "object" ? toCfg : {};
  const fromLayers = flattenLayers(safeFrom.layers || []);
  const toLayers = flattenLayers(safeTo.layers || []);
  const fromById = new Map(
    fromLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l])
  );
  const toById = new Map(
    toLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l])
  );
  const addedLayers = toLayers
    .filter((l) => !fromById.has(l.uuid || `${l.path}.${l.name}`))
    .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
  const removedLayers = fromLayers
    .filter((l) => !toById.has(l.uuid || `${l.path}.${l.name}`))
    .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
  const modifiedLayers = [];
  const movedLayers = [];
  for (const l of toLayers) {
    const key = l.uuid || `${l.path}.${l.name}`;
    if (!fromById.has(key)) continue;
    const fromMeta = fromById.get(key);
    if (fromMeta && fromMeta.path !== l.path) {
      movedLayers.push({
        name: l.name,
        uuid: l.uuid,
        type: l.type,
        fromPath: fromMeta.path,
        toPath: l.path,
      });
    }
    const fromFull = findLayerByUuid(safeFrom.layers || [], l.uuid)?.layer;
    const toFull = findLayerByUuid(safeTo.layers || [], l.uuid)?.layer;
    const { sublayers: _fromSub, ...fromOwn } = fromFull || {};
    const { sublayers: _toSub, ...toOwn } = toFull || {};
    if (canonicalJson(fromOwn) === canonicalJson(toOwn)) continue;
    const layerKeys = Array.from(
      new Set([...Object.keys(fromOwn), ...Object.keys(toOwn)])
    );
    const changedFields = layerKeys.filter(
      (k) => canonicalJson(fromOwn[k]) !== canonicalJson(toOwn[k])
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
    new Set([...Object.keys(safeFrom), ...Object.keys(safeTo)])
  );
  const topLevelKeysChanged = allKeys.filter(
    (k) => canonicalJson(safeFrom[k]) !== canonicalJson(safeTo[k])
  );
  return {
    fromLayerCount: fromLayers.length,
    toLayerCount: toLayers.length,
    addedLayers,
    removedLayers,
    movedLayers,
    modifiedLayers,
    topLevelKeysChanged,
  };
}

const STRICT_ENUM_COMPONENT_TYPES = new Set(["dropdown", "colorramp"]);

function validateLayerValues(layer) {
  const warnings = [];
  if (!layer || typeof layer !== "object") return warnings;

  // 1. Validate values against layertype metaconfig enums (dropdown / colorramp),
  //    including nested itemFields inside objectarray components (e.g. dynamicStyle.rules).
  if (typeof layer.type === "string" && layer.type.trim()) {
    try {
      const { loadConfigOptionSections } = require("./metaconfig");
      const sections = loadConfigOptionSections();
      const sec = sections.find(
        (s) => s.section === `layertype:${layer.type.toLowerCase()}`
      );
      if (sec && Array.isArray(sec.options)) {
        for (const opt of sec.options) {
          if (
            STRICT_ENUM_COMPONENT_TYPES.has(opt.type) &&
            Array.isArray(opt.options) &&
            opt.options.length > 0
          ) {
            const val = getByDotPath(layer, opt.field);
            if (
              val !== undefined &&
              val !== null &&
              val !== "" &&
              !opt.options.includes(val)
            ) {
              warnings.push(
                `Field '${opt.field}' has value ${JSON.stringify(val)}, which is not in allowed options: ${JSON.stringify(opt.options)}.`
              );
            }
          }
          if (
            opt.type === "objectarray" &&
            Array.isArray(opt.itemFields) &&
            opt.itemFields.length > 0
          ) {
            const arr = getByDotPath(layer, opt.field);
            if (Array.isArray(arr)) {
              for (let i = 0; i < arr.length; i++) {
                const item = arr[i];
                if (!item || typeof item !== "object") continue;
                for (const sub of opt.itemFields) {
                  if (
                    STRICT_ENUM_COMPONENT_TYPES.has(sub.type) &&
                    Array.isArray(sub.options) &&
                    sub.options.length > 0
                  ) {
                    const val = getByDotPath(item, sub.field);
                    if (
                      val !== undefined &&
                      val !== null &&
                      val !== "" &&
                      !sub.options.includes(val)
                    ) {
                      warnings.push(
                        `Field '${opt.field}[${i}].${sub.field}' has value ${JSON.stringify(val)}, which is not in allowed options: ${JSON.stringify(sub.options)}.`
                      );
                    }
                  }
                }
              }
            }
          }
        }
      }
    } catch (_) {
      // Never block dryRun if metaconfig discovery fails
    }
  }

  // 2. Validate variables.dynamicStyle rule completeness (matches runtime isUsableRule)
  const ds = layer.variables?.dynamicStyle;
  if (ds && typeof ds === "object" && ds.enabled === true) {
    if (!Array.isArray(ds.rules) || ds.rules.length === 0) {
      warnings.push(
        "variables.dynamicStyle.enabled is true, but variables.dynamicStyle.rules is empty (no dynamic styling will apply)."
      );
    } else {
      for (let i = 0; i < ds.rules.length; i++) {
        const rule = ds.rules[i];
        if (!rule || typeof rule !== "object") {
          warnings.push(
            `variables.dynamicStyle.rules[${i}] is not an object and will be silently ignored at render time.`
          );
          continue;
        }
        if (rule.enabled === false) continue;
        if (typeof rule.property !== "string" || rule.property.trim() === "") {
          warnings.push(
            `variables.dynamicStyle.rules[${i}] is missing a non-empty 'property' and will be silently ignored at render time.`
          );
        }
      }
    }
  }

  if (Array.isArray(layer.sublayers)) {
    for (let i = 0; i < layer.sublayers.length; i++) {
      const sub = layer.sublayers[i];
      if (!sub || typeof sub !== "object") continue;
      const subLabel = sub.name ? `sublayers[${i}] (${sub.name})` : `sublayers[${i}]`;
      for (const w of validateLayerValues(sub)) {
        warnings.push(`${subLabel}: ${w}`);
      }
    }
  }

  return warnings;
}

function extractVersionFromWriteResponse(res) {
  if (!res || !res.body || typeof res.body !== "object") return null;
  if (typeof res.body.version === "number") return res.body.version;
  if (typeof res.body.message === "string") {
    const m = res.body.message.match(/versioned\s+(\d+)/i);
    if (m) return Number(m[1]);
  }
  return null;
}

function createConfigRuntimeHelpers(invokeRouter) {
  function resolveRouter(ctx) {
    return ctx.configRouter || ctx.routers?.config || getConfigRouter();
  }

  function resolveValidator(ctx) {
    return ctx.validateConfig || getConfigValidator();
  }

  async function fetchFullMissionConfig(mission, ctx) {
    return invokeRouter(resolveRouter(ctx), {
      method: "GET",
      path: "/get",
      baseUrl: "/api/configure",
      query: { mission, full: "true" },
      sourceReq: ctx.req,
    });
  }

  async function computeVersionConflictDiff(mission, expectedVersion, currentVersion, currentCfgOrNull, ctx) {
    const canReadHistory =
      !ctx.cfg ||
      (Array.isArray(ctx.cfg.allowedCapabilities) &&
        ctx.cfg.allowedCapabilities.includes("mission.config.edit"));
    if (currentVersion === null || expectedVersion === null || !canReadHistory) {
      return undefined;
    }
    try {
      const [expectedRes, currentRes] = await Promise.all([
        invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/get",
          baseUrl: "/api/configure",
          query: { mission, version: expectedVersion, full: "true" },
          sourceReq: ctx.req,
        }),
        currentCfgOrNull
          ? Promise.resolve(null)
          : fetchFullMissionConfig(mission, ctx),
      ]);
      const currentCfg =
        currentCfgOrNull ||
        (currentRes && !isMissionReadFailure(currentRes)
          ? extractConfigObject(currentRes)
          : null);
      if (!isMissionReadFailure(expectedRes) && currentCfg) {
        const expectedCfg = extractConfigObject(expectedRes) || {};
        const computed = computeConfigDiff(expectedCfg, currentCfg);
        return {
          fromVersion: expectedVersion,
          toVersion: currentVersion,
          addedLayers: computed.addedLayers,
          removedLayers: computed.removedLayers,
          movedLayers: computed.movedLayers,
          modifiedLayers: computed.modifiedLayers,
          topLevelKeysChanged: computed.topLevelKeysChanged,
        };
      }
    } catch (_) {
      // Best-effort diff; still return 409 conflict without it
    }
    return undefined;
  }

  async function checkExpectedVersion(mission, expectedVersion, ctx) {
    if (expectedVersion === undefined) return null;
    const fullRes = await fetchFullMissionConfig(mission, ctx);
    if (fullRes.status >= 400) return fullRes;
    if (fullRes.body && fullRes.body.status === "failure") {
      return { status: 404, body: fullRes.body };
    }
    const currentVersion = extractVersionNumber(fullRes);
    if (currentVersion === null || currentVersion !== expectedVersion) {
      const diff = await computeVersionConflictDiff(
        mission,
        expectedVersion,
        currentVersion,
        extractConfigObject(fullRes) || {},
        ctx
      );
      return {
        status: 409,
        body: {
          status: "failure",
          code: "version_conflict",
          message:
            currentVersion === null
              ? `Could not determine current version for mission '${mission}' to verify expectedVersion=${expectedVersion}. Re-read the mission config before retrying.`
              : `Expected mission '${mission}' to be at version ${expectedVersion}, but current version is ${currentVersion}. Re-read the mission config before retrying.`,
          expectedVersion,
          currentVersion,
          ...(diff ? { diff } : {}),
        },
      };
    }
    return null;
  }

  async function attachStructuredVersion(res, mission, ctx, extraFields = {}) {
    if (
      res &&
      res.status === 409 &&
      res.body &&
      typeof res.body === "object" &&
      res.body.code === "version_conflict" &&
      !res.body.diff
    ) {
      const diff = await computeVersionConflictDiff(
        mission,
        res.body.expectedVersion ?? null,
        res.body.currentVersion ?? null,
        null,
        ctx
      );
      return diff ? { ...res, body: { ...res.body, diff } } : res;
    }
    if (!res || res.status >= 400 || !res.body || res.body.status === "failure") {
      return res;
    }
    let version = extractVersionFromWriteResponse(res);
    if (version === null) {
      const fullRes = await fetchFullMissionConfig(mission, ctx);
      version = extractVersionNumber(fullRes);
    }
    if (typeof res.body === "object") {
      return {
        ...res,
        body: {
          mission,
          ...res.body,
          ...(version !== null ? { version } : {}),
          ...extraFields,
        },
      };
    }
    return res;
  }

  async function assertMissionCapability(ctx, capability, mission) {
    let resource = { mission };
    try {
      const resolved = await resolvers.mission(() => mission)(ctx.req);
      if (resolved) resource = resolved;
    } catch (_) {
      // Fallback when mission table is unavailable in unit tests
    }
    if (!policy.can(ctx.req.principal, capability, resource)) {
      return {
        status: 403,
        body: {
          status: "failure",
          message: `Forbidden: caller lacks ${capability} on mission '${mission}'.`,
        },
      };
    }
    return null;
  }

  return {
    resolveRouter,
    resolveValidator,
    fetchFullMissionConfig,
    checkExpectedVersion,
    attachStructuredVersion,
    assertMissionCapability,
  };
}

module.exports = {
  PLUGINS_ROOT,
  discoverInstalledLayerTypes,
  getByDotPath,
  isFieldMissing,
  projectConfigFields,
  flattenLayers,
  findLayerByUuid,
  extractVersionNumber,
  extractConfigObject,
  isMissionReadFailure,
  normalizeReadFailure,
  canonicalJson,
  deepMergePreview,
  computeConfigDiff,
  validateLayerValues,
  createConfigRuntimeHelpers,
};
