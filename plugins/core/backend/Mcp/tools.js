// Pattern A MCP tool discovery, declaration validation, and execution runner.
// Any backend plugin (core or external under plugins/<container>/backend/<Name>/)
// advertises MCP tools by adding `"mcp": { "tools": "./mcpTools.js" }` in its
// plugin.json and exporting `function buildMcpTools(z, { invokeRouter, mcpPolicy })`.
// Every contributed tool MUST declare an MMGIS capability from API/permissions/policy.js
// and a mutating boolean; assertToolDeclarations() enforces this on every load.
const path = require("node:path");
const policy = require("../../../../API/permissions/policy");
const logger = require("../../../../API/logger");
const { discoverPlugins } = require("../../../../API/pluginDiscovery");
const mcpPolicy = require("./policy");
const { invokeRouter } = require("./invokeRouter");
const { listDocs, searchDocs, readDoc } = require("./docsIndex");

const PLUGINS_ROOT = path.resolve(__dirname, "../../..");
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function principalLabel(principal) {
  if (!principal) return "unknown";
  return (
    principal.username ||
    (principal.provider && principal.subject
      ? `${principal.provider}:${principal.subject}`
      : principal.kind || "unknown")
  );
}

const MAX_TOOL_ARG_DEPTH = 64;

function inspectToolArgs(val, depth = 0) {
  if (!val || typeof val !== "object") return null;
  if (depth > MAX_TOOL_ARG_DEPTH) return "depth";
  if (Array.isArray(val)) {
    for (const item of val) {
      const issue = inspectToolArgs(item, depth + 1);
      if (issue) return issue;
    }
    return null;
  }
  for (const key of Object.keys(val)) {
    if (FORBIDDEN_KEYS.has(key)) return "forbidden";
    const issue = inspectToolArgs(val[key], depth + 1);
    if (issue) return issue;
  }
  return null;
}

function extractMissionsFromArgs(tool, args) {
  if (!tool.missionArg) return [];
  if (typeof tool.missionArg === "function") {
    const res = tool.missionArg(args || {});
    if (Array.isArray(res)) return res.filter((m) => m != null && String(m) !== "").map(String);
    return res != null && String(res) !== "" ? [String(res)] : [];
  }
  const val = args ? args[tool.missionArg] : undefined;
  return val != null && String(val) !== "" ? [String(val)] : [];
}

function extractMissionFromArgs(tool, args) {
  const list = extractMissionsFromArgs(tool, args);
  return list.length > 0 ? list[0] : null;
}

