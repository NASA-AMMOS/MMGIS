// MCP tools contributed by the Config backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.
const fs = require("node:fs");
const path = require("node:path");
const { discoverPlugins } = require("../../../../API/pluginDiscovery");

const PLUGINS_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(PLUGINS_ROOT, "..");
const METACONFIGS_DIR = path.join(REPO_ROOT, "configure", "src", "metaconfigs");

function stripHtml(text) {
  if (typeof text !== "string" || !text) return "";
  const normalized = text.replace(/<br\s*\/?>/gi, "\n");
  let out = "";
  let inTag = false;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === "<") {
      inTag = true;
    } else if (ch === ">") {
      inTag = false;
    } else if (!inTag) {
      out += ch;
    }
  }
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeMetaconfigComponent(comp, section, group) {
  if (!comp || typeof comp !== "object" || !comp.field) return null;
  const desc = stripHtml(comp.description || "");
  const defaultVal =
    comp.default !== undefined
      ? comp.default
      : comp.defaultChecked !== undefined
        ? comp.defaultChecked
        : undefined;
  const itemFields =
    comp.type === "objectarray" && Array.isArray(comp.object) && comp.object.length > 0
      ? comp.object
          .filter((f) => f && typeof f === "object" && f.field)
          .map((f) => ({
            field: f.field,
            ...(f.name ? { name: f.name } : {}),
            ...(f.type ? { type: f.type } : {}),
            ...(f.description ? { description: stripHtml(f.description) } : {}),
          }))
      : null;
  return {
    section,
    ...(group ? { group } : {}),
    field: comp.field,
    ...(comp.name ? { name: comp.name } : {}),
    ...(comp.type ? { type: comp.type } : {}),
    ...(Array.isArray(comp.options) && comp.options.length > 0
      ? { options: comp.options }
      : {}),
    ...(itemFields && itemFields.length > 0 ? { itemFields } : {}),
    ...(comp.min !== undefined ? { min: comp.min } : {}),
    ...(comp.max !== undefined ? { max: comp.max } : {}),
    ...(comp.required ? { required: true } : {}),
    ...(defaultVal !== undefined ? { default: defaultVal } : {}),
    ...(desc ? { description: desc } : {}),
  };
}

function extractMetaconfigOptions(metaObj, section) {
  if (!metaObj || typeof metaObj !== "object") return [];
  const out = [];
  const collectRows = (rows, tabPrefix = "") => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const group = [tabPrefix, row.name].filter(Boolean).join(" / ") || null;
      const comps = Array.isArray(row.components) ? row.components : [];
      for (const comp of comps) {
        const norm = normalizeMetaconfigComponent(comp, section, group);
        if (norm) out.push(norm);
      }
    }
  };
  collectRows(metaObj.rows);
  if (Array.isArray(metaObj.tabs)) {
    for (const tab of metaObj.tabs) {
      if (tab && typeof tab === "object") collectRows(tab.rows, tab.name || "");
    }
  }
  return out;
}

let cachedConfigOptionSections = null;

