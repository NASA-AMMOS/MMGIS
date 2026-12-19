// MCP server configuration and permission ceiling.
// Effective access for any MCP request is:
//   principal's MMGIS grants ∩ external gateway policy ∩ MCP server ceiling.
const policy = require("../../../../API/permissions/policy");

const DEFAULT_READ_CAPABILITIES = ["site.view", "mission.view"];
const DEFAULT_CONFIG_CAPABILITIES = [
  "site.view",
  "mission.view",
  "mission.config.edit",
  "mission.layer.edit",
];

function parseList(raw) {
  if (raw == null || String(raw).trim() === "") return null;
  const s = String(raw).trim();
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed))
        return Array.from(
          new Set(parsed.map((v) => String(v).trim()).filter(Boolean))
        );
    } catch (_) {
      return [];
    }
  }
  return Array.from(
    new Set(
      s
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
    )
  );
}

function boolSetting(v, fallback) {
  if (v == null || String(v).trim() === "") return fallback;
  return String(v).trim().toLowerCase() === "true";
}

function config(env = process.env) {
  const enabled = boolSetting(env.MCP_ENABLED, false);
  const readOnly = boolSetting(env.MCP_READ_ONLY, true);
  const explicitCaps = parseList(env.MCP_ALLOWED_CAPABILITIES);
  const allowedCapabilities =
    explicitCaps !== null
      ? explicitCaps
      : readOnly
        ? DEFAULT_READ_CAPABILITIES.slice()
        : DEFAULT_CONFIG_CAPABILITIES.slice();
  const allowedMissions = parseList(env.MCP_ALLOWED_MISSIONS);
  const rawAuthProviders = parseList(env.MCP_ALLOWED_AUTH_PROVIDERS);
  const allowedAuthProviders =
    rawAuthProviders !== null
      ? rawAuthProviders.map((p) => p.toLowerCase())
      : null;
  const rateLimitMax = Number(env.MCP_RATE_LIMIT_MAX || 120);
  const maxBodySize =
    env.MCP_MAX_BODY_SIZE && String(env.MCP_MAX_BODY_SIZE).trim()
      ? String(env.MCP_MAX_BODY_SIZE).trim()
      : "2mb";

  return {
    enabled,
    readOnly,
    allowedCapabilities,
    allowedMissions,
    allowedAuthProviders,
    rateLimitMax:
      Number.isFinite(rateLimitMax) && rateLimitMax > 0 ? rateLimitMax : 120,
    maxBodySize,
  };
}

function validate(env = process.env) {
  const c = config(env);
  const errors = [];
  if (!c.enabled) return errors;
  const unknown = c.allowedCapabilities.filter(
    (cap) => !policy.CAPABILITIES[cap]
  );
  if (unknown.length > 0) {
    errors.push(
      `MCP_ALLOWED_CAPABILITIES contains unknown capability name(s): ${unknown.join(", ")}.`
    );
  }
  return errors;
}

function isToolAllowedByCeiling(tool, cfg = config()) {
  if (!cfg.enabled) return false;
  if (cfg.readOnly && tool.mutating) return false;
  const required = [tool.capability].concat(tool.orCapabilities || []);
  return required.some((cap) => cfg.allowedCapabilities.includes(cap));
}

function isMissionAllowedByCeiling(missionName, cfg = config()) {
  if (cfg.allowedMissions === null) return true;
  if (!missionName) return false;
  return cfg.allowedMissions.includes(String(missionName));
}

function resolveRequestAuthSource(req) {
  const principal = req && req.principal;
  if (!principal || principal.kind === "invalid_token") return null;
  if (typeof principal.authSource === "string" && principal.authSource.trim()) {
    return principal.authSource.trim().toLowerCase();
  }
  if (req.isLongTermToken || principal.kind === "token") return "token";
  if (req.identity && req.identity.provider)
    return String(req.identity.provider).toLowerCase();
  if (principal.authenticated && principal.kind === "external" && principal.provider)
    return String(principal.provider).toLowerCase();
  if (principal.authenticated) return "session";
  return "anonymous";
}

function isAuthProviderAllowed(req, cfg = config()) {
  if (cfg.allowedAuthProviders === null) return true;
  const source = resolveRequestAuthSource(req);
  if (!source) return false;
  const allowed = new Set(
    cfg.allowedAuthProviders.map((p) => (p === "ltt" ? "token" : p))
  );
  return allowed.has(source);
}

function principalHasAnyCapability(principal, caps) {
  if (!principal || principal.kind === "invalid_token") return false;
  const held = new Set(policy.capabilitiesOf(principal));
  return caps.some((c) => held.has(c));
}

function canListTool(principal, tool, cfg = config()) {
  if (!isToolAllowedByCeiling(tool, cfg)) return false;
  const caps = [tool.capability].concat(tool.orCapabilities || []);
  return principalHasAnyCapability(principal, caps);
}

module.exports = {
  DEFAULT_READ_CAPABILITIES,
  DEFAULT_CONFIG_CAPABILITIES,
  config,
  validate,
  isToolAllowedByCeiling,
  isMissionAllowedByCeiling,
  resolveRequestAuthSource,
  isAuthProviderAllowed,
  canListTool,
};
