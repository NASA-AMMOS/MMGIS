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

function parseDoc(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const fm = m ? m[1] : "";
  const body = m ? raw.slice(m[0].length).trim() : raw.trim();
  const titleM = fm.match(/^title:\s*(.+)$/m);
  const slugM = fm.match(/^slug:\s*(.+)$/m);
  const orderM = fm.match(/^\s*order:\s*(\d+)$/m);
  const title = titleM
    ? stripQuotes(titleM[1])
    : path.basename(filePath, path.extname(filePath));
  const slug = slugM ? stripQuotes(slugM[1]).replace(/^\/+|\/+$/g, "") : "";
  const order = orderM ? Number(orderM[1]) : 999;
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
