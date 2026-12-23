// Dynamic, read-only indexer for MMGIS Markdown documentation under docs/pages/.
// Serves both MCP tools (list_docs, search_docs, read_doc) and dynamic MCP
// resources (mmgis://docs/<slug>) from the exact same Markdown files built by
// the Astro Starlight documentation site.
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_DOCS_ROOT = path.resolve(__dirname, "../../../../docs/pages");
const DEFAULT_PLUGINS_ROOT = path.resolve(__dirname, "../../../../plugins");
const DEFAULT_MAX_CHARS = 24000;
const MAX_ALLOWED_CHARS = 60000;

const PLUGIN_TYPE_MAP = {
  tools: { topDir: "Tools", subDir: "", slugPrefix: "tools" },
  layertypes: { topDir: "LayerTypes", subDir: "", slugPrefix: "configure/layers" },
  layerattachments: { topDir: "LayerAttachments", subDir: "", slugPrefix: "layer-attachments" },
  backend: { topDir: "Backends", subDir: "", slugPrefix: "backends" },
  auth: { topDir: "AuthProviders", subDir: "", slugPrefix: "auth-providers" },
  components: { topDir: "Components", subDir: "", slugPrefix: "plugins/components" },
  interactions: { topDir: "Interactions", subDir: "", slugPrefix: "plugins/interactions" },
  connections: { topDir: "Connections", subDir: "", slugPrefix: "plugins/connections" },
};

const indexCache = new Map();

function stripQuotes(val) {
  const s = String(val || "").trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function trimSlashes(val) {
  let s = String(val || "").trim();
  while (s.startsWith("/")) s = s.slice(1);
  while (s.endsWith("/")) s = s.slice(0, -1);
  return s;
}

function parseFrontmatter(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  if (lines[0] !== "---") {
    return { meta: {}, body: raw };
  }
  let endIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      endIdx = i;
      break;
    }
  }
  if (endIdx === -1) {
    return { meta: {}, body: raw };
  }

  const meta = {};
  let permalink = null;
  for (let i = 1; i < endIdx; i++) {
    const trimmed = lines[i].trim();
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!val) continue;
    if (key === "title") meta.title = stripQuotes(val);
    else if (key === "slug") meta.slug = trimSlashes(stripQuotes(val));
    else if (key === "permalink") permalink = trimSlashes(stripQuotes(val));
    else if (key === "description") meta.description = stripQuotes(val);
    else if (key === "template") meta.template = stripQuotes(val);
    else if ((key === "order" || key === "nav_order") && /^\d+$/.test(val)) {
      meta.order = Number(val);
    }
  }
  if (meta.slug === undefined && permalink !== null) {
    meta.slug = permalink;
  }

  const body = lines.slice(endIdx + 1).join("\n");
  return { meta, body };
}

function parseHeadingLine(line) {
  if (!line.startsWith("#")) return null;
  let level = 0;
  while (level < 6 && line[level] === "#") level++;
  if (level === 0 || (line[level] !== " " && line[level] !== "\t")) {
    return null;
  }
  let text = line.slice(level).trim();
  while (text.endsWith("#")) text = text.slice(0, -1).trimEnd();
  return text ? { level, text } : null;
}

function extractHeadings(body) {
  const lines = body.split(/\r?\n/);
  const headings = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const parsed = parseHeadingLine(line);
    if (parsed) {
      headings.push({
        level: parsed.level,
        text: parsed.text,
        line: i,
      });
    }
  }
  return headings;
}

function walkMarkdownFiles(realRoot, dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const dirent of entries) {
    if (dirent.name.startsWith(".") || dirent.name.startsWith("_")) continue;
    const full = path.join(dir, dirent.name);
    let realFull;
    try {
      realFull = fs.realpathSync(full);
    } catch {
      continue;
    }
    if (
      realFull !== realRoot &&
      !realFull.startsWith(realRoot + path.sep)
    ) {
      continue;
    }
    if (dirent.isDirectory()) {
      walkMarkdownFiles(realRoot, realFull, out);
    } else if (/\.(md|mdx|markdown)$/i.test(dirent.name)) {
      out.push(realFull);
    }
  }
}

