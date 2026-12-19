// MCP tools contributed by the Utils backend plugin (Pattern A).
// Advertised via plugin.json: "mcp": { "tools": "./mcpTools.js" }.

function getUtilsRouter() {
  return require("./routes/utils");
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
        "List available timestamps for a time-enabled tileset directory or STAC collection.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z
          .string()
          .optional()
          .describe("Mission-relative tileset URL/path template (for directory-based tilesets)"),
        stacCollection: z
          .string()
          .optional()
          .describe("STAC collection ID (when querying times from STAC instead of a directory)"),
        starttime: z.string().optional().describe("Optional ISO start time filter"),
        endtime: z.string().optional().describe("Optional ISO end time filter"),
      },
      async execute(args, ctx) {
        const query = {};
        if (args.path != null) query.path = args.path;
        if (args.stacCollection != null) query.stacCollection = args.stacCollection;
        if (args.starttime != null) query.starttime = args.starttime;
        if (args.endtime != null) query.endtime = args.endtime;
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/queryTilesetTimes",
          baseUrl: "/api/utils",
          query,
          sourceReq: ctx.req,
        });
      },
    },
    {
      name: "get_elevation_profile",
      description:
        "Sample an elevation or raster profile between two coordinates (lat1, lon1) and (lat2, lon2) from a mission raster dataset.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Mission-relative raster dataset path"),
        lat1: z.number().describe("Start latitude"),
        lon1: z.number().describe("Start longitude"),
        lat2: z.number().describe("End latitude"),
        lon2: z.number().describe("End longitude"),
        steps: z.number().int().positive().describe("Number of sample steps along the profile"),
        axes: z.string().optional().describe("Optional axes specification (e.g. 'xyz')"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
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
      },
    },
    {
      name: "get_raster_bands",
      description:
        "Sample raster band values at a point (x, y) from a mission raster dataset.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Mission-relative raster dataset path"),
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
        return invokeRouter(resolveRouter(ctx), {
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
      },
    },
    {
      name: "get_raster_minmax",
      description:
        "Compute min/max statistics for bands of a mission raster dataset via gdalinfo.",
      capability: "site.view",
      mutating: false,
      missionArg: null,
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: {
        path: z.string().min(1).describe("Mission-relative raster dataset path"),
        bands: z.string().optional().describe("Optional band selector (default '1')"),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/getminmax",
          baseUrl: "/api/utils",
          body: {
            path: args.path,
            bands: args.bands ?? "1",
          },
          sourceReq: ctx.req,
        });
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
        target: z.string().min(1).describe("SPICE target body name (e.g. 'SUN', 'EARTH')"),
        time: z.string().min(1).describe("Timestamp string (e.g. ISO UTC)"),
        obsRefFrame: z.string().optional().describe("Observer reference frame (default 'IAU_MARS')"),
        obsBody: z.string().optional().describe("Observer planetary body (default 'MARS')"),
        includeSunEarth: z.boolean().optional().describe("Include Sun/Earth vectors (default false)"),
        isCustom: z.boolean().optional().describe("Use custom azimuth/elevation/range mode (default false)"),
        customAz: z.number().optional(),
        customEl: z.number().optional(),
        customRange: z.number().optional(),
      },
      async execute(args, ctx) {
        return invokeRouter(resolveRouter(ctx), {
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
        target: z.string().min(1).describe("SPICE target body name (alphanumeric/underscore/hyphen)"),
        times: z
          .array(z.string().min(1))
          .min(1)
          .max(1000)
          .describe("Non-empty list of timestamps (max 1,000)"),
        obsRefFrame: z.string().optional().describe("Observer reference frame (default 'IAU_MARS')"),
        obsBody: z.string().optional().describe("Observer planetary body (default 'MARS')"),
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
        body: z.string().min(1).describe("Planetary body (e.g. 'MARS')"),
        target: z.string().min(1).describe("Target time format or spacecraft/mission identifier"),
        from: z.string().min(1).describe("Source time format (e.g. 'UTC', 'SCLK', 'LMST')"),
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
        return invokeRouter(resolveRouter(ctx), {
          method: "POST",
          path: "/chronice",
          baseUrl: "/api/utils",
          body,
          sourceReq: ctx.req,
        });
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
        return invokeRouter(resolveRouter(ctx), {
          method: "GET",
          path: "/proj42wkt",
          baseUrl: "/api/utils",
          query: { proj4: args.proj4 },
          sourceReq: ctx.req,
        });
      },
    },
  ];
};
