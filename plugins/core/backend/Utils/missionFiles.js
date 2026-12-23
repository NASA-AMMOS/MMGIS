const fs = require("fs");
const path = require("path");
const validateMissionsPath = require("../../../../API/validateMissionsPath");

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const DEFAULT_MAX_DEPTH = 2;
const MAX_DEPTH = 4;
const MAX_SCANNED_ENTRIES = 5000;
const TIME_BUDGET_MS = 2000;
const TMS_PEEK_LIMIT = 32;
const TMS_NUMERIC_DIR_THRESHOLD = 3;

function normalizeExtension(ext) {
  const s = String(ext || "")
    .trim()
    .toLowerCase();
  if (!s) return null;
  const withDot = s.startsWith(".") ? s : `.${s}`;
  if (!/^\.[a-z0-9][a-z0-9._-]{0,31}$/.test(withDot)) return null;
  return withDot;
}

function parseAllowedExtensionsEnv(raw) {
  if (raw == null || String(raw).trim() === "") return null;
  const s = String(raw).trim();
  if (s === "*") return null;
  let items = [];
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) items = parsed;
    } catch (_) {
      return [];
    }
  } else {
    items = s.split(",");
  }
  const normalized = items.map(normalizeExtension).filter(Boolean);
  return Array.from(new Set(normalized));
}

function normalizeRequestedExtensions(exts) {
  if (!Array.isArray(exts) || exts.length === 0) return null;
  const normalized = exts.map(normalizeExtension).filter(Boolean);
  return normalized.length > 0 ? new Set(normalized) : null;
}

/**
 * Linear-time glob matcher supporting '*' and '?' (no regexes, 100% ReDoS-safe).
 */
function globMatch(text, pattern) {
  let ti = 0;
  let pi = 0;
  let starIdx = -1;
  let matchIdx = 0;
  while (ti < text.length) {
    if (pi < pattern.length && (pattern[pi] === "?" || pattern[pi] === text[ti])) {
      ti++;
      pi++;
    } else if (pi < pattern.length && pattern[pi] === "*") {
      starIdx = pi;
      matchIdx = ti;
      pi++;
    } else if (starIdx !== -1) {
      pi = starIdx + 1;
      matchIdx++;
      ti = matchIdx;
    } else {
      return false;
    }
  }
  while (pi < pattern.length && pattern[pi] === "*") pi++;
  return pi === pattern.length;
}

function compilePatternMatcher(rawPattern) {
  if (rawPattern == null || String(rawPattern).trim() === "") return null;
  const p = String(rawPattern).trim().slice(0, 128).toLowerCase();
  if (!p) return null;
  const hasWildcard = p.includes("*") || p.includes("?");
  if (!hasWildcard) {
    return (name, relPath) =>
      name.toLowerCase().includes(p) || relPath.toLowerCase().includes(p);
  }
  const matchPath = p.includes("/");
  return (name, relPath) =>
    globMatch((matchPath ? relPath : name).toLowerCase(), p);
}

function isWithinRoot(candidatePath, rootPath) {
  const normCandidate = candidatePath.replace(/\\/g, "/");
  const normRoot = rootPath.replace(/\\/g, "/");
  return (
    normCandidate === normRoot || normCandidate.startsWith(`${normRoot}/`)
  );
}

/**
 * Peek up to TMS_PEEK_LIMIT entries of a directory using opendir() to detect
 * TMS/XYZ tile pyramids (>=3 purely numeric zoom subdirs like 0/, 1/, 2/)
 * without ever materializing huge directories in memory.
 */