function resolveEntrySlug(meta, relPath) {
  if (meta.slug !== undefined) {
    return meta.slug === "" ? "overview" : meta.slug;
  }
  return relPath.replace(/\.[^.]+$/, "").toLowerCase();
}

function addFolderAncestors(folder, folderSet) {
  if (!folder || folder === ".") return;
  const parts = folder.split("/");
  for (let i = 1; i <= parts.length; i++) {
    folderSet.add(parts.slice(0, i).join("/"));
  }
}

function loadNavGroups(docsRoot) {
  const navGroupsPath = path.resolve(docsRoot, "..", "nav-groups.json");
  try {
    const raw = fs.readFileSync(navGroupsPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { categories: [], folderToCategory: new Map() };
    const folderToCategory = new Map();
    const categories = parsed.map((g) => {
      const folders = Array.isArray(g.folders) ? g.folders : [];
      for (const f of folders) {
        folderToCategory.set(String(f).toLowerCase(), g.title);
      }
      return { title: g.title, folders };
    });
    return { categories, folderToCategory };
  } catch {
    return { categories: [], folderToCategory: new Map() };
  }
}

function buildDocEntry(realRoot, absPath, folderSet, folderToCategory) {
  let raw;
  try {
    raw = fs.readFileSync(absPath, "utf8");
  } catch {
    return null;
  }
  const relPath = path.relative(realRoot, absPath).split(path.sep).join("/");
  const folder = path.posix.dirname(relPath);
  addFolderAncestors(folder, folderSet);

  const { meta, body } = parseFrontmatter(raw);
  if (meta.template === "splash" || !body.trim()) return null;
  const title =
    meta.title || path.posix.basename(relPath, path.posix.extname(relPath));
  const slug = resolveEntrySlug(meta, relPath);
  const headings = extractHeadings(body);
  const topFolder = folder === "." ? "" : folder.split("/")[0];
  const category = folderToCategory.get(topFolder.toLowerCase()) || null;

  return {
    path: relPath,
    folder: folder === "." ? "" : folder,
    category,
    slug,
    uri: `mmgis://docs/${slug}`,
    title,
    description: meta.description || "",
    order: Number.isFinite(meta.order) ? meta.order : null,
    headings,
    body,
    bodyLower: body.toLowerCase(),
    titleLower: title.toLowerCase(),
    pathLower: relPath.toLowerCase(),
    slugLower: slug.toLowerCase(),
  };
}

function toKebabCase(str) {
  return String(str || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function resolvePluginsRoot(docsRoot, pluginsRoot) {
  if (pluginsRoot !== undefined) return pluginsRoot;
  if (path.resolve(docsRoot) === path.resolve(DEFAULT_DOCS_ROOT)) {
    return DEFAULT_PLUGINS_ROOT;
  }
  const sibling = path.resolve(docsRoot, "../../plugins");
  return fs.existsSync(sibling) ? sibling : null;
}

function discoverPluginDocEntries(pluginsRoot, folderSet, folderToCategory) {
  if (!pluginsRoot) return [];
  let realPluginsRoot;
  try {
    realPluginsRoot = fs.realpathSync(pluginsRoot);
  } catch {
    return [];
  }

  const out = [];
  let containers;
  try {
    containers = fs
      .readdirSync(realPluginsRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }

  for (const container of containers) {
    const containerDir = path.join(realPluginsRoot, container);
    let types;
    try {
      types = fs
        .readdirSync(containerDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("."))
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b));
    } catch {
      continue;
    }

    for (const type of types) {
      const mapping = PLUGIN_TYPE_MAP[type.toLowerCase()];
      if (!mapping) continue;
      const typeDir = path.join(containerDir, type);
      let pluginNames;
      try {
        pluginNames = fs
          .readdirSync(typeDir, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.startsWith("."))
          .map((d) => d.name)
          .sort((a, b) => a.localeCompare(b));
      } catch {
        continue;
      }

      for (const pluginName of pluginNames) {
        const pluginDir = path.join(typeDir, pluginName);
        const manifestPath = path.join(pluginDir, "plugin.json");
        if (!fs.existsSync(manifestPath)) continue;

        let filesInDir;
        try {
          filesInDir = fs
            .readdirSync(pluginDir, { withFileTypes: true })
            .filter((d) => d.isFile())
            .map((d) => d.name);
        } catch {
          continue;
        }
        const docFile =
          filesInDir.find((f) => /^docs\.md$/i.test(f)) ||
          filesInDir.find((f) => /^readme\.md$/i.test(f)) ||
          null;
        const docPath = docFile ? path.join(pluginDir, docFile) : null;
        if (!docPath) continue;

        let realDocPath;
        try {
          realDocPath = fs.realpathSync(docPath);
        } catch {
          continue;
        }
        if (!realDocPath.startsWith(realPluginsRoot + path.sep)) continue;

        let raw;
        try {
          raw = fs.readFileSync(realDocPath, "utf8");
        } catch {
          continue;
        }

        const { meta, body } = parseFrontmatter(raw);
        if (!body.trim()) continue;

        const manifest = readJsonSafe(manifestPath) || {};
        const headings = extractHeadings(body);
        const firstH1 = headings.find((h) => h.level === 1)?.text || null;
        const title =
          meta.title ||
          manifest.display_name ||
          manifest.name ||
          firstH1 ||
          pluginName;
        const slug =
          meta.slug !== undefined
            ? meta.slug === ""
              ? "overview"
              : meta.slug
            : `${mapping.slugPrefix}/${toKebabCase(pluginName)}`;
        const description =
          meta.description ||
          (typeof manifest.description === "string"
            ? manifest.description.trim()
            : "");
        const relPath = `plugins/${container}/${type}/${pluginName}/${path.basename(docPath)}`;
        const folder = mapping.subDir
          ? `${mapping.topDir}/${mapping.subDir}/${pluginName}`
          : `${mapping.topDir}/${pluginName}`;
        addFolderAncestors(folder, folderSet);
        const category =
          folderToCategory.get(mapping.topDir.toLowerCase()) || null;

        out.push({
          path: relPath,
          folder,
          category,
          slug,
          uri: `mmgis://docs/${slug}`,
          title,
          description,
          order: Number.isFinite(meta.order) ? meta.order : null,
          plugin: { container, type: type.toLowerCase(), name: pluginName },
          headings,
          body,
          bodyLower: body.toLowerCase(),
          titleLower: title.toLowerCase(),
          pathLower: relPath.toLowerCase(),
          slugLower: slug.toLowerCase(),
        });
      }
    }
  }
  return out;
}

function buildDocsIndex(docsRoot = DEFAULT_DOCS_ROOT, pluginsRoot) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(docsRoot);
  } catch {
    return {
      root: docsRoot,
      entries: [],
      byPath: new Map(),
      bySlug: new Map(),
      folders: [],
      categories: [],
    };
  }

  const { categories, folderToCategory } = loadNavGroups(realRoot);
  const files = [];
  walkMarkdownFiles(realRoot, realRoot, files);
  files.sort((a, b) => a.localeCompare(b));

  const entries = [];
  const byPath = new Map();
  const bySlug = new Map();
  const folderSet = new Set();

  for (const absPath of files) {
    const entry = buildDocEntry(realRoot, absPath, folderSet, folderToCategory);
    if (!entry) continue;
    entries.push(entry);
    byPath.set(entry.pathLower, entry);
    byPath.set(entry.pathLower.replace(/\.[^.]+$/, ""), entry);
    bySlug.set(entry.slugLower, entry);
  }

  const resolvedPlugins = resolvePluginsRoot(realRoot, pluginsRoot);
  const pluginEntries = discoverPluginDocEntries(
    resolvedPlugins,
    folderSet,
    folderToCategory
  );
  for (const entry of pluginEntries) {
    const existing = bySlug.get(entry.slugLower);
    if (existing) {
      const idx = entries.indexOf(existing);
      if (idx !== -1) entries[idx] = entry;
    } else {
      entries.push(entry);
    }
    byPath.set(entry.pathLower, entry);
    byPath.set(entry.pathLower.replace(/\.[^.]+$/, ""), entry);
    byPath.set(entry.folder.toLowerCase(), entry);
    bySlug.set(entry.slugLower, entry);
  }

  return {
    root: realRoot,
    entries,
    byPath,
    bySlug,
    folders: [...folderSet].sort((a, b) => a.localeCompare(b)),
    categories,
    avgDocLen:
      entries.length > 0
        ? entries.reduce((sum, e) => sum + Math.max(e.body.length, 200), 0) /
          entries.length
        : 2000,
  };
}

