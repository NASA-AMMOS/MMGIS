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

function buildServerInstructions(visibleTools = [], cfg = {}) {
  const names = new Set(visibleTools.map((t) => t.name));
  const hasAny = (...list) => list.some((n) => names.has(n));
  const hasPrefix = (prefix) => visibleTools.some((t) => t.name.startsWith(prefix));
  const hasMutating = visibleTools.some((t) => t.mutating && t.name !== "shorten_url");

  const lines = [
    "MMGIS (Multi-Mission Geographic Information System) manages planetary and Earth GIS missions, each backed by a versioned JSON configuration containing map settings, tools, and a nested tree of header groups and map layers.",
  ];

  // Scope notes
  const scopeNotes = [];
  if (!hasMutating || cfg.readOnly) {
    scopeNotes.push(
      "- Access mode: read-only for this session (only non-mutating inspection tools are available)."
    );
  }
  if (Array.isArray(cfg.allowedMissions) && cfg.allowedMissions.length > 0) {
    scopeNotes.push(
      `- Mission scope ceiling: this endpoint is restricted to mission(s): ${cfg.allowedMissions.join(", ")}.`
    );
  }
  if (scopeNotes.length > 0) {
    lines.push("", ...scopeNotes);
  }

  // Data sources & URL conventions — only for tool families visible to this caller
  const dataLines = [];
  if (
    hasAny(
      "list_geodatasets",
      "search_geodataset",
      "inspect_geodataset",
      "validate_geodataset",
      "intersect_geodataset",
      "aggregate_geodataset",
      "create_geodataset",
      "append_geodataset"
    )
  ) {
    const inspectNames = ["inspect_geodataset", "validate_geodataset"].filter((n) =>
      names.has(n)
    );
    const queryNames = [
      "search_geodataset",
      "intersect_geodataset",
      "aggregate_geodataset",
    ].filter((n) => names.has(n));
    const paramHints = [];
    if (inspectNames.length > 0) paramHints.push(`${inspectNames.join(" and ")} take 'name'`);
    if (queryNames.length > 0) paramHints.push(`${queryNames.join(", ")} take 'layer'`);
    dataLines.push(
      `- GeoDatasets (hosted PostGIS vector tables): wire in vector layer JSON as url: "geodatasets:<name>" (or bare <name> paired with sourceType: "geodataset"). Pass the bare <name> (without 'geodatasets:') to *_geodataset tools.${
        paramHints.length > 0 ? ` Note: ${paramHints.join("; ")}.` : ""
      }`
    );
  }

  if (hasAny("list_datasets", "search_dataset", "recreate_dataset")) {
    const dsTools = ["list_datasets", "search_dataset", "recreate_dataset"].filter((n) =>
      names.has(n)
    );
    dataLines.push(
      `- Datasets (hosted tabular CSV/key-value tables): wire onto vector layers via variables.datasetLinks[].dataset using the bare <name> (there is NO 'datasets:' URL prefix); available tools: ${dsTools.join(", ")}.`
    );
  }

  const hasStacRead = hasAny("list_stac_collections", "search_stac_items", "get_stac_item");
  const hasStacWrite = hasAny(
    "create_stac_collection",
    "update_stac_collection",
    "delete_stac_collection",
    "upsert_stac_items",
    "delete_stac_item"
  );
  if (hasStacRead || hasStacWrite) {
    const stacParts = [
      'wire imagery/mosaic layers via url: "stac-collection:<id>" or bare <id> with sourceType: "stac-collection" (and on data layers, demtileurl may also hold a bare STAC collection ID)',
    ];
    if (hasStacRead) {
      stacParts.push("use list_stac_collections, search_stac_items, and get_stac_item to inspect collections/items");
    }
    if (hasStacWrite) {
      stacParts.push("use create_stac_collection / upsert_stac_items to register new collections and COG items");
    }
    dataLines.push(`- STAC collections: ${stacParts.join("; ")}.`);
  }

  const hasRasterOrTileTools = hasAny(
    "inspect_raster_metadata",
    "get_raster_minmax",
    "get_raster_bands",
    "sample_raster_points",
    "get_elevation_profile",
    "inspect_raster_stats",
    "sample_slope_aspect",
    "inspect_tile_pyramid",
    "query_tileset_times"
  );
  const hasMissionFiles = names.has("list_mission_files");
  if (hasMissionFiles || hasRasterOrTileTools || hasAny("list_layers", "get_layer")) {
    const fileParts = [
      'in layer configs, relative paths resolve against the mission folder (e.g. "Layers/dem.tif")',
    ];
    if (hasRasterOrTileTools) {
      fileParts.push(
        'in raster/tile inspection tools, always pass paths starting with "/Missions/<Mission>/..."'
      );
    }
    if (hasMissionFiles) {
      fileParts.push(
        'use list_mission_files (pass recursive=true with extensions or pattern like "tilemapresource.xml" for flat file lists) to discover mission files on disk'
      );
    }
    dataLines.push(`- Flat mission files (GeoTIFFs, DEMs, tile pyramids, static GeoJSON): ${fileParts.join("; ")}.`);
  }

  if (dataLines.length > 0) {
    lines.push("", "Data sources & URL conventions:", ...dataLines);
  }

  // Recommended workflow — only for visible tools
  const workflowLines = [];
  if (names.has("whoami")) {
    workflowLines.push(
      "- Call whoami first if you need to check your resolved identity, effective capabilities, or active MCP ceilings."
    );
  }
  if (names.has("describe_config_options")) {
    workflowLines.push(
      "- Call describe_config_options to discover valid mission tab, tool, layer-attachment, component, and per-layertype ('layertype:<typeId>') field paths, types, bounds, and defaults instead of guessing."
    );
  }
  if (
    names.has("get_mission_config") &&
    hasAny("get_mission_summary", "list_layers", "get_layer")
  ) {
    const readChain = ["list_missions", "get_mission_summary", "list_layers", "get_layer"].filter(
      (n) => names.has(n)
    );
    workflowLines.push(
      `- Prefer progressive reads (${readChain.join(" -> ")}) over get_mission_config, since full mission configs can be 100+ KB.`
    );
  }
  if (hasAny("add_layer", "move_layer", "batch_layer_edits")) {
    workflowLines.push(
      '- Use dot-separated header names for placement.path (e.g. "Imagery.Basemaps").'
    );
  }
  if (
    hasAny(
      "add_layer",
      "update_layer",
      "move_layer",
      "remove_layer",
      "batch_layer_edits",
      "upsert_mission_config",
      "update_initial_view"
    )
  ) {
    workflowLines.push(
      "- For config/layer writes, read the mission's numeric version from get_mission_summary, list_layers, get_layer, or a prior write response, and pass it as expectedVersion to prevent lost updates. Pass dryRun: true to validate and preview changes before saving."
    );
  }
  if (names.has("rollback_mission_config")) {
    workflowLines.push(
      "- Historical rollbacks (rollback_mission_config) append a new version and preserve history."
    );
  }
  if (names.has("shorten_url")) {
    workflowLines.push(
      '- shorten_url returns a bare short code in body.url; open it in MMGIS as "/?s=<code>".'
    );
  }

  const backendNotes = [];
  if (
    hasAny(
      "inspect_raster_metadata",
      "get_raster_minmax",
      "get_raster_bands",
      "sample_raster_points",
      "get_elevation_profile",
      "inspect_raster_stats",
      "sample_slope_aspect",
      "proj4_to_wkt"
    )
  ) {
    backendNotes.push(
      "raster tools and proj4_to_wkt require Python/GDAL (osgeo) on the server (transform_coordinates runs in pure JS)"
    );
  }
  if (hasPrefix("spice_")) {
    backendNotes.push("SPICE tools require SPICE kernels/SpiceyPy");
  }
  if (hasPrefix("titiler_pgstac_")) {
    backendNotes.push("TiTiler / TiTiler-pgSTAC tools query the adjacent TiTiler services");
  } else if (hasPrefix("titiler_")) {
    backendNotes.push("TiTiler tools query the adjacent TiTiler service");
  }
  if (backendNotes.length > 0) {
    workflowLines.push(`- Backend notes: ${backendNotes.join("; ")}.`);
  }

  if (hasAny("search_docs", "list_docs", "read_doc")) {
    workflowLines.push(
      "- Live MMGIS documentation: call search_docs({ query, folder?, limit? }) for targeted questions, list_docs({}) to browse top-level categories, and read_doc({ path, heading? }) to read pages or sections. Quick reference resources and prompts are also available via resources/list and prompts/list."
    );
  }

  if (workflowLines.length > 0) {
    lines.push("", "Recommended workflow:", ...workflowLines);
  }

  return lines.join("\n");
}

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

        // Filter tools per caller under both MMGIS policy and MCP ceiling before
        // constructing instructions so initialize.instructions only describes tools
        // and workflows this caller can actually invoke.
        const visibleTools = allTools.filter((tool) => {
          if (typeof tool.isEnabled === "function" && !tool.isEnabled()) return false;
          return mcpPolicy.canListTool(req.principal, tool, cfg);
        });

        const instance = mcpPolicy.resolveInstanceInfo();
        const instanceParts = [];
        if (instance.siteName) instanceParts.push(instance.siteName);
        if (instance.externalUrl) instanceParts.push(`(${instance.externalUrl})`);
        const baseInstructions = buildServerInstructions(visibleTools, cfg);
        const instructions =
          instanceParts.length > 0
            ? `MMGIS Instance: ${instanceParts.join(" ")}\n\n${baseInstructions}`
            : baseInstructions;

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

        const registeredToolNames = new Set();
        for (const tool of visibleTools) {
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

module.exports = { createMcpRouter, buildServerInstructions };
