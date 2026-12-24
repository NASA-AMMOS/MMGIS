const logger = require("../API/logger");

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

  // Extracts a local /Missions/<folder>/... path from a TiTiler url parameter, if present.
  function extractLocalMissionsPath(u) {
    if (typeof u !== "string") return null;
    const trimmed = u.trim();
    if (trimmed.startsWith("/Missions/") || trimmed.startsWith("Missions/")) {
      return trimmed.startsWith("/") ? trimmed : "/" + trimmed;
    }
    if (trimmed.startsWith("file://")) {
      const idx = trimmed.indexOf("/Missions/");
      return idx !== -1 ? trimmed.slice(idx) : null;
    }
    return null;
  }

  // Return middleware function
  return async function validateTitilerUrl(req, res, next) {
    // URLs from the query string, and from the body for other methods
    const urls = [req.query.url, req.method !== "GET" ? req.body?.url : undefined]
        .filter((v) => v !== undefined && v !== null);

    // Enforce mission.view on local /Missions/... URLs even when pattern validation is disabled
    for (const u of urls) {
      const localMissions = extractLocalMissionsPath(u);
      if (localMissions) {
        try {
          const { canReadMissionPath } = require("../plugins/core/backend/Config/routes/configs");
          if (!(await canReadMissionPath(req, localMissions))) {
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
  };
}

module.exports = createTitilerUrlValidator;