function loadConfigOptionSections() {
  if (cachedConfigOptionSections) return cachedConfigOptionSections;
  const sections = [];

  // 1. Mission-level tab metaconfigs (configure/src/metaconfigs/tab-*-config.json)
  if (fs.existsSync(METACONFIGS_DIR)) {
    const files = fs
      .readdirSync(METACONFIGS_DIR)
      .filter((f) => /^tab-.*-config\.json$/.test(f))
      .sort();
    for (const f of files) {
      try {
        const id = f.replace(/^tab-/, "").replace(/-config\.json$/, "");
        const parsed = JSON.parse(fs.readFileSync(path.join(METACONFIGS_DIR, f), "utf8"));
        const options = extractMetaconfigOptions(parsed, id);
        sections.push({
          section: id,
          category: "mission",
          appliesTo: "mission",
          title: `Mission ${id} tab`,
          description: `Mission-level configuration options from ${f}.`,
          optionCount: options.length,
          options,
        });
      } catch (_) {
        // Skip unreadable metaconfig
      }
    }
  }

  // 2. Installed tool, layerattachment, and component plugins (core + external)
  const pluginGroups = [
    { kind: "tools", prefix: "tool", category: "tool", appliesTo: "tool" },
    { kind: "layerattachments", prefix: "attachment", category: "layerattachment", appliesTo: "layer" },
    { kind: "components", prefix: "component", category: "component", appliesTo: "component" },
  ];
  for (const { kind, prefix, category, appliesTo } of pluginGroups) {
    const found = discoverPlugins(PLUGINS_ROOT, kind, "plugin.json", {
      loggerCategory: "Mcp",
    });
    for (const p of found) {
      const m = p.manifest || {};
      const name = m.name || p.name;
      const section = `${prefix}:${name}`;
      const options = extractMetaconfigOptions(m.config, section);
      if (options.length === 0 && !m.descriptionFull) continue;
      sections.push({
        section,
        category,
        appliesTo,
        title: name,
        description: stripHtml(m.descriptionFull?.title || m.description || ""),
        ...(m.descriptionFull?.example ? { example: m.descriptionFull.example } : {}),
        optionCount: options.length,
        options,
      });
    }
  }

  // 3. Installed layertype plugins (core + external)
  const layerTypes = discoverPlugins(PLUGINS_ROOT, "layertypes", "plugin.json", {
    loggerCategory: "Mcp",
  });
  const layerTypeSummary = [];
  const perLayerTypeSections = [];
  for (const p of layerTypes) {
    const m = p.manifest || {};
    const typeId = m.typeId || p.name?.toLowerCase();
    if (!typeId) continue;
    layerTypeSummary.push({
      section: "layertypes",
      field: `layer.type=${typeId}`,
      name: m.name || typeId,
      type: "layertype",
      description: stripHtml(m.description || `Installed MMGIS layertype plugin '${typeId}'.`),
    });
    const extra = extractMetaconfigOptions(m.config, `layertype:${typeId}`);
    if (extra.length > 0) {
      perLayerTypeSections.push({
        section: `layertype:${typeId}`,
        category: "layertype",
        appliesTo: "layer",
        title: `${m.name || typeId} layer options`,
        description: stripHtml(m.description || `Metaconfig options for layer type '${typeId}'.`),
        optionCount: extra.length,
        options: extra,
      });
    }
  }
  sections.push({
    section: "layertypes",
    category: "layertype",
    appliesTo: "layer",
    title: "Installed Layer Types",
    description:
      "Summary of dynamically discovered MMGIS layertype plugins. Use 'layertype:<typeId>' sections for detailed per-type options.",
    optionCount: layerTypeSummary.length,
    options: layerTypeSummary,
  });
  for (const sec of perLayerTypeSections) sections.push(sec);

  cachedConfigOptionSections = sections;
  return sections;
}

function discoverInstalledLayerTypes() {
  const found = discoverPlugins(PLUGINS_ROOT, "layertypes", "plugin.json", {
    loggerCategory: "Mcp",
  });
  const ids = found
    .map((p) => p.manifest?.typeId || p.name?.toLowerCase())
    .filter(Boolean);
  return Array.from(new Set(ids)).sort();
}

function getConfigRouter() {
  return require("./routes/configs");
}

function getConfigValidator() {
  return require("./validate");
}

function flattenLayers(layers, parentPath = "", out = []) {
  if (!Array.isArray(layers)) return out;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    const sublayers = Array.isArray(layer.sublayers) ? layer.sublayers : [];
    out.push({
      name: layer.name || null,
      uuid: layer.uuid || null,
      type: layer.type || null,
      path: parentPath || null,
      visibility: Boolean(layer.visibility),
      sublayerCount: sublayers.length,
    });
    if (sublayers.length > 0) {
      const nextPath = parentPath ? `${parentPath}.${layer.name || ""}` : String(layer.name || "");
      flattenLayers(sublayers, nextPath, out);
    }
  }
  return out;
}

function findLayerByUuid(layers, targetUuid, parentPath = "") {
  if (!Array.isArray(layers)) return null;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object") continue;
    if (layer.uuid === targetUuid) {
      return { layer, path: parentPath || null };
    }
    if (Array.isArray(layer.sublayers) && layer.sublayers.length > 0) {
      const nextPath = parentPath ? `${parentPath}.${layer.name || ""}` : String(layer.name || "");
      const found = findLayerByUuid(layer.sublayers, targetUuid, nextPath);
      if (found) return found;
    }
  }
  return null;
}

function extractVersionNumber(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (typeof fullRes.body.version === "number") return fullRes.body.version;
  if (typeof fullRes.body.config?.version === "number") {
    return fullRes.body.config.version;
  }
  return null;
}

function extractConfigObject(fullRes) {
  if (!fullRes || fullRes.status >= 400 || !fullRes.body) return null;
  if (fullRes.body.status === "failure") return null;
  if (fullRes.body.config && typeof fullRes.body.config === "object") {
    return fullRes.body.config;
  }
  if (typeof fullRes.body === "object" && (fullRes.body.msv || fullRes.body.layers)) {
    return fullRes.body;
  }
  return null;
}

