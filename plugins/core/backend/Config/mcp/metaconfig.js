// Metaconfig inspection MCP tool (`describe_config_options`).
const fs = require("node:fs");
const path = require("node:path");
const { discoverPlugins } = require("../../../../../API/pluginDiscovery");
const { PLUGINS_ROOT } = require("./helpers");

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

function toCompactOption(opt, singleSection) {
  const compactItemFields =
    Array.isArray(opt.itemFields) && opt.itemFields.length > 0
      ? opt.itemFields.map((f) => ({
          field: f.field,
          ...(f.type ? { type: f.type } : {}),
        }))
      : null;
  return {
    ...(!singleSection && opt.section ? { section: opt.section } : {}),
    field: opt.field,
    ...(opt.name ? { name: opt.name } : {}),
    ...(opt.type ? { type: opt.type } : {}),
    ...(opt.group ? { group: opt.group } : {}),
    ...(opt.options ? { options: opt.options } : {}),
    ...(compactItemFields ? { itemFields: compactItemFields } : {}),
    ...(opt.min !== undefined ? { min: opt.min } : {}),
    ...(opt.max !== undefined ? { max: opt.max } : {}),
    ...(opt.required ? { required: true } : {}),
    ...(opt.default !== undefined ? { default: opt.default } : {}),
  };
}

module.exports = function buildMetaconfigTools(z) {
  return [
    {
      name: "describe_config_options",
      description:
        "Inspect MMGIS configuration metaconfig options (field names, types, allowed enum options, min/max bounds, defaults, and descriptions) dynamically discovered from mission tab metaconfigs (home, ui, coordinates, time) and installed tool, layerattachment, component, and layertype plugins. Call with no arguments or section='list' to see all available sections, pass section='layertype:<typeId>' (e.g. 'layertype:vector') for per-layertype options, or pass query to search. Section browses without 'query' default to compact=true (concise field summaries without verbose descriptions); 'query' searches default to compact=false (full descriptions). Pass compact=false for full section details. Note: metaconfig reflects Configure UI fields (e.g. vector sourceType + bare url), whereas raw layer JSON stores them combined in 'url' (e.g. 'geodatasets:<name>', 'stac-collection:<id>').",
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
            "Section to inspect: 'list' (default when query omitted), mission tabs ('home', 'ui', 'coordinates', 'time'), 'tool:<Name>', 'attachment:<Name>', 'component:<Name>', 'layertypes', or 'layertype:<typeId>' (e.g. 'layertype:vector')"
          ),
        query: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Optional case-insensitive substring filter across field path, name, and description (searches all sections when section is omitted)"
          ),
        compact: z
          .boolean()
          .optional()
          .describe(
            "When true, return concise field summaries (field, name, type, group, required, default, bounds, enum options) without verbose descriptions. Defaults to true when browsing a section without 'query', and false when 'query' is provided."
          ),
      },
      async execute(args) {
        const allSections = loadConfigOptionSections();
        const rawSection = args.section ? args.section.trim() : "";
        const q = args.query ? args.query.trim().toLowerCase() : "";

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
          matchedSections = allSections.filter((s) => s.section.toLowerCase() === target);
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
        const useCompact = typeof args.compact === "boolean" ? args.compact : !q;
        const resultOptions = useCompact
          ? options.map((o) => toCompactOption(o, Boolean(single)))
          : options;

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
                  ...(single.example && !useCompact ? { example: single.example } : {}),
                }
              : { sectionsSearched: matchedSections.length }),
            ...(q ? { query: args.query } : {}),
            compact: useCompact,
            ...(useCompact
              ? {
                  hint: "Compact mode omits verbose field descriptions. Pass 'query' to filter with full details or 'compact: false' for full descriptions.",
                }
              : {}),
            count: resultOptions.length,
            options: resultOptions,
          },
        };
      },
    },
  ];
};
