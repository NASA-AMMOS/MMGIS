/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const express = require("express");
const router = express.Router();
const { resolvers, can } = require("../../../../../API/permissions/authorize");
const { defineRoute } = require("../../../../../API/routeBuilder");

const SAFE_SPICE_NAME_RE = /^[A-Za-z0-9_-]+$/;
const SAFE_SPICE_MSG = "Must contain only letters, digits, underscores, and hyphens.";

function hasEncodedOrLiteralNull(rawPath) {
  if (typeof rawPath !== "string") return false;
  return rawPath.includes("\0") || /%00/i.test(rawPath);
}

function extractMissionFromPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return null;
  if (hasEncodedOrLiteralNull(rawPath)) return "__invalid_path__";
  let decoded = rawPath.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch (_) {
    return "__invalid_path__";
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return "__invalid_path__";
  // Reject any explicit '..' traversal segment before normalizing so cross-mission
  // '/Missions/Allowed/../Other/...' cannot bypass MCP_ALLOWED_MISSIONS.
  if (decoded.split("/").some((seg) => seg === "..")) return "__invalid_path__";
  const normalized = path.posix.normalize(decoded);
  const m = normalized.match(/^\/?Missions\/([^/]+)(?:\/|$)/i);
  return m ? m[1] : null;
}

function rejectNullBytePath(rawPath) {
  if (hasEncodedOrLiteralNull(rawPath)) {
    return {
      status: 400,
      body: {
        status: "failure",
        code: "invalid_path",
        message: "Path must not contain null bytes.",
      },
    };
  }
  return null;
}
const fs = require("fs");
const path = require("path");
const execFile = require("child_process").execFile;
const spawn = require("child_process").spawn;
const proj4 = require("proj4");

const Sequelize = require("sequelize");
const { sequelizeSTAC } = require("../../../../../API/connection");
const logger = require("../../../../../API/logger");
const { computeLimiter } = require("../../../../../scripts/rateLimiters");
const {
  runWithSlot,
  computeEnv,
  DEFAULT_TIMEOUT_MS,
} = require("../../../../../API/computeQueue");
const COMPUTE_TIMEOUT_MS =
  parseInt(process.env.COMPUTE_TIMEOUT_MS, 10) || DEFAULT_TIMEOUT_MS;
const validateMissionsPath = require("../../../../../API/validateMissionsPath");
const validateGdalDatasetPath = require("../../../../../API/validateGdalDatasetPath");
const { canReadMissionPath } = require("../../Config/routes/configs");
const { parseTilesetTimeDir } = require("./timeTiles");

const rootDir = `${__dirname}/../../../../..`;

const PYTHON_CANDIDATES = [
  process.env.VIRTUAL_ENV ? path.join(process.env.VIRTUAL_ENV, "bin", "python") : null,
  process.env.CONDA_PREFIX ? path.join(process.env.CONDA_PREFIX, "bin", "python") : null,
  "/opt/micromamba/envs/mmgis/bin/python",
  "/opt/conda/envs/mmgis/bin/python",
  "/opt/conda/bin/python",
  "/usr/local/bin/python3",
  "/usr/bin/python3",
  "/usr/bin/python",
].filter(Boolean);
const PYTHON_BIN =
  PYTHON_CANDIDATES.find((candidate) => fs.existsSync(candidate)) ||
  "/usr/bin/python3";

function execPython(res, args, callback, opts = {}) {
  return runWithSlot(res.req || null, res, (release) => {
    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      res.removeListener("close", onClose);
      release();
    };
    const child = execFile(
      PYTHON_BIN,
      args,
      {
        timeout: opts.timeout || COMPUTE_TIMEOUT_MS,
        maxBuffer: opts.maxBuffer || 10 * 1024 * 1024,
        env: computeEnv(),
      },
      (error, stdout, stderr) => {
        done();
        if (!res.writableEnded) {
          callback(error, stdout, stderr);
        }
      }
    );
    const onClose = () => {
      if (!res.writableEnded && child && !child.killed) {
        child.kill("SIGTERM");
      }
    };
    res.on("close", onClose);
  });
}

const dirStore = {};
const DIR_STORE_MAX_AGE = 3600000 / 2; // 1hours / 2

function getDirsInRange(prepath, starttime, endtime) {
  let dirs = dirStore[prepath];

  if (dirs) {
    dirs = dirs.dirs;

    return dirs.filter(function (v) {
      return v.t >= starttime && v.t <= endtime;
    });
  }
  return false;
}