function getDocsIndex(docsRoot = DEFAULT_DOCS_ROOT) {
  const key = path.resolve(docsRoot);
  if (!indexCache.has(key)) {
    indexCache.set(key, buildDocsIndex(key));
  }
  return indexCache.get(key);
}

function clearDocsIndexCache() {
  indexCache.clear();
}

function compactKey(s) {
  return String(s || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]/g, "");
}

function filterEntriesByFolder(entries, normFolder) {
  if (!normFolder) return entries;
  const compactNorm = compactKey(normFolder);
  const byFolder = entries.filter((e) => {
    const fl = e.folder.toLowerCase();
    const topFolder = fl.split("/")[0];
    return (
      fl === normFolder ||
      fl.startsWith(normFolder + "/") ||
      (compactNorm.length > 0 && compactKey(topFolder) === compactNorm)
    );
  });
  if (byFolder.length > 0) return byFolder;

  const byCategory = entries.filter(
    (e) => e.category && e.category.toLowerCase() === normFolder
  );
  if (byCategory.length > 0) return byCategory;

  return entries.filter(
    (e) => e.slugLower === normFolder || e.slugLower.startsWith(normFolder + "/")
  );
}

function listDocs({ folder, includeAll = false } = {}, docsRoot = DEFAULT_DOCS_ROOT) {
  const idx = getDocsIndex(docsRoot);
  const normFolder = folder ? trimSlashes(folder).toLowerCase() : "";

  if (!normFolder && !includeAll) {
    const folderCounts = new Map();
    for (const e of idx.entries) {
      const top = e.folder ? e.folder.split("/")[0] : "";
      if (!top) continue;
      folderCounts.set(top.toLowerCase(), (folderCounts.get(top.toLowerCase()) || 0) + 1);
    }

    const seenTopFolders = new Set();
    const tree = idx.categories.map((cat) => {
      const sections = [];
      let docCount = 0;
      for (const f of cat.folders) {
        const key = String(f).toLowerCase();
        seenTopFolders.add(key);
        const count = folderCounts.get(key) || 0;
        if (count > 0) {
          sections.push({ folder: f, docCount: count });
          docCount += count;
        }
      }
      return { category: cat.title, docCount, sections };
    });

    const uncategorized = [];
    for (const f of idx.folders) {
      if (f.includes("/")) continue;
      const key = f.toLowerCase();
      if (!seenTopFolders.has(key) && (folderCounts.get(key) || 0) > 0) {
        uncategorized.push({ folder: f, docCount: folderCounts.get(key) });
      }
    }
    if (uncategorized.length > 0) {
      tree.push({
        category: "Other",
        docCount: uncategorized.reduce((s, x) => s + x.docCount, 0),
        sections: uncategorized,
      });
    }

    const topFolders = idx.folders.filter((f) => !f.includes("/"));
    return {
      mode: "tree",
      totalDocs: idx.entries.length,
      folderFilter: null,
      hint: "Pass 'folder' (any section folder or category title below) to list its pages and subfolders, pass includeAll: true for all pages, or call search_docs for keyword search.",
      tree,
      folders: topFolders,
    };
  }

  const matched = filterEntriesByFolder(idx.entries, normFolder);

  const folders = normFolder
    ? [...new Set(matched.map((e) => e.folder).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b)
      )
    : idx.folders;

  return {
    mode: normFolder ? "folder" : "all",
    totalDocs: matched.length,
    folderFilter: folder || null,
    categories: idx.categories,
    folders,
    docs: matched.map((e) => ({
      path: e.path,
      slug: e.slug,
      uri: e.uri,
      title: e.title,
      description: e.description || null,
      category: e.category,
      folder: e.folder,
      plugin: e.plugin || null,
      headingsCount: e.headings.length,
    })),
  };
}

