// MCP tools contributed by the Utils backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getUtilsRouter() {
  return require("./routes/utils");
}

const SAFE_SPICE_NAME_RE = /^[A-Za-z0-9_-]+$/;
const SAFE_SPICE_MSG = "Must contain only letters, digits, underscores, and hyphens.";

function extractMissionFromPath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return null;
  if (rawPath.includes("\0")) return "__invalid_path__";
  const m = rawPath.trim().match(/^\/?Missions\/([^/\\]+)(?:\/|$)/i);
  return m ? m[1] : null;
}

function rejectNullBytePath(rawPath) {
  if (typeof rawPath === "string" && rawPath.includes("\0")) {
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

module.exports = function buildUtilsMcpTools(z, { invokeRouter }) {
  const resolveRouter = (ctx) =>
    (ctx && ctx.routers && ctx.routers.utils) || getUtilsRouter();

  const READ_ONLY_ANNOTATIONS = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  };

  return [
    {
      name: "healthcheck",
      description: "Check MMGIS backend liveness via /api/utils/healthcheck.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {},
      async execute(_args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/healthcheck",
          baseUrl: "/api/utils",
          query: {},
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "query_tileset_times",
      description:
        "List available timestamps for a time-enabled tileset directory (path must contain '_time_' and include starttime & endtime) or a STAC collection.",
      capability: "site.view",
      mutating: false,
      missionArg: (args) => (args && args.path ? extractMissionFromPath(args.path) || "__unknown_mission__" : null),
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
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
      },
      async execute(args, ctx) {
        const nullErr = rejectNullBytePath(args.path);
        if (nullErr) return nullErr;
        const query = {};
        if (args.path != null) query.path = args.path;
        if (args.stacCollection != null) query.stacCollection = args.stacCollection;
        if (args.starttime != null) query.starttime = args.starttime;
        if (args.endtime != null) query.endtime = args.endtime;
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/queryTilesetTimes",
          baseUrl: "/api/utils",
          query,
          sourceReq: ctx.req,
        });
        // Sanitize raw Node fs error objects (e.g. ENOENT) so server filesystem paths are never leaked.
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
    {
      name: "get_elevation_profile",
      description:
        "Sample an elevation or raster profile between two coordinates (lat1, lon1) and (lat2, lon2) from a mission raster dataset.",
      capability: "site.view",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args && args.path) || "__unknown_mission__",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Raster dataset path starting with '/Missions/' (e.g. '/Missions/MarsDemo/Layers/dem.tif')"),
        lat1: z.number().describe("Start latitude"),
        lon1: z.number().describe("Start longitude"),
        lat2: z.number().describe("End latitude"),
        lon2: z.number().describe("End longitude"),
        steps: z.number().int().positive().max(10000).describe("Number of sample steps along the profile (max 10,000)"),
        axes: z.string().optional().describe("Optional axes specification (e.g. 'xyz')"),
      },
      async execute(args, ctx) {
        const nullErr = rejectNullBytePath(args.path);
        if (nullErr) return nullErr;
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/getprofile",
          baseUrl: "/api/utils",
          body: {
            path: args.path,
            lat1: args.lat1,
            lon1: args.lon1,
            lat2: args.lat2,
            lon2: args.lon2,
            steps: args.steps,
            axes: args.axes ?? "xyz",
          },
          sourceReq: ctx.req,
        });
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
    {
      name: "get_raster_bands",
      description:
        "Sample raster band values at a point (x, y) from a mission raster dataset.",
      capability: "site.view",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args && args.path) || "__unknown_mission__",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Raster dataset path starting with '/Missions/' (e.g. '/Missions/MarsDemo/Layers/dem.tif')"),
        x: z.number().describe("X coordinate or longitude"),
        y: z.number().describe("Y coordinate or latitude"),
        xyorll: z
          .enum(["xy", "ll"])
          .optional()
          .describe("Coordinate mode: 'll' for lon/lat or 'xy' for pixel/projected coords (default 'll')"),
        bands: z
          .string()
          .optional()
          .describe("Optional comma-separated band list (default '[[1,1]]')"),
      },
      async execute(args, ctx) {
        const nullErr = rejectNullBytePath(args.path);
        if (nullErr) return nullErr;
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/getbands",
          baseUrl: "/api/utils",
          body: {
            path: args.path,
            x: args.x,
            y: args.y,
            xyorll: args.xyorll ?? "ll",
            bands: args.bands ?? "[[1,1]]",
          },
          sourceReq: ctx.req,
        });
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
    {
      name: "get_raster_minmax",
      description:
        "Compute min/max statistics for bands of a mission raster dataset via gdalinfo.",
      capability: "site.view",
      mutating: false,
      missionArg: (args) => extractMissionFromPath(args && args.path) || "__unknown_mission__",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Raster dataset path starting with '/Missions/' (e.g. '/Missions/MarsDemo/Layers/dem.tif')"),
        bands: z.string().optional().describe("Optional band selector (default '1')"),
      },
      async execute(args, ctx) {
        const nullErr = rejectNullBytePath(args.path);
        if (nullErr) return nullErr;
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/getminmax",
          baseUrl: "/api/utils",
          body: {
            path: args.path,
            bands: args.bands ?? "1",
          },
          sourceReq: ctx.req,
        });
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
    {
      name: "spice_ll2aerll",
      description:
        "Compute planetary SPICE azimuth, elevation, and range from an observer (lng, lat, height) to a target body at a single timestamp.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        lng: z.number().describe("Observer longitude (degrees)"),
        lat: z.number().describe("Observer latitude (degrees)"),
        height: z.number().describe("Observer height/elevation (meters)"),
        target: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("SPICE target body name (e.g. 'SUN', 'EARTH')"),
        time: z.string().min(1).describe("Timestamp string (e.g. ISO UTC)"),
        obsRefFrame: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Observer reference frame (default 'IAU_MARS')"),
        obsBody: z.string().regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).optional().describe("Observer planetary body (default 'MARS')"),
        includeSunEarth: z.boolean().optional().describe("Include Sun/Earth vectors (default false)"),
        isCustom: z.boolean().optional().describe("Use custom azimuth/elevation/range mode (default false)"),
        customAz: z.number().optional(),
        customEl: z.number().optional(),
        customRange: z.number().optional(),
      },
      async execute(args, ctx) {
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/ll2aerll",
          baseUrl: "/api/utils",
          body: {
            lng: args.lng,
            lat: args.lat,
            height: args.height,
            target: args.target,
            time: args.time,
            obsRefFrame: args.obsRefFrame ?? "IAU_MARS",
            obsBody: args.obsBody ?? "MARS",
            includeSunEarth: args.includeSunEarth ? "True" : "False",
            isCustom: args.isCustom ? "True" : "False",
            customAz: args.customAz ?? 0,
            customEl: args.customEl ?? 0,
            customRange: args.customRange ?? 0,
          },
          sourceReq: ctx.req,
        });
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
    {
      name: "spice_ll2aerll_bulk",
      description:
        "Batch-compute planetary SPICE azimuth, elevation, and range for up to 1,000 timestamps in a single kernel load.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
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
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/ll2aerll_bulk",
          baseUrl: "/api/utils",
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
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "spice_chronice",
      description:
        "Convert planetary mission timestamps across SPICE time formats (e.g. UTC, SCLK, LMST) using Chronos.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        body: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("Planetary body (e.g. 'MARS')"),
        target: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("Target time format or spacecraft/mission identifier"),
        from: z.string().min(1).regex(SAFE_SPICE_NAME_RE, SAFE_SPICE_MSG).describe("Source time format (e.g. 'UTC', 'SCLK', 'LMST')"),
        time: z.string().min(1).describe("Input timestamp string"),
        lng: z.number().optional().describe("Optional longitude for local solar time calculations"),
      },
      async execute(args, ctx) {
        const body = {
          body: args.body,
          target: args.target,
          from: args.from,
          time: args.time,
        };
        if (args.lng != null) body.lng = args.lng;
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/chronice",
          baseUrl: "/api/utils",
          body,
          sourceReq: ctx.req,
        });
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
    {
      name: "proj4_to_wkt",
      description:
        "Convert a PROJ.4 projection definition string into WKT format (useful when configuring custom planetary CRS).",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        proj4: z.string().min(1).describe("PROJ.4 projection definition string"),
      },
      async execute(args, ctx) {
        const res = await invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/proj42wkt",
          baseUrl: "/api/utils",
          query: { proj4: args.proj4 },
          sourceReq: ctx.req,
        });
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
  ];
};
