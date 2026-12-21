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