/*
  path must begin with /Missions
  ex.
  /queryTilesetTimes?path=/Missions/MSL/Layers/MyTileset/_time_/{z}/{x}/{y}.png&starttime=2022-08-09T17:26:52Z&&endtime=2022-11-09T17:26:52Z
  returns
  {
    status: "success",
    body: {
      times: [
        {t: timestamp, n: "Z-..."} 
      ]
    }
  }
*/
async function queryTilesetTimesDir(req, res) {
  const pathResult = validateMissionsPath(req.query.path);
  if (pathResult.error) {
    res.send({ status: "failure", message: pathResult.error });
    return;
  }
  if (!(await canReadMissionPath(req, pathResult.resolved))) {
    return res.status(403).send({ status: "failure", message: "Unauthorized" });
  }
  const decodedUrl = pathResult.decoded;
  const resolvedPath = pathResult.resolved;
  const allowedBase = path.resolve(rootDir, 'Missions');

  if (
    req.query.starttime == null ||
    req.query.endtime == null ||
    req.query.starttime > req.query.endtime
  ) {
    res.send({
      status: "failure",
      message:
        "'starttime' or 'endtime' are null or 'starttime' occurs after 'endtime'.",
    });
    return;
  }

  const relUrl = decodedUrl.replace("/Missions", "");

  if (decodedUrl.indexOf("_time_") > -1) {
    // Find _time_ marker only after the allowedBase prefix, so any
    // _time_ substring inside the installation directory is ignored.
    const timeMarkerIndex = resolvedPath.indexOf("_time_", allowedBase.length);
    const resolvedDir = resolvedPath.substring(0, timeMarkerIndex);
    const cacheKey = resolvedDir;

    if (dirStore[cacheKey] == null) {
      dirStore[cacheKey] = {
        lastUpdated: 0,
        dirs: [],
      };
    }
    if (Date.now() - dirStore[cacheKey].lastUpdated > DIR_STORE_MAX_AGE) {
      fs.readdir(
        resolvedDir,
        { withFileTypes: true },
        (error, files) => {
          if (!error) {
            const dirs = files
              .filter((item) => item.isDirectory())
              .map((item) => item.name);

            dirStore[cacheKey].lastUpdated = Date.now();
            dirs.sort();
            dirStore[cacheKey].dirs = [];
            dirs.forEach((name) => {
              const parsed = parseTilesetTimeDir(name);
              if (parsed) dirStore[cacheKey].dirs.push(parsed);
            });

            const inRange = getDirsInRange(
              cacheKey,
              req.query.starttime,
              req.query.endtime
            );
            if (inRange) {
              res.send({
                status: "success",
                body: {
                  times: inRange,
                },
              });
              return;
            } else {
              res.send({
                status: "failure",
                message: "Failed to get times in range.",
              });
              return;
            }
          } else {
            logger("warn", "Failed to read tileset time directory.", "server", null, error);
            const code = error && error.code;
            res.send({
              status: "failure",
              message:
                code === "ENOENT"
                  ? "Tileset directory not found."
                  : "Failed to read tileset directory.",
            });
            return;
          }
        }
      );
    } else {
      const inRange = getDirsInRange(
        cacheKey,
        req.query.starttime,
        req.query.endtime
      );
      if (inRange) {
        res.send({
          status: "success",
          body: {
            times: inRange,
          },
        });
        return;
      } else {
        res.send({
          status: "failure",
          message: "Failed to get times in range.",
        });
        return;
      }
    }
  } else {
    res.send({
      status: "failure",
      message:
        "The 'path' parameter must contain '_time_' to indicate the location of time directories.",
    });
    return;
  }
}
function queryTilesetTimesStac(req, res) {
  if (sequelizeSTAC == null) {
    res.send({
      status: "failure",
      message: "No STAC Database",
    });
    return;
  }
  const range = new Date(req.query.endtime) - new Date(req.query.starttime);
  let binBy = "milliseconds";
  let minNumBins = 100;
  // find ideal bin size
  if (range > 31557600000 * minNumBins) {
    binBy = "year";
  } else if (range > 7889400000 * minNumBins) {
    binBy = "quarter";
  } else if (range > 2629746000 * minNumBins) {
    binBy = "month";
  } else if (range > 604800000 * minNumBins) {
    binBy = "week";
  } else if (range > 86400000 * minNumBins) {
    binBy = "day";
  } else if (range > 3600000 * minNumBins) {
    binBy = "hour";
  } else if (range > 60000 * minNumBins) {
    binBy = "minute";
  } else if (range > 1000 * minNumBins) {
    binBy = "second";
  }

  // overlap=true counts every item that overlaps the window, one that began
  // before it in the window's first bin; by default only items wholly inside
  // the window count. The Time UI's per-year coverage asks with overlap, so an
  // item running from December into January shows in both years.
  const overlap = req.query.overlap === "true" || req.query.overlap === true;

  // prettier-ignore
  sequelizeSTAC
  .query(
    overlap
      ? `SELECT
      date_trunc (:binBy, GREATEST(datetime, CAST(:starttime AS timestamptz))) AS t,
      COUNT(*) AS total
    FROM pgstac.items
    WHERE collection = :collection_id AND datetime <= :endtime AND end_datetime >= :starttime
    GROUP BY 1
    ORDER BY t`
      : `SELECT
      date_trunc (:binBy, datetime) AS t,
      COUNT(*) AS total
    FROM pgstac.items
    WHERE collection = :collection_id AND datetime >= :starttime AND end_datetime <= :endtime
    GROUP BY 1
    ORDER BY t`,
    {
      replacements: {
        collection_id: req.query.stacCollection,
        starttime: req.query.starttime,
        endtime: req.query.endtime,
        binBy: binBy
      },
    }
  )
  .then(([results]) => {
    res.send({
      status: "success",
      body: {
        times: results,
        binBy: binBy
      },
    });
    return;
  })
  .catch((err) => {
    console.log(err)
    res.send({
      status: "failure",
      message: "Failed to get times in range.",
    });
    return;
  });
}

