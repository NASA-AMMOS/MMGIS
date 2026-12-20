import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pagesRoot = path.join(docsRoot, "pages");

const TOP_LEVEL_ORDER = [
  "Setup",
  "Configure",
  "Plugins",
  "Tools",
  "LayerTypes",
  "Backends",
  "AuthProviders",
  "AdjacentServers",
  "MCP",
  "APIs",
  "DataProcessing",
  "Scripts",
  "Migration",
  "Contributing",
  "Miscellaneous",
  "License",
];

const LABEL_OVERRIDES = {
  Plugins: "Plugin System",
  DataProcessing: "Data Processing",
  UserInterface: "User Interface",
  ThreeDTiles: "3D Tiles",
  UsersAccess: "Users & Access",
  GeneralOptions: "General Options",
  GeoDatasets: "GeoDatasets",
  AuthProviders: "Auth Providers",
  AdjacentServers: "Adjacent Servers",
  LayerTypes: "Layer Types",
  LayerAttachments: "Layer Attachments",
  TiTilerPgSTAC: "TiTiler-pgSTAC",
  PluginTools: "Plugin MCP Tools",
  MCP: "MCP Server",
  Backends: "Backends",
  Scripts: "Auxiliary Scripts",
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
  let sidebarLabel = null;
  let badgeText = null;
  let badgeVariant = null;
  let slug = "";
  let order = 999;

  let inSidebar = false;
  let inBadge = false;
  for (let i = 1; i < endIdx; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;
    const indent = line.length - line.trimStart().length;
    if (indent === 0) {
      inSidebar = trimmed === "sidebar:";
      inBadge = false;
    } else if (inSidebar && indent === 2 && trimmed === "badge:") {
      inBadge = true;
      continue;
    } else if (indent <= 2) {
      inBadge = false;
    }

    const colonIdx = trimmed.indexOf(":");
    if (colonIdx <= 0) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    const val = trimmed.slice(colonIdx + 1).trim();
    if (!val) continue;

    if (indent === 0 && key === "title") title = stripQuotes(val);
    else if (indent === 0 && key === "slug") slug = trimSlashes(stripQuotes(val));
    else if (inSidebar && !inBadge && key === "label") sidebarLabel = stripQuotes(val);
    else if (inSidebar && !inBadge && key === "order" && /^\d+$/.test(val)) order = Number(val);
    else if (inBadge && key === "text") badgeText = stripQuotes(val);
    else if (inBadge && key === "variant") badgeVariant = stripQuotes(val);
  }

  const badge = badgeText
    ? badgeVariant
      ? { text: badgeText, variant: badgeVariant }
      : badgeText
    : null;

  return {
    title,
    label: sidebarLabel || title,
    hasCustomLabel: Boolean(sidebarLabel),
    badge,
    slug,
    order,
    isEmpty: body.length === 0,
  };
}

function makeLinkItem(doc, sortOrder) {
  const item = {
    label: doc.label,
    link: doc.slug ? `/${doc.slug}/` : "/",
    _order: sortOrder,
  };
  if (doc.badge) item.badge = doc.badge;
  return item;
}

function buildDirNode(dirPath, isTopLevel = false) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const mdFiles = entries
    .filter((e) => e.isFile() && /\.(md|mdx)$/i.test(e.name))
    .map((e) => ({ name: e.name, ...parseDoc(path.join(dirPath, e.name)) }));
  const subdirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !e.name.startsWith("_"))
    .map((e) => e.name);

  // Use the folder's own index doc order for positioning this folder among siblings
  const folderOrder =
    mdFiles.length > 0 ? Math.min(...mdFiles.map((d) => d.order)) : 999;

  // Single-file leaf folder (e.g. Setup/ENVs/ENVs.md) -> unwrap directly as a link
  if (!isTopLevel && mdFiles.length === 1 && subdirs.length === 0) {
    if (mdFiles[0].isEmpty) return { items: [], folderOrder };
    return { items: [makeLinkItem(mdFiles[0], mdFiles[0].order)], folderOrder };
  }

  const items = [];

  for (const doc of mdFiles) {
    if (doc.isEmpty) continue;
    // Pin non-empty section index page to top of its own group as "Overview"
    const isGroupIndex = subdirs.length > 0;
    const item = makeLinkItem(doc, -1);
    if (isGroupIndex && !doc.hasCustomLabel) item.label = "Overview";
    items.push(item);
  }

  for (const sub of subdirs) {
    const subPath = path.join(dirPath, sub);
    const child = buildDirNode(subPath, false);
    if (child.items.length === 0) continue;

    if (child.items.length === 1 && "link" in child.items[0]) {
      items.push(child.items[0]);
    } else {
      items.push({
        label: LABEL_OVERRIDES[sub] || sub.replaceAll("_", " "),
        collapsed: true,
        items: child.items.map(({ _order, ...rest }) => rest),
        _order: child.folderOrder,
      });
    }
  }

  items.sort((a, b) => a._order - b._order || a.label.localeCompare(b.label));
  return { items, folderOrder };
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
    const node = buildDirNode(dirPath, true);
    if (node.items.length === 0) continue;
    // Keep standalone top-level leaves (License, Scripts) unwrapped; keep named sections grouped
    if (node.items.length === 1 && "link" in node.items[0] && (dir === "License" || dir === "Scripts")) {
      const { _order, ...leaf } = node.items[0];
      sidebar.push(leaf);
    } else {
      sidebar.push({
        label: LABEL_OVERRIDES[dir] || dir,
        collapsed: dir !== "Setup" && dir !== "Configure",
        items: node.items.map(({ _order, ...rest }) => rest),
      });
    }
  }

  return sidebar;
}
