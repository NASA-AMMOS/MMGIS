const express = require("express");
const cors = require("cors");
const { rateLimit } = require("express-rate-limit");
const { authorize } = require("../../../../../API/permissions/authorize");
const logger = require("../../../../../API/logger");
const mcpPolicy = require("../policy");
const { buildWwwAuthenticate } = require("../oauthMetadata");
const {
  buildToolDefinitions,
  assertToolDeclarations,
  runTool,
} = require("../tools");
const { registerMcpResourcesAndPrompts } = require("../promptsAndResources");

const MAX_JSON_DEPTH = 64;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function isMcpOriginAllowed(origin, req) {
  if (!origin || typeof origin !== "string") return false;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;

  // Explicit CORS_ORIGINS allowlist (exact origin match).
  const corsOrigins = (process.env.CORS_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (corsOrigins.includes(origin)) return true;

  // Explicit EXTERNAL_HOST allowlist (host[:port] match; require https:// in HTTPS/prod).
  const externalHost = (process.env.EXTERNAL_HOST || "").trim().toLowerCase();
  if (externalHost && parsed.host.toLowerCase() === externalHost) {
    const requireHttps =
      process.env.HTTPS === "true" ||
      String(process.env.NODE_ENV || "").trim().toLowerCase() === "production";
    if (!requireHttps || parsed.protocol === "https:") return true;
  }

  // Same-origin match against raw Host header ONLY for loopback hosts
  // (never trust spoofed X-Forwarded-Host or arbitrary DNS-rebound Host headers).
  const rawHost = String((req && req.headers && req.headers.host) || "")
    .trim()
    .toLowerCase();
  if (
    rawHost &&
    parsed.host.toLowerCase() === rawHost &&
    LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())
  ) {
    return true;
  }

  return false;
}

function hasForbiddenJsonKeys(val, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return true;
  if (!val || typeof val !== "object") return false;
  if (Array.isArray(val)) {
    return val.some((item) => hasForbiddenJsonKeys(item, depth + 1));
  }
  for (const key of Object.keys(val)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      return true;
    }
    if (hasForbiddenJsonKeys(val[key], depth + 1)) return true;
  }
  return false;
}

function exceedsJsonDepth(val, maxDepth = MAX_JSON_DEPTH, depth = 0) {
  if (depth > maxDepth) return true;
  if (!val || typeof val !== "object") return false;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) {
      if (exceedsJsonDepth(val[i], maxDepth, depth + 1)) return true;
    }
    return false;
  }
  const keys = Object.keys(val);
  for (let i = 0; i < keys.length; i++) {
    if (exceedsJsonDepth(val[keys[i]], maxDepth, depth + 1)) return true;
  }
  return false;
}

function parseByteLimit(raw, fallbackBytes = 2 * 1024 * 1024) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  const m = String(raw || "")
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/);
  if (!m) return fallbackBytes;
  const n = Number(m[1]);
  const unit = m[2] || "b";
  const mult = { b: 1, kb: 1024, mb: 1024 * 1024, gb: 1024 * 1024 * 1024 }[unit] || 1;
  return Math.floor(n * mult);
}

function principalRateKey(req) {
  const p = req && req.principal;
  if (p && p.authenticated) {
    if (p.provider && p.subject) return `p:${p.provider}:${p.subject}`;
    if (p.userId != null) return `u:${p.userId}`;
    if (p.username) return `n:${p.username}`;
  }
  return `ip:${(req && req.ip) || "unknown"}`;
}

let sdkPromise = null;
async function loadMcpDeps() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import("@modelcontextprotocol/sdk/server/mcp.js"),
      import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
      import("zod"),
    ]).then(([mcpMod, httpMod, zodMod]) => ({
      McpServer: mcpMod.McpServer,
      ResourceTemplate: mcpMod.ResourceTemplate,
      StreamableHTTPServerTransport: httpMod.StreamableHTTPServerTransport,
      z: zodMod.z || zodMod.default || zodMod,
    }));
  }
  return sdkPromise;
}