defineRoute(router, {
  method: "get",
  path: "/queryTilesetTimes",
  capability: "site.view",
  // Rate-limited by the apilimiter on all of /api (scripts/server.js); a
  // second one here would count each request twice
  surfaces: {
    mcp: {
      name: "query_tileset_times",
      description:
        "List available timestamps for a time-enabled tileset directory (path must contain '_time_' and include starttime & endtime) or a STAC collection.",
      mutating: false,
      missionArg: (args) =>
        args && args.path ? extractMissionFromPath(args.path) || "__unknown_mission__" : null,
      inputSchema: (z) => ({
        path: z
          .string()
          .optional()
          .describe("Mission tileset path template containing '_time_' (e.g. '/Missions/<Mission>/Layers/Tiles/_time_/{z}/{x}/{y}.png')"),
        stacCollection: z
          .string()
          .optional()
          .describe("STAC collection ID (when querying times from STAC instead of a directory)"),
        starttime: z.string().optional().describe("ISO start time filter (required for directory-based tilesets)"),
        endtime: z.string().optional().describe("ISO end time filter (required for directory-based tilesets)"),
        overlap: z
          .boolean()
          .optional()
          .describe("STAC only: count items that overlap the window rather than only those wholly inside it"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest(args) {
        const query = {};
        if (args.path != null) query.path = args.path;
        if (args.stacCollection != null) query.stacCollection = args.stacCollection;
        if (args.starttime != null) query.starttime = args.starttime;
        if (args.endtime != null) query.endtime = args.endtime;
        if (args.overlap != null) query.overlap = String(args.overlap);
        return { query };
      },
      formatResult(res) {
        if (res.body && typeof res.body.message === "object" && res.body.message !== null) {
          const code = res.body.message.code || "fs_error";
          return {
            status: code === "ENOENT" ? 404 : 400,
            body: {
              status: "failure",
              code,
              message:
                code === "ENOENT"
                  ? "Tileset directory not found for the requested path."
                  : `Tileset time query failed (${code}).`,
            },
          };
        }
        return res;
      },
    },
  },
  async handler(req, res) {
    if (req.query.stacCollection != null) {
      queryTilesetTimesStac(req, res);
      return;
    }
    const pathResult = validateMissionsPath(req.query?.path);
    if (
      pathResult.error ||
      !(await canReadMissionPath(req, pathResult.resolved))
    ) {
      return res.status(403).send({ status: "failure", message: "Unauthorized" });
    }
    queryTilesetTimesDir(req, res);
  },
});

// API
// TODO: move to API/Backend
//TEST
defineRoute(router, {
  method: "get",
  path: "/healthcheck",
  auth: "public",
  authReason: "health check",
  surfaces: {
    mcp: {
      name: "healthcheck",
      description: "Check MMGIS backend liveness via /api/utils/healthcheck.",
      capability: "site.view",
      mutating: false,
      inputSchema: {},
    },
  },
  handler(req, res) {
    res.send("Alive and Well!");
  },
});

// TODO: Remove or move to Setup structure. Some are definitely still used.

function extractRasterMissionArg(args) {
  if (!args || !args.path) return null;
  const mission = extractMissionFromPath(args.path);
  if (mission) return mission;
  return validateGdalDatasetPath(args.path).remote ? null : "__unknown_mission__";
}

//utils getprofile
defineRoute(router, {
  method: "post",
  path: "/getprofile",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "get_elevation_profile",
      description:
        "Sample an elevation or raster profile between two coordinates (lat1, lon1) and (lat2, lon2) from a mission raster dataset.",
      mutating: false,
      missionArg: extractRasterMissionArg,
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster dataset path starting with '/Missions/' (e.g. '/Missions/MarsDemo/Layers/dem.tif')"),
        lat1: z.number().describe("Start latitude"),
        lon1: z.number().describe("Start longitude"),
        lat2: z.number().describe("End latitude"),
        lon2: z.number().describe("End longitude"),
        steps: z.number().int().positive().max(10000).describe("Number of sample steps along the profile (max 10,000)"),
        axes: z.string().optional().describe("Optional axes specification (e.g. 'xyz')"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({
        body: {
          path: args.path,
          lat1: args.lat1,
          lon1: args.lon1,
          lat2: args.lat2,
          lon2: args.lon2,
          steps: args.steps,
          axes: args.axes ?? "xyz",
        },
      }),
      formatResult(res) {
        if (res.status >= 400 && (!res.body || res.body === "")) {
          return {
            status: res.status,
            body: {
              status: "failure",
              message:
                "Elevation profile failed: verify the raster file exists under '/Missions/...' and Python/GDAL is available.",
            },
          };
        }
        return res;
      },
    },
  },
  async handler(req, res) {
    const pathResult = validateGdalDatasetPath(req.body.path);
    if (pathResult.error) {
      return res.status(400).json({ error: true, message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ error: true, message: "Unauthorized" });
    }
    const rasterPath = encodeURIComponent(pathResult.resolved);
    const lat1 = encodeURIComponent(req.body.lat1);
    const lon1 = encodeURIComponent(req.body.lon1);
    const lat2 = encodeURIComponent(req.body.lat2);
    const lon2 = encodeURIComponent(req.body.lon2);
    const steps = encodeURIComponent(req.body.steps);
    const axes = encodeURIComponent(req.body.axes);

    execPython(
      res,
      [
        "private/api/2ptsToProfile.py",
        rasterPath,
        lat1,
        lon1,
        lat2,
        lon2,
        steps,
        axes,
        1,
      ],
      function (error, stdout, stderr) {
        if (error) {
          logger("warn", error);
          res.status(400).json({
            error: true,
            message: "Failed to compute elevation profile for the requested raster.",
          });
        } else {
          res.send(stdout.replace(/None/g, null));
        }
      }
    );
  },
});

//utils getbands
defineRoute(router, {
  method: "post",
  path: "/getbands",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "get_raster_bands",
      description:
        "Sample raster band values at one (x, y) point ('ll' or 'xy') under '/Missions/...' (GDAL). Prefer sample_raster_points for batches.",
      mutating: false,
      missionArg: extractRasterMissionArg,
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster path under '/Missions/'"),
        x: z.number().describe("X or lon"),
        y: z.number().describe("Y or lat"),
        xyorll: z.enum(["xy", "ll"]).optional().describe("'ll' (default) or 'xy'"),
        bands: z.string().optional().describe("Band list (default '[[1,1]]')"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({
        body: {
          path: args.path,
          x: args.x,
          y: args.y,
          xyorll: args.xyorll ?? "ll",
          bands: args.bands ?? "[[1,1]]",
        },
      }),
      formatResult(res) {
        if (res.status >= 400 && (!res.body || res.body === "")) {
          return {
            status: res.status,
            body: {
              status: "failure",
              message:
                "Raster band sampling failed: verify the raster file exists under '/Missions/...' and Python/GDAL is available.",
            },
          };
        }
        return res;
      },
    },
  },
  async handler(req, res) {
    const pathResult = validateGdalDatasetPath(req.body.path);
    if (pathResult.error) {
      return res.status(400).json({ error: true, message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ error: true, message: "Unauthorized" });
    }
    const rasterPath = encodeURIComponent(pathResult.resolved);
    const x = encodeURIComponent(req.body.x);
    const y = encodeURIComponent(req.body.y);
    const xyorll = encodeURIComponent(req.body.xyorll);
    const bands = encodeURIComponent(req.body.bands);

    execPython(
      res,
      ["private/api/BandsToProfile.py", rasterPath, x, y, xyorll, bands],
      function (error, stdout, stderr) {
        if (error) {
          logger("warn", error);
          res.status(400).json({
            error: true,
            message: "Failed to sample raster bands for the requested raster.",
          });
        } else {
          res.send(stdout);
        }
      }
    );
  },
});

//utils getminmax
defineRoute(router, {
  method: "post",
  path: "/getminmax",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "get_raster_minmax",
      description:
        "Compute basic min/max statistics for bands of a mission raster via GDAL (requires Python/GDAL).",
      mutating: false,
      missionArg: extractRasterMissionArg,
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster dataset path starting with '/Missions/' (e.g. '/Missions/MarsDemo/Layers/dem.tif')"),
        bands: z.string().optional().describe("Optional band selector (default '1')"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({
        body: { path: args.path, bands: args.bands ?? "1" },
      }),
      formatResult(res) {
        if (res.status >= 400 && (!res.body || res.body === "")) {
          return {
            status: res.status,
            body: {
              status: "failure",
              message:
                "Raster min/max failed: verify the raster file exists under '/Missions/...' and Python/GDAL is available.",
            },
          };
        }
        return res;
      },
    },
  },
  async handler(req, res) {
    const pathResult = validateGdalDatasetPath(req.body.path);
    if (pathResult.error) {
      return res.status(400).json({ error: true, message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ error: true, message: "Unauthorized" });
    }
    const rasterPath = encodeURIComponent(pathResult.resolved);
    const bands = encodeURIComponent(req.body.bands);

    execPython(
      res,
      ["private/api/gdalinfoMinMax.py", rasterPath, bands],
      function (error, stdout, stderr) {
        if (error) {
          logger("warn", error);
          res.status(400).json({
            error: true,
            message: "Failed to compute min/max statistics for the requested raster.",
          });
        } else {
          res.send(stdout);
        }
      }
    );
  },
});