function makeSnippet(body, terms) {
  const lower = body.toLowerCase();
  let bestIdx = -1;
  for (const t of terms) {
    const pos = lower.indexOf(t);
    if (pos !== -1 && (bestIdx === -1 || pos < bestIdx)) {
      bestIdx = pos;
    }
  }
  if (bestIdx === -1) return body.trim().slice(0, 220);
  const start = Math.max(0, bestIdx - 80);
  const end = Math.min(body.length, bestIdx + 180);
  return (
    (start > 0 ? "..." : "") +
    body.slice(start, end).replace(/\s+/g, " ").trim() +
    (end < body.length ? "..." : "")
  );
}

const SEARCH_STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "can",
  "do",
  "does",
  "for",
  "from",
  "get",
  "how",
  "in",
  "is",
  "it",
  "my",
  "of",
  "on",
  "or",
  "set",
  "that",
  "the",
  "this",
  "to",
  "use",
  "using",
  "what",
  "when",
  "where",
  "why",
  "with",
  "your",
]);

function isWordChar(ch) {
  if (!ch) return false;
  const c = ch.charCodeAt(0);
  return (
    (c >= 48 && c <= 57) ||
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 95
  );
}

function isWholeWordMatch(haystack, pos, len) {
  const before = pos > 0 ? haystack[pos - 1] : "";
  const after = pos + len < haystack.length ? haystack[pos + len] : "";
  return !isWordChar(before) && !isWordChar(after);
}

