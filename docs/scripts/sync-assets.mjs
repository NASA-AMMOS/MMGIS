import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const docsRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcAssets = path.join(docsRoot, "assets");
const destAssets = path.join(docsRoot, "public", "assets");

if (fs.existsSync(srcAssets)) {
  fs.rmSync(destAssets, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(destAssets), { recursive: true });
  fs.cpSync(srcAssets, destAssets, { recursive: true });
}