//utils ll2aerll
defineRoute(router, {
  method: "post",
  path: "/ll2aerll",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_ll2aerll",
      description:
        "Compute SPICE azimuth, elevation, and range from observer (lng, lat, height) to target at one timestamp.",
      mutating: false,
      inputSchema: (z) => ({
        lng: z.number().describe("Lon (deg)"),
        lat: z.number().describe("Lat (deg)"),
        height: z.number().describe("Elevation (m)"),
        target: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("Target body (e.g. 'SUN')"),
        time: z.string().min(1).describe("ISO UTC"),
        obsRefFrame: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Default 'IAU_MARS'"),
        obsBody: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Default 'MARS'"),
        includeSunEarth: z.boolean().optional(),
        isCustom: z.boolean().optional(),
        customAz: z.number().optional(),
        customEl: z.number().optional(),
        customRange: z.number().optional(),
      }),
      toRequest: (args) => ({
        body: {
          lng: args.lng,
          lat: args.lat,
          height: args.height,
          target: args.target,
          time: args.time,
          obsRefFrame: args.obsRefFrame ?? "IAU_MARS",
          obsBody: args.obsBody ?? "MARS",
          includeSunEarth: args.includeSunEarth ? "true" : "false",
          isCustom: args.isCustom ? "true" : "false",
          customAz: args.customAz ?? 0,
          customEl: args.customEl ?? 0,
          customRange: args.customRange ?? 0,
        },
      }),
      formatResult(res) {
        if (res.status < 400 && (res.body === "" || res.body == null)) {
          return {
            status: 502,
            body: {
              status: "failure",
              message:
                "SPICE ll2aerll returned empty output: verify Python/SpiceyPy and planetary SPICE kernels are installed on this server.",
            },
          };
        }
        return res;
      },
    },
  },
  handler(req, res) {
    const rawTarget = String(req.body.target || "");
    const rawObsRefFrame = String(req.body.obsRefFrame || "IAU_MARS");
    const rawObsBody = String(req.body.obsBody || "MARS");
    if (
      !SAFE_SPICE_NAME_RE.test(rawTarget) ||
      !SAFE_SPICE_NAME_RE.test(rawObsRefFrame) ||
      !SAFE_SPICE_NAME_RE.test(rawObsBody)
    ) {
      return res.status(400).json({
        error: true,
        message: "Invalid SPICE target, obsRefFrame, or obsBody parameter.",
      });
    }
    const lng = encodeURIComponent(req.body.lng);
    const lat = encodeURIComponent(req.body.lat);
    const height = encodeURIComponent(req.body.height);
    const target = encodeURIComponent(rawTarget);
    const time = encodeURIComponent(req.body.time)
      .replace(/%20/g, " ")
      .replace(/%3A/g, ":");
    const obsRefFrame = encodeURIComponent(rawObsRefFrame);
    const obsBody = encodeURIComponent(rawObsBody);
    const includeSunEarth =
      encodeURIComponent(req.body.includeSunEarth) || "False";

    const isCustom = encodeURIComponent(req.body.isCustom) || "False";
    const customAz = encodeURIComponent(req.body.customAz);
    const customEl = encodeURIComponent(req.body.customEl);
    const customRange = encodeURIComponent(req.body.customRange);

    execPython(
      res,
      [
        "private/api/ll2aerll.py",
        lng,
        lat,
        height,
        target,
        time,
        obsRefFrame,
        obsBody,
        includeSunEarth,
        isCustom,
        customAz,
        customEl,
        customRange,
      ],
      function (error, stdout, stderr) {
        if (error) {
          logger("error", "ll2aerll failure:", "server", null, error);
          return res.status(500).json({
            error: true,
            message: "SPICE ll2aerll calculation failed.",
          });
        }
        res.send(stdout);
      }
    );
  },
});


//utils ll2aerll_bulk (batch time queries, kernels loaded once)
defineRoute(router, {
  method: "post",
  path: "/ll2aerll_bulk",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_ll2aerll_bulk",
      description:
        "Batch-compute planetary SPICE azimuth, elevation, and range for up to 1,000 timestamps in a single kernel load.",
      mutating: false,
      inputSchema: (z) => ({
        lng: z.number().describe("Observer longitude (degrees)"),
        lat: z.number().describe("Observer latitude (degrees)"),
        height: z.number().describe("Observer height/elevation (meters)"),
        target: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("SPICE target body name (alphanumeric/underscore/hyphen)"),
        times: z
          .array(z.string().min(1))
          .min(1)
          .max(1000)
          .describe("Non-empty list of timestamps (max 1,000)"),
        obsRefFrame: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Observer reference frame (default 'IAU_MARS')"),
        obsBody: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Observer planetary body (default 'MARS')"),
        includeSunEarth: z.boolean().optional(),
        isCustom: z.boolean().optional(),
        customAz: z.number().optional(),
        customEl: z.number().optional(),
        customRange: z.number().optional(),
      }),
      toRequest: (args) => ({
        body: {
          lng: args.lng,
          lat: args.lat,
          height: args.height,
          target: args.target,
          times: args.times,
          obsRefFrame: args.obsRefFrame ?? "IAU_MARS",
          obsBody: args.obsBody ?? "MARS",
          includeSunEarth: Boolean(args.includeSunEarth),
          isCustom: Boolean(args.isCustom),
          customAz: args.customAz ?? 0,
          customEl: args.customEl ?? 0,
          customRange: args.customRange ?? 0,
        },
      }),
    },
  },
  handler(req, res) {
    const MAX_TIMES = 1000;
    if (!Array.isArray(req.body.times) || req.body.times.length === 0) {
      return res.status(400).json({ error: true, message: "times must be a non-empty array" });
    }
    if (req.body.times.length > MAX_TIMES) {
      return res.status(400).json({ error: true, message: "times array exceeds maximum of " + MAX_TIMES + " entries" });
    }
    if (req.body.lng == null || req.body.lat == null || req.body.height == null || !req.body.target) {
      return res.status(400).json({ error: true, message: "lng, lat, height, and target are required" });
    }
    const SAFE_NAME_RE = /^[A-Za-z0-9_-]+$/;
    const target = String(req.body.target);
    const obsRefFrame = String(req.body.obsRefFrame || "IAU_MARS");
    const obsBody = String(req.body.obsBody || "MARS");
    if (!SAFE_NAME_RE.test(target) || !SAFE_NAME_RE.test(obsRefFrame) || !SAFE_NAME_RE.test(obsBody)) {
      return res.status(400).json({ error: true, message: "target, obsRefFrame, and obsBody must contain only alphanumeric, underscore, or hyphen characters" });
    }
    const inputData = {
      lng: req.body.lng,
      lat: req.body.lat,
      height: req.body.height,
      target: target,
      times: req.body.times,
      obsRefFrame: obsRefFrame,
      obsBody: obsBody,
      includeSunEarth: String(req.body.includeSunEarth || "false"),
      isCustom: String(req.body.isCustom || "false"),
      customAz: req.body.customAz || 0,
      customEl: req.body.customEl || 0,
      customRange: req.body.customRange || 0,
    };

    runWithSlot(req, res, (release) => {
      const child = spawn(PYTHON_BIN, ["private/api/ll2aerll.py", "--bulk"], {
        env: computeEnv(),
      });
      let stdout = "";
      let stderr = "";
      let finished = false;
      const timer = setTimeout(() => {
        if (!child.killed) child.kill("SIGTERM");
      }, COMPUTE_TIMEOUT_MS);
      const onClose = () => {
        if (!res.writableEnded && !child.killed) child.kill("SIGTERM");
      };
      res.on("close", onClose);
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        res.removeListener("close", onClose);
        release();
      };
      child.stdout.on("data", (data) => { stdout += data.toString(); });
      child.stderr.on("data", (data) => { stderr += data.toString(); });
      child.on("error", (err) => {
        logger("error", "ll2aerll_bulk spawn failure:", "server", null, err);
        if (!res.headersSent) res.status(500).json({ error: true, message: "Failed to start Python process" });
        finish();
      });
      child.on("close", (code) => {
        if (code !== 0) {
          logger("error", "ll2aerll_bulk failure:", "server", null, stderr || stdout);
          if (!res.headersSent) res.status(500).json({ error: true, message: "Python process exited with code " + code });
          finish();
          return;
        }
        if (!res.headersSent) res.send(stdout);
        finish();
      });
      child.stdin.on("error", (err) => {
        logger("error", "ll2aerll_bulk stdin error:", "server", null, err);
      });
      child.stdin.write(JSON.stringify(inputData));
      child.stdin.end();
    });
  },
});

