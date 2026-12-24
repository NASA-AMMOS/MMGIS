const fs = require("fs");
const path = require("path");

const rootDir = `${__dirname}/..`;

function nearestExistingRealpath(targetPath) {
  let current = targetPath;
  while (true) {
    try {
      return fs.realpathSync(current);
    } catch (_) {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

function decodePathOnce(rawPath) {
  try {
    return { decoded: decodeURIComponent(String(rawPath)) };
  } catch (e) {
    return { error: 'Invalid URL encoding in path.' };
  }
}

// Best-effort repeated decode, only used to spot traversal hidden behind several
// layers of encoding. Stops at the first step that will not decode.
function fullyDecodePath(rawPath) {
  let decoded = String(rawPath);
  let prev = '';
  while (decoded !== prev) {
    prev = decoded;
    try {
      decoded = decodeURIComponent(decoded);
    } catch (e) {
      return { decoded: prev };
    }
  }
  return { decoded };
}

function resolveInMissions(rawDecoded) {
  if (rawDecoded.includes("\0")) {
    return { error: "Invalid path: null bytes are not allowed." };
  }
  // Normalise: accept both "Missions/…" and "/Missions/…"
  const decoded = rawDecoded.startsWith('/') ? rawDecoded : '/' + rawDecoded;
  if (!decoded.startsWith('/Missions')) {
    return { error: "Only paths beginning with '/Missions' are supported." };
  }
  const resolved = path.resolve(path.join(rootDir, decoded));
  const allowed = path.resolve(rootDir, 'Missions');
  const normalizedResolved = resolved.replace(/\\/g, '/');
  const normalizedAllowed = allowed.replace(/\\/g, '/');
  if (normalizedResolved !== normalizedAllowed && !normalizedResolved.startsWith(normalizedAllowed + '/')) {
    return { error: 'Invalid path: access denied.' };
  }
  // Guard against symlinks inside Missions/ pointing outside Missions/.
  if (fs.existsSync(allowed)) {
    const realAllowed = fs.realpathSync(allowed).replace(/\\/g, "/");
    const realTarget = nearestExistingRealpath(resolved);
    if (realTarget) {
      const normalizedReal = realTarget.replace(/\\/g, "/");
      if (
        normalizedReal !== realAllowed &&
        !normalizedReal.startsWith(realAllowed + "/")
      ) {
        return { error: "Invalid path: access denied." };
      }
    }
  }
  return { decoded, resolved };
}

/**
 * Validate and decode a path intended to access files under /Missions/.
 * Verifies the resolved path stays within the Missions directory (cross-mission
 * ../ is allowed) both once decoded — the form its consumers see — and fully
 * decoded, so traversal cannot hide behind extra layers of encoding.
 *
 * @param {string} rawPath - The raw path string from the request.
 * @returns {{ error: string }|{ decoded: string, resolved: string }}
 *   On failure: `{ error }` with a user-facing message.
 *   On success: `{ decoded, resolved }` — the decoded path and its absolute resolved form.
 */
function validateMissionsPath(rawPath) {
  const once = decodePathOnce(rawPath);
  if (once.error) return once;
  const deep = resolveInMissions(fullyDecodePath(rawPath).decoded);
  if (deep.error) return deep;
  return resolveInMissions(once.decoded);
}

function extractMissionFromPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return null;
  if (rawPath.includes("\0") || /%00/i.test(rawPath)) return "__invalid_path__";
  const deep = fullyDecodePath(rawPath.trim()).decoded;
  if (deep.includes("\0") || deep.includes("\\")) return "__invalid_path__";
  if (deep.split("/").some((seg) => seg === "..")) return "__invalid_path__";
  const normalized = path.posix.normalize(deep);
  const m = normalized.match(/^\/?Missions\/([^/]+)(?:\/|$)/i);
  return m ? m[1] : null;
}

module.exports = validateMissionsPath;
module.exports.fullyDecodePath = fullyDecodePath;
module.exports.decodePathOnce = decodePathOnce;
module.exports.extractMissionFromPath = extractMissionFromPath;