async function looksLikeTilesetDir(dirPath, state) {
  let dir;
  try {
    dir = await fs.promises.opendir(dirPath);
    let peeked = 0;
    let numericDirs = 0;
    for await (const dirent of dir) {
      peeked++;
      state.scanned++;
      if (dirent.isDirectory() && /^\d+$/.test(dirent.name)) {
        numericDirs++;
        if (numericDirs >= TMS_NUMERIC_DIR_THRESHOLD) {
          let tilemapResourceStat = null;
          try {
            const tmrPath = path.join(dirPath, "tilemapresource.xml");
            const st = await fs.promises.stat(tmrPath);
            if (st.isFile()) tilemapResourceStat = st;
          } catch (_) {
            // no tilemapresource.xml in this pyramid
          }
          return { isTileset: true, tilemapResourceStat };
        }
      }
      if (
        peeked >= TMS_PEEK_LIMIT ||
        state.scanned >= state.maxScanned ||
        Date.now() - state.startedAt >= state.timeBudgetMs
      ) {
        break;
      }
    }
  } catch (_) {
    return { isTileset: false, tilemapResourceStat: null };
  } finally {
    if (dir) {
      try {
        await dir.close();
      } catch (_) {
        // already closed by for-await exhaustion
      }
    }
  }
  return { isTileset: false, tilemapResourceStat: null };
}

/**
 * Stream-list files and directories inside /Missions/<mission>/<subpath>
 * with strict mission containment, extension allowlist filtering, scan/time
 * budgets, and automatic TMS tile-pyramid skipping.
 */
