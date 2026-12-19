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

function hasForbiddenKeys(val, depth = 0) {
  if (!val || typeof val !== "object") return false;
  if (depth > 25) return true;
  if (Array.isArray(val)) return val.some((item) => hasForbiddenKeys(item, depth + 1));
  for (const key of Object.keys(val)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenKeys(val[key], depth + 1)) return true;
  }
  return false;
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

function buildBuiltinTools() {
  return [
    {
      name: "whoami",
      description:
        "Inspect the caller's resolved MMGIS identity, held MMGIS capabilities, and active MCP server ceilings (readOnly, allowedMissions, allowedCapabilities). Useful for diagnosing why a tool or mission is unavailable.",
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
        const effectiveCapabilities = heldCaps.filter((c) => allowedSet.has(c));
        return {
          status: 200,
          body: {
            status: "success",
            identity: {
              authenticated: Boolean(p.authenticated),
              kind: p.kind || "anonymous",
              authSource: mcpPolicy.resolveRequestAuthSource(req),
              username: p.username || null,
              provider: p.provider || null,
              subject: p.subject || null,
              linkedUser: p.kind === "user" && p.userId != null,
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
  ];
}

function slugifyPluginPrefix(plugin) {
  const raw = String(plugin.manifest?.aliases?.[0] || plugin.name || "plugin")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return raw || "plugin";
}

function loadPluginMcpTools(plugin, z, helpers) {
  const toolsRel = plugin.manifest?.mcp?.tools;
  if (typeof toolsRel !== "string" || !toolsRel.trim()) return [];

  const pluginRoot = path.resolve(plugin.pluginPath);
  const resolved = path.resolve(pluginRoot, toolsRel);
  if (resolved !== pluginRoot && !resolved.startsWith(pluginRoot + path.sep)) {
    logger(
      "error",
      `MCP tool path '${toolsRel}' escapes plugin directory for backend '${plugin.name}' — skipping`,
      "Mcp"
    );
    return [];
  }

  let mod;
  try {
    mod = require(resolved);
  } catch (err) {
    logger(
      "error",
      `Failed to load MCP tools from '${resolved}' for backend '${plugin.name}': ${err.message}`,
      "Mcp"
    );
    return [];
  }

  const builder = typeof mod === "function" ? mod : mod?.buildMcpTools;
  if (typeof builder !== "function") {
    logger(
      "error",
      `MCP tools module '${resolved}' for backend '${plugin.name}' must export a function — skipping`,
      "Mcp"
    );
    return [];
  }

  const rawTools = builder(z, helpers) || [];
  if (!Array.isArray(rawTools)) return [];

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
    if (!plugin.manifest?.mcp?.tools) continue;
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

  if (hasForbiddenKeys(args)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: "failure",
            code: "invalid_arguments",
            message: "Tool arguments contain forbidden object keys.",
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