function isMissionReadFailure(res) {
  return !res || res.status >= 400 || (res.body && res.body.status === "failure");
}

function normalizeReadFailure(res, mission) {
  if (!res) {
    return {
      status: 404,
      body: { status: "failure", message: `Mission '${mission}' not found.` },
    };
  }
  if (res.status >= 400) return res;
  const msg = res.body?.message || `Mission '${mission}' not found.`;
  return {
    status: /not found/i.test(msg) ? 404 : 400,
    body: { ...(res.body || {}), status: "failure", message: msg },
  };
}

function canonicalJson(val) {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map(canonicalJson).join(",")}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(val[k])}`).join(",")}}`;
}

const FORBIDDEN_MERGE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function deepMergePreview(base, patch) {
  if (!base || typeof base !== "object" || Array.isArray(base)) return patch;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (FORBIDDEN_MERGE_KEYS.has(k)) continue;
    if (
      v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      out[k] &&
      typeof out[k] === "object" &&
      !Array.isArray(out[k])
    ) {
      out[k] = deepMergePreview(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function extractVersionFromWriteResponse(res) {
  if (!res || !res.body || typeof res.body !== "object") return null;
  if (typeof res.body.version === "number") return res.body.version;
  if (typeof res.body.message === "string") {
    const m = res.body.message.match(/versioned\s+(\d+)/i);
    if (m) return Number(m[1]);
  }
  return null;
}

module.exports = function buildConfigMcpTools(z, { invokeRouter, mcpPolicy }) {
  const installedLayerTypes = discoverInstalledLayerTypes();
  const layerTypesDoc =
    installedLayerTypes.length > 0
      ? installedLayerTypes.join(", ")
      : "any installed layertype plugin";
  function resolveRouter(ctx) {
    return ctx.configRouter || ctx.routers?.config || getConfigRouter();
  }

  function resolveValidator(ctx) {
    return ctx.validateConfig || getConfigValidator();
  }

  async function fetchFullMissionConfig(mission, ctx) {
    return invokeRouter(resolveRouter(ctx), {
      method: "GET",
      path: "/get",
      baseUrl: "/api/configure",
      query: { mission, full: "true" },
      sourceReq: ctx.req,
    });
  }

  async function checkExpectedVersion(mission, expectedVersion, ctx) {
    if (expectedVersion === undefined) return null;
    const fullRes = await fetchFullMissionConfig(mission, ctx);
    if (fullRes.status >= 400) return fullRes;
    const currentVersion = extractVersionNumber(fullRes);
    if (currentVersion !== null && currentVersion !== expectedVersion) {
      return {
        status: 409,
        body: {
          status: "failure",
          code: "version_conflict",
          message: `Expected mission '${mission}' to be at version ${expectedVersion}, but current version is ${currentVersion}. Re-read the mission config before retrying.`,
          expectedVersion,
          currentVersion,
        },
      };
    }
    return null;
  }

  async function attachStructuredVersion(res, mission, ctx, extraFields = {}) {
    if (!res || res.status >= 400 || !res.body || res.body.status === "failure") {
      return res;
    }
    let version = extractVersionFromWriteResponse(res);
    if (version === null) {
      const fullRes = await fetchFullMissionConfig(mission, ctx);
      version = extractVersionNumber(fullRes);
    }
    if (typeof res.body === "object") {
      const nextBody = {
        mission,
        ...res.body,
        ...(version !== null ? { version } : {}),
        ...extraFields,
      };
      return { ...res, body: nextBody };
    }
    return res;
  }

  return [
    {
      name: "list_missions",
      description:
        "List MMGIS missions the caller is permitted to view (intersected with MCP_ALLOWED_MISSIONS if configured).",
      capability: "site.view",
      orCapabilities: ["mission.view"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, ctx) {
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/missions",
          baseUrl: "/api/configure",
          sourceReq: ctx.req,
        });
        if (res.status >= 400) return res;
        if (ctx.cfg.allowedMissions !== null && Array.isArray(res.body?.missions)) {
          res.body = {
            ...res.body,
            missions: res.body.missions.filter((m) =>
              ctx.cfg.allowedMissions.includes(m)
            ),
          };
        }
        return res;
      },
    },
    {
      name: "get_mission_summary",
      description:
        "Fetch a compact summary of an MMGIS mission (latest version, initial view/msv, enabled tools, layer counts by type, and top-level headers) without dumping the entire config JSON. Prefer this and list_layers/get_layer over get_mission_config to save context tokens.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const cfgObj = extractConfigObject(fullRes) || {};
        const flat = flattenLayers(cfgObj.layers || []);
        const layerCountsByType = {};
        for (const l of flat) {
          const t = l.type || "unknown";
          layerCountsByType[t] = (layerCountsByType[t] || 0) + 1;
        }
        const tools = Array.isArray(cfgObj.tools)
          ? cfgObj.tools.map((t) => ({ name: t.name, on: t.on !== false }))
          : [];
        const topLevelHeaders = (cfgObj.layers || [])
          .filter((l) => l && l.type === "header")
          .map((l) => ({ name: l.name, uuid: l.uuid }));
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            msv: cfgObj.msv || null,
            look: cfgObj.look
              ? {
                  missionname: cfgObj.look.missionname,
                  pagename: cfgObj.look.pagename,
                }
              : null,
            totalLayers: flat.length,
            layerCountsByType,
            topLevelHeaders,
            tools,
          },
        };
      },
    },
    {
      name: "list_layers",
      description:
        "List layers in an MMGIS mission as a compact flat array of { name, uuid, type, path, visibility, sublayerCount }. Optionally filter by layer type, substring query on name/uuid, or header path prefix.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        type: z
          .string()
          .min(1)
          .optional()
          .describe(`Optional filter by MMGIS layer type (installed: ${layerTypesDoc})`),
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on layer name or UUID"),
        path: z
          .string()
          .optional()
          .describe("Optional dot-separated header path prefix (e.g. 'Imagery' or 'Imagery.Basemaps')"),
      },
      async execute(args, ctx) {
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const cfgObj = extractConfigObject(fullRes) || {};
        let layers = flattenLayers(cfgObj.layers || []);
        if (args.type) {
          layers = layers.filter((l) => l.type === args.type);
        }
        if (args.query) {
          const q = args.query.toLowerCase();
          layers = layers.filter(
            (l) =>
              (l.name && l.name.toLowerCase().includes(q)) ||
              (l.uuid && l.uuid.toLowerCase().includes(q))
          );
        }
        if (args.path) {
          const p = args.path;
          layers = layers.filter(
            (l) => l.path === p || (l.path && l.path.startsWith(`${p}.`))
          );
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            count: layers.length,
            layers,
          },
        };
      },
    },
    {
      name: "get_layer",
      description:
        "Fetch the full JSON definition of a single layer by its UUID in an MMGIS mission, along with its dot-separated header path and current mission config version.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z
          .string()
          .min(1)
          .optional()
          .describe("Layer UUID (from list_layers)"),
        uuid: z
          .string()
          .min(1)
          .optional()
          .describe("Alias for layerUUID"),
      },
      async execute(args, ctx) {
        const targetUuid = args.layerUUID || args.uuid;
        if (!targetUuid) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: "Either 'layerUUID' or 'uuid' is required.",
            },
          };
        }
        const fullRes = await fetchFullMissionConfig(args.mission, ctx);
        if (isMissionReadFailure(fullRes)) {
          return normalizeReadFailure(fullRes, args.mission);
        }
        const cfgObj = extractConfigObject(fullRes) || {};
        const found = findLayerByUuid(cfgObj.layers || [], targetUuid);
        if (!found) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Layer '${targetUuid}' not found in mission '${args.mission}'.`,
            },
          };
        }
        return {
          status: 200,
          body: {
            status: "success",
            mission: args.mission,
            version: extractVersionNumber(fullRes),
            path: found.path,
            layer: found.layer,
          },
        };
      },
    },
    {
      name: "get_mission_config",
      description:
        "Fetch the complete JSON configuration for an MMGIS mission (latest version by default, or a specific version number >= 0). Note: mission configs can be large (100+ KB); prefer get_mission_summary, list_layers, and get_layer when exploring.",
      capability: "mission.view",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        version: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional historical config version number >= 0 (mission admin only; requires mission.config.edit)"),
        full: z
          .boolean()
          .optional()
          .describe("When true, include full metadata wrapper (version, updated, config)"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/get",
          baseUrl: "/api/configure",
          query: {
            mission: args.mission,
            ...(args.version !== undefined ? { version: args.version } : {}),
            ...(args.full ? { full: "true" } : {}),
          },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "list_mission_versions",
      description:
        "List saved configuration versions and timestamps for an MMGIS mission (mission admin only; requires mission.config.edit).",
      capability: "mission.config.edit",
      mutating: false,
      missionArg: "mission",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/versions",
          baseUrl: "/api/configure",
          query: { mission: args.mission },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "describe_config_options",
      description:
        "Inspect MMGIS configuration metaconfig options (field names, types, allowed enum options, min/max bounds, defaults, and descriptions) dynamically discovered from mission tab metaconfigs (home, ui, coordinates, time) and installed tool, layerattachment, component, and layertype plugins. Call with no arguments or section='list' to see all available sections, or pass section and/or query to search.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        section: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Section to inspect: 'list' (default when query omitted), mission tabs ('home', 'ui', 'coordinates', 'time'), 'tool:<Name>', 'attachment:<Name>', 'component:<Name>', or 'layertypes'"
          ),
        query: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional case-insensitive substring filter across field path, name, and description (searches all sections when section is omitted)"
          ),
      },
      async execute(args) {
        const allSections = loadConfigOptionSections();
        const rawSection = args.section ? args.section.trim() : "";
        const q = args.query ? args.query.trim().toLowerCase() : "";

        // Index mode: no section (or 'list') and no query
        if ((!rawSection || rawSection.toLowerCase() === "list") && !q) {
          return {
            status: 200,
            body: {
              status: "success",
              sectionCount: allSections.length,
              sections: allSections.map((s) => ({
                section: s.section,
                category: s.category,
                appliesTo: s.appliesTo,
                title: s.title,
                optionCount: s.optionCount,
                description: s.description,
              })),
            },
          };
        }

        let matchedSections = allSections;
        if (rawSection && rawSection.toLowerCase() !== "list") {
          const target = rawSection.toLowerCase();
          matchedSections = allSections.filter(
            (s) => s.section.toLowerCase() === target
          );
          if (matchedSections.length === 0) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Config option section '${rawSection}' not found. Call describe_config_options with section='list' to see available sections.`,
                availableSections: allSections.map((s) => s.section),
              },
            };
          }
        }

        let options = matchedSections.flatMap((s) => s.options);
        if (q) {
          options = options.filter(
            (o) =>
              (o.field && o.field.toLowerCase().includes(q)) ||
              (o.name && o.name.toLowerCase().includes(q)) ||
              (o.description && o.description.toLowerCase().includes(q)) ||
              (o.section && o.section.toLowerCase().includes(q))
          );
        }

        const single = matchedSections.length === 1 ? matchedSections[0] : null;
        return {
          status: 200,
          body: {
            status: "success",
            ...(single
              ? {
                  section: single.section,
                  category: single.category,
                  appliesTo: single.appliesTo,
                  title: single.title,
                  description: single.description,
                  ...(single.example ? { example: single.example } : {}),
                }
              : { sectionsSearched: matchedSections.length }),
            ...(q ? { query: args.query } : {}),
            count: options.length,
            options,
          },
        };
      },
    },
    {
      name: "validate_mission_config",
      description:
        "Validate a candidate MMGIS mission config JSON object without saving it.",
      capability: "site.view",
      orCapabilities: ["mission.view", "mission.config.edit"],
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        config: z
          .record(z.string(), z.any())
          .describe("Candidate MMGIS mission config JSON object"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/validate",
          baseUrl: "/api/configure",
          body: { config: args.config },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "upsert_mission_config",
      description:
        "Validate and save a new version of the full configuration JSON for an existing MMGIS mission. Supports expectedVersion for optimistic concurrency control and dryRun to preview validation/diff without saving. To revert to a historical version, use rollback_mission_config instead.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        config: z
          .record(z.string(), z.any())
          .describe("Full MMGIS mission config JSON object"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard: fail with 409 if the mission's latest version differs"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, validate and return a change summary without persisting"),
      },
      async execute(args, ctx) {
        const msvMission =
          typeof args.config?.msv?.mission === "string"
            ? args.config.msv.mission.trim()
            : "";
        if (msvMission && msvMission !== args.mission) {
          return {
            status: 400,
            body: {
              status: "failure",
              code: "mission_mismatch",
              message: `config.msv.mission '${msvMission}' must match target mission '${args.mission}'.`,
            },
          };
        }
        const folderName =
          typeof args.config?.msv?.missionFolderName === "string"
            ? args.config.msv.missionFolderName.trim()
            : "";
        if (folderName && !mcpPolicy.isMissionAllowedByCeiling(folderName, ctx.cfg)) {
          return {
            status: 403,
            body: {
              status: "failure",
              code: "mcp_mission_denied",
              message: `config.msv.missionFolderName '${folderName}' is not permitted by MCP_ALLOWED_MISSIONS.`,
            },
          };
        }

        const validation = resolveValidator(ctx)(args.config);
        if (!validation.valid) {
          return {
            status: 400,
            body: {
              status: "failure",
              message: "Config validation failed before upsert.",
              errors: validation.errors || [],
            },
          };
        }

        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const currentRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(currentRes)) {
            return normalizeReadFailure(currentRes, args.mission);
          }
          const currentCfg = extractConfigObject(currentRes) || {};
          const beforeCount = flattenLayers(currentCfg.layers || []).length;
          const afterCount = flattenLayers(args.config.layers || []).length;
          const allKeys = Array.from(
            new Set([...Object.keys(currentCfg), ...Object.keys(args.config)])
          );
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              valid: true,
              mission: args.mission,
              currentVersion: extractVersionNumber(currentRes),
              summary: {
                layerCountBefore: beforeCount,
                layerCountAfter: afterCount,
                topLevelKeysChanged: allKeys.filter(
                  (k) => canonicalJson(currentCfg[k]) !== canonicalJson(args.config[k])
                ),
              },
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            config: args.config,
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "rollback_mission_config",
      description:
        "Roll back an MMGIS mission's configuration to a previously saved version number (use list_mission_versions first). Supports dryRun to inspect the target version before rolling back.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        version: z
          .number()
          .int()
          .nonnegative()
          .describe("Historical version number to restore (>= 0)"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current latest version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the rollback target without modifying the mission"),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const [currentRes, targetRes] = await Promise.all([
            fetchFullMissionConfig(args.mission, ctx),
            invokeRouter(resolveRouter(ctx), {
              method: "GET",
              path: "/get",
              baseUrl: "/api/configure",
              query: { mission: args.mission, version: args.version, full: "true" },
              sourceReq: ctx.req,
            }),
          ]);
          if (isMissionReadFailure(targetRes)) {
            return normalizeReadFailure(targetRes, args.mission);
          }
          const currentCfg = extractConfigObject(currentRes) || {};
          const targetCfg = extractConfigObject(targetRes) || {};
          const curLayers = flattenLayers(currentCfg.layers || []);
          const tgtLayers = flattenLayers(targetCfg.layers || []);
          const curById = new Map(curLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l]));
          const tgtById = new Map(tgtLayers.map((l) => [l.uuid || `${l.path}.${l.name}`, l]));
          const addedLayers = tgtLayers
            .filter((l) => !curById.has(l.uuid || `${l.path}.${l.name}`))
            .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
          const removedLayers = curLayers
            .filter((l) => !tgtById.has(l.uuid || `${l.path}.${l.name}`))
            .map((l) => ({ name: l.name, uuid: l.uuid, type: l.type, path: l.path }));
          const modifiedLayers = [];
          for (const l of tgtLayers) {
            const key = l.uuid || `${l.path}.${l.name}`;
            if (!curById.has(key)) continue;
            const curFull = findLayerByUuid(currentCfg.layers || [], l.uuid)?.layer;
            const tgtFull = findLayerByUuid(targetCfg.layers || [], l.uuid)?.layer;
            const { sublayers: _curSub, ...curOwn } = curFull || {};
            const { sublayers: _tgtSub, ...tgtOwn } = tgtFull || {};
            if (canonicalJson(curOwn) === canonicalJson(tgtOwn)) continue;
            const layerKeys = Array.from(
              new Set([...Object.keys(curOwn), ...Object.keys(tgtOwn)])
            );
            const changedFields = layerKeys.filter(
              (k) => canonicalJson(curOwn[k]) !== canonicalJson(tgtOwn[k])
            );
            modifiedLayers.push({
              name: l.name,
              uuid: l.uuid,
              type: l.type,
              path: l.path,
              changedFields,
            });
          }
          const allKeys = Array.from(
            new Set([...Object.keys(currentCfg), ...Object.keys(targetCfg)])
          );
          const topLevelKeysChanged = allKeys.filter(
            (k) => canonicalJson(currentCfg[k]) !== canonicalJson(targetCfg[k])
          );
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              mission: args.mission,
              currentVersion: extractVersionNumber(currentRes),
              targetVersion: args.version,
              currentLayerCount: curLayers.length,
              targetLayerCount: tgtLayers.length,
              addedLayers,
              removedLayers,
              modifiedLayers,
              topLevelKeysChanged,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/upsert",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            version: args.version,
          },
          sourceReq: ctx.req,
        });
        const enriched = await attachStructuredVersion(res, args.mission, ctx, {
          restoredVersion: args.version,
        });
        if (enriched && enriched.body && typeof enriched.body === "object") {
          const { newlyAddedUUIDs: _drop, ...cleanBody } = enriched.body;
          return { ...enriched, body: cleanBody };
        }
        return enriched;
      },
    },
    {
      name: "add_layer",
      description:
        `Add a new layer (or header group) to an MMGIS mission. Installed layer.type values: ${layerTypesDoc}. Required fields by type: header (name, type); tile/vectortile/image (name, type, url, minZoom, maxNativeZoom, maxZoom); data (name, type, demtileurl, minZoom, maxNativeZoom, maxZoom); vector/velocity/3dtiles (name, type, url); query (name, type, query.endpoint); model (name, type, url, position, rotation, scale); video (name, type, url, boundingBox). Use placement.path as dot-separated header names (e.g. "Imagery.Basemaps") and optional placement.index to position the layer.`,
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layer: z
          .object({
            name: z.string().min(1).describe("Display name of the layer"),
            type: z
              .string()
              .min(1)
              .describe(`MMGIS layer type (installed: ${layerTypesDoc})`),
          })
          .passthrough()
          .describe("Layer definition object (name and type required; additional type-specific fields like url, visibility, initialOpacity, style are preserved)"),
        placement: z
          .object({
            path: z
              .string()
              .optional()
              .describe("Dot-separated header names (e.g. 'Imagery.Basemaps'); omit for root level"),
            index: z
              .number()
              .int()
              .nonnegative()
              .optional()
              .describe("0-based insertion index within the target parent"),
          })
          .optional()
          .describe("Optional placement path and index in layer tree"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the addition without persisting"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const policy = require("../../../../API/permissions/policy");
          if (!policy.can(ctx.req.principal, "mission.config.edit", { mission: args.mission })) {
            return {
              status: 403,
              body: {
                status: "failure",
                message: `Forbidden: caller lacks mission.config.edit on mission '${args.mission}'.`,
              },
            };
          }
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "add_layer",
              mission: args.mission,
              layer: args.layer,
              placement: args.placement || null,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/addLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layer: args.layer,
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "update_layer",
      description:
        "Update an existing layer by UUID in an MMGIS mission. Note: MMGIS deep-merges provided fields into the existing layer (arrays may be merged/concatenated by the underlying handler; call get_layer first if replacing nested arrays). Supports optional placement to move the layer.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID (from list_layers)"),
        layer: z
          .record(z.string(), z.any())
          .describe("Partial or full layer fields to update"),
        placement: z
          .object({
            path: z
              .string()
              .optional()
              .describe("Optional new dot-separated header path to move the layer to"),
            index: z.number().int().nonnegative().optional(),
          })
          .optional(),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, show the current layer and proposed patch without saving"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
          const cfgObj = extractConfigObject(fullRes) || {};
          const found = findLayerByUuid(cfgObj.layers || [], args.layerUUID);
          if (!found) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Layer '${args.layerUUID}' not found in mission '${args.mission}'.`,
              },
            };
          }
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "update_layer",
              mission: args.mission,
              currentVersion: extractVersionNumber(fullRes),
              uuid: args.layerUUID,
              layerUUID: args.layerUUID,
              before: found.layer,
              patch: args.layer,
              after: deepMergePreview(found.layer, args.layer),
              placement: args.placement || null,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/updateLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            layer: args.layer,
            ...(args.placement ? { placement: args.placement } : {}),
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx, {
          uuid: args.layerUUID,
        });
      },
    },
    {
      name: "remove_layer",
      description:
        "Remove a layer by UUID from an MMGIS mission. Warning: removing a 'header' layer also removes all of its nested sublayers; use get_layer or dryRun=true first to inspect what will be removed.",
      capability: "mission.layer.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        layerUUID: z.string().min(1).describe("Target layer UUID"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, show the layer (and any sublayers) that would be removed without deleting"),
        forceClientUpdate: z.boolean().optional(),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
          const cfgObj = extractConfigObject(fullRes) || {};
          const found = findLayerByUuid(cfgObj.layers || [], args.layerUUID);
          if (!found) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Layer '${args.layerUUID}' not found in mission '${args.mission}'.`,
              },
            };
          }
          const nested = flattenLayers(found.layer.sublayers || []);
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "remove_layer",
              mission: args.mission,
              currentVersion: extractVersionNumber(fullRes),
              target: {
                name: found.layer.name,
                uuid: found.layer.uuid,
                type: found.layer.type,
                path: found.path,
              },
              nestedSublayersRemoved: nested.length,
              nestedSublayers: nested,
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/removeLayer",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            layerUUID: args.layerUUID,
            ...(args.forceClientUpdate !== undefined
              ? { forceClientUpdate: args.forceClientUpdate }
              : {}),
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "update_initial_view",
      description:
        "Update the initial latitude, longitude, and zoom of an MMGIS mission. Supports expectedVersion for optimistic concurrency and dryRun to preview before saving.",
      capability: "mission.config.edit",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name"),
        latitude: z.number().describe("Initial latitude"),
        longitude: z.number().describe("Initial longitude"),
        zoom: z.number().describe("Initial zoom level"),
        expectedVersion: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe("Optional optimistic concurrency guard on current mission version"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the view change without saving"),
      },
      async execute(args, ctx) {
        const conflict = await checkExpectedVersion(
          args.mission,
          args.expectedVersion,
          ctx
        );
        if (conflict) return conflict;

        if (args.dryRun) {
          const fullRes = await fetchFullMissionConfig(args.mission, ctx);
          if (isMissionReadFailure(fullRes)) {
            return normalizeReadFailure(fullRes, args.mission);
          }
          const cfgObj = extractConfigObject(fullRes) || {};
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              action: "update_initial_view",
              mission: args.mission,
              currentVersion: extractVersionNumber(fullRes),
              before: cfgObj.msv?.view || null,
              after: [String(args.latitude), String(args.longitude), String(args.zoom)],
            },
          };
        }

        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/updateInitialView",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            latitude: args.latitude,
            longitude: args.longitude,
            zoom: args.zoom,
          },
          sourceReq: ctx.req,
        });
        return attachStructuredVersion(res, args.mission, ctx);
      },
    },
    {
      name: "create_mission",
      description:
        "Create a new MMGIS mission (requires SuperAdmin and mission.create enabled in MCP_ALLOWED_CAPABILITIES).",
      capability: "mission.create",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z
          .string()
          .min(1)
          .regex(
            /^[A-Za-z0-9_ -]+$/,
            "Mission name must contain only letters, digits, spaces, underscores, and hyphens."
          )
          .describe("New mission name"),
        config: z
          .record(z.string(), z.any())
          .optional()
          .describe("Optional initial mission config JSON"),
        makedir: z.boolean().optional(),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/add",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            ...(args.config ? { config: args.config } : {}),
            ...(args.makedir !== undefined ? { makedir: args.makedir } : {}),
          },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "rename_mission",
      description:
        "Rename an existing MMGIS mission (requires SuperAdmin and mission.manage). Both mission and newMission must be allowed by MCP_ALLOWED_MISSIONS if configured.",
      capability: "mission.manage",
      mutating: true,
      missionArg: (args) => [args.mission, args.newMission],
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Current mission name"),
        newMission: z.string().min(1).describe("New mission name"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/rename",
          baseUrl: "/api/configure",
          body: {
            mission: args.mission,
            newName: args.newMission,
          },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "destroy_mission",
      description:
        "Permanently delete an MMGIS mission (requires SuperAdmin and mission.manage). This action is irreversible; confirmMission MUST exactly equal mission.",
      capability: "mission.manage",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        mission: z.string().min(1).describe("Mission name to permanently delete"),
        confirmMission: z
          .string()
          .min(1)
          .describe("Must exactly match `mission` to confirm permanent deletion"),
      },
      async execute(args, ctx) {
        if (args.confirmMission !== args.mission) {
          return {
            status: 400,
            body: {
              status: "failure",
              code: "confirmation_required",
              message: `Confirmation mismatch: pass confirmMission="${args.mission}" to permanently delete mission '${args.mission}'.`,
            },
          };
        }
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/destroy",
          baseUrl: "/api/configure",
          body: { mission: args.mission },
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "get_general_options",
      description:
        "Retrieve site-wide MMGIS general options (stored in the GeneralOptions table via /api/configure/getGeneralOptions).",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {},
      async execute(_args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/getGeneralOptions",
          baseUrl: "/api/configure",
          query: {},
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "update_general_options",
      description:
        "Update site-wide MMGIS general options (requires options.manage). Supports dryRun: true to preview the options payload without saving.",
      capability: "options.manage",
      mutating: true,
      missionArg: null,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        options: z
          .record(z.string(), z.any())
          .describe("General options JSON object to save"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the general options payload without persisting"),
      },
      async execute(args, ctx) {
        if (args.dryRun) {
          return {
            status: 200,
            body: {
              status: "success",
              dryRun: true,
              options: args.options,
            },
          };
        }
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/updateGeneralOptions",
          baseUrl: "/api/configure",
          body: { options: args.options },
          sourceReq: ctx.req,
        });
      },
    },
  ];
};