async function listMissionFiles({
  mission,
  subpath = "",
  recursive = false,
  maxDepth = DEFAULT_MAX_DEPTH,
  extensions = null,
  pattern = null,
  limit = DEFAULT_LIMIT,
  env = process.env,
  missionsRootDir = null,
  maxScanned = MAX_SCANNED_ENTRIES,
  timeBudgetMs = TIME_BUDGET_MS,
}) {
  if (typeof mission !== "string" || !mission.trim()) {
    return { status: "failure", httpStatus: 400, message: "Missing required 'mission' parameter." };
  }
  const cleanMission = mission.trim();
  if (
    cleanMission === "." ||
    cleanMission === ".." ||
    /[\\/\0]/.test(cleanMission)
  ) {
    return { status: "failure", httpStatus: 400, message: "Invalid mission name." };
  }

  const cleanSubpath = String(subpath || "")
    .trim()
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");

  if (cleanSubpath.includes("\0")) {
    return { status: "failure", httpStatus: 400, message: "Invalid path: null bytes are not allowed." };
  }

  if (
    cleanSubpath &&
    cleanSubpath.split(/[\\/]/).some((seg) => seg.startsWith(".") && seg !== "." && seg !== "..")
  ) {
    return {
      status: "failure",
      httpStatus: 400,
      message: "Invalid path: hidden files and directories are not accessible.",
    };
  }

  let missionRootResolved;
  let targetResolved;
  if (missionsRootDir) {
    const base = path.resolve(missionsRootDir);
    missionRootResolved = path.resolve(base, cleanMission);
    targetResolved = cleanSubpath
      ? path.resolve(missionRootResolved, cleanSubpath)
      : missionRootResolved;
    if (!isWithinRoot(targetResolved, missionRootResolved)) {
      return { status: "failure", httpStatus: 400, message: "Invalid path: escapes mission directory." };
    }
  } else {
    const missionCheck = validateMissionsPath(`/Missions/${cleanMission}`);
    if (missionCheck.error) {
      return { status: "failure", httpStatus: 400, message: missionCheck.error };
    }
    const targetRaw = cleanSubpath
      ? `/Missions/${cleanMission}/${cleanSubpath}`
      : `/Missions/${cleanMission}`;
    const targetCheck = validateMissionsPath(targetRaw);
    if (targetCheck.error) {
      return { status: "failure", httpStatus: 400, message: targetCheck.error };
    }
    missionRootResolved = missionCheck.resolved;
    targetResolved = targetCheck.resolved;
    if (!isWithinRoot(targetResolved, missionRootResolved)) {
      return { status: "failure", httpStatus: 400, message: "Invalid path: escapes mission directory." };
    }
  }

  let missionRootReal;
  let targetReal;
  try {
    missionRootReal = await fs.promises.realpath(missionRootResolved);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return {
        status: "failure",
        httpStatus: 404,
        message: `Mission directory not found for '${cleanMission}'.`,
      };
    }
    return { status: "failure", httpStatus: 500, message: "Failed to access mission directory." };
  }

  try {
    targetReal = await fs.promises.realpath(targetResolved);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return {
        status: "failure",
        httpStatus: 404,
        message: `Directory not found: '${cleanSubpath || "/"}'.`,
      };
    }
    return { status: "failure", httpStatus: 500, message: "Failed to access target directory." };
  }

  if (!isWithinRoot(targetReal, missionRootReal)) {
    return {
      status: "failure",
      httpStatus: 400,
      message: "Invalid path: symlink escapes mission directory.",
    };
  }

  let targetStat;
  try {
    targetStat = await fs.promises.stat(targetReal);
  } catch (_) {
    return { status: "failure", httpStatus: 404, message: "Target directory not found." };
  }
  if (!targetStat.isDirectory()) {
    return { status: "failure", httpStatus: 400, message: "Target path is not a directory." };
  }

  const effectiveLimit = Math.min(
    Math.max(1, Number.parseInt(limit, 10) || DEFAULT_LIMIT),
    MAX_LIMIT
  );
  const parsedMaxDepth = Number.parseInt(maxDepth, 10);
  const effectiveMaxDepth = recursive
    ? Math.min(
        Math.max(0, Number.isFinite(parsedMaxDepth) ? parsedMaxDepth : DEFAULT_MAX_DEPTH),
        MAX_DEPTH
      )
    : 0;

  const envAllowlist = parseAllowedExtensionsEnv(
    env && env.MCP_MISSION_FILES_ALLOWED_EXTENSIONS
  );
  const envAllowSet = envAllowlist ? new Set(envAllowlist) : null;
  const reqExtSet = normalizeRequestedExtensions(extensions);
  const patternMatcher = compilePatternMatcher(pattern);

  const state = {
    entries: [],
    scanned: 0,
    truncated: false,
    truncatedReason: null,
    startedAt: Date.now(),
    maxScanned,
    timeBudgetMs,
  };

  function checkBudget() {
    if (state.entries.length >= effectiveLimit) {
      state.truncated = true;
      state.truncatedReason = state.truncatedReason || "limit";
      return false;
    }
    if (state.scanned >= state.maxScanned) {
      state.truncated = true;
      state.truncatedReason = state.truncatedReason || "scan_budget";
      return false;
    }
    if (Date.now() - state.startedAt >= state.timeBudgetMs) {
      state.truncated = true;
      state.truncatedReason = state.truncatedReason || "time_budget";
      return false;
    }
    return true;
  }

  async function walk(currentRealDir, relPrefix, depth) {
    if (!checkBudget()) return;
    let dir;
    const subdirsToRecurse = [];
    try {
      dir = await fs.promises.opendir(currentRealDir);
      for await (const dirent of dir) {
        if (!checkBudget()) break;
        state.scanned++;

        // Never expose hidden dotfiles/dotdirs
        if (dirent.name.startsWith(".")) continue;

        const childFullPath = path.join(currentRealDir, dirent.name);
        const childRelPath = relPrefix ? `${relPrefix}/${dirent.name}` : dirent.name;
        const childUrl = `/Missions/${cleanMission}/${childRelPath}`;

        let isDir = dirent.isDirectory();
        let isFile = dirent.isFile();
        let resolvedChildPath = childFullPath;

        if (dirent.isSymbolicLink()) {
          try {
            resolvedChildPath = await fs.promises.realpath(childFullPath);
            if (!isWithinRoot(resolvedChildPath, missionRootReal)) {
              continue; // symlink escapes mission root
            }
            const lstat = await fs.promises.stat(resolvedChildPath);
            isDir = lstat.isDirectory();
            isFile = lstat.isFile();
          } catch (_) {
            continue; // broken symlink
          }
        }

        if (isDir) {
          const fileFilterActive = Boolean(patternMatcher || reqExtSet);
          if (recursive && depth < effectiveMaxDepth) {
            const tilesetInfo = await looksLikeTilesetDir(resolvedChildPath, state);
            if (tilesetInfo.isTileset) {
              const tmrName = "tilemapresource.xml";
              const tmrRelPath = `${childRelPath}/${tmrName}`;
              const tmrUrl = `${childUrl}/${tmrName}`;
              if (!fileFilterActive) {
                state.entries.push({
                  name: dirent.name,
                  path: childRelPath,
                  url: childUrl,
                  type: "tileset_dir",
                  skippedReason: "tms_tile_pyramid",
                  hasTilemapResource: Boolean(tilesetInfo.tilemapResourceStat),
                  ...(tilesetInfo.tilemapResourceStat
                    ? { tilemapResourceUrl: tmrUrl }
                    : {}),
                });
              } else if (
                tilesetInfo.tilemapResourceStat &&
                (!envAllowSet || envAllowSet.has(".xml")) &&
                (!reqExtSet || reqExtSet.has(".xml")) &&
                (!patternMatcher || patternMatcher(tmrName, tmrRelPath))
              ) {
                state.entries.push({
                  name: tmrName,
                  path: tmrRelPath,
                  url: tmrUrl,
                  type: "file",
                  extension: ".xml",
                  size: tilesetInfo.tilemapResourceStat.size,
                  mtime: tilesetInfo.tilemapResourceStat.mtime.toISOString(),
                });
              }
              continue;
            }
            if (!fileFilterActive) {
              state.entries.push({
                name: dirent.name,
                path: childRelPath,
                url: childUrl,
                type: "dir",
              });
            }
            subdirsToRecurse.push({
              dir: resolvedChildPath,
              rel: childRelPath,
              nextDepth: depth + 1,
            });
          } else if (!fileFilterActive) {
            state.entries.push({
              name: dirent.name,
              path: childRelPath,
              url: childUrl,
              type: "dir",
            });
          }
          continue;
        }

        if (!isFile) continue;

        // Filter extensions and filename pattern BEFORE stat() to avoid unnecessary stat syscalls
        const ext = path.extname(dirent.name).toLowerCase();
        if (envAllowSet && !envAllowSet.has(ext)) continue;
        if (reqExtSet && !reqExtSet.has(ext)) continue;
        if (patternMatcher && !patternMatcher(dirent.name, childRelPath)) continue;

        try {
          const st = await fs.promises.stat(resolvedChildPath);
          state.entries.push({
            name: dirent.name,
            path: childRelPath,
            url: childUrl,
            type: "file",
            extension: ext || null,
            size: st.size,
            mtime: st.mtime.toISOString(),
          });
        } catch (_) {
          // File disappeared mid-scan; skip cleanly
        }
      }
    } finally {
      if (dir) {
        try {
          await dir.close();
        } catch (_) {
          // already closed
        }
      }
    }

    for (const sub of subdirsToRecurse) {
      if (!checkBudget()) break;
      await walk(sub.dir, sub.rel, sub.nextDepth);
    }
  }

  await walk(targetReal, cleanSubpath, 0);

  return {
    status: "success",
    httpStatus: 200,
    mission: cleanMission,
    path: cleanSubpath,
    urlPrefix: cleanSubpath
      ? `/Missions/${cleanMission}/${cleanSubpath}`
      : `/Missions/${cleanMission}`,
    allowedExtensions: envAllowlist,
    count: state.entries.length,
    scanned: state.scanned,
    truncated: state.truncated,
    truncatedReason: state.truncatedReason,
    entries: state.entries,
  };
}

module.exports = {
  listMissionFiles,
  parseAllowedExtensionsEnv,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  DEFAULT_MAX_DEPTH,
  MAX_DEPTH,
};
