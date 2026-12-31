const http = require("http");
const {
  createProxyMiddleware,
  responseInterceptor,
} = require("http-proxy-middleware");

const proxyAgent = new http.Agent({
  keepAlive: true,
  maxSockets: Infinity,
  maxFreeSockets: 128,
});
const bodyParser = require("body-parser");

const logger = require("../API/logger");
const siteAccess = require("../API/permissions/siteAccess");
const createTitilerUrlValidator = require("./validateTitilerUrl");
const createTitilerExpressionValidator = require("./validateTitilerExpression");
const {
  routedPath,
  stripCredentials,
  stripRequestCredentials,
  forwardParsedBody,
} = require("./proxyPath");

// Tile coordinate endpoints return binary raster/vector payloads (PNG/WebP/MVT/TIFF) that never
// contain Swagger/JSON URLs to rewrite; stream them directly instead of buffering in Node.
// Metadata paths under /tiles/ (e.g. tilejson.json) still go through the URL-rewriting proxy.
function isBinaryTilePath(reqPath) {
  const clean = (reqPath || "").split("?")[0];
  if (!clean.includes("/tiles/") || /\.(json|html|xml)$/i.test(clean)) {
    return false;
  }
  const parts = clean.split("/").filter(Boolean);
  if (parts.length < 4) return false;
  const tilesIdx = parts.indexOf("tiles");
  if (tilesIdx < 0 || tilesIdx > parts.length - 4) return false;
  const z = parts[parts.length - 3];
  const x = parts[parts.length - 2];
  const y = parts[parts.length - 1];
  return (
    /^\d+$/.test(z) &&
    /^\d+$/.test(x) &&
    /^\d+(?:@\d+x)?(?:\.[a-z0-9]+)?$/i.test(y)
  );
}

function shouldEnforcePrivateCache(req) {
  if (!siteAccess.guestsAllowed()) return true;
  return Boolean(
    req &&
      (req.headers?.cookie ||
        req.headers?.authorization ||
        (req.principal && req.principal.kind !== "anonymous"))
  );
}

function enforcePrivateCacheIfProtected(proxyRes, req) {
  if (!shouldEnforcePrivateCache(req)) return;
  const cc = proxyRes.headers["cache-control"];
  if (cc && /\bpublic\b/i.test(cc)) {
    proxyRes.headers["cache-control"] = cc.replace(/\bpublic\b/gi, "private");
  }
  const vary = proxyRes.headers["vary"];
  if (!vary) {
    proxyRes.headers["vary"] = "Cookie, Authorization";
  } else if (!/\bcookie\b/i.test(vary) || !/\bauthorization\b/i.test(vary)) {
    proxyRes.headers["vary"] = `${vary}, Cookie, Authorization`;
  }
}

function createStreamingOrRewriteProxy(routePath, pathKey, target, extraOpts = {}, extraOn = {}) {
  const baseOpts = {
    target,
    changeOrigin: true,
    agent: proxyAgent,
    pathRewrite: {
      [`^${process.env.ROOT_PATH || ""}/${routePath}`]: "",
    },
    ...extraOpts,
  };
  const streamProxy = createProxyMiddleware({
    ...baseOpts,
    on: {
      proxyReq: extraOn.proxyReq || stripCredentials,
      proxyRes: enforcePrivateCacheIfProtected,
    },
  });
  const rewriteProxy = createProxyMiddleware({
    ...baseOpts,
    selfHandleResponse: true,
    on: {
      proxyReq: extraOn.proxyReq || stripCredentials,
      proxyRes: createSwaggerInterceptor(pathKey, target),
    },
  });
  return (req, res, next) => {
    stripRequestCredentials(req);
    return isBinaryTilePath(req.path)
      ? streamProxy(req, res, next)
      : rewriteProxy(req, res, next);
  };
}