//utils chronos (spice time converter)
defineRoute(router, {
  method: "post",
  path: "/chronice",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_chronice",
      description:
        "Convert UTC <-> Mars LMST / Lunar LSMT via SPICE (e.g. { body:'MARS', target:'MARS2020', from:'utc', time:'2026-12-22T02:27:32' }).",
      mutating: false,
      inputSchema: (z) => ({
        body: z.enum(["MARS", "MOON"]),
        target: z.enum(["MARS2020", "MSL", "MOON"]).describe("MARS2020/MSL for MARS; MOON for MOON"),
        from: z.enum(["utc", "lmst"]).describe("'utc' -> LMST/LSMT, or 'lmst' -> UTC"),
        time: z.string().min(1).describe("ISO UTC or LMST/LSMT timestamp"),
        lng: z.number().optional().describe("Observer east lon deg (MOON only)"),
      }),
      toRequest(args) {
        const body = {
          body: String(args.body).toUpperCase(),
          target: String(args.target).toUpperCase(),
          from: String(args.from).toLowerCase(),
          time: args.time,
        };
        if (args.lng != null) body.lng = args.lng;
        return { body };
      },
      formatResult(res) {
        if (res.status < 400 && (res.body === "" || res.body == null)) {
          return {
            status: 502,
            body: {
              status: "failure",
              message:
                "SPICE chronice returned empty output: verify Python/SpiceyPy and mission SPICE kernels are installed on this server.",
            },
          };
        }
        return res;
      },
    },
  },
  handler(req, res) {
    const rawBody = String(req.body.body || "");
    const rawTarget = String(req.body.target || "");
    const rawFrom = String(req.body.from || "");
    if (
      !SAFE_SPICE_NAME_RE.test(rawBody) ||
      !SAFE_SPICE_NAME_RE.test(rawTarget) ||
      !SAFE_SPICE_NAME_RE.test(rawFrom)
    ) {
      return res.status(400).json({
        error: true,
        message: "Invalid SPICE body, target, or from parameter.",
      });
    }
    const body = encodeURIComponent(rawBody);
    const target = encodeURIComponent(rawTarget);
    const fromFormat = encodeURIComponent(rawFrom);
    const time = encodeURIComponent(req.body.time)
      .replace(/%20/g, " ")
      .replace(/%3A/g, ":");

    const args = ["private/api/chronice.py", body, target, fromFormat, time];
    if (req.body.lng != null) {
      args.push(encodeURIComponent(String(req.body.lng)));
    }

    execPython(
      res,
      args,
      function (error, stdout, stderr) {
        if (error) {
          logger("error", "chronice failure:", "server", null, error);
          return res.status(500).json({
            error: true,
            message: "SPICE chronice time conversion failed.",
          });
        }
        res.send(stdout);
      }
    );
  },
});

//utils proj42wkt
defineRoute(router, {
  method: "get",
  path: "/proj42wkt",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "proj4_to_wkt",
      description:
        "Convert a PROJ.4 projection definition string into WKT format (useful when configuring custom planetary CRS; requires Python/GDAL (osgeo) on the server).",
      mutating: false,
      inputSchema: (z) => ({
        proj4: z.string().min(1).describe("PROJ.4 projection definition string"),
      }),
      toRequest: (args) => ({ query: { proj4: args.proj4 } }),
      formatResult(res) {
        if (res.status < 400 && (res.body === "" || res.body == null)) {
          return {
            status: 502,
            body: {
              status: "failure",
              message:
                "proj4_to_wkt returned empty output: verify Python/GDAL (osgeo) is installed on this server and the PROJ.4 string is valid.",
            },
          };
        }
        return res;
      },
    },
  },
  handler(req, res) {
    const proj4 = encodeURIComponent(req.query.proj4);

    execPython(
      res,
      ["private/api/proj42wkt.py", proj4],
      function (error, stdout, stderr) {
        if (error) {
          logger("error", "proj42wkt failure:", "server", null, error);
          return res.status(500).json({
            error: true,
            message: "PROJ.4 to WKT conversion failed.",
          });
        }
        res.send(stdout);
      }
    );
  },
});

//utils transformCoordinates
defineRoute(router, {
  method: "post",
  path: "/transformCoordinates",
  capability: "site.view",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "transform_coordinates",
      description:
        "Transform [x, y] or [x, y, z] coordinates between CRS definitions (pure JS; use [lon, lat] for EPSG:4326).",
      mutating: false,
      inputSchema: (z) => ({
        fromProj: z.string().min(1).describe("Source CRS (EPSG or PROJ.4)"),
        toProj: z.string().min(1).describe("Destination CRS (EPSG or PROJ.4)"),
        points: z.array(z.array(z.number()).min(2).max(3)).min(1).max(500).describe("[x,y] or [x,y,z] tuples (max 500)"),
      }),
      toRequest: (args) => ({
        body: {
          fromProj: args.fromProj,
          toProj: args.toProj,
          points: args.points,
        },
      }),
    },
  },
  handler(req, res) {
    const { fromProj, toProj, points } = req.body || {};
    if (
      typeof fromProj !== "string" ||
      !fromProj.trim() ||
      typeof toProj !== "string" ||
      !toProj.trim() ||
      !Array.isArray(points) ||
      points.length === 0 ||
      points.length > 500
    ) {
      return res.status(400).json({
        status: "failure",
        message: "Provide non-empty 'fromProj', 'toProj', and 'points' (1..500 tuples).",
      });
    }
    try {
      const converter = proj4(fromProj.trim(), toProj.trim());
      const transformed = points.map((pt) => {
        if (!Array.isArray(pt) || pt.length < 2 || pt.length > 3 || !pt.every(Number.isFinite)) {
          throw new Error("Each point must be a finite [x, y] or [x, y, z] tuple.");
        }
        return converter.forward(pt);
      });
      return res.json({
        status: "success",
        body: {
          fromProj: fromProj.trim(),
          toProj: toProj.trim(),
          points: transformed,
        },
      });
    } catch (err) {
      return res.status(400).json({
        status: "failure",
        message: `Coordinate transformation failed: ${err.message}`,
      });
    }
  },
});

//utils rasterMetadata
defineRoute(router, {
  method: "post",
  path: "/rasterMetadata",
  capability: "mission.view",
  resolver: resolvers.mission((req) => extractMissionFromPath(req.body?.path)),
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "inspect_raster_metadata",
      description:
        "Inspect GDAL raster metadata (dims, CRS/WKT, bbox, nodata, bands) for a file under '/Missions/...' (requires Python/GDAL).",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args.path) || "__unknown_mission__",
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster path starting with '/Missions/'"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({ body: { path: args.path } }),
    },
  },
  handler(req, res) {
    const pathResult = validateSafeLocalRasterPath(req.body?.path);
    if (pathResult.error) {
      return res.status(400).json({ status: "failure", message: pathResult.error });
    }
    runPythonJson(
      "private/api/gdalinfoMetadata.py",
      [encodeURIComponent(pathResult.resolved)],
      res,
      "Raster metadata inspection failed: verify the raster exists under '/Missions/...' and Python/GDAL is available."
    );
  },
});

