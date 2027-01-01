const crypto = require("crypto");
const path = require("path");
const { isUnsafeGdalIndirectFile } = require("../validateGdalDatasetPath");
const createTitilerUrlValidator = require("../../adjacent-servers/validateTitilerUrl");

const MISSIONS_ROOT_DIR = path.resolve(path.join(__dirname, "../../Missions"));
const TITILER_SUPERADMIN_RE =
  /\/cog\/stac(\/|\?|$)|\/titiler\/(stac|mosaicjson)(\/|\?|$)/i;

function normalizeNginxAuthPath(rawUri) {
  let p = String(rawUri || "").split("?")[0];
  if (!p || p.includes("\0")) return null;
  for (let i = 0; i < 5; i++) {
    let decoded;
    try {
      decoded = decodeURIComponent(p);
    } catch {
      return null;
    }
    if (decoded === p) break;
    p = decoded;
  }
  if (/%[0-9a-f]{2}/i.test(p) || p.includes("\0")) return null;
  const normalized = path.posix.normalize(p.replace(/\\/g, "/"));
  return { decoded: normalized, lower: normalized.toLowerCase() };
}

/**
 * Evaluates an internal Nginx auth_request subrequest and returns an HTTP status code
 * (204 = allow, 401 = invalid token, 403 = forbidden, 404 = invalid internal secret).
 *
 * Enforces MMGIS's full site access, mission-scoped /Missions access (including symlinks,
 * shared folder rules, and BYPASS_MISSION_ACCESS_RESTRICTIONS), and TiTiler URL / admin
 * rules on every request — including Nginx cache hits.
 */
async function evaluateNginxAuthRequest(req, deps) {
  const {
    rootPath = "",
    expectedSecret = process.env.NGINX_AUTH_SECRET,
    ensurePrincipal,
    siteAccess,
    policy,
    isAdminPrincipal,
    canReadMissionPath,
    classifyTitilerUrl = createTitilerUrlValidator.classifyTitilerUrl,
    isUnsafeGdalIndirectFile: checkUnsafeGdal = isUnsafeGdalIndirectFile,
    missionsRootDir = MISSIONS_ROOT_DIR,
  } = deps;

  if (expectedSecret) {
    const provided = String(req.get("X-MMGIS-Internal-Auth") || "");
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(expectedSecret, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return 404;
    }
  }

  const rawUri = String(req.get("X-Original-URI") || "");
  const method = String(req.get("X-Original-Method") || "GET").toUpperCase();
  const norm = normalizeNginxAuthPath(rawUri);
  if (!rawUri || !norm) {
    return 403;
  }

  const rootPrefix = (rootPath || "").toLowerCase();
  let decodedPath = norm.decoded;
  let stripped = norm.lower;
  if (rootPrefix) {
    if (!stripped.startsWith(rootPrefix + "/")) {
      return 403;
    }
    decodedPath = decodedPath.slice(rootPrefix.length);
    stripped = stripped.slice(rootPrefix.length);
  }

  const principal = await ensurePrincipal(req);
  if (principal.kind === "invalid_token") return 401;
  if (!principal.authenticated && !siteAccess.guestsAllowed()) {
    return 403;
  }

  // /Missions/* — enforce mission-scoped access (with realpath/symlink + shared-folder rules)
  if (stripped === "/missions" || stripped.startsWith("/missions/")) {
    const subPath = decodedPath.slice("/missions".length) || "/";
    const folder = subPath.split("/").filter(Boolean)[0];
    if (!folder) return 403;
    const allowed = await canReadMissionPath(req, "/Missions" + subPath);
    return allowed ? 204 : 403;
  }

  // /titiler/* and /titilerpgstac/*
  if (
    stripped === "/titiler" ||
    stripped.startsWith("/titiler/") ||
    stripped === "/titilerpgstac" ||
    stripped.startsWith("/titilerpgstac/")
  ) {
    const isPgstac =
      stripped === "/titilerpgstac" || stripped.startsWith("/titilerpgstac/");
    const serverName = isPgstac ? "titiler-pgstac" : "titiler";
    const subPath =
      stripped.slice(
        isPgstac ? "/titilerpgstac".length : "/titiler".length
      ) || "/";

    // Admin-only TiTiler routes (/cog/stac, /titiler/stac, /titiler/mosaicjson) require superadmin
    if (!isPgstac && TITILER_SUPERADMIN_RE.test(stripped)) {
      if (!principal || !principal.superadmin) return 403;
    }
    if (method !== "GET" && method !== "HEAD") {
      if (!isAdminPrincipal(principal)) return 403;
    }
    if (!policy.canUseAdjacentServer(principal, method, serverName, subPath)) {
      return 403;
    }
    if (!isPgstac) {
      const qIdx = rawUri.indexOf("?");
      const rawUrls =
        qIdx >= 0
          ? new URLSearchParams(rawUri.slice(qIdx + 1)).getAll("url")
          : [];
      if (rawUrls.length > 1) return 403;
      if (rawUrls.length === 1) {
        const classified = classifyTitilerUrl(rawUrls[0]);
        if (classified.kind === "reject") return 403;
        if (classified.kind === "local") {
          const localFsPath = classified.path.startsWith(missionsRootDir)
            ? classified.path
            : path.resolve(
                missionsRootDir,
                classified.path.replace(/^\/Missions\/?/, "")
              );
          if (checkUnsafeGdal(classified.path, localFsPath)) {
            return 403;
          }
          const allowed = await canReadMissionPath(req, classified.path);
          if (!allowed) return 403;
        }
      }
    }
    return 204;
  }

  if (
    stripped.startsWith("/build/") ||
    stripped.startsWith("/configure/build/") ||
    stripped.startsWith("/configure/public/") ||
    stripped.startsWith("/docs/")
  ) {
    return 204;
  }

  return 403;
}

module.exports = {
  normalizeNginxAuthPath,
  evaluateNginxAuthRequest,
  TITILER_SUPERADMIN_RE,
};
