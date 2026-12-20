import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesRoot = path.join(docsRoot, "pages");

const TOP_LEVEL_ORDER = [
  "Setup",
  "Configure",
  "Tools",
  "APIs",
  "Database",
  "DataProcessing",
  "Scripts",
  "Migration",
  "Contributing",
  "Miscellaneous",
  "License",
];

const LABEL_OVERRIDES = {
  DataProcessing: "Data Processing",
  UserInterface: "User Interface",
  ThreeDTiles: "3D Tiles",
  UsersAccess: "Users & Access",
  GeneralOptions: "General Options",
  GeoDatasets: "GeoDatasets",
  AuthProviders: "Auth Providers",
  AdjacentServers: "Adjacent Servers",
};

function stripQuotes(s) {
  const t = String(s || "").trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1);
  }
  return t;
}

function trimSlashes(s) {
  let out = String(s || "").trim();
  while (out.startsWith("/")) out = out.slice(1);
  while (out.endsWith("/")) out = out.slice(0, -1);
  return out;
}

function parseDoc(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  let endIdx = -1;
  if (lines[0] === "---") {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === "---") {
        endIdx = i;
        break;
      }
    }
  }
  const body = (endIdx !== -1 ? lines.slice(endIdx + 1) : lines).join("\n").trim();
  let title = path.basename(filePath, path.extname(filePath));
  let slug = "";
  let order = 999;

  for (let i = 1; i < endIdx; i++) {
    const trimmed = lines[i].trim();
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!val) continue;
    if (key === "title") title = stripQuotes(val);
    else if (key === "slug") slug = trimSlashes(stripQuotes(val));
    else if (key === "order" && /^\d+$/.test(val)) order = Number(val);
  }
  return { title, slug, order, isEmpty: body.length === 0 };
}

function buildDirItems(dirPath, isTopLevel = false) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const mdFiles = entries
    .filter((e) => e.isFile() && /\.(md|mdx)$/i.test(e.name))
    .map((e) => ({ name: e.name, ...parseDoc(path.join(dirPath, e.name)) }));
  const subdirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_"))
    .map((e) => e.name);

  // If this folder only contains a single markdown file and no subdirs,
  // unwrap it directly as a leaf link instead of a redundant 1-item group.
  if (!isTopLevel && mdFiles.length === 1 && subdirs.length === 0) {
    const doc = mdFiles[0];
    return [
      {
        label: doc.title,
        link: doc.slug ? `/${doc.slug}/` : "/",
        _order: doc.order,
      },
    ];
  }

  const items = [];

  for (const doc of mdFiles) {
    if (doc.isEmpty) continue;
    items.push({
      label: doc.title,
      link: doc.slug ? `/${doc.slug}/` : "/",
      _order: Math.min(doc.order, 0),
    });
  }

  for (const sub of subdirs) {
    const subPath = path.join(dirPath, sub);
    const childItems = buildDirItems(subPath, false);
    if (childItems.length === 0) continue;

    if (childItems.length === 1 && "link" in childItems[0]) {
      items.push(childItems[0]);
    } else {
      const minOrder = Math.min(...childItems.map((c) => c._order ?? 999));
      items.push({
        label: LABEL_OVERRIDES[sub] || sub.replace(/_/g, " "),
        collapsed: true,
        items: childItems.map(({ _order, ...rest }) => rest),
        _order: minOrder,
      });
    }
  }

  items.sort((a, b) => (a._order - b._order) || a.label.localeCompare(b.label));
  return items;
}

export function buildSidebar() {
  const sidebar = [{ label: "Overview", link: "/" }];

  const topDirs = fs
    .readdirSync(pagesRoot, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== "Overview")
    .map((e) => e.name)
    .sort((a, b) => {
      const ia = TOP_LEVEL_ORDER.indexOf(a);
      const ib = TOP_LEVEL_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });

  for (const dir of topDirs) {
    const dirPath = path.join(pagesRoot, dir);
    const items = buildDirItems(dirPath, true);
    if (items.length === 0) continue;
    if (items.length === 1 && "link" in items[0]) {
      const { _order, ...leaf } = items[0];
      sidebar.push(leaf);
    } else {
      sidebar.push({
        label: LABEL_OVERRIDES[dir] || dir,
        collapsed: dir !== "Setup" && dir !== "Configure",
        items: items.map(({ _order, ...rest }) => rest),
      });
    }
  }

  return sidebar;
}