//utils sampleRasterPoints
defineRoute(router, {
  method: "post",
  path: "/sampleRasterPoints",
  capability: "mission.view",
  resolver: resolvers.mission((req) => extractMissionFromPath(req.body?.path)),
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "sample_raster_points",
      description:
        "Sample single-pixel raster values at up to 200 [lng, lat] points from a GeoTIFF/DEM under '/Missions/...'.",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args.path) || "__unknown_mission__",
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster path starting with '/Missions/'"),
        points: z.array(z.tuple([z.number(), z.number()])).min(1).max(200).describe("[lng, lat] tuples (max 200)"),
        band: z.number().int().positive().optional().describe("1-based band (default 1)"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({
        body: {
          path: args.path,
          points: args.points,
          band: args.band ?? 1,
        },
      }),
    },
  },
  async handler(req, res) {
    const pathResult = validateSafeLocalRasterPath(req.body?.path);
    if (pathResult.error) {
      return res.status(400).json({ status: "failure", message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ status: "failure", message: "Unauthorized" });
    }
    const points = req.body?.points;
    if (
      !Array.isArray(points) ||
      points.length === 0 ||
      points.length > 200 ||
      !points.every(
        (pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1])
      )
    ) {
      return res.status(400).json({
        status: "failure",
        message: "Provide 'points' as an array of 1..200 finite [lng, lat] tuples.",
      });
    }
    const band = req.body?.band != null ? Number.parseInt(req.body.band, 10) : 1;
    if (!Number.isInteger(band) || band < 1) {
      return res.status(400).json({
        status: "failure",
        message: "'band' must be a positive integer.",
      });
    }

    runPythonJson(
      "private/api/sampleRasterPoints.py",
      [encodeURIComponent(pathResult.resolved), encodeURIComponent(JSON.stringify(points)), String(band)],
      res,
      "Raster point sampling failed: verify the raster exists under '/Missions/...' and Python/GDAL is available."
    );
  },
});

//utils inspectTilePyramid
defineRoute(router, {
  method: "post",
  path: "/inspectTilePyramid",
  capability: "mission.view",
  resolver: resolvers.mission((req) => extractMissionFromPath(req.body?.path)),
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "inspect_tile_pyramid",
      description:
        "Inspect local '{z}/{x}/{y}' tile dir under '/Missions/...' for minZoom, maxNativeZoom, ext, and tmsHint. For add_layer(type='tile'), strip '/Missions/<Mission>/' + append '/{z}/{x}/{y}<ext>'.",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args.path) || "__unknown_mission__",
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Tile dir under '/Missions/'"),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({ body: { path: args.path } }),
    },
  },
  async handler(req, res) {
    const rawPath = req.body?.path;
    if (typeof rawPath !== "string" || !rawPath.trim() || hasEncodedOrLiteralNull(rawPath)) {
      return res.status(400).json({
        status: "failure",
        message: "Provide a valid '/Missions/...' tile directory path.",
      });
    }
    const pathResult = validateMissionsPath(rawPath);
    if (pathResult.error) {
      return res.status(400).json({ status: "failure", message: pathResult.error });
    }

    try {
      const realCheck = resolveSafeMissionsRealpath(
        pathResult.resolved,
        extractMissionFromPath(rawPath)
      );
      if (realCheck.error) {
        return res.status(realCheck.status || 400).json({
          status: "failure",
          message: realCheck.error,
        });
      }
      const targetReal = realCheck.targetReal;
      const stat = await fs.promises.stat(targetReal);
      if (!stat.isDirectory()) {
        return res.status(400).json({
          status: "failure",
          message: "Target path is not a directory.",
        });
      }

      const zoomLevels = [];
      let hasTilemapResourceXml = false;
      let hasMetadataJson = false;
      let topSeen = 0;
      const topDir = await fs.promises.opendir(targetReal);
      try {
        for await (const entry of topDir) {
          topSeen++;
          if (entry.name === "tilemapresource.xml") hasTilemapResourceXml = true;
          if (entry.name === "metadata.json") hasMetadataJson = true;
          if (entry.isDirectory() && /^\d{1,2}$/.test(entry.name)) {
            const z = Number.parseInt(entry.name, 10);
            if (z >= 0 && z <= 24) zoomLevels.push(z);
          }
          if (topSeen >= 2000) break;
        }
      } finally {
        await topDir.close().catch(() => {});
      }
      zoomLevels.sort((a, b) => a - b);

      const sampleZooms =
        zoomLevels.length <= 3
          ? zoomLevels
          : [zoomLevels[0], zoomLevels[Math.floor(zoomLevels.length / 2)], zoomLevels[zoomLevels.length - 1]];

      const extensions = new Set();
      const sampleTiles = [];
      for (const z of sampleZooms) {
        const zDir = path.join(targetReal, String(z));
        const xNames = [];
        const zHandle = await fs.promises.opendir(zDir);
        try {
          for await (const xEntry of zHandle) {
            if (xEntry.isDirectory() && /^\d+$/.test(xEntry.name)) {
              xNames.push(xEntry.name);
              if (xNames.length >= 25) break;
            }
          }
        } finally {
          await zHandle.close().catch(() => {});
        }
        for (const xName of xNames) {
          const xDir = path.join(zDir, xName);
          let ySeen = 0;
          const xHandle = await fs.promises.opendir(xDir);
          try {
            for await (const yEntry of xHandle) {
              ySeen++;
              if (yEntry.isFile()) {
                const ext = path.extname(yEntry.name).toLowerCase();
                if (ext) extensions.add(ext);
                if (sampleTiles.length < 10) {
                  sampleTiles.push(`${z}/${xName}/${yEntry.name}`);
                }
              }
              if (ySeen >= 25) break;
            }
          } finally {
            await xHandle.close().catch(() => {});
          }
        }
      }

      return res.json({
        status: "success",
        body: {
          path: pathResult.decoded,
          zoomLevels,
          minZoom: zoomLevels.length > 0 ? zoomLevels[0] : null,
          maxNativeZoom: zoomLevels.length > 0 ? zoomLevels[zoomLevels.length - 1] : null,
          extensions: Array.from(extensions).sort((a, b) => a.localeCompare(b)),
          hasTilemapResourceXml,
          hasMetadataJson,
          tmsHint: hasTilemapResourceXml ? true : null,
          sampleTiles,
        },
      });
    } catch (err) {
      if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
        return res.status(404).json({
          status: "failure",
          message: "Tile pyramid directory not found.",
        });
      }
      logger("warn", "inspectTilePyramid failed:", "Utils", null, err);
      return res.status(500).json({
        status: "failure",
        message: "Failed to inspect tile pyramid directory.",
      });
    }
  },
});




const SAFE_SPICE_IDENT_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PYTHON_EXEC_OPTS = { timeout: 20000, maxBuffer: 2 * 1024 * 1024 };

function runPythonJson(scriptPath, args, res, failMessage) {
  execPython(
    res,
    [scriptPath, ...args],
    function (error, stdout) {
      if (error) {
        logger("warn", error);
        if (typeof stdout === "string" && stdout.trim()) {
          try {
            const parsed = JSON.parse(stdout);
            if (
              parsed &&
              parsed.status === "failure" &&
              typeof parsed.message === "string" &&
              parsed.message.length > 0 &&
              parsed.message.length <= 300
            ) {
              return res.status(400).json({ status: "failure", message: parsed.message });
            }
          } catch (_ignore) {
            // Fall back to sanitized generic message
          }
        }
        return res.status(400).json({ status: "failure", message: failMessage });
      }
      try {
        return res.json(JSON.parse(stdout));
      } catch (_parseErr) {
        return res.status(502).json({
          status: "failure",
          message: "Failed to parse utility output.",
        });
      }
    },
    PYTHON_EXEC_OPTS
  );
}