const MCP_SERVER_INSTRUCTIONS = [
  "MMGIS (Multi-Mission Geographic Information System) manages planetary and Earth GIS missions, each backed by a versioned JSON configuration containing map settings, tools, and a nested tree of header groups and map layers.",
  "",
  "Data sources & URL conventions:",
  "- GeoDatasets (hosted PostGIS vector tables): wire in vector layer JSON as url: \"geodatasets:<name>\" (or bare <name> paired with sourceType: \"geodataset\"). Pass the bare <name> (without 'geodatasets:') to *_geodataset tools. Note: inspect_geodataset and validate_geodataset take 'name'; search_geodataset, intersect_geodataset, and aggregate_geodataset take 'layer'.",
  "- Datasets (hosted tabular CSV/key-value tables): wire onto vector layers via variables.datasetLinks[].dataset using the bare <name> (there is NO 'datasets:' URL prefix); call list_datasets to inspect columns and row counts, then query or sample rows via search_dataset.",
  "- STAC collections (external STAC server, optional): wire imagery/mosaic layers via url: \"stac-collection:<id>\" or bare <id> with sourceType: \"stac-collection\" (and on data layers, demtileurl may also hold a bare STAC collection ID); use search_stac_items and get_stac_item to inspect individual STAC items.",
  "- Flat mission files (GeoTIFFs, DEMs, tile pyramids, static GeoJSON): in layer configs, relative paths resolve against the mission folder (e.g. \"Layers/dem.tif\"); in raster/tile inspection tools, always pass paths starting with \"/Missions/<Mission>/...\" (use list_mission_files when enabled for SuperAdmin with mission.files.list).",
  "",
  "Recommended workflow:",
  "- Call whoami first if you need to check your resolved identity, capabilities, or active MCP ceilings (readOnly, allowedMissions, allowedCapabilities, allowedAuthProviders).",
  "- Call describe_config_options to discover valid mission tab, tool, layer-attachment, component, and per-layertype ('layertype:<typeId>') field paths, types, bounds, and defaults instead of guessing. Note: metaconfig reflects Configure UI fields (e.g. sourceType + bare url for vector layers), whereas raw layer JSON stores them combined in 'url' using the '<prefix>:<name>' forms above.",
  "- Prefer progressive reads (list_missions -> get_mission_summary -> list_layers -> get_layer) over get_mission_config, since full mission configs can be 100+ KB.",
  "- Use dot-separated header names for placement.path (e.g. \"Imagery.Basemaps\").",
  "- For writes, read the mission's numeric version from get_mission_summary, list_layers, get_layer, or a prior write response, and pass it as expectedVersion to prevent lost updates. Pass dryRun: true to validate and preview changes (including placement.path, UUID/config validation, and currentVersion) before saving.",
  "- Historical rollbacks (rollback_mission_config) append a new version and preserve history.",
  "- shorten_url returns a bare short code in body.url; open it in MMGIS as \"/?s=<code>\".",
  "- Optional backends: raster tools and proj4_to_wkt require Python/GDAL (osgeo) on the server (transform_coordinates runs in pure JS), SPICE tools require SPICE kernels/SpiceyPy, STAC tools require an adjacent STAC server, and TiTiler / TiTiler-pgSTAC read-only tools appear automatically when WITH_TITILER=true or WITH_TITILER_PGSTAC=true.",
  "- Live MMGIS documentation (indexed dynamically from docs/pages/ and plugins/*/*/README.md): for targeted questions call search_docs({ query, folder?, limit? }) first; to browse hierarchically call list_docs({}) to get the compact top-level category/section tree (Getting Started, Plugins, Services & APIs, Getting Data In, Project), then drill down with list_docs({ folder }); read full pages or individual sections with read_doc({ path, heading? }) (or mmgis://docs/<slug> via resources/read). Quick reference resources (mmgis://reference/url-conventions, mmgis://reference/layer-examples) and workflow prompts are also available via resources/list and prompts/list.",
].join("\n");

