// Dynamic, read-only indexer for MMGIS Markdown documentation under docs/pages/.
// Serves both MCP tools (list_docs, search_docs, read_doc) and dynamic MCP
// resources (mmgis://docs/<slug>) from the exact same Markdown files built by
// the Astro Starlight documentation site.
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_DOCS_ROOT = path.resolve(__dirname, "../../../../docs/pages");
const DEFAULT_MAX_CHARS = 24000;
const MAX_ALLOWED_CHARS = 60000;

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

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) {
    return { meta: {}, body: raw };
  }
  const fmText = match[1];
  const body = raw.slice(match[0].length);
  const meta = {};
  const titleM = fmText.match(/^title:\s*(.+)$/m);
  const slugM = fmText.match(/^slug:\s*(.+)$/m);
  const descM = fmText.match(/^description:\s*(.+)$/m);
  const permalinkM = fmText.match(/^permalink:\s*(.+)$/m);
  const orderM = fmText.match(/^\s*(?:order|nav_order):\s*(\d+)$/m);
  if (titleM) meta.title = stripQuotes(titleM[1]);
  if (slugM) meta.slug = stripQuotes(slugM[1]).replace(/^\/+|\/+$/g, "");
  else if (permalinkM)
    meta.slug = stripQuotes(permalinkM[1]).replace(/^\/+|\/+$/g, "");
  if (descM) meta.description = stripQuotes(descM[1]);
  if (orderM) meta.order = Number(orderM[1]);
  return { meta, body };
}

