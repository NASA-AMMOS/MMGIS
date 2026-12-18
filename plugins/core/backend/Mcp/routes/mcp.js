const express = require("express");
const rateLimit = require("express-rate-limit");
const { authorize } = require("../../../../../API/permissions/authorize");
const siteAccess = require("../../../../../API/permissions/siteAccess");
const { isOriginAllowed, getRequestHost } = require("../../../../../API/origin");
const logger = require("../../../../../API/logger");
const mcpPolicy = require("../policy");
const {
  buildToolDefinitions,
  assertToolDeclarations,
  runTool,
} = require("../tools");

let sdkPromise = null;
async function loadMcpDeps() {
  if (!sdkPromise) {
    sdkPromise = Promise.all([
      import("@modelcontextprotocol/sdk/server/mcp.js"),
      import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
      import("zod"),
    ]).then(([mcpMod, httpMod, zodMod]) => ({
      McpServer: mcpMod.McpServer,
      StreamableHTTPServerTransport: httpMod.StreamableHTTPServerTransport,
      z: zodMod.z || zodMod.default || zodMod,
    }));
  }
  return sdkPromise;
}

function createMcpRouter(options = {}) {
  const router = express.Router();
  const getCfg = () => options.config || mcpPolicy.config();
  const initialCfg = getCfg();

  // Origin check (prevents DNS rebinding / cross-origin browser calls to /api/mcp).
  router.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin, getRequestHost(req))) {
      return res.status(403).json({
        jsonrpc: "2.0",
        error: { code: -32003, message: "Origin not allowed." },
        id: null,
      });
    }
    next();
  });

  // Rate limit + tight JSON body size (never inherit /api/configure's 500mb limit).
  if (!options.disableRateLimit) {
    router.use(
      rateLimit({
        windowMs: 60 * 1000,
        max: initialCfg.rateLimitMax,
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
  router.use(express.json({ limit: initialCfg.maxBodySize }));

  // MCP-compliant HTTP 401 when unauthenticated or token is invalid.
  function requireMcpAuth(req, res, next) {
    const principal = req.principal;
    if (!principal || principal.kind === "invalid_token") {
      res.setHeader(
        "WWW-Authenticate",
        'Bearer error="invalid_token", error_description="Authentication required for MMGIS MCP."'
      );
      return res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Invalid or missing authentication." },
        id: null,
      });
    }
    if (!principal.authenticated && !siteAccess.guestsAllowed()) {
      res.setHeader(
        "WWW-Authenticate",
        'Bearer error="unauthorized", error_description="Authentication required for MMGIS MCP."'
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
        'Bearer error="unauthorized", error_description="Authentication method not permitted for MMGIS MCP."'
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
        const { McpServer, StreamableHTTPServerTransport, z } =
          await loadMcpDeps();
        const allTools = buildToolDefinitions(z);
        assertToolDeclarations(allTools);

        server = new McpServer(
          { name: "mmgis-mcp", version: "1.0.0" },
          { capabilities: { tools: {} } }
        );

        // Register only the tools the caller is allowed to see under both
        // MMGIS policy and the MCP ceiling, so tools/list is scoped per caller.
        for (const tool of allTools) {
          if (!mcpPolicy.canListTool(req.principal, tool, cfg)) continue;
          server.registerTool(
            tool.name,
            {
              description: tool.description,
              inputSchema: tool.inputSchema,
            },
            async (args) =>
              runTool(tool, args, {
                req,
                cfg,
                configRouter: options.configRouter,
                validateConfig: options.validateConfig,
              })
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

  // Stateless Streamable HTTP: GET/DELETE are not supported.
  router.get("/", authorize.public("MCP stateless 405 Method Not Allowed"), (_req, res) => {
    res.setHeader("Allow", "POST");
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed; use POST /api/mcp." },
      id: null,
    });
  });

  router.delete("/", authorize.public("MCP stateless 405 Method Not Allowed"), (_req, res) => {
    res.setHeader("Allow", "POST");
    res.status(405).json({
      jsonrpc: "2.0",
      error: { code: -32000, message: "Method not allowed; stateless MCP endpoint." },
      id: null,
    });
  });

  return router;
}

module.exports = { createMcpRouter };
