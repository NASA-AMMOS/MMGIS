const path = require("path");
const logger = require("../API/logger");

/**
 * Extracts all `url` values from a TiTiler request (raw query string, parsed query,
 * and non-GET body) along with whether repeated query parameters were supplied.
 */
function extractTitilerUrls(req) {
  const rawUrl = req.originalUrl || req.url || "";
  const qIdx = rawUrl.indexOf("?");
  const rawUrls =
    qIdx >= 0 ? new URLSearchParams(rawUrl.slice(qIdx + 1)).getAll("url") : [];
  const repeatedQueryParam =
    rawUrls.length > 1 || Array.isArray(req.query?.url);
  const parsedQueryUrls = Array.isArray(req.query?.url)
    ? req.query.url
    : req.query?.url !== undefined
    ? [req.query.url]
    : [];
  const urls = [
    ...rawUrls,
    ...parsedQueryUrls,
    req.method !== "GET" ? req.body?.url : undefined,
  ].filter((v) => v !== undefined && v !== null);
  return { urls, repeatedQueryParam };
}

/**
 * If a TiTiler `url` parameter references a file under `/Missions/...` (via relative,
 * absolute, `file://`, `http(s)://`, or GDAL `/vsi...` syntax), returns the normalized
 * sub-path under `/Missions` (e.g. `/MissionB/Data/dem.tif`).
 * Returns `"__invalid__"` for malformed encoding, null bytes, or `..` traversal.
 * Returns `null` when the URL does not reference `/Missions/`.
 */
function extractMissionSubPathFromTitilerUrl(rawUrl) {
  if (typeof rawUrl !== "string") return "__invalid__";
  let decoded = rawUrl;
  for (let i = 0; i < 5; i++) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      return "__invalid__";
    }
    if (next === decoded) break;
    decoded = next;
  }
  if (decoded.includes("\0") || /%[0-9a-f]{2}/i.test(decoded)) {
    return "__invalid__";
  }
  const slashNorm = decoded.replace(/\\/g, "/");
  // Strip query/fragment if present
  const noQuery = slashNorm.split(/[?#]/)[0];
  // Non-Docker local COG terrain URLs legitimately begin with "../../Missions/".
  // Strip that leading relative prefix before rejecting any remaining ".." segments.
  const withoutLocalPrefix = noQuery.replace(/^(?:\.\.\/)+(?=missions\/)/i, "");
  if (/(?:^|\/)\.\.(?:\/|$)/.test(withoutLocalPrefix)) {
    return "__invalid__";
  }
  const match = withoutLocalPrefix.match(/(?:^|\/)missions\/(.+)$/i);
  if (!match) return null;
  const sub = path.posix.normalize("/" + match[1]);
  if (!sub.startsWith("/") || sub === "/" || sub.startsWith("/..")) {
    return "__invalid__";
  }
  return sub;
}

let cachedMissionCheck = null;
function getMissionCheck() {
  if (!cachedMissionCheck) {
    const {
      checkMissionFileViewingPermission,
    } = require("../plugins/core/backend/Config/routes/configs");
    cachedMissionCheck = checkMissionFileViewingPermission((_req, res) =>
      res.status(403).json({
        error: "Forbidden",
        message: "You do not have permission to view this mission's data",
      })
    );
  }
  return cachedMissionCheck;
}

/**
 * Express middleware enforcing mission-level `mission.view` RBAC whenever a TiTiler
 * request's `url` parameter targets a `/Missions/<Mission>/...` file.
 */
function validateTitilerMissionAccess(req, res, next) {
  const { urls, repeatedQueryParam } = extractTitilerUrls(req);
  if (repeatedQueryParam) {
    return res.status(403).json({
      error: "Forbidden",
      message: "Repeated url parameters are not allowed",
    });
  }
  const subPaths = [];
  for (const u of urls) {
    const sub = extractMissionSubPathFromTitilerUrl(u);
    if (sub === "__invalid__") {
      return res.status(403).json({
        error: "Forbidden",
        message: "Invalid url parameter",
      });
    }
    if (sub) subPaths.push(sub);
  }
  if (subPaths.length === 0) return next();

  const missionCheck = getMissionCheck();
  let idx = 0;
  function checkNext() {
    if (idx >= subPaths.length) return next();
    const subPath = subPaths[idx++];
    const subReq = Object.create(req, {
      path: { value: subPath, configurable: true },
    });
    missionCheck(subReq, res, checkNext);
  }
  checkNext();
}

/**
 * Creates middleware to validate TiTiler URL parameters against allowed patterns.
 * Prevents SSRF attacks by restricting URLs to configured regex patterns.
 *
 * @returns {Function} Express middleware function
 */
function createTitilerUrlValidator() {
  // Parse ENV variable at startup (once per server start)
  let allowedPatterns = [];
  let validationEnabled = false;

  if (process.env.TITILER_ALLOWED_URL_PATTERNS) {
    try {
      const parsed = JSON.parse(process.env.TITILER_ALLOWED_URL_PATTERNS);

      // Empty array [] means disable validation (allow all)
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Compile regex patterns with error handling
        allowedPatterns = parsed
          .map((pattern) => {
            try {
              return new RegExp(pattern);
            } catch (error) {
              logger(
                "error",
                `Invalid regex pattern in TITILER_ALLOWED_URL_PATTERNS: ${pattern}`,
                "validateTitilerUrl",
                null,
                error
              );
              return null;
            }
          })
          .filter((regex) => regex !== null);

        validationEnabled = allowedPatterns.length > 0;

        if (validationEnabled) {
          logger(
            "info",
            `TiTiler URL validation enabled with ${allowedPatterns.length} pattern(s)`,
            "validateTitilerUrl"
          );
        }
      }
    } catch (error) {
      logger(
        "error",
        "Failed to parse TITILER_ALLOWED_URL_PATTERNS as JSON",
        "validateTitilerUrl",
        null,
        error
      );
    }
  }

  // Return middleware function
  return function validateTitilerUrl(req, res, next) {
    // If validation disabled, allow all requests
    if (!validationEnabled) {
      return next();
    }

    const { urls, repeatedQueryParam } = extractTitilerUrls(req);

    // Every URL must match at least one allowed pattern; repeated query params are refused
    const url = repeatedQueryParam
      ? "repeated url parameter"
      : urls.find(
          (u) => typeof u !== "string" || !allowedPatterns.some((regex) => regex.test(u))
        );
    const isAllowed = url === undefined;

    if (!isAllowed) {
      // Log blocked request for security audit
      logger(
        "warn",
        `Blocked TiTiler request with disallowed URL: ${url}`,
        "validateTitilerUrl",
        req
      );

      // Return 403 Forbidden with JSON error
      return res.status(403).json({
        error: "Forbidden",
        message: "The requested URL does not match allowed patterns",
        detail:
          "URL parameter must match one of the configured TITILER_ALLOWED_URL_PATTERNS",
      });
    }

    // URL is valid, continue to proxy
    next();
  };
}

createTitilerUrlValidator.extractMissionSubPathFromTitilerUrl =
  extractMissionSubPathFromTitilerUrl;
createTitilerUrlValidator.validateTitilerMissionAccess =
  validateTitilerMissionAccess;

module.exports = createTitilerUrlValidator;
