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
      };
      if (extraFields && extraFields.length > 0) {
        const projected = {};
        for (const f of extraFields) {
          const val = getByDotPath(layer, f);
          if (val !== undefined) {
            projected[f] = val;
          } else {
            projected[f] = null;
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

function deepMergePreview(base, patch) {
  if (!base || typeof base !== "object" || Array.isArray(base)) return patch;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (FORBIDDEN_MERGE_KEYS.has(k)) continue;
    if (Array.isArray(out[k]) && Array.isArray(v)) {
      out[k] = out[k].concat(v);
    } else if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      out[k] &&
      typeof out[k] === "object" &&
      !Array.isArray(out[k])
    ) {
      out[k] = deepMergePreview(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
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

  async function checkExpectedVersion(mission, expectedVersion, ctx) {
    if (expectedVersion === undefined) return null;
    const fullRes = await fetchFullMissionConfig(mission, ctx);
    if (fullRes.status >= 400) return fullRes;
    if (fullRes.body && fullRes.body.status === "failure") {
      return { status: 404, body: fullRes.body };
    }
    const currentVersion = extractVersionNumber(fullRes);
    if (currentVersion === null || currentVersion !== expectedVersion) {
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
        },
      };
    }
    return null;
  }

  async function attachStructuredVersion(res, mission, ctx, extraFields = {}) {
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
  createConfigRuntimeHelpers,
};
