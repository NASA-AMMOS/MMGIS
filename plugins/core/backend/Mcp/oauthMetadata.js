const express = require("express");
const { authorize } = require("../../../../API/permissions/authorize");
const siteAccess = require("../../../../API/permissions/siteAccess");
const mcpPolicy = require("./policy");

function normalizeRootPath(rootPath) {
  const s = String(rootPath || "").trim().replace(/\/+$/, "");
  if (!s || s === "/") return "";
  return s.startsWith("/") ? s : `/${s}`;
}

function getOidcMetadataConfig(env = process.env) {
  const activeProviders = siteAccess.parseProviders(env.AUTH_PROVIDERS);
  if (!activeProviders.includes("oidc")) return null;

  const issuerUrl = String(env.OIDC_ISSUER_URL || "")
    .trim()
    .replace(/\/+$/, "");
  if (!issuerUrl) return null;

  const jwtFlag = String(env.OIDC_JWT_ENABLED ?? "true")
    .trim()
    .toLowerCase();
  if (jwtFlag === "false" || jwtFlag === "0" || jwtFlag === "no") return null;

  const hasAudience = Boolean(
    String(env.OIDC_AUDIENCE || "").trim() ||
      String(env.OIDC_CLIENT_ID || "").trim()
  );
  if (!hasAudience) return null;

  const cfg = mcpPolicy.config(env);
  if (
    Array.isArray(cfg.allowedAuthProviders) &&
    !cfg.allowedAuthProviders.includes("oidc")
  ) {
    return null;
  }

  const scopes = String(env.OIDC_SCOPES || "openid profile email")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return { issuerUrl, scopes };
}

function parseStrictHostOrigin(proto, rawHost) {
  const candidate = String(rawHost || "").trim();
  if (!candidate || /["\\\r\n\s/@?#]/.test(candidate)) return null;
  try {
    const parsed = new URL(`${proto}://${candidate}`);
    if (
      parsed.pathname !== "/" ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null;
    }
    const normalizedCandidate = candidate.toLowerCase();
    const expectedHost = parsed.host.toLowerCase();
    const defaultPort = proto === "https" ? ":443" : ":80";
    if (
      expectedHost !== normalizedCandidate &&
      `${expectedHost}${defaultPort}` !== normalizedCandidate
    ) {
      return null;
    }
    return parsed.origin;
  } catch (_) {
    return null;
  }
}

function resolveOrigin(req, env = process.env) {
  const external = String(env.EXTERNAL_URL || "").trim();
  if (external) {
    try {
      const parsed = new URL(external);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return { origin: parsed.origin, pinned: true };
      }
    } catch (_) {
      // Fall through to EXTERNAL_HOST or request Host header.
    }
  }
  const externalHost = String(env.EXTERNAL_HOST || "").trim();
  if (externalHost) {
    const useHttps =
      env.HTTPS === "true" ||
      String(env.NODE_ENV || "").trim().toLowerCase() === "production" ||
      (req && req.protocol === "https");
    const validated = parseStrictHostOrigin(
      useHttps ? "https" : "http",
      externalHost
    );
    if (validated) {
      return { origin: validated, pinned: true };
    }
  }
  const proto = req && req.protocol === "https" ? "https" : "http";
  const rawHost =
    req && typeof req.get === "function" ? String(req.get("host") || "") : "";
  const validatedHost = parseStrictHostOrigin(proto, rawHost);
  return { origin: validatedHost || `${proto}://localhost`, pinned: false };
}

function protectedResourceMetadataUrl(req, rootPath = "", env = process.env) {
  if (!getOidcMetadataConfig(env)) return null;
  const { origin } = resolveOrigin(req, env);
  const cleanRoot = normalizeRootPath(rootPath);
  return `${origin}/.well-known/oauth-protected-resource${cleanRoot}/api/mcp`;
}

function buildProtectedResourceMetadata(req, rootPath = "", env = process.env) {
  const oidc = getOidcMetadataConfig(env);
  if (!oidc) return null;
  const { origin } = resolveOrigin(req, env);
  const cleanRoot = normalizeRootPath(rootPath);
  return {
    resource: `${origin}${cleanRoot}/api/mcp`,
    authorization_servers: [oidc.issuerUrl],
    bearer_methods_supported: ["header"],
    scopes_supported: oidc.scopes,
  };
}

function buildWwwAuthenticate(
  req,
  { error, description, rootPath = "", env = process.env }
) {
  let header = `Bearer error="${error}", error_description="${description}"`;
  const metaUrl = protectedResourceMetadataUrl(req, rootPath, env);
  if (metaUrl) {
    header += `, resource_metadata="${metaUrl}"`;
  }
  return header;
}

function createOAuthProtectedResourceRouter(rootPath = "") {
  const router = express.Router();
  const cleanRoot = normalizeRootPath(rootPath);
  const handler = (req, res) => {
    const cfg = mcpPolicy.config();
    if (!cfg.enabled) {
      return res.status(404).json({ error: "MCP endpoint is disabled." });
    }
    const doc = buildProtectedResourceMetadata(req, cleanRoot);
    if (!doc) {
      return res.status(404).json({
        error: "OAuth Protected Resource Metadata is not configured.",
      });
    }
    const { pinned } = resolveOrigin(req);
    res.setHeader(
      "Cache-Control",
      pinned ? "public, max-age=300" : "private, no-store"
    );
    return res.status(200).json(doc);
  };

  const guard = authorize.public(
    "RFC 9728 OAuth 2.0 Protected Resource Metadata for MMGIS MCP"
  );
  router.get("/", guard, handler);
  router.get(`${cleanRoot}/api/mcp`, guard, handler);
  if (cleanRoot) {
    router.get("/api/mcp", guard, handler);
  }
  return router;
}

module.exports = {
  getOidcMetadataConfig,
  protectedResourceMetadataUrl,
  buildProtectedResourceMetadata,
  buildWwwAuthenticate,
  createOAuthProtectedResourceRouter,
};