function buildBuiltinTools(z) {
  return [
    {
      name: "whoami",
      description:
        "Inspect this MMGIS instance's identity (siteName, serverName, externalUrl), the caller's resolved MMGIS identity, held MMGIS capabilities, and active MCP server ceilings (readOnly, allowedMissions, allowedCapabilities). Useful for confirming which MMGIS instance you are connected to and diagnosing why a tool or mission is unavailable.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit", "mission.layer.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, { req, cfg }) {
        const p = req.principal || {};
        const heldCaps = policy.capabilitiesOf(p);
        const allowedSet = new Set(cfg.allowedCapabilities || []);
        const readOnlyCapSet = new Set([
          ...(policy.READ_CAPABILITIES || []),
          "mission.files.list",
        ]);
        const effectiveCapabilities = heldCaps.filter(
          (c) => allowedSet.has(c) && (!cfg.readOnly || readOnlyCapSet.has(c))
        );
        const instance = mcpPolicy.resolveInstanceInfo();
        let tokenMissions = null;
        if (Array.isArray(p.token?.missions)) {
          try {
            const missionsMod = require("../../../../API/permissions/missions");
            const resolved = await missionsMod.namesForUUIDs(p.token.missions);
            tokenMissions =
              Array.isArray(resolved) && resolved.length > 0
                ? resolved
                : p.token.missions;
          } catch (_) {
            tokenMissions = p.token.missions;
          }
        }
        return {
          status: 200,
          body: {
            status: "success",
            instance,
            identity: {
              authenticated: Boolean(p.authenticated),
              kind: p.kind || "anonymous",
              authSource: mcpPolicy.resolveRequestAuthSource(req),
              username: p.username || null,
              provider: p.provider || null,
              subject: p.subject || null,
              linkedUser: p.kind === "user" && p.userId != null,
              mcpOnly: Boolean(p.token && p.token.mcpOnly),
              tokenMissions,
            },
            capabilities: heldCaps,
            effectiveCapabilities,
            mcpCeiling: {
              readOnly: cfg.readOnly,
              allowedCapabilities: cfg.allowedCapabilities,
              allowedMissions: cfg.allowedMissions,
              allowedAuthProviders: cfg.allowedAuthProviders,
            },
          },
        };
      },
    },
    {
      name: "list_docs",
      description:
        "Browse MMGIS documentation dynamically indexed from docs/pages/ and plugins/*/*/README.md. Call with no arguments to get a compact top-level tree of categories and section folders with doc counts, then pass 'folder' (any category title, section folder, or slug prefix such as 'Getting Started', 'Setup', 'CoreConcepts', 'Configure/AdminUI/Managers', or 'tools') to drill down to its pages. Pass includeAll: true only if you need the full flat list.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit", "mission.layer.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        folder: z
          .string()
          .optional()
          .describe("Optional category title, folder path, or slug prefix to drill into (e.g. 'Getting Started', 'Setup', 'CoreConcepts', 'Configure/AdminUI/Managers', 'tools'). Omit to get the compact top-level tree."),
        includeAll: z
          .boolean()
          .optional()
          .describe("When true with no folder, return the full flat list of all documentation pages instead of the compact top-level tree (default false)."),
      },
      async execute(args) {
        return {
          status: 200,
          body: {
            status: "success",
            ...listDocs({
              folder: args?.folder,
              includeAll: args?.includeAll === true,
            }),
          },
        };
      },
    },
    {
      name: "search_docs",
      description:
        "Full-text BM25 search across all MMGIS Markdown documentation (docs/pages/ and plugins/*/*/README.md) by keyword or natural-language query. Returns ranked pages with matched headings, snippets, paths, and slugs to pass to read_doc.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit", "mission.layer.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(300)
          .describe("Keyword or phrase to search for across MMGIS docs (max 300 chars)."),
        folder: z
          .string()
          .optional()
          .describe("Optional category, folder, or slug prefix to narrow the search (e.g. 'Setup', 'CoreConcepts', 'Configure')."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(25)
          .optional()
          .describe("Maximum number of results to return (default 10, max 25)."),
      },
      async execute(args) {
        return {
          status: 200,
          body: {
            status: "success",
            ...searchDocs({
              query: args?.query,
              folder: args?.folder,
              limit: args?.limit,
            }),
          },
        };
      },
    },
    {
      name: "read_doc",
      description:
        "Read an MMGIS documentation page (from docs/pages/ or plugin READMEs) by relative path (e.g. 'Setup/ENVs/ENVs.md'), Starlight slug (e.g. 'setup/envs'), or mmgis://docs/<slug> URI. Pass an optional 'heading' (or '#anchor') to read just that section of a large document, and inspect the returned headings list to navigate.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit", "mission.layer.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        path: z
          .string()
          .min(1)
          .describe("Relative path under docs/pages/ (e.g. 'Setup/ENVs/ENVs.md') or slug (e.g. 'setup/envs')."),
        heading: z
          .string()
          .optional()
          .describe("Optional heading text (exact or substring) to slice and return only that section."),
        maxChars: z
          .number()
          .int()
          .min(500)
          .max(60000)
          .optional()
          .describe("Optional character limit (default 24000, max 60000)."),
      },
      async execute(args) {
        const result = readDoc({
          path: args?.path,
          heading: args?.heading,
          maxChars: args?.maxChars,
        });
        if (!result.found) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: result.error,
              ...(result.headings ? { headings: result.headings } : {}),
            },
          };
        }
        return {
          status: 200,
          body: {
            status: "success",
            ...result,
          },
        };
      },
    },
    {
      name: "list_mission_files",
      description:
        "Stream-list files and directories under '/Missions/<mission>/' (MCP-only, metadata only: path, url, size, mtime). Enforces MCP_MISSION_FILES_ALLOWED_EXTENSIONS when set, stops at limit/scan/time budgets, and auto-skips TMS tile pyramids while surfacing tilemapResourceUrl (use inspect_tile_pyramid for details). Pass recursive=true with extensions (e.g. ['.tif','.cog']) or pattern (e.g. 'tilemapresource.xml') for a flat list of matching files only. Requires superadmin 'mission.files.list' capability (off by default in MCP_ALLOWED_CAPABILITIES).",
      capability: "mission.files.list",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name (folder under /Missions/)"),
        path: z
          .string()
          .optional()
          .describe("Optional mission-relative subdirectory (e.g. 'Layers/COGs')"),
        recursive: z
          .boolean()
          .optional()
          .describe("Recurse into subdirectories (default false; auto-skips TMS tile pyramids)"),
        maxDepth: z
          .number()
          .int()
          .min(0)
          .max(4)
          .optional()
          .describe("Max recursion depth when recursive=true (default 2, max 4)"),
        extensions: z
          .array(z.string().min(1))
          .optional()
          .describe(
            "Optional file extension filter (e.g. ['.tif', '.cog']); intersected with MCP_MISSION_FILES_ALLOWED_EXTENSIONS if set"
          ),
        pattern: z
          .string()
          .max(128)
          .optional()
          .describe(
            "Optional case-insensitive filename/path filter: supports '*' and '?' globs (e.g. '*jezero*.tif') or plain substring match"
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe("Max entries to return (default 100, max 500)"),
      },
      async execute(args, { req }) {
        const missionsMod = require("../../../../API/permissions/missions");
        const { listMissionFiles } = require("../Utils/missionFiles");
        const cleanMission = typeof args.mission === "string" ? args.mission.trim() : "";
        if (
          !cleanMission ||
          cleanMission === "." ||
          cleanMission === ".." ||
          /[\\/\0]/.test(cleanMission)
        ) {
          return {
            status: 400,
            body: { status: "failure", message: "Invalid mission name." },
          };
        }
        const missionUuid = await missionsMod.uuidForName(cleanMission);
        const allowed = policy.can(req.principal, "mission.files.list", {
          mission: missionUuid || "__unknown_mission__",
        });
        if (!allowed) {
          return {
            status: 403,
            body: { status: "failure", message: "Unauthorized" },
          };
        }
        if (!missionUuid) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Mission not found: '${cleanMission}'.`,
            },
          };
        }
        const result = await listMissionFiles({
          mission: cleanMission,
          subpath: args.path || "",
          recursive: Boolean(args.recursive),
          maxDepth: args.maxDepth,
          extensions: Array.isArray(args.extensions) ? args.extensions : null,
          pattern: args.pattern || null,
          limit: args.limit,
        });
        const httpStatus = result.httpStatus || 200;
        const { httpStatus: _omit, ...payload } = result;
        return {
          status: httpStatus,
          body: payload,
        };
      },
    },
  ];
}

function slugifyPluginPrefix(plugin) {
  const raw = String(plugin.manifest?.aliases?.[0] || plugin.name || "plugin")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return raw || "plugin";
}

function resolvePluginModule(plugin, relPath, kind) {
  const pluginRoot = path.resolve(plugin.pluginPath);
  const resolved = path.resolve(pluginRoot, relPath);
  if (resolved !== pluginRoot && !resolved.startsWith(pluginRoot + path.sep)) {
    logger(
      "error",
      `MCP ${kind} path '${relPath}' escapes plugin directory for backend '${plugin.name}' — skipping`,
      "Mcp"
    );
    return null;
  }
  try {
    return { resolved, mod: require(resolved) };
  } catch (err) {
    logger(
      "error",
      `Failed to load MCP ${kind} from '${resolved}' for backend '${plugin.name}': ${err.message}`,
      "Mcp"
    );
    return null;
  }
}

function defaultRouterKeyForPlugin(plugin) {
  const explicit = plugin.manifest?.mcp?.routerKey;
  if (typeof explicit === "string" && explicit.trim()) return explicit.trim();
  const alias = plugin.manifest?.aliases?.[0] || plugin.name || "";
  return String(alias).toLowerCase();
}

function compileRouteMcpTool(entry, routerKey, defaultRouter, baseUrl, z, helpers) {
  const mcpSpec = entry.surfaces?.mcp;
  if (!mcpSpec || typeof mcpSpec !== "object") return null;

  const mutating =
    mcpSpec.mutating !== undefined
      ? Boolean(mcpSpec.mutating)
      : entry.method !== "GET";

  const annotations = mcpSpec.annotations || {
    readOnlyHint: !mutating,
    destructiveHint: false,
    idempotentHint: !mutating,
    openWorldHint: false,
  };

  const inputSchema =
    typeof mcpSpec.inputSchema === "function"
      ? mcpSpec.inputSchema(z)
      : mcpSpec.inputSchema || {};

  const capability = mcpSpec.capability || entry.capability;

  return {
    name: mcpSpec.name,
    description: mcpSpec.description,
    capability,
    ...(mcpSpec.orCapabilities ? { orCapabilities: mcpSpec.orCapabilities } : {}),
    ...(typeof mcpSpec.isEnabled === "function" ? { isEnabled: mcpSpec.isEnabled } : {}),
    mutating,
    missionArg: mcpSpec.missionArg !== undefined ? mcpSpec.missionArg : null,
    annotations,
    inputSchema,
    async execute(args, ctx) {
      const injectedRouter =
        routerKey === "config"
          ? ctx.configRouter
          : ctx.routers && ctx.routers[routerKey];
      const targetRouter = injectedRouter || defaultRouter;

      if (typeof mcpSpec.execute === "function") {
        return mcpSpec.execute(args, {
          ...ctx,
          router: targetRouter,
          hasInjectedRouter: Boolean(injectedRouter),
          baseUrl,
          invokeRouter: helpers.invokeRouter,
          mcpPolicy: helpers.mcpPolicy,
        });
      }

      if (typeof mcpSpec.beforeExecute === "function") {
        const early = await mcpSpec.beforeExecute(args, {
          ...ctx,
          router: targetRouter,
          hasInjectedRouter: Boolean(injectedRouter),
          baseUrl,
          invokeRouter: helpers.invokeRouter,
          mcpPolicy: helpers.mcpPolicy,
        });
        if (early) return early;
      }

      if (!targetRouter) {
        return {
          status: 503,
          body: {
            status: "failure",
            code: `${routerKey}_unavailable`,
            message: `Backend router '${routerKey}' is not mounted.`,
          },
        };
      }

      const reqSpec =
        typeof mcpSpec.toRequest === "function"
          ? mcpSpec.toRequest(args, ctx)
          : entry.method === "GET"
          ? { query: args || {} }
          : { body: args || {} };

      if (reqSpec && reqSpec.errorResponse) {
        return reqSpec.errorResponse;
      }

      const res = await helpers.invokeRouter(targetRouter, {
        method: reqSpec.method || entry.method,
        path: reqSpec.path || entry.path,
        baseUrl: reqSpec.baseUrl || baseUrl,
        query: reqSpec.query,
        body: reqSpec.body,
        sourceReq: ctx.req,
      });

      if (typeof mcpSpec.formatResult === "function") {
        return mcpSpec.formatResult(res, args, {
          ...ctx,
          router: targetRouter,
          hasInjectedRouter: Boolean(injectedRouter),
          baseUrl,
          invokeRouter: helpers.invokeRouter,
          mcpPolicy: helpers.mcpPolicy,
        });
      }
      return res;
    },
  };
}

function loadPluginMcpTools(plugin, z, helpers) {
  const mcpManifest = plugin.manifest?.mcp;
  if (!mcpManifest || typeof mcpManifest !== "object") return [];

  const rawTools = [];
  const routerKey = defaultRouterKeyForPlugin(plugin);
  const baseUrl =
    mcpManifest.baseUrl ||
    (routerKey === "config" ? "/api/configure" : `/api/${routerKey}`);

  // 1) Co-located route surface descriptors registered via API/routeBuilder.js (defineRoute)
  const routeEntries = Array.isArray(mcpManifest.routes)
    ? mcpManifest.routes
    : typeof mcpManifest.routes === "string" && mcpManifest.routes.trim()
    ? [mcpManifest.routes]
    : [];

  for (const relRoute of routeEntries) {
    const loaded = resolvePluginModule(plugin, relRoute, "routes");
    if (!loaded) continue;
    const defaultRouter =
      typeof loaded.mod === "function" ? loaded.mod : loaded.mod?.router || null;
    const meta =
      loaded.mod?._routeMetadata || loaded.mod?.router?._routeMetadata || [];
    if (!Array.isArray(meta)) continue;
    for (const entry of meta) {
      const compiled = compileRouteMcpTool(
        entry,
        routerKey,
        defaultRouter,
        baseUrl,
        z,
        helpers
      );
      if (compiled) rawTools.push(compiled);
    }
  }

  // 2) Composite MCP tool builders (e.g. multi-step tree/diff/metaconfig tools)
  const toolsRel = mcpManifest.tools;
  if (typeof toolsRel === "string" && toolsRel.trim()) {
    const loaded = resolvePluginModule(plugin, toolsRel, "tools");
    if (loaded) {
      const builder =
        typeof loaded.mod === "function" ? loaded.mod : loaded.mod?.buildMcpTools;
      if (typeof builder !== "function") {
        logger(
          "error",
          `MCP tools module '${loaded.resolved}' for backend '${plugin.name}' must export a function — skipping`,
          "Mcp"
        );
      } else {
        const built = builder(z, helpers) || [];
        if (Array.isArray(built)) rawTools.push(...built);
      }
    }
  }

  const isCore = plugin.manifest?.tier === "core" || plugin.container === "core";
  const prefix = slugifyPluginPrefix(plugin);

  return rawTools.map((tool) => {
    const name =
      isCore || !tool.name || tool.name.startsWith(`${prefix}_`)
        ? tool.name
        : `${prefix}_${tool.name}`;
    return {
      ...tool,
      name,
      pluginId: plugin.manifest?.id || plugin.name,
    };
  });
}

function buildToolDefinitions(z, options = {}) {
  const pluginsRoot = options.pluginsRoot || PLUGINS_ROOT;
  const helpers = { invokeRouter, mcpPolicy };
  const tools = buildBuiltinTools(z);

  const backends = discoverPlugins(pluginsRoot, "backend", "plugin.json", {
    loggerCategory: "Mcp",
  });
  for (const plugin of backends) {
    if (!plugin.manifest?.mcp) continue;
    const contributed = loadPluginMcpTools(plugin, z, helpers);
    tools.push(...contributed);
  }

  return tools;
}

function assertToolDeclarations(tools) {
  const seen = new Set();
  for (const t of tools) {
    if (!t.name || !t.capability || typeof t.mutating !== "boolean") {
      throw new Error(
        `MCP tool '${t.name || "<unnamed>"}' must declare name, capability, and mutating.`
      );
    }
    if (seen.has(t.name)) {
      throw new Error(`Duplicate MCP tool name '${t.name}'.`);
    }
    seen.add(t.name);
    const allCaps = [t.capability].concat(t.orCapabilities || []);
    for (const cap of allCaps) {
      if (!policy.CAPABILITIES[cap]) {
        throw new Error(
          `MCP tool '${t.name}' declares unknown MMGIS capability '${cap}'.`
        );
      }
    }
  }
}

async function runTool(
  tool,
  args,
  { req, cfg, configRouter, routers, validateConfig }
) {
  const principal = req.principal;
  const actor = principalLabel(principal);
  const missions = extractMissionsFromArgs(tool, args);
  const mission = missions[0] || null;

  const argIssue = inspectToolArgs(args);
  if (argIssue) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "invalid_arguments",
            message:
              argIssue === "depth"
                ? `Tool arguments exceed maximum nesting depth (${MAX_TOOL_ARG_DEPTH}).`
                : "Tool arguments contain forbidden object keys.",
          }),
        },
      ],
    };
  }

  if (!mcpPolicy.isToolAllowedByCeiling(tool, cfg)) {
    logger(
      "warn",
      `MCP ceiling denied tool=${tool.name} actor=${actor} readOnly=${cfg.readOnly}`,
      "Mcp",
      req
    );
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "mcp_ceiling_denied",
            message: cfg.readOnly && tool.mutating
              ? "MCP server is in read-only mode (MCP_READ_ONLY=true)."
              : `Tool '${tool.name}' is not allowed by MCP_ALLOWED_CAPABILITIES.`,
          }),
        },
      ],
    };
  }

  for (const m of missions) {
    if (!mcpPolicy.isMissionAllowedByCeiling(m, cfg)) {
      logger(
        "warn",
        `MCP mission ceiling denied tool=${tool.name} mission=${m} actor=${actor}`,
        "Mcp",
        req
      );
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              status: "failure",
              code: "mcp_mission_denied",
              message: `Mission '${m}' is not permitted by MCP_ALLOWED_MISSIONS.`,
            }),
          },
        ],
      };
    }
  }

  let res;
  try {
    res = await tool.execute(args || {}, {
      req,
      cfg,
      mcpPolicy,
      configRouter,
      routers: routers || {},
      validateConfig,
    });
  } catch (err) {
    logger(
      "error",
      `MCP tool=${tool.name} actor=${actor} mission=${mission || "-"} unhandled error: ${err && err.message ? err.message : err}`,
      "Mcp",
      req
    );
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "tool_execution_error",
            message: "Internal error while executing MCP tool.",
          }),
        },
      ],
    };
  }

  const isError = Boolean(
    res.status >= 400 ||
      (res.body && typeof res.body === "object" && (res.body.status === "failure" || res.body.error === true))
  );
  logger(
    isError ? "warn" : "info",
    `MCP tool=${tool.name} actor=${actor} mission=${mission || "-"} status=${res.status}`,
    "Mcp",
    req
  );

  return {
    isError,
    content: [
      {
        type: "text",
        text: JSON.stringify(res.body !== undefined ? res.body : { status: res.status }),
      },
    ],
  };
}

module.exports = {
  buildToolDefinitions,
  assertToolDeclarations,
  runTool,
  extractMissionFromArgs,
  extractMissionsFromArgs,
};