function resolveSafeMissionsRealpath(resolvedPath, expectedMission) {
  let missionsRootReal;
  let targetReal;
  try {
    missionsRootReal = fs.realpathSync(path.resolve(rootDir, "Missions"));
    targetReal = fs.realpathSync(resolvedPath);
  } catch (err) {
    if (err && (err.code === "ENOENT" || err.code === "ENOTDIR")) {
      return { error: "Target path not found.", status: 404 };
    }
    return { error: "Invalid path.", status: 400 };
  }
  if (
    targetReal === missionsRootReal ||
    !targetReal.startsWith(missionsRootReal + path.sep)
  ) {
    return { error: "Invalid path: path must reside inside a mission under Missions.", status: 400 };
  }
  const realMission = path.relative(missionsRootReal, targetReal).split(path.sep)[0];
  if (expectedMission && realMission !== expectedMission) {
    return { error: "Invalid path: symlink cannot cross mission boundaries.", status: 400 };
  }
  return { targetReal, realMission };
}

function validateSafeLocalRasterPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim() || hasEncodedOrLiteralNull(rawPath)) {
    return { error: "Provide a valid '/Missions/...' raster path." };
  }
  const pathResult = validateGdalDatasetPath(rawPath);
  if (pathResult.error) return pathResult;
  if (String(pathResult.decoded || "").toLowerCase().endsWith(".vrt")) {
    return { error: "VRT datasets are not permitted for this diagnostic endpoint." };
  }
  if (!pathResult.isRemote) {
    const realCheck = resolveSafeMissionsRealpath(
      pathResult.resolved,
      extractMissionFromPath(rawPath)
    );
    if (realCheck.error) {
      return { error: realCheck.error };
    }
    return { ...pathResult, resolved: realCheck.targetReal };
  }
  return pathResult;
}

//utils spiceKernelCoverage (SuperAdmin & Data Admin only)
defineRoute(router, {
  method: "post",
  path: "/spiceKernelCoverage",
  capability: "data.datasets.write",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_kernel_coverage",
      description:
        "Inspect loaded SPICE kernels under 'spice/kernels/' and report covered bodies/frames and UTC/ET time windows (SuperAdmin & Data Admin only).",
      mutating: false,
      inputSchema: (z) => ({
        body: z
          .string()
          .regex(SAFE_SPICE_IDENT_RE)
          .optional()
          .describe("Optional body subdirectory under spice/kernels/ (e.g. 'MARS', 'MOON')."),
        target: z
          .string()
          .regex(SAFE_SPICE_IDENT_RE)
          .optional()
          .describe("Optional target/spacecraft subdirectory under spice/kernels/<body>/ (e.g. 'MRO')."),
        includeComments: z
          .boolean()
          .optional()
          .describe("Include embedded binary kernel comment blocks (capped at 4 KB per kernel, default false)."),
      }),
      toRequest: (args) => ({
        body: {
          body: args.body || "",
          target: args.target || "",
          includeComments: Boolean(args.includeComments),
        },
      }),
    },
  },
  handler(req, res) {
    const body = String(req.body?.body || "").trim();
    const target = String(req.body?.target || "").trim();
    const includeComments = Boolean(req.body?.includeComments);
    if (body && !SAFE_SPICE_IDENT_RE.test(body)) {
      return res.status(400).json({ status: "failure", message: "Invalid 'body' identifier." });
    }
    if (target && !SAFE_SPICE_IDENT_RE.test(target)) {
      return res.status(400).json({ status: "failure", message: "Invalid 'target' identifier." });
    }
    runPythonJson(
      "private/api/spiceKernelCoverage.py",
      [encodeURIComponent(body), encodeURIComponent(target), String(includeComments)],
      res,
      "SPICE kernel coverage inspection failed."
    );
  },
});

//utils spiceSunAngles (SuperAdmin & Data Admin only)
defineRoute(router, {
  method: "post",
  path: "/spiceSunAngles",
  capability: "data.datasets.write",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_sun_angles",
      description:
        "Compute solar elevation, incidence, phase, emission, subsolar point, and Sun distance via SPICE.",
      mutating: false,
      inputSchema: (z) => ({
        body: z.string().regex(SAFE_SPICE_IDENT_RE).describe("Target body (e.g. 'MARS')"),
        refFrame: z.string().regex(SAFE_SPICE_IDENT_RE).describe("Ref frame (e.g. 'IAU_MARS')"),
        lat: z.number().min(-90).max(90).describe("Lat (deg)"),
        lng: z.number().min(-360).max(360).describe("Lon (deg)"),
        utc: z.string().min(4).max(64).describe("ISO UTC"),
        abcorr: z.enum(["NONE", "LT", "LT+S"]).optional().describe("Default 'LT+S'"),
      }),
      toRequest: (args) => ({ body: args }),
    },
  },
  handler(req, res) {
    const body = String(req.body?.body || "").trim();
    const refFrame = String(req.body?.refFrame || "").trim();
    const utc = String(req.body?.utc || "").trim();
    const abcorr = String(req.body?.abcorr || "LT+S").trim().toUpperCase();
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    if (!SAFE_SPICE_IDENT_RE.test(body) || !SAFE_SPICE_IDENT_RE.test(refFrame)) {
      return res.status(400).json({ status: "failure", message: "Invalid 'body' or 'refFrame'." });
    }
    if (!utc || utc.length > 64 || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -360 || lng > 360) {
      return res.status(400).json({ status: "failure", message: "Invalid 'lat', 'lng', or 'utc'." });
    }
    if (!["NONE", "LT", "LT+S"].includes(abcorr)) {
      return res.status(400).json({ status: "failure", message: "Invalid 'abcorr'." });
    }
    runPythonJson(
      "private/api/spiceSunAngles.py",
      [encodeURIComponent(body), encodeURIComponent(refFrame), String(lat), String(lng), encodeURIComponent(utc), encodeURIComponent(abcorr)],
      res,
      "SPICE sun angle computation failed: verify kernels cover the requested body and UTC time."
    );
  },
});

