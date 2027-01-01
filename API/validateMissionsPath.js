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
function missionFolderFromResolved(resolvedPath) {
  const allowed = path.resolve(rootDir, "Missions");
  const rel = path.relative(allowed, resolvedPath).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  return rel.split("/").filter(Boolean)[0] || null;
}

function validateMissionsPath(rawPath) {
  const once = decodePathOnce(rawPath);
  if (once.error) return once;
  const deep = resolveInMissions(fullyDecodePath(rawPath).decoded);
  if (deep.error) return deep;
  const onceResolved = resolveInMissions(once.decoded);
  if (onceResolved.error) return onceResolved;
  // Reject multi-layer encoded traversal that would change the resolved mission folder
  // if a downstream consumer decodes the path again (e.g. /Missions/A/%252e%252e/B/x).
  if (
    missionFolderFromResolved(onceResolved.resolved) !==
    missionFolderFromResolved(deep.resolved)
  ) {
    return { error: "Invalid path: access denied." };
  }
  return onceResolved;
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

function checkRelativeMissionAccess(req, relPath) {
  if (!relPath || relPath.startsWith("..") || path.isAbsolute(relPath)) {
    return Promise.resolve(false);
  }
  const {
    checkMissionFileViewingPermission,
  } = require("../plugins/core/backend/Config/routes/configs");
  return new Promise((resolve) => {
    const subReq = Object.create(req, {
      path: { value: "/" + relPath, configurable: true },
    });
    const mockRes = {
      sendStatus: () => resolve(false),
      status: () => ({
        json: () => resolve(false),
        send: () => resolve(false),
      }),
    };
    const guard = checkMissionFileViewingPermission(() => resolve(false));
    guard(subReq, mockRes, () => resolve(true));
  });
}

async function canViewMissionsPath(req, pathResult) {
  if (
    !pathResult ||
    pathResult.error ||
    !pathResult.resolved ||
    !pathResult.decoded
  ) {
    return false;
  }
  if (extractMissionFromPath(pathResult.decoded) === "__invalid_path__") {
    return false;
  }
  const allowed = path.resolve(rootDir, "Missions");
  const rel = path.relative(allowed, pathResult.resolved).replace(/\\/g, "/");
  if (!(await checkRelativeMissionAccess(req, rel))) {
    return false;
  }
  if (fs.existsSync(allowed)) {
    const realAllowed = fs.realpathSync(allowed);
    const realTarget = nearestExistingRealpath(pathResult.resolved);
    if (realTarget) {
      const realRel = path.relative(realAllowed, realTarget).replace(/\\/g, "/");
      if (
        realRel &&
        realRel !== rel &&
        !(await checkRelativeMissionAccess(req, realRel))
      ) {
        return false;
      }
    }
  }
  return true;
}

module.exports = validateMissionsPath;
module.exports.fullyDecodePath = fullyDecodePath;
module.exports.decodePathOnce = decodePathOnce;
module.exports.extractMissionFromPath = extractMissionFromPath;
module.exports.canViewMissionsPath = canViewMissionsPath;
