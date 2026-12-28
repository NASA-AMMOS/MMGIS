// MCP server configuration and permission ceiling.
// Effective access for any MCP request is:
//   principal's MMGIS grants ∩ external gateway policy ∩ MCP server ceiling.
const policy = require("../../../../API/permissions/policy");
const providers = require("../../../../API/permissions/providers");

const MAX_BODY_BYTES = 10 * 1024 * 1024;
const MAX_RATE_LIMIT = 100000;
const BUILTIN_AUTH_SOURCES = new Set(["session", "token", "ltt"]);

function isMalformedJsonArray(raw) {
  if (raw == null || String(raw).trim() === "") return false;
  const s = String(raw).trim();
  if (!s.startsWith("[")) return false;
  try {
    const parsed = JSON.parse(s);
    return !Array.isArray(parsed) || parsed.some((v) => typeof v !== "string");
  } catch (_) {
    return true;
  }
}

function parseBodySizeBytes(raw) {
  const m = String(raw || "")
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const mult = { b: 1, kb: 1024, mb: 1024 * 1024, gb: 1024 * 1024 * 1024 }[m[2] || "b"];
  return Math.floor(n * mult);
}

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

  for (const [key, raw] of [
    ["MCP_ALLOWED_CAPABILITIES", env.MCP_ALLOWED_CAPABILITIES],
    ["MCP_ALLOWED_MISSIONS", env.MCP_ALLOWED_MISSIONS],
    ["MCP_ALLOWED_AUTH_PROVIDERS", env.MCP_ALLOWED_AUTH_PROVIDERS],
  ]) {
    if (isMalformedJsonArray(raw)) {
      errors.push(
        `${key} starts with '[' but is not a valid JSON array of strings (use comma-separated values or valid JSON like ["value"]).`
      );
    }
  }

  const unknown = c.allowedCapabilities.filter(
    (cap) => !policy.CAPABILITIES[cap]
  );
  if (unknown.length > 0) {
    errors.push(
      `MCP_ALLOWED_CAPABILITIES contains unknown capability name(s): ${unknown.join(", ")}.`
    );
  }

  if (c.allowedAuthProviders !== null) {
    const known = new Set([
      ...BUILTIN_AUTH_SOURCES,
      ...providers.availableProviders().map((p) => String(p).toLowerCase()),
    ]);
    for (const p of c.allowedAuthProviders) {
      if (p === "anonymous") {
        errors.push(
          "MCP_ALLOWED_AUTH_PROVIDERS cannot include 'anonymous' (unauthenticated MCP access is forbidden)."
        );
      } else if (p === "local") {
        errors.push(
          "MCP_ALLOWED_AUTH_PROVIDERS cannot include 'local' (local browser logins resolve to auth source 'session'; use 'session' or 'token' instead)."
        );
      } else if (!known.has(p)) {
        errors.push(
          `MCP_ALLOWED_AUTH_PROVIDERS contains unknown auth source '${p}' (allowed: ${Array.from(known).sort().join(", ")}).`
        );
      }
    }
  }

  if (env.MCP_RATE_LIMIT_MAX != null && String(env.MCP_RATE_LIMIT_MAX).trim() !== "") {
    const n = Number(String(env.MCP_RATE_LIMIT_MAX).trim());
    if (!Number.isFinite(n) || n <= 0 || n > MAX_RATE_LIMIT) {
      errors.push(
        `MCP_RATE_LIMIT_MAX must be a positive number <= ${MAX_RATE_LIMIT}.`
      );
    }
  }

  if (env.MCP_MAX_BODY_SIZE != null && String(env.MCP_MAX_BODY_SIZE).trim() !== "") {
    const bytes = parseBodySizeBytes(env.MCP_MAX_BODY_SIZE);
    if (bytes === null) {
      errors.push(
        "MCP_MAX_BODY_SIZE must be a valid byte size such as '2mb', '512kb', or '1048576'."
      );
    } else if (bytes > MAX_BODY_BYTES) {
      errors.push(
        `MCP_MAX_BODY_SIZE exceeds maximum allowed limit of 10mb (got '${env.MCP_MAX_BODY_SIZE}').`
      );
    }
  }

  return errors;
}

const KNOWN_MCP_ENV_KEYS = new Set([
  "MCP_ENABLED",
  "MCP_READ_ONLY",
  "MCP_ALLOWED_CAPABILITIES",
  "MCP_ALLOWED_MISSIONS",
  "MCP_ALLOWED_AUTH_PROVIDERS",
  "MCP_MISSION_FILES_ALLOWED_EXTENSIONS",
  "MCP_RATE_LIMIT_MAX",
  "MCP_MAX_BODY_SIZE",
]);

function warnings(env = process.env) {
  const c = config(env);
  const out = [];
  if (!c.enabled) return out;
  if (c.allowedAuthProviders === null) {
    out.push(
      "MCP_ALLOWED_AUTH_PROVIDERS is unset: any configured auth source (including browser sessions or LTTs) may call /api/mcp. Pin it (e.g. MCP_ALLOWED_AUTH_PROVIDERS=oidc) in production."
    );
  }
  if (String(env.TRUST_PROXY ?? "").trim() === "") {
    out.push(
      "TRUST_PROXY is unset while MCP_ENABLED=true (defaults to 1, trusting X-Forwarded-For for rate limiting). Set TRUST_PROXY=false on direct non-proxied deployments."
    );
  }
  for (const key of Object.keys(env || {})) {
    if (key.startsWith("MCP_") && !KNOWN_MCP_ENV_KEYS.has(key) && String(env[key] || "").trim() !== "") {
      out.push(`Unrecognized MCP environment variable '${key}' will be ignored (check for typos).`);
    }
  }
  return out;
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
  if (source === "proxy+session") {
    return allowed.has("proxy+session") || (allowed.has("proxy") && allowed.has("session"));
  }
  return allowed.has(source);
}

function principalHasAnyCapability(principal, caps) {
  if (!principal || principal.kind === "invalid_token") return false;
  const held = new Set(policy.capabilitiesOf(principal));
  return caps.some((c) => held.has(c));
}

function isReadOnlyPrincipal(principal) {
  if (!principal || principal.kind === "invalid_token") return true;
  const held = policy.capabilitiesOf(principal);
  if (!Array.isArray(held) || held.length === 0) return true;
  return held.every((c) => policy.READ_CAPABILITIES.includes(c));
}

function canListTool(principal, tool, cfg = config()) {
  if (!isToolAllowedByCeiling(tool, cfg)) return false;
  if (tool.mutating && isReadOnlyPrincipal(principal)) return false;
  const caps = [tool.capability].concat(tool.orCapabilities || []);
  return principalHasAnyCapability(principal, caps);
}

function resolveInstanceInfo(env = process.env) {
  const siteName = String(env.SITE_NAME || "").trim() || null;
  const externalUrl = String(env.EXTERNAL_URL || "").trim() || null;
  const slug = siteName
    ? siteName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
    : "";
  const serverName = slug ? `mmgis-mcp-${slug}` : "mmgis-mcp";
  return { siteName, externalUrl, serverName };
}

module.exports = {
  DEFAULT_READ_CAPABILITIES,
  DEFAULT_CONFIG_CAPABILITIES,
  config,
  validate,
  warnings,
  isToolAllowedByCeiling,
  isMissionAllowedByCeiling,
  resolveRequestAuthSource,
  isAuthProviderAllowed,
  canListTool,
  resolveInstanceInfo,
};