//utils spiceVisibilityWindows (SuperAdmin & Data Admin only)
defineRoute(router, {
  method: "post",
  path: "/spiceVisibilityWindows",
  capability: "data.datasets.write",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "spice_visibility_windows",
      description:
        "Compute UTC windows when target is above minElevationDeg from (lat, lng) (max 31 days; SuperAdmin/Data Admin).",
      mutating: false,
      inputSchema: (z) => ({
        body: z.string().regex(SAFE_SPICE_IDENT_RE).describe("Observer body (e.g. 'MARS')"),
        refFrame: z.string().regex(SAFE_SPICE_IDENT_RE).describe("Ref frame (e.g. 'IAU_MARS')"),
        target: z.string().regex(SAFE_SPICE_IDENT_RE).describe("Target body/craft"),
        lat: z.number().min(-90).max(90).describe("Lat (deg)"),
        lng: z.number().min(-360).max(360).describe("Lon (deg)"),
        startUtc: z.string().min(4).max(64).describe("Start UTC"),
        endUtc: z.string().min(4).max(64).describe("End UTC (<=31d)"),
        minElevationDeg: z.number().min(-90).max(90).optional().describe("Min el deg (default 0)"),
        stepSeconds: z.number().min(60).max(86400).optional().describe("Step s (>=60, default 600)"),
      }),
      toRequest: (args) => ({ body: args }),
    },
  },
  handler(req, res) {
    const body = String(req.body?.body || "").trim();
    const refFrame = String(req.body?.refFrame || "").trim();
    const target = String(req.body?.target || "").trim();
    const startUtc = String(req.body?.startUtc || "").trim();
    const endUtc = String(req.body?.endUtc || "").trim();
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const minEl = req.body?.minElevationDeg != null ? Number(req.body.minElevationDeg) : 0;
    const stepS = req.body?.stepSeconds != null ? Number(req.body.stepSeconds) : 600;
    if (!SAFE_SPICE_IDENT_RE.test(body) || !SAFE_SPICE_IDENT_RE.test(refFrame) || !SAFE_SPICE_IDENT_RE.test(target)) {
      return res.status(400).json({ status: "failure", message: "Invalid 'body', 'refFrame', or 'target'." });
    }
    if (!startUtc || !endUtc || startUtc.length > 64 || endUtc.length > 64 || !Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -360 || lng > 360) {
      return res.status(400).json({ status: "failure", message: "Invalid coordinates or UTC bounds." });
    }
    if (!Number.isFinite(minEl) || minEl < -90 || minEl > 90 || !Number.isFinite(stepS) || stepS < 60 || stepS > 86400) {
      return res.status(400).json({ status: "failure", message: "Invalid 'minElevationDeg' or 'stepSeconds' (must be >= 60)." });
    }
    runPythonJson(
      "private/api/spiceVisibilityWindows.py",
      [
        encodeURIComponent(body),
        encodeURIComponent(refFrame),
        encodeURIComponent(target),
        String(lat),
        String(lng),
        encodeURIComponent(startUtc),
        encodeURIComponent(endUtc),
        String(minEl),
        String(stepS),
      ],
      res,
      "SPICE visibility window computation failed: verify kernels cover the requested time range."
    );
  },
});

//utils rasterStats (SuperAdmin & Data Admin only)
defineRoute(router, {
  method: "post",
  path: "/rasterStats",
  capability: "data.datasets.write",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "inspect_raster_stats",
      description:
        "Compute raster percentiles (p2/p98), histogram, nodata fraction, and valid-data footprint under '/Missions/...' (GDAL).",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args.path) || "__unknown_mission__",
      inputSchema: (z) => ({
        path: z.string().min(1).describe("Raster path under '/Missions/' (non-VRT)"),
        band: z.number().int().positive().optional().describe("1-based band (default 1)"),
        bins: z.number().int().min(2).max(256).optional().describe("Histogram bins (default 20)"),
        percentiles: z
          .array(z.number().min(0).max(100))
          .min(1)
          .max(15)
          .optional()
          .describe("Percentiles to compute (default [2, 5, 25, 50, 75, 95, 98])."),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({ body: args }),
    },
  },
  async handler(req, res) {
    const pathResult = validateSafeLocalRasterPath(req.body?.path);
    if (pathResult.error) {
      return res.status(400).json({ status: "failure", message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ status: "failure", message: "Unauthorized" });
    }
    const band = req.body?.band != null ? Number.parseInt(req.body.band, 10) : 1;
    const bins = req.body?.bins != null ? Number.parseInt(req.body.bins, 10) : 20;
    const percentiles = Array.isArray(req.body?.percentiles)
      ? req.body.percentiles
      : [2, 5, 25, 50, 75, 95, 98];
    if (!Number.isInteger(band) || band < 1 || !Number.isInteger(bins) || bins < 2 || bins > 256) {
      return res.status(400).json({ status: "failure", message: "Invalid 'band' or 'bins'." });
    }
    if (
      percentiles.length === 0 ||
      percentiles.length > 15 ||
      !percentiles.every((p) => Number.isFinite(p) && p >= 0 && p <= 100)
    ) {
      return res.status(400).json({ status: "failure", message: "Invalid 'percentiles' array (1..15 numbers in 0..100)." });
    }
    runPythonJson(
      "private/api/rasterStats.py",
      [encodeURIComponent(pathResult.resolved), String(band), String(bins), encodeURIComponent(JSON.stringify(percentiles))],
      res,
      "Raster statistics inspection failed: verify the raster exists under '/Missions/...' and GDAL is available."
    );
  },
});

//utils sampleSlopeAspect (SuperAdmin & Data Admin only)
defineRoute(router, {
  method: "post",
  path: "/sampleSlopeAspect",
  capability: "data.datasets.write",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "sample_slope_aspect",
      description:
        "Compute 3x3 Horn DEM slope (deg) and aspect at up to 200 [lng, lat] points under '/Missions/...' (GDAL).",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args.path) || "__unknown_mission__",
      inputSchema: (z) => ({
        path: z.string().min(1).describe("DEM path under '/Missions/' (non-VRT)"),
        points: z
          .array(z.tuple([z.number(), z.number()]))
          .min(1)
          .max(200)
          .describe("Array of [lng, lat] tuples (max 200)."),
        band: z.number().int().positive().optional().describe("1-based band number (default 1)."),
        zScale: z.number().positive().optional().describe("Vertical Z scale multiplier (default 1.0)."),
      }),
      beforeExecute: (args) => rejectNullBytePath(args.path),
      toRequest: (args) => ({ body: args }),
    },
  },
  async handler(req, res) {
    const pathResult = validateSafeLocalRasterPath(req.body?.path);
    if (pathResult.error) {
      return res.status(400).json({ status: "failure", message: pathResult.error });
    }
    if (!pathResult.isRemote && !(await canReadMissionPath(req, pathResult.resolved))) {
      return res.status(403).json({ status: "failure", message: "Unauthorized" });
    }
    const points = req.body?.points;
    if (
      !Array.isArray(points) ||
      points.length === 0 ||
      points.length > 200 ||
      !points.every((pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    ) {
      return res.status(400).json({ status: "failure", message: "Provide 'points' as 1..200 finite [lng, lat] tuples." });
    }
    const band = req.body?.band != null ? Number.parseInt(req.body.band, 10) : 1;
    const zScale = req.body?.zScale != null ? Number(req.body.zScale) : 1.0;
    if (!Number.isInteger(band) || band < 1 || !Number.isFinite(zScale) || zScale <= 0) {
      return res.status(400).json({ status: "failure", message: "Invalid 'band' or 'zScale'." });
    }
    runPythonJson(
      "private/api/sampleSlopeAspect.py",
      [encodeURIComponent(pathResult.resolved), encodeURIComponent(JSON.stringify(points)), String(band), String(zScale)],
      res,
      "DEM slope/aspect sampling failed: verify the DEM exists under '/Missions/...' and GDAL is available."
    );
  },
});

module.exports = router;
