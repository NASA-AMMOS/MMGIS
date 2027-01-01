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

function normalizeObjectArrayItems(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const mapped = items
    .filter((f) => f && typeof f === "object" && f.field)
    .map((f) => {
      const fDefault =
        f.default !== undefined
          ? f.default
          : f.defaultChecked !== undefined
          ? f.defaultChecked
          : undefined;
      const nestedItemFields =
        f.type === "objectarray" ? normalizeObjectArrayItems(f.object) : null;
      return {
        field: f.field,
        ...(f.name ? { name: f.name } : {}),
        ...(f.type ? { type: f.type } : {}),
        ...(Array.isArray(f.options) && f.options.length > 0
          ? { options: f.options }
          : {}),
        ...(f.optionsFrom ? { optionsFrom: f.optionsFrom } : {}),
        ...(f.showIf !== undefined ? { showIf: f.showIf } : {}),
        ...(nestedItemFields && nestedItemFields.length > 0
          ? { itemFields: nestedItemFields }
          : {}),
        ...(f.min !== undefined ? { min: f.min } : {}),
        ...(f.max !== undefined ? { max: f.max } : {}),
        ...(f.required ? { required: true } : {}),
        ...(fDefault !== undefined ? { default: fDefault } : {}),
        ...(f.description ? { description: stripHtml(f.description) } : {}),
      };
    });
  return mapped.length > 0 ? mapped : null;
}

function normalizeMetaconfigComponent(comp, section, group, rowMeta = {}) {
  if (!comp || typeof comp !== "object" || !comp.field) return null;
  const ownDesc = stripHtml(comp.description || "");
  const rowDesc = stripHtml(rowMeta.subdescription || "");
  const desc = ownDesc || rowDesc;
  const defaultVal =
    comp.default !== undefined
      ? comp.default
      : comp.defaultChecked !== undefined
      ? comp.defaultChecked
      : undefined;
  const itemFields =
    comp.type === "objectarray" ? normalizeObjectArrayItems(comp.object) : null;
  return {
    section,
    ...(group ? { group } : {}),
    field: comp.field,
    ...(comp.name ? { name: comp.name } : {}),
    ...(comp.type ? { type: comp.type } : {}),
    ...(Array.isArray(comp.options) && comp.options.length > 0
      ? { options: comp.options }
      : {}),
    ...(comp.optionsFrom ? { optionsFrom: comp.optionsFrom } : {}),
    ...(comp.showIf !== undefined ? { showIf: comp.showIf } : {}),
    ...(itemFields && itemFields.length > 0 ? { itemFields } : {}),
    ...(comp.min !== undefined ? { min: comp.min } : {}),
    ...(comp.max !== undefined ? { max: comp.max } : {}),
    ...(comp.required ? { required: true } : {}),
    ...(defaultVal !== undefined ? { default: defaultVal } : {}),
    ...(desc ? { description: desc } : {}),
    ...(rowMeta.subname ? { _subname: rowMeta.subname } : {}),
  };
}

function collapseIndexedOptions(options) {
  // Collapse numbered array slots like `variables.useKeyAsName.0`..`.11` or `tags.0`..`.11`
  // into a single concise array option (`variables.useKeyAsName`, `type: "text[]"`, `maxItems: 12`).
  const indexedGroups = new Map();
  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const m = typeof opt.field === "string" && opt.field.match(/^(.+)\.(\d+)$/);
    if (!m) continue;
    const prefix = m[1];
    const idx = Number(m[2]);
    const key = `${opt.section || ""}::${prefix}`;
    if (!indexedGroups.has(key)) {
      indexedGroups.set(key, { prefix, entries: [] });
    }
    indexedGroups.get(key).entries.push({ idx, pos: i, opt });
  }

  const collapsedByFirstPos = new Map();
  const skipPositions = new Set();

  for (const group of indexedGroups.values()) {
    const { prefix, entries } = group;
    if (entries.length < 2) continue;
    const sorted = entries.slice().sort((a, b) => a.idx - b.idx);
    const sequentialFromZero = sorted.every((e, i) => e.idx === i);
    const baseType = sorted[0].opt.type;
    const sameType = sorted.every((e) => e.opt.type === baseType);
    const hasPerSlotConstraints = sorted.some(
      (e) =>
        e.opt.min !== undefined ||
        e.opt.max !== undefined ||
        e.opt.required ||
        e.opt.default !== undefined
    );
    const distinctDescs = new Set(
      sorted.map((e) => e.opt.description).filter(Boolean)
    );
    if (
      !sequentialFromZero ||
      !sameType ||
      hasPerSlotConstraints ||
      distinctDescs.size > 1
    ) {
      continue;
    }

    const first = sorted[0].opt;
    const subname = sorted.map((e) => e.opt._subname).find(Boolean);
    const description = sorted.map((e) => e.opt.description).find(Boolean);
    const enumOptions = sorted.map((e) => e.opt.options).find(Boolean);
    const collapsed = {
      section: first.section,
      ...(first.group ? { group: first.group } : {}),
      field: prefix,
      ...(subname ? { name: subname } : first.name ? { name: first.name } : {}),
      type: baseType ? `${baseType}[]` : "array",
      maxItems: sorted.length,
      ...(enumOptions ? { options: enumOptions } : {}),
      ...(description ? { description } : {}),
    };
    const firstPos = Math.min(...entries.map((e) => e.pos));
    collapsedByFirstPos.set(firstPos, collapsed);
    for (const e of entries) {
      if (e.pos !== firstPos) skipPositions.add(e.pos);
    }
  }

  const result = [];
  for (let i = 0; i < options.length; i++) {
    if (skipPositions.has(i)) continue;
    if (collapsedByFirstPos.has(i)) {
      result.push(collapsedByFirstPos.get(i));
    } else {
      const { _subname, ...clean } = options[i];
      result.push(clean);
    }
  }
  return result;
}

