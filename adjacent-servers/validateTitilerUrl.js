const path = require("path");
const logger = require("../API/logger");
const { isUnsafeGdalIndirectFile } = require("../API/validateGdalDatasetPath");

const MISSIONS_ROOT_DIR = path.resolve(__dirname, "..", "Missions");
const REMOTE_VSI_PREFIXES = [
  "/vsicurl/",
  "/vsicurl_streaming/",
  "/vsis3/",
  "/vsis3_streaming/",
  "/vsigs/",
  "/vsigs_streaming/",
  "/vsiaz/",
  "/vsiaz_streaming/",
  "/vsiadls/",
  "/vsioss/",
  "/vsioss_streaming/",
  "/vsiswift/",
  "/vsiswift_streaming/",
  "/vsihdfs/",
  "/vsiwebhdfs/",
];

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
// Classifies a TiTiler url parameter:
// - { kind: "remote" } for http(s):// or remote /vsi* prefixes (checked against allowedPatterns)
// - { kind: "local", path } for any local /Missions/<folder>/... path (checked via canReadMissionPath)
// - { kind: "reject" } for any other local/VSI/ambiguous path (fail-closed)
function classifyTitilerUrl(u) {
  if (typeof u !== "string") return { kind: "reject" };
  const trimmed = u.trim();
  if (!trimmed) return { kind: "reject" };

  // Reject GDAL VRT / XML / JSON descriptors (which can reference arbitrary local paths)
  if (isUnsafeGdalIndirectFile(trimmed, null)) {
    return { kind: "reject" };
  }

  const lower = trimmed.toLowerCase();
  // Remote HTTP(S) URLs
  if (/^https?:\/\//i.test(trimmed)) {
    return { kind: "remote" };
  }
  // Remote GDAL VSI prefixes (s3, gs, az, vsicurl, etc.) — still reject local VSI wrappers,
  // non-HTTP(S) nested schemes (e.g. /vsicurl_streaming/file://...), or traversal
  const matchedVsi = REMOTE_VSI_PREFIXES.find((p) => lower.startsWith(p));
  if (matchedVsi) {
    if (
      /\/vsi(zip|tar|gzip|7z|rar|subfile|mem|stdin|stdout|sparse|crypt)/i.test(lower) ||
      lower.includes("..")
    ) {
      return { kind: "reject" };
    }
    if (matchedVsi === "/vsicurl/" || matchedVsi === "/vsicurl_streaming/") {
      const inner = trimmed.slice(matchedVsi.length).trim();
      if (!/^https?:\/\//i.test(inner)) {
        return { kind: "reject" };
      }
    }
    return { kind: "remote" };
  }
  // Reject all other GDAL VSI wrappers (/vsisubfile/, /vsizip/, etc.)
  if (lower.startsWith("/vsi")) {
    return { kind: "reject" };
  }

  // Anything else is treated as a local path (file://, //Missions/, /./Missions/, ./Missions/,
  // Missions/, or absolute host paths). Normalize and require it to resolve strictly inside /Missions/.
  let candidate = trimmed;
  if (lower.startsWith("file://")) {
    candidate = candidate.slice("file://".length);
    if (candidate.toLowerCase().startsWith("localhost/")) {
      candidate = candidate.slice("localhost".length);
    }
  }

  let decoded;
  try {
    decoded = decodeURIComponent(candidate.split("?")[0]);
  } catch (_err) {
    return { kind: "reject" };
  }
  const normalized = path.posix.normalize(decoded.replace(/\\/g, "/"));

  // Absolute host path under MISSIONS_ROOT_DIR
  if (
    normalized === MISSIONS_ROOT_DIR ||
    normalized.startsWith(MISSIONS_ROOT_DIR + "/")
  ) {
    return { kind: "local", path: normalized };
  }
  // App-relative /Missions/..., Missions/..., or non-Docker ../../Missions/... (from missionTemplates.js)
  const strippedRelative = normalized.replace(/^(\.\.\/)+Missions\//, "/Missions/");
  const withoutLeadingDot = strippedRelative.replace(/^\.\//, "");
  const withLeadingSlash = withoutLeadingDot.startsWith("/")
    ? withoutLeadingDot
    : "/" + withoutLeadingDot;
  if (withLeadingSlash.startsWith("/Missions/")) {
    return { kind: "local", path: withLeadingSlash };
  }

  return { kind: "reject" };
}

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
  async function validateTitilerUrl(req, res, next) {
    // Parse raw query string directly (URLSearchParams has no 1000-param truncation limit like Express qs)
    const rawUrl = typeof req.originalUrl === "string" ? req.originalUrl : "";
    const qIdx = rawUrl.indexOf("?");
    const rawQueryUrlParams =
      qIdx >= 0 ? new URLSearchParams(rawUrl.slice(qIdx + 1)).getAll("url") : [];

    // Reject repeated url= parameters (raw query, parsed query, or body arrays) to prevent
    // parameter-limit desync or parameter pollution bypasses
    if (
      rawQueryUrlParams.length > 1 ||
      Array.isArray(req.query.url) ||
      (req.method !== "GET" && Array.isArray(req.body?.url))
    ) {
      return res.status(403).json({
        error: "Forbidden",
        message: "Multiple url parameters are not allowed",
      });
    }

    // URLs from the raw query string (fallback to req.query.url), and from the body for other methods
    const queryUrl = rawQueryUrlParams.length === 1 ? rawQueryUrlParams[0] : req.query.url;
    const urls = [queryUrl, req.method !== "GET" ? req.body?.url : undefined]
      .filter((v) => v !== undefined && v !== null);

    // Enforce mission.view on local /Missions/... URLs and reject ambiguous local/VSI paths
    // even when TITILER_ALLOWED_URL_PATTERNS is empty.
    for (const u of urls) {
      const classified = classifyTitilerUrl(u);
      if (classified.kind === "reject") {
        logger("warn", `Blocked TiTiler request with disallowed local/VSI URL: ${u}`, "validateTitilerUrl", req);
        return res.status(403).json({
          error: "Forbidden",
          message: "Unauthorized",
        });
      }
      if (classified.kind === "local") {
        // Also sniff local file bytes to reject VRT/XML descriptors renamed to another extension
        const localFsPath = classified.path.startsWith(MISSIONS_ROOT_DIR)
          ? classified.path
          : path.resolve(MISSIONS_ROOT_DIR, classified.path.replace(/^\/Missions\/?/, ""));
        if (isUnsafeGdalIndirectFile(classified.path, localFsPath)) {
          logger("warn", `Blocked TiTiler request for indirect GDAL XML/VRT file: ${u}`, "validateTitilerUrl", req);
          return res.status(403).json({
            error: "Forbidden",
            message: "Unauthorized",
          });
        }
        try {
          const { canReadMissionPath } = require("../plugins/core/backend/Config/routes/configs");
          if (!(await canReadMissionPath(req, classified.path))) {
            return res.status(403).json({
              error: "Forbidden",
              message: "Unauthorized",
            });
          }
        } catch (err) {
          logger("error", "Failed to verify mission permission for TiTiler URL", "validateTitilerUrl", req, err);
          return res.status(500).json({ error: "Internal Server Error" });
        }
      }
    }

    // If pattern validation disabled, allow remaining requests
    if (!validationEnabled) {
      return next();
    }

    // Every URL must match at least one allowed pattern
    const url = urls.find(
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
  }

  validateTitilerUrl.classifyUrl = classifyTitilerUrl;
  return validateTitilerUrl;
}

createTitilerUrlValidator.classifyTitilerUrl = classifyTitilerUrl;
createTitilerUrlValidator.extractMissionSubPathFromTitilerUrl =
  extractMissionSubPathFromTitilerUrl;
createTitilerUrlValidator.validateTitilerMissionAccess =
  validateTitilerMissionAccess;

module.exports = createTitilerUrlValidator;