function hasWordMatch(haystack, needle) {
  if (!haystack || !needle) return false;
  let pos = 0;
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    if (isWholeWordMatch(haystack, pos, needle.length)) return true;
    pos += 1;
  }
  return false;
}

function countWordOccurrences(haystack, needle, maxCount = 20) {
  if (!haystack || !needle) return { whole: 0, partial: 0 };
  let pos = 0;
  let whole = 0;
  let partial = 0;
  while (whole + partial < maxCount && (pos = haystack.indexOf(needle, pos)) !== -1) {
    if (isWholeWordMatch(haystack, pos, needle.length)) {
      whole++;
    } else if (needle.length >= 4) {
      partial++;
    }
    pos += needle.length;
  }
  return { whole, partial };
}

const QUERY_SYNONYMS = Object.assign(Object.create(null), {
  deeplink: ["deep", "linking"],
  deeplinks: ["deep", "linking"],
  "deep-link": ["deep", "linking"],
  "deep-links": ["deep", "linking"],
});

function tokenizeSearchQuery(rawQuery) {
  const cleaned = String(rawQuery || "")
    .slice(0, 300)
    .trim()
    .replaceAll(/^["'`]+|["'`]+$/g, "")
    .trim();
  const phrase = cleaned.toLowerCase();
  const rawTokens = phrase
    .split(/\s+/)
    .map((t) => t.replaceAll(/^["'`(,.;!?]+|["'`(),.;!?]+$/g, ""))
    .filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !SEARCH_STOPWORDS.has(t));
  const baseTerms =
    meaningful.length > 0
      ? [...new Set(meaningful)]
      : rawTokens.length > 0
        ? [...new Set(rawTokens)]
        : phrase
          ? [phrase]
          : [];
  const expanded = [...baseTerms];
  for (const t of baseTerms) {
    if (Object.hasOwn(QUERY_SYNONYMS, t)) {
      for (const syn of QUERY_SYNONYMS[t]) {
        if (!expanded.includes(syn)) expanded.push(syn);
      }
    }
  }
  const searchTerms = expanded.slice(0, 16);
  return { phrase, searchTerms };
}

function scoreDocEntry(entry, phrase, searchTerms, termIdf, avgDocLen) {
  let score = 0;
  const descLower = (entry.description || "").toLowerCase();

  if (phrase && searchTerms.length > 1) {
    if (entry.titleLower.includes(phrase)) score += 30;
    if (entry.slugLower.includes(phrase) || entry.pathLower.includes(phrase)) {
      score += 22;
    }
    if (descLower.includes(phrase)) score += 14;
    if (entry.bodyLower.includes(phrase)) score += 14;
  }

  const matchedHeadings = [];
  let headingBonus = 0;
  for (const h of entry.headings) {
    const hl = h.text.toLowerCase();
    const hasPhrase = phrase && searchTerms.length > 1 && hl.includes(phrase);
    let hTermHits = 0;
    for (const t of searchTerms) {
      if (hasWordMatch(hl, t)) {
        hTermHits++;
      }
    }
    if (hasPhrase || hTermHits > 0) {
      matchedHeadings.push(h.text);
      headingBonus += hasPhrase ? 10 : Math.min(hTermHits * 4, 8);
    }
  }
  score += Math.min(headingBonus, 16);

  const docLen = Math.max(entry.body.length, 200);
  const lenNorm = 1 - 0.75 + 0.75 * (docLen / Math.max(avgDocLen, 200));

  let termHits = 0;
  for (const t of searchTerms) {
    const idf = termIdf.get(t) || 1;
    let matchedThisTerm = false;

    if (hasWordMatch(entry.titleLower, t)) {
      score += 14 * idf;
      matchedThisTerm = true;
    } else if (t.length >= 4 && entry.titleLower.includes(t)) {
      score += 6 * idf;
      matchedThisTerm = true;
    }

    if (hasWordMatch(entry.slugLower, t) || hasWordMatch(entry.pathLower, t)) {
      score += 10 * idf;
      matchedThisTerm = true;
    } else if (
      t.length >= 4 &&
      (entry.slugLower.includes(t) || entry.pathLower.includes(t))
    ) {
      score += 4 * idf;
      matchedThisTerm = true;
    }

    if (hasWordMatch(descLower, t)) {
      score += 6 * idf;
      matchedThisTerm = true;
    }

    const { whole, partial } = countWordOccurrences(entry.bodyLower, t, 20);
    const effectiveTf = whole + partial * 0.2;
    if (effectiveTf > 0) {
      const bm25Tf = (effectiveTf * 2.2) / (effectiveTf + 1.2 * lenNorm);
      score += bm25Tf * 6 * idf;
      matchedThisTerm = true;
    }

    if (matchedThisTerm) termHits++;
  }

  if (searchTerms.length > 1) {
    if (termHits === searchTerms.length) {
      score += 12;
    } else if (termHits >= 2) {
      score += (termHits / searchTerms.length) * 8;
    }
  }

  return { score: Math.round(score * 100) / 100, matchedHeadings };
}

function searchDocs(
  { query, folder, limit = 10 } = {},
  docsRoot = DEFAULT_DOCS_ROOT
) {
  const q = String(query || "").trim();
  if (!q) {
    return { query: "", totalMatches: 0, results: [] };
  }
  const idx = getDocsIndex(docsRoot);
  const normFolder = folder ? trimSlashes(folder).toLowerCase() : "";
  const cap = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const { phrase, searchTerms } = tokenizeSearchQuery(q);
  if (searchTerms.length === 0) {
    return { query: q, totalMatches: 0, results: [] };
  }

  const totalDocs = Math.max(idx.entries.length, 1);
  const termIdf = new Map();
  for (const t of searchTerms) {
    let df = 0;
    for (const e of idx.entries) {
      if (
        hasWordMatch(e.titleLower, t) ||
        hasWordMatch(e.slugLower, t) ||
        hasWordMatch(e.bodyLower, t)
      ) {
        df++;
      }
    }
    termIdf.set(t, Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5)));
  }

  const candidates = filterEntriesByFolder(idx.entries, normFolder);
  const scored = [];
  for (const e of candidates) {
    const { score, matchedHeadings } = scoreDocEntry(
      e,
      phrase,
      searchTerms,
      termIdf,
      idx.avgDocLen || 2000
    );
    if (score > 0) {
      scored.push({
        path: e.path,
        slug: e.slug,
        uri: e.uri,
        title: e.title,
        folder: e.folder,
        score,
        matchedHeadings: matchedHeadings.slice(0, 6),
        snippet: makeSnippet(e.body, searchTerms),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  return {
    query: q,
    totalMatches: scored.length,
    results: scored.slice(0, cap),
  };
}

function slugifyHeading(text) {
  return String(text || "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9\s-]/g, "")
    .trim()
    .replaceAll(/\s+/g, "-");
}

function resolveDocTarget(idx, inputPath) {
  let raw = String(inputPath || "").trim().replaceAll("\\", "/");
  if (!raw || raw.includes("..")) return { entry: null, fragment: null };
  let fragment = null;
  const hashIdx = raw.indexOf("#");
  if (hashIdx !== -1) {
    fragment = raw.slice(hashIdx + 1).trim() || null;
    raw = raw.slice(0, hashIdx);
  }
  let norm = raw
    .replace(/^mmgis:\/\/docs\//i, "")
    .replace(/^\/?MMGIS\//i, "")
    .replace(/^\/?docs\/pages\//i, "");
  norm = trimSlashes(norm).toLowerCase();
  if (!norm || norm === "index" || norm === "overview") {
    return { entry: idx.bySlug.get("overview") || null, fragment };
  }
  const entry = idx.byPath.get(norm) || idx.bySlug.get(norm) || null;
  return { entry, fragment };
}

function findHeadingIndex(headings, q) {
  const exact = headings.findIndex((h) => h.text.toLowerCase() === q);
  if (exact !== -1) return exact;
  const qSlug = slugifyHeading(q);
  if (qSlug) {
    const bySlug = headings.findIndex((h) => slugifyHeading(h.text) === qSlug);
    if (bySlug !== -1) return bySlug;
  }
  return headings.findIndex((h) => h.text.toLowerCase().includes(q));
}

function sliceByHeading(entry, headingQuery) {
  const q = String(headingQuery || "").trim().toLowerCase();
  if (!q) return null;
  const targetIdx = findHeadingIndex(entry.headings, q);
  if (targetIdx === -1) return { found: false };

  const target = entry.headings[targetIdx];
  const lines = entry.body.split(/\r?\n/);
  let endLine = lines.length;
  for (let i = targetIdx + 1; i < entry.headings.length; i++) {
    if (entry.headings[i].level <= target.level) {
      endLine = entry.headings[i].line;
      break;
    }
  }
  return {
    found: true,
    heading: target.text,
    content: lines.slice(target.line, endLine).join("\n").trim(),
  };
}

function readDoc(
  { path: docPath, heading, maxChars = DEFAULT_MAX_CHARS } = {},
  docsRoot = DEFAULT_DOCS_ROOT
) {
  const idx = getDocsIndex(docsRoot);
  const { entry, fragment } = resolveDocTarget(idx, docPath);
  if (!entry) {
    return {
      found: false,
      error: `Documentation page '${docPath}' not found under docs/pages/. Call list_docs or search_docs to see valid paths and slugs.`,
    };
  }

  let content = entry.body.trim();
  if (content && !content.startsWith("# ")) {
    content = `# ${entry.title}\n\n${content}`;
  }
  let section = null;
  const effectiveHeading = heading || fragment;
  if (effectiveHeading) {
    const sliced = sliceByHeading(entry, effectiveHeading);
    if (!sliced || !sliced.found) {
      return {
        found: false,
        path: entry.path,
        slug: entry.slug,
        title: entry.title,
        headings: entry.headings.map((h) => h.text),
        error: `Heading '${effectiveHeading}' not found in '${entry.path}'. Available headings are listed in 'headings'.`,
      };
    }
    content = sliced.content;
    section = sliced.heading;
  }

  const limit = Math.min(
    Math.max(Number(maxChars) || DEFAULT_MAX_CHARS, 500),
    MAX_ALLOWED_CHARS
  );
  const truncated = content.length > limit;
  const output = truncated
    ? `${content.slice(0, limit)}\n\n...[truncated at ${limit} chars; pass 'heading' to read a specific section]`
    : content;

  return {
    found: true,
    path: entry.path,
    slug: entry.slug,
    uri: entry.uri,
    title: entry.title,
    folder: entry.folder,
    plugin: entry.plugin || null,
    section,
    headings: entry.headings.map((h) => h.text),
    truncated,
    totalChars: content.length,
    content: output,
  };
}

module.exports = {
  DEFAULT_DOCS_ROOT,
  DEFAULT_PLUGINS_ROOT,
  PLUGIN_TYPE_MAP,
  buildDocsIndex,
  getDocsIndex,
  clearDocsIndexCache,
  listDocs,
  searchDocs,
  readDoc,
};