function initAdjacentServersProxy(app, isDocker, ensureAdmin, ensureUserForAdjacentServers) {
  ///////////////////////////
  // Proxies
  //// STAC
  if (process.env.WITH_STAC === "true") {
    const stacTarget = `http://${isDocker ? "stac-fastapi" : "localhost"}:${
      process.env.STAC_PORT || 8881
    }`;
    app.use(
      `${process.env.ROOT_PATH || ""}/stac`,
      ensureUserForAdjacentServers("stac"),
      createStreamingOrRewriteProxy("stac", "stac", stacTarget)
    );
  }

  //// Tipg
  if (process.env.WITH_TIPG === "true") {
    const tipgTarget = `http://${isDocker ? "tipg" : "localhost"}:${
      process.env.TIPG_PORT || 8882
    }`;
    app.use(
      `${process.env.ROOT_PATH || ""}/tipg`,
      ensureUserForAdjacentServers("tipg"),
      createStreamingOrRewriteProxy("tipg", "tipg", tipgTarget)
    );
  }

  //// TiTiler
  if (process.env.WITH_TITILER === "true") {
    const titilerTarget = `http://${isDocker ? "titiler" : "localhost"}:${
      process.env.TITILER_PORT || 8883
    }`;

    // Create URL validator instance (compiled at startup)
    const validateTitilerUrl = createTitilerUrlValidator();
    const validateTitilerExpression = createTitilerExpressionValidator();

    app.use(
      `${process.env.ROOT_PATH || ""}/titiler`,
      (req, res, next) => {
        // Checked on the path TiTiler will route, so encodings like %73tac or //stac can't skip it
        const url = routedPath(req.originalUrl);
        if (url == null) {
          res.status(400).send({ status: "failure", message: "Invalid path." });
          return;
        }

        // /cog/stac, /stac/*, and /mosaicjson/* are admin-only to prevent indirect local-file
        // reads via STAC Item hrefs or MosaicJSON tiles bypassing mission-scoped URL validation,
        // and still enforce same-origin CSRF protection and adjacent-server policy.
        if (/\/cog\/stac(\/|\?|$)|\/titiler\/(stac|mosaicjson)(\/|\?|$)/i.test(url)) {
          const { ensurePrincipal } = require("../API/permissions/authorize");
          Promise.resolve(ensurePrincipal(req))
            .then((principal) => {
              if (principal && principal.superadmin) {
                return ensureUserForAdjacentServers("titiler")(req, res, next);
              }
              return res.status(403).json({
                error: "Forbidden",
                message: "Unauthorized",
              });
            })
            .catch(() =>
              res.status(500).json({ error: "Internal Server Error" })
            );
          return;
        }

        // All other TiTiler endpoints follow standard adjacent server auth
        ensureUserForAdjacentServers("titiler")(req, res, next);
      },
      // Parse bodies so the validators also see URLs and expressions sent in them
      bodyParser.json({ limit: "10mb" }),
      bodyParser.urlencoded({ limit: "10mb", extended: true }),
      validateTitilerUrl, // URL validation + mission-scoped RBAC + indirect GDAL guard
      validateTitilerExpression, // band-math token allowlist
      createStreamingOrRewriteProxy(
        "titiler",
        "titiler",
        titilerTarget,
        {},
        {
          proxyReq: (proxyReq, req) => {
            stripCredentials(proxyReq);
            forwardParsedBody(proxyReq, req);
          },
        }
      )
    );
  }

  /// TiTiler-pgSTAC
  if (process.env.WITH_TITILER_PGSTAC === "true") {
    const titilerpgstacTarget = `http://${
      isDocker ? "titiler-pgstac" : "localhost"
    }:${process.env.TITILER_PGSTAC_PORT || 8884}`;
    app.use(
      `${process.env.ROOT_PATH || ""}/titilerpgstac`,
      ensureUserForAdjacentServers("titiler-pgstac"),
      bodyParser.json({ limit: "10mb" }),
      bodyParser.urlencoded({ limit: "10mb", extended: true }),
      createTitilerExpressionValidator(),
      createStreamingOrRewriteProxy(
        "titilerpgstac",
        "titilerpgstac",
        titilerpgstacTarget,
        { timeout: 30000, proxyTimeout: 30000 },
        {
          proxyReq: (proxyReq, req) => {
            stripCredentials(proxyReq);
            forwardParsedBody(proxyReq, req);
          },
        }
      )
    );
  }

  // Veloserver
  if (process.env.WITH_VELOSERVER === "true") {
    app.use(
      `${process.env.ROOT_PATH || ""}/veloserver`,
      ensureUserForAdjacentServers("veloserver"),
      createProxyMiddleware({
        target: `http://${isDocker ? "veloserver" : "localhost"}:${
          process.env.VELOSERVER_PORT || 8104
        }`,
        changeOrigin: true,
        pathRewrite: {
          [`^${process.env.ROOT_PATH || ""}/veloserver`]: "",
        },
        on: { proxyReq: stripCredentials },
      })
    );
  }

  // Custom Adjacent Servers
  setupCustomAdjacentServers(app, isDocker, ensureAdmin, ensureUserForAdjacentServers);
}

/**
 * Sets up custom adjacent servers based on environment variables
 * Format: ADJACENT_SERVER_CUSTOM_X=["isEnabled", "routeName", "serviceName", "port"]
 * Example: ADJACENT_SERVER_CUSTOM_0=["true", "frozon_api", "frozon_api", "8104"]
 */