function createMcpRouter(options = {}) {
  const router = express.Router();
  const rootPath = options.rootPath ?? process.env.ROOT_PATH ?? "";
  const getCfg = () => options.config || mcpPolicy.config();
  const initialCfg = getCfg();
  const maxBodyBytes = parseByteLimit(initialCfg.maxBodySize);

  // Origin check (prevents DNS rebinding / X-Forwarded-Host spoofing / cross-origin calls).
  router.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isMcpOriginAllowed(origin, req)) {
      res.removeHeader("Access-Control-Allow-Origin");
      res.removeHeader("Access-Control-Allow-Credentials");
      return res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32003, message: "Origin not allowed." },
        id: null,
      });
    }
    const allowedHeaders = [
      "Content-Type",
      "Accept",
      "Authorization",
      "MCP-Protocol-Version",
    ];
    const customJwtHeader = String(process.env.OIDC_JWT_HEADER || "")
      .trim()
      .replace(/[\r\n,]/g, "");
    if (
      customJwtHeader &&
      !allowedHeaders.some((h) => h.toLowerCase() === customJwtHeader.toLowerCase())
    ) {
      allowedHeaders.push(customJwtHeader);
    }
    return cors({
      credentials: true,
      methods: ["POST", "GET", "DELETE", "OPTIONS"],
      allowedHeaders,
      origin: (reqOrigin, cb) => cb(null, isMcpOriginAllowed(reqOrigin, req)),
    })(req, res, next);
  });

  // Per-principal rate limit (runs before body decompression/JSON parsing so
  // oversized or compressed floods are throttled before hitting express.json).
  if (!options.disableRateLimit) {
    router.use(
      rateLimit({
        windowMs: 60 * 1000,
        max: initialCfg.rateLimitMax,
        keyGenerator: principalRateKey,
        validate: { ip: false },
        standardHeaders: true,
        legacyHeaders: false,
        message: {
          jsonrpc: "2.0",
          error: { code: -32029, message: "Too many MCP requests." },
          id: null,
        },
      })
    );
  }

  // Enforce MCP_MAX_BODY_SIZE before and during JSON stream parsing.
  router.use((req, res, next) => {
    const cl = Number(req.headers["content-length"]);
    if (Number.isFinite(cl) && cl > maxBodyBytes) {
      return res.status(413).json({
        jsonrpc: "2.0",
        error: {
          code: -32013,
          message: `Request body exceeds MCP_MAX_BODY_SIZE (${initialCfg.maxBodySize}).`,
        },
        id: null,
      });
    }
    next();
  });
  router.use(express.json({ limit: initialCfg.maxBodySize }));
  router.use((req, res, next) => {
    if (req.body && typeof req.body === "object") {
      if (Array.isArray(req.body)) {
        return res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "JSON-RPC batch arrays are not supported on /api/mcp.",
          },
          id: null,
        });
      }
      if (exceedsJsonDepth(req.body, MAX_JSON_DEPTH)) {
        return res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: `Request JSON nesting exceeds maximum depth (${MAX_JSON_DEPTH}).`,
          },
          id: null,
        });
      }
      if (hasForbiddenJsonKeys(req.body)) {
        return res.status(400).json({
          jsonrpc: "2.0",
          error: {
            code: -32600,
            message: "Request JSON contains forbidden property names.",
          },
          id: null,
        });
      }
      const cl = Number(req.headers["content-length"]);
      const needsSerializedCheck =
        !Number.isFinite(cl) || Boolean(req.headers["content-encoding"]);
      if (needsSerializedCheck) {
        const bytes = Buffer.byteLength(JSON.stringify(req.body), "utf8");
        if (bytes > maxBodyBytes) {
          return res.status(413).json({
            jsonrpc: "2.0",
            error: {
              code: -32013,
              message: `Request body exceeds MCP_MAX_BODY_SIZE (${initialCfg.maxBodySize}).`,
            },
            id: null,
          });
        }
      }
    }
    next();
  });

  // MCP-compliant HTTP 401 when unauthenticated or token is invalid.
  function requireMcpAuth(req, res, next) {
    const principal = req.principal;
    if (!principal || principal.kind === "invalid_token") {
      res.setHeader(
        "WWW-Authenticate",
        buildWwwAuthenticate(req, {
          error: "invalid_token",
          description: "Authentication required for MMGIS MCP.",
          rootPath,
        })
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Invalid or missing authentication." },
        id: null,
      });
    }
    if (!principal.authenticated) {
      res.setHeader(
        "WWW-Authenticate",
        buildWwwAuthenticate(req, {
          error: "unauthorized",
          description: "Authentication required for MMGIS MCP.",
          rootPath,
        })
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Authentication required." },
        id: null,
      });
    }
    if (!mcpPolicy.isAuthProviderAllowed(req, getCfg())) {
      res.setHeader(
        "WWW-Authenticate",
        buildWwwAuthenticate(req, {
          error: "unauthorized",
          description: "Authentication method not permitted for MMGIS MCP.",
          rootPath,
        })
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Authentication method not permitted by MCP_ALLOWED_AUTH_PROVIDERS.",
        },
        id: null,
      });
    }
    next();
  }

  // Cache discovered + validated tool definitions once per router so POST /api/mcp
  // does not rescan plugins on disk or rebuild Zod schemas on every JSON-RPC request.
  let cachedTools = null;

  router.post(
    "/",
    requireMcpAuth,
    authorize.inHandler(
      "site.view",
      "MCP endpoint enforces per-tool MMGIS capability and ceiling checks on every JSON-RPC call"
    ),
    async (req, res) => {
      const cfg = getCfg();
      if (!cfg.enabled) {
        return res.status(404).json({
          jsonrpc: "2.0",
          error: { code: -32004, message: "MCP endpoint is disabled." },
          id: null,
        });
      }

      let transport = null;
      let server = null;
      try {
        const { McpServer, ResourceTemplate, StreamableHTTPServerTransport, z } =
          await loadMcpDeps();
        if (!cachedTools) {
          const discovered = buildToolDefinitions(z, {
            pluginsRoot: options.pluginsRoot,
          });
          assertToolDeclarations(discovered);
          cachedTools = discovered;
        }
        const allTools = cachedTools;

        const instance = mcpPolicy.resolveInstanceInfo();
        const instanceParts = [];
        if (instance.siteName) instanceParts.push(instance.siteName);
        if (instance.externalUrl) instanceParts.push(`(${instance.externalUrl})`);
        const instructions =
          instanceParts.length > 0
            ? `MMGIS Instance: ${instanceParts.join(" ")}\n\n${MCP_SERVER_INSTRUCTIONS}`
            : MCP_SERVER_INSTRUCTIONS;

        server = new McpServer(
          {
            name: instance.serverName,
            ...(instance.siteName ? { title: `MMGIS (${instance.siteName})` } : {}),
            version: "1.0.0",
          },
          {
            capabilities: { tools: {}, resources: {}, prompts: {} },
            instructions,
          }
        );

        // Register only the tools the caller is allowed to see under both
        // MMGIS policy and the MCP ceiling, so tools/list is scoped per caller.
        const registeredToolNames = new Set();
        for (const tool of allTools) {
          if (typeof tool.isEnabled === "function" && !tool.isEnabled()) continue;
          if (!mcpPolicy.canListTool(req.principal, tool, cfg)) continue;
          registeredToolNames.add(tool.name);
          server.registerTool(
            tool.name,
            {
              description: tool.description,
              inputSchema: tool.inputSchema,
              ...(tool.annotations ? { annotations: tool.annotations } : {}),
            },
            async (args) =>
              runTool(tool, args, {
                req,
                cfg,
                configRouter: options.configRouter,
                routers: options.routers,
                validateConfig: options.validateConfig,
              })
          );
        }

        if (
          mcpPolicy.canListTool(
            req.principal,
            { capability: "site.view", mutating: false },
            cfg
          )
        ) {
          registerMcpResourcesAndPrompts(
            server,
            z,
            ResourceTemplate,
            registeredToolNames
          );
        }

        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });

        res.on("close", () => {
          if (transport) transport.close().catch(() => {});
          if (server) server.close().catch(() => {});
        });

        await server.connect(transport);
        await transport.handleRequest(req, res, req.body);
      } catch (err) {
        logger("error", `MCP request error: ${err.message}`, "Mcp", req);
        if (!res.headersSent) {
          res.status(500).json({
            jsonrpc: "2.0",
            error: { code: -32603, message: "Internal MCP server error." },
            id: null,
          });
        }
      }
    }
  );

  // Stateless Streamable HTTP: only POST is supported; return 405 JSON-RPC for all other verbs.
  router.all("/", authorize.public("MCP stateless 405 Method Not Allowed"), (req, res) => {
    res.setHeader("Allow", "POST");
    const msg =
      req.method === "DELETE"
        ? "Stateless MCP server; sessions cannot be deleted."
        : "Method not allowed; use POST /api/mcp.";
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: msg },
      id: null,
    });
  });

  // Return JSON-RPC error objects for malformed JSON or oversized bodies on /api/mcp.
  router.use((err, req, res, next) => {
    if (!err || res.headersSent) return next(err);
    if (
      err.type === "entity.parse.failed" ||
      err.type === "encoding.unsupported" ||
      err instanceof SyntaxError ||
      err.status === 400 ||
      (typeof err.code === "string" && err.code.startsWith("Z_"))
    ) {
      return res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32700, message: "Parse error: invalid JSON or encoded payload." },
        id: null,
      });
    }
    if (err.type === "entity.too.large" || err.status === 413) {
      return res.status(413).json({
        jsonrpc: "2.0",
        error: { code: -32013, message: "Request body exceeds MCP_MAX_BODY_SIZE." },
        id: null,
      });
    }
    return next(err);
  });

  return router;
}

module.exports = { createMcpRouter };
