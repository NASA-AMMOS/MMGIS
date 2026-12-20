import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(docsRoot, "..");
const pluginsRoot = path.join(repoRoot, "plugins");
const outRoot = path.join(docsRoot, "generated-plugin-docs");

export const PLUGIN_TYPE_MAP = {
  tools: { topDir: "Tools", subDir: "", slugPrefix: "tools" },
  layertypes: { topDir: "LayerTypes", subDir: "", slugPrefix: "configure/layers" },
  layerattachments: { topDir: "LayerAttachments", subDir: "", slugPrefix: "layer-attachments" },
  backend: { topDir: "Backends", subDir: "", slugPrefix: "backends" },
  auth: { topDir: "AuthProviders", subDir: "", slugPrefix: "auth-providers" },
  components: { topDir: "Components", subDir: "", slugPrefix: "plugins/components" },
  interactions: { topDir: "Interactions", subDir: "", slugPrefix: "plugins/interactions" },
  connections: { topDir: "Connections", subDir: "", slugPrefix: "plugins/connections" },
};

function toKebab(str) {
  return String(str || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function yamlEscape(val) {
  return JSON.stringify(String(val || "").replace(/\s+/g, " ").trim());
}

function splitFrontmatter(raw) {
  const lines = String(raw || "").split(/\r?\n/);
  if (lines[0] !== "---") {
    return { fmLines: [], body: String(raw || "") };
  }
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") {
      return {
        fmLines: lines.slice(1, i),
        body: lines.slice(i + 1).join("\n"),
      };
    }
  }
  return { fmLines: [], body: String(raw || "") };
}

function hasFmKey(fmLines, key) {
  const re = new RegExp(`^${key}\\s*:`);
  return fmLines.some((l) => re.test(l));
}

function extractFirstHeading(body) {
  const lines = body.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^#\s+(.+?)\s*#*$/);
    if (m) return m[1].trim();
  }
  return null;
}

function stripLeadingH1(body) {
  const lines = body.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i < lines.length && /^#\s+/.test(lines[i])) {
    lines.splice(i, 1);
    while (i < lines.length && lines[i].trim() === "") lines.splice(i, 1);
  }
  return lines.join("\n").trim();
}

function extractFirstParagraph(body) {
  const lines = body.split(/\r?\n/);
  const buf = [];
  let inFence = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (!trimmed) {
      if (buf.length > 0) break;
      continue;
    }
    if (/^(#|:::|>|\||[-*+]\s|\d+\.\s|<)/.test(trimmed)) {
      if (buf.length > 0) break;
      continue;
    }
    buf.push(trimmed);
  }
  const text = buf
    .join(" ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 180 ? text.slice(0, 177).replace(/\s+\S*$/, "") + "." : text;
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

export function discoverPluginDocs(root = pluginsRoot) {
  const found = [];
  if (!fs.existsSync(root)) return found;

  const containers = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();

  for (const container of containers) {
    const containerDir = path.join(root, container);
    const types = fs
      .readdirSync(containerDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort();

    for (const type of types) {
      const mapping = PLUGIN_TYPE_MAP[type.toLowerCase()];
      if (!mapping) continue;
      const typeDir = path.join(containerDir, type);
      const pluginDirs = fs
        .readdirSync(typeDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith("."))
        .map((d) => d.name)
        .sort();

      for (const pluginName of pluginDirs) {
        const pluginDir = path.join(typeDir, pluginName);
        const manifestPath = path.join(pluginDir, "plugin.json");
        if (!fs.existsSync(manifestPath)) continue;

        const filesInDir = fs
          .readdirSync(pluginDir, { withFileTypes: true })
          .filter((d) => d.isFile())
          .map((d) => d.name);
        const docFile =
          filesInDir.find((f) => /^docs\.md$/i.test(f)) ||
          filesInDir.find((f) => /^readme\.md$/i.test(f)) ||
          null;
        const docPath = docFile ? path.join(pluginDir, docFile) : null;
        if (!docPath) continue;

        const manifest = readJsonSafe(manifestPath) || {};
        found.push({
          container,
          type: type.toLowerCase(),
          pluginName,
          docPath,
          docFile: path.basename(docPath),
          manifest,
          mapping,
        });
      }
    }
  }
  return found;
}

export function syncPluginDocs() {
  fs.rmSync(outRoot, { recursive: true, force: true });
  fs.mkdirSync(outRoot, { recursive: true });

  const discovered = discoverPluginDocs(pluginsRoot);
  for (const item of discovered) {
    const raw = fs.readFileSync(item.docPath, "utf8");
    const { fmLines, body: rawBody } = splitFrontmatter(raw);
    const body = stripLeadingH1(rawBody);
    if (!body) continue;

    const outFm = [...fmLines];
    const defaultTitle =
      item.manifest.display_name ||
      item.manifest.name ||
      extractFirstHeading(rawBody) ||
      item.pluginName;
    const defaultSlug = `${item.mapping.slugPrefix}/${toKebab(item.pluginName)}`;
    const defaultDesc =
      (typeof item.manifest.description === "string" && item.manifest.description.trim()) ||
      extractFirstParagraph(body) ||
      `${defaultTitle} plugin documentation.`;

    if (!hasFmKey(outFm, "title")) {
      outFm.unshift(`title: ${yamlEscape(defaultTitle)}`);
    }
    if (!hasFmKey(outFm, "slug")) {
      outFm.push(`slug: ${defaultSlug}`);
    }
    if (!hasFmKey(outFm, "description")) {
      outFm.push(`description: ${yamlEscape(defaultDesc)}`);
    }
    if (item.container !== "core" && !hasFmKey(outFm, "sidebar")) {
      outFm.push("sidebar:");
      outFm.push("  badge:");
      outFm.push("    text: External");
      outFm.push("    variant: tip");
    }

    const destDir = path.join(
      outRoot,
      item.mapping.topDir,
      item.mapping.subDir,
      item.pluginName
    );
    fs.mkdirSync(destDir, { recursive: true });
    const destFile = path.join(destDir, `${item.pluginName}.md`);
    const content = `---\n${outFm.join("\n")}\n---\n\n${body}\n`;
    fs.writeFileSync(destFile, content, "utf8");
  }

  return discovered.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const count = syncPluginDocs();
  console.log(`Synced ${count} plugin doc(s) into docs/generated-plugin-docs/`);
}