function extractMetaconfigOptions(metaObj, section) {
  if (!metaObj || typeof metaObj !== "object") return [];
  const out = [];
  const collectRows = (rows, tabPrefix = "") => {
    if (!Array.isArray(rows)) return;
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const group = [tabPrefix, row.name].filter(Boolean).join(" / ") || null;
      const rowMeta = {
        subname: row.subname || "",
        subdescription: row.subdescription || row.description || "",
      };
      const comps = Array.isArray(row.components) ? row.components : [];
      for (const comp of comps) {
        const norm = normalizeMetaconfigComponent(comp, section, group, rowMeta);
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
  return collapseIndexedOptions(out);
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

function toCompactItemFields(itemFields) {
  if (!Array.isArray(itemFields) || itemFields.length === 0) return null;
  return itemFields.map((f) => {
    const nested = toCompactItemFields(f.itemFields);
    return {
      field: f.field,
      ...(f.type ? { type: f.type } : {}),
      ...(Array.isArray(f.options) && f.options.length > 0
        ? { options: f.options }
        : {}),
      ...(nested ? { itemFields: nested } : {}),
      ...(f.min !== undefined ? { min: f.min } : {}),
      ...(f.max !== undefined ? { max: f.max } : {}),
      ...(f.required ? { required: true } : {}),
      ...(f.default !== undefined ? { default: f.default } : {}),
    };
  });
}

function toCompactOption(opt, singleSection) {
  const compactItemFields = toCompactItemFields(opt.itemFields);
  return {
    ...(!singleSection && opt.section ? { section: opt.section } : {}),
    field: opt.field,
    ...(opt.name ? { name: opt.name } : {}),
    ...(opt.type ? { type: opt.type } : {}),
    ...(opt.maxItems !== undefined ? { maxItems: opt.maxItems } : {}),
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
        "Inspect MMGIS metaconfig schemas (fields, types, enums, bounds, defaults) for mission tabs (home, ui, coordinates, time) and installed plugins (tool:, attachment:, component:, layertype:). Call with no args for sections, or combine section + query (e.g. section='layertype:vector', query='dynamicStyle') for focused full details without dumping an entire section.",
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
          .describe("Section: 'list', 'home'|'ui'|'coordinates'|'time', 'tool:<Name>', 'attachment:<Name>', 'component:<Name>', 'layertypes', or 'layertype:<typeId>'"),
        query: z
          .string()
          .min(1)
          .optional()
          .describe("Case-insensitive substring filter across field, name, and description"),
        compact: z
          .boolean()
          .optional()
          .describe("Omit verbose descriptions (default: true for section browse, false for query)"),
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

        const itemFieldsMatchQuery = (items, queryStr) => {
          if (!Array.isArray(items)) return false;
          for (const it of items) {
            if (!it || typeof it !== "object") continue;
            if (
              (it.field && it.field.toLowerCase().includes(queryStr)) ||
              (it.name && it.name.toLowerCase().includes(queryStr)) ||
              (it.description && it.description.toLowerCase().includes(queryStr)) ||
              (Array.isArray(it.options) &&
                it.options.some((opt) => String(opt).toLowerCase().includes(queryStr)))
            ) {
              return true;
            }
            if (Array.isArray(it.itemFields) && itemFieldsMatchQuery(it.itemFields, queryStr)) {
              return true;
            }
          }
          return false;
        };

        let options = matchedSections.flatMap((s) => s.options);
        if (q) {
          options = options
            .filter(
              (o) =>
                (o.field && o.field.toLowerCase().includes(q)) ||
                (o.name && o.name.toLowerCase().includes(q)) ||
                (o.description && o.description.toLowerCase().includes(q)) ||
                (o.section && o.section.toLowerCase().includes(q)) ||
                itemFieldsMatchQuery(o.itemFields, q)
            )
            .sort((a, b) => {
              const rank = (o) => {
                const f = (o.field || "").toLowerCase();
                const leaf = f.includes(".") ? f.slice(f.lastIndexOf(".") + 1) : f;
                const n = (o.name || "").toLowerCase();
                if (f === q || leaf === q || n === q) return 0;
                if (leaf.startsWith(q) || f.startsWith(q) || n.startsWith(q)) return 1;
                if (f.includes(q) || n.includes(q)) return 2;
                if (itemFieldsMatchQuery(o.itemFields, q)) return 3;
                return 4;
              };
              return rank(a) - rank(b);
            });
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

module.exports.loadConfigOptionSections = loadConfigOptionSections;