function setupCustomAdjacentServers(app, isDocker, ensureAdmin, ensureUserForAdjacentServers) {
  const customServerPrefix = "ADJACENT_SERVER_CUSTOM_";

  // Find all custom server environment variables
  const customServerEnvs = Object.keys(process.env)
    .filter((key) => key.startsWith(customServerPrefix))
    .sort(); // Sort to ensure consistent processing order

  customServerEnvs.forEach((envKey) => {
    try {
      const configValue = process.env[envKey];
      if (!configValue) return;

      // Parse the JSON array configuration
      const config = JSON.parse(configValue);

      if (!Array.isArray(config) || config.length !== 4) {
        logger(
          "warn",
          `Invalid configuration for ${envKey}: Expected array with 4 elements [isEnabled, routeName, serviceName, port]`
        );
        return;
      }

      const [isEnabled, routeName, serviceName, port] = config;

      // Convert isEnabled to boolean
      const enabled = String(isEnabled).toLowerCase() === "true";

      if (!enabled) {
        logger("warn", `Custom adjacent server '${routeName}' is disabled`);
        return;
      }

      // Validate configuration
      if (!routeName || !serviceName || !port) {
        logger(
          "warn",
          `Invalid configuration for ${envKey}: routeName, serviceName, and port are required`
        );
        return;
      }

      // Setup the custom adjacent server
      setupCustomAdjacentServer(app, isDocker, ensureAdmin, ensureUserForAdjacentServers, {
        routeName: String(routeName),
        serviceName: String(serviceName),
        port: parseInt(port, 10),
      });

      logger(
        "info",
        `Custom adjacent server '${routeName}' configured on port ${port}`
      );
    } catch (error) {
      logger(
        "error",
        `Error parsing configuration for ${envKey}:`,
        error.message
      );
    }
  });
}

/**
 * Sets up a single custom adjacent server
 */
function setupCustomAdjacentServer(app, isDocker, ensureAdmin, ensureUserForAdjacentServers, config) {
  const { routeName, serviceName, port } = config;

  const target = `http://${isDocker ? serviceName : "localhost"}:${port}`;
  const routePath = `${process.env.ROOT_PATH || ""}/${routeName}`;

  app.use(
    routePath,
    ensureUserForAdjacentServers("custom"),
    createProxyMiddleware({
      target: target,
      changeOrigin: true,
      pathRewrite: {
        [`^${process.env.ROOT_PATH || ""}/${routeName}`]: "",
      },
      on: { proxyReq: stripCredentials },
    })
  );
}

const createSwaggerInterceptor = (path, target) => {
  return responseInterceptor(async (responseBuffer, proxyRes, req, res) => {
    enforcePrivateCacheIfProtected(proxyRes, req);
    if (shouldEnforcePrivateCache(req)) {
      const cc = res.getHeader("cache-control");
      if (cc && /\bpublic\b/i.test(String(cc))) {
        res.setHeader(
          "cache-control",
          String(cc).replace(/\bpublic\b/gi, "private")
        );
      }
    }
    let finalReturn = responseBuffer;
    let newResponse;
    const requestPath = req.originalUrl.split("?")[0];
    let responseJSON = null;
    if (requestPath.endsWith(`/${path}/api`)) {
      try {
        responseJSON = JSON.parse(responseBuffer.toString("utf8"));
      } catch (err) {
        responseJSON = null;
      }
    }

    if (responseJSON) {
      responseJSON.servers = [
        {
          url: `${
            (process.env.EXTERNAL_ROOT_PATH || "") +
            (process.env.ROOT_PATH || "")
          }/${path}`,
        },
      ];
      newResponse = JSON.stringify(responseJSON); // manipulate response
    } else if (requestPath.endsWith(`/${path}/api.html`)) {
      newResponse = newResponse || responseBuffer.toString("utf8");
      newResponse = newResponse
        .replace(
          "'/api'",
          `'${
            (process.env.EXTERNAL_ROOT_PATH || "") +
            (process.env.ROOT_PATH || "")
          }/${path}/api'`
        )
        .replace(
          "'/docs/oauth2-redirect'",
          `'${
            (process.env.EXTERNAL_ROOT_PATH || "") +
            (process.env.ROOT_PATH || "")
          }/${path}/docs/oauth2-redirect'`
        ); // manipulate response
    }

    if (
      res.get("Content-Type") &&
      (res.get("Content-Type").includes("json") ||
        res.get("Content-Type").includes("html") ||
        res.get("Content-Type").includes("xml"))
    ) {
      newResponse = newResponse || responseBuffer.toString("utf8");
      const rootPrefix =
        (process.env.EXTERNAL_ROOT_PATH || "") + (process.env.ROOT_PATH || "");
      const rawHost = String(req.get("host") || "").trim();
      const safeHost =
        /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ||
        /^\[[0-9a-fA-F:]+\](:\d{1,5})?$/.test(rawHost)
          ? rawHost
          : "";
      const safeProto =
        req.protocol === "http" || req.protocol === "https" ? req.protocol : "";
      const replacement =
        safeProto && safeHost
          ? `${safeProto}://${safeHost}${rootPrefix}/${path}`
          : `${rootPrefix}/${path}`;
      newResponse = newResponse.replaceAll(target, replacement);
    }

    return newResponse || finalReturn;
  });
};

module.exports = initAdjacentServersProxy;
module.exports.isBinaryTilePath = isBinaryTilePath;
module.exports.enforcePrivateCacheIfProtected = enforcePrivateCacheIfProtected;