function extractHeadings(body) {
  const lines = body.split(/\r?\n/);
  const headings = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) {
      headings.push({
        level: m[1].length,
        text: m[2].trim(),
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

function buildDocsIndex(docsRoot = DEFAULT_DOCS_ROOT) {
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
    };
  }

  const files = [];
  walkMarkdownFiles(realRoot, realRoot, files);
  files.sort();

  const entries = [];
  const byPath = new Map();
  const bySlug = new Map();
  const folderSet = new Set();

  for (const absPath of files) {
    let raw;
    try {
      raw = fs.readFileSync(absPath, "utf8");
    } catch {
      continue;
    }
    const relPath = path.relative(realRoot, absPath).split(path.sep).join("/");
    const folder = path.posix.dirname(relPath);
    if (folder && folder !== ".") {
      const parts = folder.split("/");
      for (let i = 1; i <= parts.length; i++) {
        folderSet.add(parts.slice(0, i).join("/"));
      }
    }
    const { meta, body } = parseFrontmatter(raw);
    const title =
      meta.title || path.posix.basename(relPath, path.posix.extname(relPath));
    const slug =
      meta.slug !== undefined
        ? meta.slug === ""
          ? "overview"
          : meta.slug
        : relPath.replace(/\.[^.]+$/, "").toLowerCase();
    const headings = extractHeadings(body);

    const entry = {
      path: relPath,
      folder: folder === "." ? "" : folder,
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

    entries.push(entry);
    byPath.set(entry.pathLower, entry);
    byPath.set(entry.pathLower.replace(/\.[^.]+$/, ""), entry);
    bySlug.set(entry.slugLower, entry);
  }

  return {
    root: realRoot,
    entries,
    byPath,
    bySlug,
    folders: [...folderSet].sort(),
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

function listDocs({ folder } = {}, docsRoot = DEFAULT_DOCS_ROOT) {
  const idx = getDocsIndex(docsRoot);
  const normFolder = folder
    ? String(folder).trim().replace(/^\/+|\/+$/g, "").toLowerCase()
    : "";

  const matched = normFolder
    ? idx.entries.filter(
        (e) =>
          e.folder.toLowerCase() === normFolder ||
          e.folder.toLowerCase().startsWith(normFolder + "/") ||
          e.slugLower === normFolder ||
          e.slugLower.startsWith(normFolder + "/")
      )
    : idx.entries;

  const folders = normFolder
    ? idx.folders.filter(
        (f) =>
          f.toLowerCase() === normFolder ||
          f.toLowerCase().startsWith(normFolder + "/")
      )
    : idx.folders;

  return {
    totalDocs: matched.length,
    folderFilter: folder || null,
    folders,
    docs: matched.map((e) => ({
      path: e.path,
      slug: e.slug,
      uri: e.uri,
      title: e.title,
      folder: e.folder,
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

function searchDocs(
  { query, folder, limit = 10 } = {},
  docsRoot = DEFAULT_DOCS_ROOT
) {
  const q = String(query || "").trim();
  if (!q) {
    return { query: "", totalMatches: 0, results: [] };
  }
  const idx = getDocsIndex(docsRoot);
  const normFolder = folder
    ? String(folder).trim().replace(/^\/+|\/+$/g, "").toLowerCase()
    : "";
  const cap = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const phrase = q.toLowerCase();
  const terms = phrase.split(/\s+/).filter((t) => t.length >= 2);
  const searchTerms = terms.length > 0 ? terms : [phrase];

  const scored = [];
  for (const e of idx.entries) {
    if (
      normFolder &&
      e.folder.toLowerCase() !== normFolder &&
      !e.folder.toLowerCase().startsWith(normFolder + "/") &&
      e.slugLower !== normFolder &&
      !e.slugLower.startsWith(normFolder + "/")
    ) {
      continue;
    }

    let score = 0;
    if (e.titleLower.includes(phrase)) score += 25;
    if (e.slugLower.includes(phrase) || e.pathLower.includes(phrase))
      score += 18;
    if (e.bodyLower.includes(phrase)) score += 12;

    const matchedHeadings = [];
    for (const h of e.headings) {
      const hl = h.text.toLowerCase();
      if (hl.includes(phrase) || searchTerms.some((t) => hl.includes(t))) {
        matchedHeadings.push(h.text);
        score += hl.includes(phrase) ? 10 : 4;
      }
    }

    let termHits = 0;
    for (const t of searchTerms) {
      if (e.titleLower.includes(t)) score += 8;
      if (e.pathLower.includes(t) || e.slugLower.includes(t)) score += 5;
      if (e.bodyLower.includes(t)) {
        termHits++;
        // Count up to 10 occurrences to reward topical density without huge-doc bias
        let pos = 0;
        let count = 0;
        while (count < 10 && (pos = e.bodyLower.indexOf(t, pos)) !== -1) {
          count++;
          pos += t.length;
        }
        score += count;
      }
    }

    if (searchTerms.length > 1 && termHits === searchTerms.length) {
      score += 10;
    }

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

function resolveDocEntry(idx, inputPath) {
  let norm = String(inputPath || "").trim().replace(/\\/g, "/");
  if (!norm) return null;
  if (norm.includes("..")) return null;
  norm = norm
    .replace(/^mmgis:\/\/docs\//i, "")
    .replace(/^\/?MMGIS\//i, "")
    .replace(/^\/?docs\/pages\//i, "")
    .replace(/^\/+|\/+$/g, "")
    .toLowerCase();
  if (!norm) return idx.bySlug.get("overview") || null;
  return idx.byPath.get(norm) || idx.bySlug.get(norm) || null;
}

function sliceByHeading(entry, headingQuery) {
  const q = String(headingQuery || "").trim().toLowerCase();
  if (!q) return null;
  const targetIdx = entry.headings.findIndex(
    (h) => h.text.toLowerCase() === q || h.text.toLowerCase().includes(q)
  );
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
  const entry = resolveDocEntry(idx, docPath);
  if (!entry) {
    return {
      found: false,
      error: `Documentation page '${docPath}' not found under docs/pages/. Call list_docs or search_docs to see valid paths and slugs.`,
    };
  }

  let content = entry.body.trim();
  let section = null;
  if (heading) {
    const sliced = sliceByHeading(entry, heading);
    if (!sliced || !sliced.found) {
      return {
        found: false,
        path: entry.path,
        slug: entry.slug,
        title: entry.title,
        headings: entry.headings.map((h) => h.text),
        error: `Heading '${heading}' not found in '${entry.path}'. Available headings are listed in 'headings'.`,
      };
    }
    section = sliced.heading;
    content = sliced.content;
  }

  const limit = Math.min(
    Math.max(Number(maxChars) || DEFAULT_MAX_CHARS, 500),
    MAX_ALLOWED_CHARS
  );
  const truncated = content.length > limit;
  if (truncated) {
    content =
      content.slice(0, limit) +
      "\n\n... [truncated — pass a `heading` from `headings` to read a specific section in full]";
  }

  return {
    found: true,
    path: entry.path,
    slug: entry.slug,
    uri: entry.uri,
    title: entry.title,
    section,
    headings: entry.headings.map((h) => h.text),
    truncated,
    content,
  };
}

module.exports = {
  DEFAULT_DOCS_ROOT,
  getDocsIndex,
  clearDocsIndexCache,
  listDocs,
  searchDocs,
  readDoc,
};
