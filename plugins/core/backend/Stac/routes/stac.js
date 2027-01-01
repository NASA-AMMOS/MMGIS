/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const express = require("express");
const router = express.Router();
const { authorize, resolvers, missionNamesWith } = require("../../../../../API/permissions/authorize");
const { sameOriginOnly } = require("../../../../../API/connections/routes");
router.use((req, res, next) =>
  req.method !== "GET" && req.method !== "HEAD" ? sameOriginOnly(req, res, next) : next(),
);
const { defineRoute } = require("../../../../../API/routeBuilder");

function filterOccurrences(occurrences, mcpPolicy, cfg) {
  if (!occurrences || typeof occurrences !== "object" || !cfg || cfg.allowedMissions === null) {
    return occurrences;
  }
  const filtered = {};
  for (const [mission, refs] of Object.entries(occurrences)) {
    if (mcpPolicy.isMissionAllowedByCeiling(mission, cfg)) filtered[mission] = refs;
  }
  return filtered;
}

const fetch = require("node-fetch");
const { sequelize } = require("../../../../../API/connection");

const logger = require("../../../../../API/logger");
const Utils = require("../../../../../API/utils.js");
const createTitilerUrlValidator = require("../../../../../adjacent-servers/validateTitilerUrl");
const createTitilerExpressionValidator = require("../../../../../adjacent-servers/validateTitilerExpression");

const validateTitilerUrl = createTitilerUrlValidator();
const validateTitilerExpression = createTitilerExpressionValidator();

function isTitilerMcpEnabled() {
  if (process.env.WITH_TITILER !== "true") return false;
  const raw = String(process.env.TITILER_ALLOWED_URL_PATTERNS || "").trim();
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return false;
    return parsed.some((p) => {
      if (typeof p !== "string" || p.trim() === "") return false;
      try {
        new RegExp(p);
        return true;
      } catch (_) {
        return false;
      }
    });
  } catch (_) {
    return false;
  }
}

// Wraps /stac/collections to include occurrences
defineRoute(router, {
  method: "get",
  path: "/collections",
  capability: "data.stac.read",
  surfaces: {
    mcp: {
      name: "list_stac_collections",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "List STAC collections available through MMGIS's STAC server (id, title, description, spatial/temporal extent, and mission layer occurrences) so you can wire 'stac-collection:<id>' URLs when configuring imagery or mosaic layers. Requires an adjacent STAC server (returns code 'stac_unavailable' if STAC is not configured).",
      mutating: false,
      inputSchema: (z) => ({
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on collection id, title, or description"),
      }),
      toRequest: () => ({ query: {} }),
      formatResult(res, args, { cfg, mcpPolicy }) {
        if (res.status >= 400 || !res.body) {
          if (res.status === 502) {
            return {
              status: 502,
              body: {
                status: "failure",
                code: "stac_unavailable",
                message:
                  "STAC service is unreachable or not configured in this MMGIS deployment (adjacent STAC FastAPI server returned 502).",
              },
            };
          }
          return res;
        }
        const raw = Array.isArray(res.body?.body?.collections)
          ? res.body.body.collections
          : Array.isArray(res.body?.collections)
          ? res.body.collections
          : null;
        if (!raw) return res;
        let collections = raw;
        if (args.query) {
          const q = args.query.toLowerCase();
          collections = collections.filter(
            (c) =>
              c &&
              ((c.id && String(c.id).toLowerCase().includes(q)) ||
                (c.title && String(c.title).toLowerCase().includes(q)) ||
                (c.description && String(c.description).toLowerCase().includes(q)))
          );
        }
        collections = collections.map((c) =>
          c && typeof c === "object" && c.occurrences
            ? { ...c, occurrences: filterOccurrences(c.occurrences, mcpPolicy, cfg) }
            : c
        );
        return {
          status: 200,
          body: { status: "success", count: collections.length, collections },
        };
      },
    },
  },
  handler(req, res, next) {
  // Pass a query parameters along
  const queryString = req.originalUrl.split("?")[1] || "";
  const fullQueryString = queryString ? `?${queryString}` : "";

  fetch(
    `http://${
      process.env.IS_DOCKER === "true" ? "stac-fastapi" : "localhost"
    }:${process.env.STAC_PORT || 8881}/collections${fullQueryString}`,
    {
      method: "GET",
      headers: { "content-type": "application/json" },
    }
  )
    .then((res) => {
      if (!res.ok) {
        return res.text().then((text) => {
          throw new Error(text);
        });
      } else {
        return res.json();
      }
    })
    .then((json) => {
      // For each entry, list all occurrences in latest configuration objects
      sequelize
        .query(
          `
                SELECT t1.*
                FROM configs AS t1
                INNER JOIN (
                    SELECT mission, MAX(version) AS max_version
                    FROM configs
                    GROUP BY mission
                ) AS t2
                ON t1.mission = t2.mission AND t1.version = t2.max_version ORDER BY mission ASC;
                `
        )
        .then(async ([results]) => {
          const viewable = await missionNamesWith(req, "mission.view");
          if (viewable != null)
            results = results.filter((m) => viewable.includes(m.mission));
          // Populate occurrences
          results.forEach((m) => {
            Utils.traverseLayers(m.config.layers, (layer, path) => {
              json.collections.forEach((entry) => {
                entry.occurrences = entry.occurrences || {};
                entry.occurrences[m.mission] =
                  entry.occurrences[m.mission] || [];
                if (layer?.url != null) {
                  const split = layer.url.split(":");
                  if (
                    split[0] === "stac-collection" &&
                    split[1].split("?")[0] === entry.id
                  )
                    entry.occurrences[m.mission].push({
                      name: layer.name,
                      uuid: layer.uuid,
                      path: path,
                    });
                }
              });
            });
          });

          res.send({
            status: "success",
            body: { collections: json.collections, links: json.links },
          });
          return null;
        })
        .catch((err) => {
          logger(
            "error",
            "Failed to find missions for STAC Collections.",
            req.originalUrl,
            req,
            err
          );
          res.send({
            status: "failure",
            message: "Failed to find missions for STAC Collections.",
          });
          return null;
        });
    })
    .catch(function (err) {
      logger(
        "error",
        "Failed to query for STAC Collections",
        "stac",
        null,
        err
      );
      res.status(502).send({
        status: "failure",
        message: "Failed to query for STAC Collections.",
      });
      return null;
    });
  },
});

function stacBaseUrl() {
  return `http://${
    process.env.IS_DOCKER === "true" ? "stac-fastapi" : "localhost"
  }:${process.env.STAC_PORT || 8881}`;
}

function stacUnavailableResponse() {
  return {
    status: 502,
    body: {
      status: "failure",
      code: "stac_unavailable",
      message:
        "STAC service is unreachable or not configured in this MMGIS deployment (adjacent STAC FastAPI server returned 502).",
    },
  };
}

function extractNextToken(links) {
  if (!Array.isArray(links)) return null;
  const next = links.find((l) => l && l.rel === "next" && typeof l.href === "string");
  if (!next) return null;
  try {
    const u = new URL(next.href);
    return u.searchParams.get("token") || null;
  } catch {
    return null;
  }
}

defineRoute(router, {
  method: "get",
  path: "/collections/:collection/items",
  capability: "data.stac.read",
  surfaces: {
    mcp: {
      name: "search_stac_items",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Search or list individual STAC items within a STAC collection (read-only), optionally filtered by bounding box ([minX, minY, maxX, maxY]) and ISO-8601 datetime or interval. Requires an adjacent STAC server (returns code 'stac_unavailable' if STAC is not configured).",
      mutating: false,
      inputSchema: (z) => ({
        collection: z
          .string()
          .min(1)
          .describe("STAC collection ID (from list_stac_collections, without 'stac-collection:' prefix)"),
        bbox: z
          .union([
            z.array(z.number()).length(4),
            z.string().min(1),
          ])
          .optional()
          .describe("Optional spatial filter as [minX, minY, maxX, maxY] or comma-separated 'minX,minY,maxX,maxY'"),
        datetime: z
          .string()
          .optional()
          .describe("Optional ISO-8601 timestamp or interval (e.g. '2024-01-01T00:00:00Z/2024-12-31T23:59:59Z')"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum number of items to return (default 10, max 100)"),
        token: z
          .string()
          .optional()
          .describe("Optional pagination cursor from a previous search_stac_items nextToken"),
      }),
      toRequest: (args) => {
        const query = { limit: String(args.limit ?? 10) };
        if (args.bbox !== undefined) {
          query.bbox = Array.isArray(args.bbox) ? args.bbox.join(",") : String(args.bbox);
        }
        if (args.datetime !== undefined) query.datetime = args.datetime;
        if (args.token !== undefined) query.token = args.token;
        return {
          path: `/collections/${encodeURIComponent(args.collection)}/items`,
          query,
        };
      },
      formatResult(res) {
        if (res.status === 502) return stacUnavailableResponse();
        return res;
      },
    },
  },
  async handler(req, res) {
    const { collection } = req.params;
    const params = new URLSearchParams();
    const rawLimit = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 10;
    params.set("limit", String(limit));
    if (req.query.bbox) params.set("bbox", String(req.query.bbox));
    if (req.query.datetime) params.set("datetime", String(req.query.datetime));
    if (req.query.token) params.set("token", String(req.query.token));

    try {
      const upstream = await fetch(
        `${stacBaseUrl()}/collections/${encodeURIComponent(collection)}/items?${params.toString()}`,
        {
          method: "GET",
          headers: { "content-type": "application/json" },
        }
      );
      if (upstream.status === 404) {
        return res.status(404).send({
          status: "failure",
          message: `STAC collection '${collection}' not found.`,
        });
      }
      if (!upstream.ok) {
        const text = await upstream.text();
        return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502).send({
          status: "failure",
          message: text || "Failed to search STAC items.",
        });
      }
      const data = await upstream.json();
      const features = Array.isArray(data.features) ? data.features : [];
      return res.send({
        status: "success",
        collection,
        count: features.length,
        numberMatched: data.numberMatched ?? null,
        nextToken: extractNextToken(data.links),
        items: features,
      });
    } catch (err) {
      logger("error", "Failed to query STAC items", req.originalUrl, req, err);
      return res.status(502).send({
        status: "failure",
        code: "stac_unavailable",
        message: "Failed to query STAC items.",
      });
    }
  },
});

defineRoute(router, {
  method: "get",
  path: "/collections/:collection/items/:itemId",
  capability: "data.stac.read",
  surfaces: {
    mcp: {
      name: "get_stac_item",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Fetch a single STAC item (full GeoJSON Feature including geometry, bbox, properties, and assets) by collection ID and item ID. Requires an adjacent STAC server (returns code 'stac_unavailable' if STAC is not configured).",
      mutating: false,
      inputSchema: (z) => ({
        collection: z
          .string()
          .min(1)
          .describe("STAC collection ID (from list_stac_collections, without 'stac-collection:' prefix)"),
        itemId: z
          .string()
          .min(1)
          .describe("STAC item ID (from search_stac_items)"),
      }),
      toRequest: (args) => ({
        path: `/collections/${encodeURIComponent(args.collection)}/items/${encodeURIComponent(args.itemId)}`,
      }),
      formatResult(res) {
        if (res.status === 502) return stacUnavailableResponse();
        return res;
      },
    },
  },
  async handler(req, res) {
    const { collection, itemId } = req.params;
    try {
      const upstream = await fetch(
        `${stacBaseUrl()}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}`,
        {
          method: "GET",
          headers: { "content-type": "application/json" },
        }
      );
      if (upstream.status === 404) {
        return res.status(404).send({
          status: "failure",
          message: `STAC item '${itemId}' not found in collection '${collection}'.`,
        });
      }
      if (!upstream.ok) {
        const text = await upstream.text();
        return res.status(upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502).send({
          status: "failure",
          message: text || "Failed to fetch STAC item.",
        });
      }
      const item = await upstream.json();
      return res.send({
        status: "success",
        item,
      });
    } catch (err) {
      logger("error", "Failed to fetch STAC item", req.originalUrl, req, err);
      return res.status(502).send({
        status: "failure",
        code: "stac_unavailable",
        message: "Failed to fetch STAC item.",
      });
    }
  },
});

function titilerBaseUrl() {
  return `http://${
    process.env.IS_DOCKER === "true" ? "titiler" : "localhost"
  }:${process.env.TITILER_PORT || 8883}`;
}

function titilerPgstacBaseUrl() {
  return `http://${
    process.env.IS_DOCKER === "true" ? "titiler-pgstac" : "localhost"
  }:${process.env.TITILER_PGSTAC_PORT || 8884}`;
}

function appendQueryParams(params, query, allowedKeys) {
  for (const key of allowedKeys) {
    const val = query[key];
    if (val === undefined || val === null || val === "") continue;
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item !== undefined && item !== null && item !== "") {
          params.append(key, String(item));
        }
      }
    } else {
      params.append(key, String(val));
    }
  }
}

async function proxyAdjacentJsonGet(res, url, serviceLabel, unavailableCode) {
  try {
    const upstream = await fetch(url, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(20000),
    });
    const text = await upstream.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!upstream.ok) {
      const status =
        upstream.status >= 400 && upstream.status < 500 ? upstream.status : 502;
      return res.status(status).send({
        status: "failure",
        ...(status === 502 ? { code: unavailableCode } : {}),
        message:
          (parsed && (parsed.detail || parsed.message)) ||
          text ||
          `${serviceLabel} request failed (${upstream.status}).`,
      });
    }
    return res.send({
      status: "success",
      body: parsed !== null ? parsed : text,
    });
  } catch (err) {
    logger("warn", `${serviceLabel} upstream request failed`, "stac", null, err);
    return res.status(502).send({
      status: "failure",
      code: unavailableCode,
      message: `${serviceLabel} service is unreachable.`,
    });
  }
}

function requireTitilerEnabled(req, res, next) {
  if (process.env.WITH_TITILER !== "true") {
    return res.status(503).send({
      status: "failure",
      code: "titiler_disabled",
      message: "TiTiler is not enabled in this MMGIS deployment (WITH_TITILER !== 'true').",
    });
  }
  next();
}

function requireTitilerPgstacEnabled(req, res, next) {
  if (process.env.WITH_TITILER_PGSTAC !== "true") {
    return res.status(503).send({
      status: "failure",
      code: "titiler_pgstac_disabled",
      message:
        "TiTiler-pgSTAC is not enabled in this MMGIS deployment (WITH_TITILER_PGSTAC !== 'true').",
    });
  }
  next();
}

function extractTitilerMissionArg(args) {
  if (!args || typeof args.url !== "string" || !args.url.trim()) return null;
  const info = validateTitilerUrl.classifyUrl(args.url);
  if (!info) return "__unknown_mission__";
  if (info.kind === "remote") return null;
  if (info.kind !== "local" || !info.path) return "__unknown_mission__";
  const normalized = info.path.replace(/\\/g, "/");
  const idx = normalized.indexOf("/Missions/");
  const rel = idx >= 0 ? normalized.slice(idx + "/Missions/".length) : "";
  const seg = rel.split("/").filter(Boolean)[0];
  return seg || "__unknown_mission__";
}

// Read-only TiTiler COG endpoints (gated on WITH_TITILER=true)
defineRoute(router, {
  method: "get",
  path: "/titiler/cog/info",
  capability: "site.view",
  middleware: [requireTitilerEnabled, validateTitilerUrl, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_cog_info",
      isEnabled: isTitilerMcpEnabled,
      description:
        "Inspect metadata for a Cloud Optimized GeoTIFF (COG) via MMGIS's adjacent TiTiler server (bounds, zoom range, band descriptions, dtype, nodata, dimensions). Read-only; requires WITH_TITILER=true and respects TITILER_ALLOWED_URL_PATTERNS.",
      mutating: false,
      missionArg: extractTitilerMissionArg,
      inputSchema: (z) => ({
        url: z.string().min(1).describe("COG URL accessible to TiTiler (must match TITILER_ALLOWED_URL_PATTERNS when configured)"),
      }),
      toRequest: (args) => ({
        path: "/titiler/cog/info",
        query: { url: args.url },
      }),
    },
  },
  async handler(req, res) {
    if (!req.query.url) {
      return res.status(400).send({ status: "failure", message: "Required query parameter 'url' is missing." });
    }
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["url"]);
    return proxyAdjacentJsonGet(
      res,
      `${titilerBaseUrl()}/cog/info?${params.toString()}`,
      "TiTiler",
      "titiler_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titiler/cog/statistics",
  capability: "site.view",
  middleware: [requireTitilerEnabled, validateTitilerUrl, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_cog_statistics",
      isEnabled: isTitilerMcpEnabled,
      description:
        "Compute per-band statistics and histograms for a COG via MMGIS's adjacent TiTiler server (min, max, mean, std, percentiles, valid_percent, histogram). Read-only; requires WITH_TITILER=true.",
      mutating: false,
      missionArg: extractTitilerMissionArg,
      inputSchema: (z) => ({
        url: z.string().min(1).describe("COG URL accessible to TiTiler"),
        bidx: z.array(z.number().int().min(1)).optional().describe("Optional 1-based band indexes (e.g. [1, 2, 3])"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression (e.g. '(b2-b1)/(b2+b1)')"),
        max_size: z.number().int().min(1).max(4096).optional().describe("Optional max preview dimension for stats (default 1024)"),
      }),
      toRequest: (args) => {
        const query = { url: args.url };
        if (args.bidx) query.bidx = args.bidx;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.max_size !== undefined) query.max_size = String(args.max_size);
        return { path: "/titiler/cog/statistics", query };
      },
    },
  },
  async handler(req, res) {
    if (!req.query.url) {
      return res.status(400).send({ status: "failure", message: "Required query parameter 'url' is missing." });
    }
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["url", "bidx", "expression", "max_size"]);
    return proxyAdjacentJsonGet(
      res,
      `${titilerBaseUrl()}/cog/statistics?${params.toString()}`,
      "TiTiler",
      "titiler_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titiler/cog/point",
  capability: "site.view",
  middleware: [requireTitilerEnabled, validateTitilerUrl, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_cog_point",
      isEnabled: isTitilerMcpEnabled,
      description:
        "Sample pixel values at a single [lon, lat] coordinate from a COG via MMGIS's adjacent TiTiler server. Read-only; requires WITH_TITILER=true.",
      mutating: false,
      missionArg: extractTitilerMissionArg,
      inputSchema: (z) => ({
        url: z.string().min(1).describe("COG URL accessible to TiTiler"),
        lon: z.number().describe("Longitude (or X in coord_crs)"),
        lat: z.number().describe("Latitude (or Y in coord_crs)"),
        bidx: z.array(z.number().int().min(1)).optional().describe("Optional 1-based band indexes"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression"),
        coord_crs: z.string().optional().describe("Optional CRS of lon/lat (defaults to EPSG:4326)"),
      }),
      toRequest: (args) => {
        const query = { url: args.url, lon: String(args.lon), lat: String(args.lat) };
        if (args.bidx) query.bidx = args.bidx;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.coord_crs !== undefined) query.coord_crs = args.coord_crs;
        return { path: "/titiler/cog/point", query };
      },
    },
  },
  async handler(req, res) {
    const lon = Number(req.query.lon);
    const lat = Number(req.query.lat);
    if (!req.query.url || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      return res.status(400).send({
        status: "failure",
        message: "Required query parameters 'url', numeric 'lon', and numeric 'lat' must be provided.",
      });
    }
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["url", "bidx", "expression", "coord_crs"]);
    return proxyAdjacentJsonGet(
      res,
      `${titilerBaseUrl()}/cog/point/${encodeURIComponent(String(lon))},${encodeURIComponent(String(lat))}?${params.toString()}`,
      "TiTiler",
      "titiler_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titiler/cog/tilejson",
  capability: "site.view",
  middleware: [requireTitilerEnabled, validateTitilerUrl, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_cog_tilejson",
      isEnabled: isTitilerMcpEnabled,
      description:
        "Fetch TileJSON metadata (tile URL template, bounds, minzoom, maxzoom, center) for a COG via MMGIS's adjacent TiTiler server. Supports WebMercatorQuad and Planetcantile planetary TileMatrixSet IDs. Read-only; requires WITH_TITILER=true.",
      mutating: false,
      missionArg: extractTitilerMissionArg,
      inputSchema: (z) => ({
        url: z.string().min(1).describe("COG URL accessible to TiTiler"),
        tileMatrixSetId: z.string().min(1).optional().describe("TileMatrixSet ID (default 'WebMercatorQuad')"),
        bidx: z.array(z.number().int().min(1)).optional().describe("Optional 1-based band indexes"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression"),
        minzoom: z.number().int().min(0).optional().describe("Optional minimum zoom override"),
        maxzoom: z.number().int().min(0).optional().describe("Optional maximum zoom override"),
      }),
      toRequest: (args) => {
        const query = { url: args.url };
        if (args.tileMatrixSetId) query.tileMatrixSetId = args.tileMatrixSetId;
        if (args.bidx) query.bidx = args.bidx;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.minzoom !== undefined) query.minzoom = String(args.minzoom);
        if (args.maxzoom !== undefined) query.maxzoom = String(args.maxzoom);
        return { path: "/titiler/cog/tilejson", query };
      },
    },
  },
  async handler(req, res) {
    if (!req.query.url) {
      return res.status(400).send({ status: "failure", message: "Required query parameter 'url' is missing." });
    }
    const tmsId = req.query.tileMatrixSetId ? String(req.query.tileMatrixSetId) : "WebMercatorQuad";
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["url", "bidx", "expression", "minzoom", "maxzoom"]);
    return proxyAdjacentJsonGet(
      res,
      `${titilerBaseUrl()}/cog/${encodeURIComponent(tmsId)}/tilejson.json?${params.toString()}`,
      "TiTiler",
      "titiler_unavailable"
    );
  },
});

// Read-only TiTiler-pgSTAC endpoints (gated on WITH_TITILER_PGSTAC=true)
defineRoute(router, {
  method: "get",
  path: "/titilerpgstac/collections/:collection/tilejson",
  capability: "data.stac.read",
  middleware: [requireTitilerPgstacEnabled, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_pgstac_collection_tilejson",
      isEnabled: () => process.env.WITH_TITILER_PGSTAC === "true",
      description:
        "Fetch TileJSON metadata (tile URL template, bounds, minzoom, maxzoom) for a pgSTAC collection mosaic via MMGIS's adjacent TiTiler-pgSTAC server. Read-only; requires WITH_TITILER_PGSTAC=true.",
      mutating: false,
      inputSchema: (z) => ({
        collection: z.string().min(1).describe("STAC collection ID (without 'stac-collection:' prefix)"),
        tileMatrixSetId: z.string().min(1).optional().describe("TileMatrixSet ID (default 'WebMercatorQuad')"),
        assets: z.array(z.string().min(1)).optional().describe("Optional asset names to include (e.g. ['visual'] or ['data'])"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression"),
        minzoom: z.number().int().min(0).optional().describe("Optional minimum zoom override"),
        maxzoom: z.number().int().min(0).optional().describe("Optional maximum zoom override"),
      }),
      toRequest: (args) => {
        const query = {};
        if (args.tileMatrixSetId) query.tileMatrixSetId = args.tileMatrixSetId;
        if (args.assets) query.assets = args.assets;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.minzoom !== undefined) query.minzoom = String(args.minzoom);
        if (args.maxzoom !== undefined) query.maxzoom = String(args.maxzoom);
        return {
          path: `/titilerpgstac/collections/${encodeURIComponent(args.collection)}/tilejson`,
          query,
        };
      },
    },
  },
  async handler(req, res) {
    const { collection } = req.params;
    const tmsId = req.query.tileMatrixSetId ? String(req.query.tileMatrixSetId) : "WebMercatorQuad";
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["assets", "expression", "minzoom", "maxzoom"]);
    const qs = params.toString();
    return proxyAdjacentJsonGet(
      res,
      `${titilerPgstacBaseUrl()}/collections/${encodeURIComponent(collection)}/${encodeURIComponent(tmsId)}/tilejson.json${qs ? `?${qs}` : ""}`,
      "TiTiler-pgSTAC",
      "titiler_pgstac_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titilerpgstac/collections/:collection/items/:itemId/info",
  capability: "data.stac.read",
  middleware: [requireTitilerPgstacEnabled, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_pgstac_item_info",
      isEnabled: () => process.env.WITH_TITILER_PGSTAC === "true",
      description:
        "Inspect raster metadata for assets of a specific STAC item via MMGIS's adjacent TiTiler-pgSTAC server. Read-only; requires WITH_TITILER_PGSTAC=true.",
      mutating: false,
      inputSchema: (z) => ({
        collection: z.string().min(1).describe("STAC collection ID"),
        itemId: z.string().min(1).describe("STAC item ID (from search_stac_items)"),
        assets: z.array(z.string().min(1)).optional().describe("Optional asset names to inspect"),
      }),
      toRequest: (args) => {
        const query = {};
        if (args.assets) query.assets = args.assets;
        return {
          path: `/titilerpgstac/collections/${encodeURIComponent(args.collection)}/items/${encodeURIComponent(args.itemId)}/info`,
          query,
        };
      },
    },
  },
  async handler(req, res) {
    const { collection, itemId } = req.params;
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["assets"]);
    const qs = params.toString();
    return proxyAdjacentJsonGet(
      res,
      `${titilerPgstacBaseUrl()}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}/info${qs ? `?${qs}` : ""}`,
      "TiTiler-pgSTAC",
      "titiler_pgstac_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titilerpgstac/collections/:collection/items/:itemId/statistics",
  capability: "data.stac.read",
  middleware: [requireTitilerPgstacEnabled, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_pgstac_item_statistics",
      isEnabled: () => process.env.WITH_TITILER_PGSTAC === "true",
      description:
        "Compute raster statistics and histograms for assets of a specific STAC item via MMGIS's adjacent TiTiler-pgSTAC server. Read-only; requires WITH_TITILER_PGSTAC=true.",
      mutating: false,
      inputSchema: (z) => ({
        collection: z.string().min(1).describe("STAC collection ID"),
        itemId: z.string().min(1).describe("STAC item ID (from search_stac_items)"),
        assets: z.array(z.string().min(1)).optional().describe("Optional asset names"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression"),
        max_size: z.number().int().min(1).max(4096).optional().describe("Optional max preview dimension for stats"),
      }),
      toRequest: (args) => {
        const query = {};
        if (args.assets) query.assets = args.assets;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.max_size !== undefined) query.max_size = String(args.max_size);
        return {
          path: `/titilerpgstac/collections/${encodeURIComponent(args.collection)}/items/${encodeURIComponent(args.itemId)}/statistics`,
          query,
        };
      },
    },
  },
  async handler(req, res) {
    const { collection, itemId } = req.params;
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["assets", "expression", "max_size"]);
    const qs = params.toString();
    return proxyAdjacentJsonGet(
      res,
      `${titilerPgstacBaseUrl()}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}/statistics${qs ? `?${qs}` : ""}`,
      "TiTiler-pgSTAC",
      "titiler_pgstac_unavailable"
    );
  },
});

defineRoute(router, {
  method: "get",
  path: "/titilerpgstac/collections/:collection/items/:itemId/point",
  capability: "data.stac.read",
  middleware: [requireTitilerPgstacEnabled, validateTitilerExpression],
  surfaces: {
    mcp: {
      name: "titiler_pgstac_item_point",
      isEnabled: () => process.env.WITH_TITILER_PGSTAC === "true",
      description:
        "Sample pixel values at [lon, lat] from assets of a specific STAC item via MMGIS's adjacent TiTiler-pgSTAC server. Read-only; requires WITH_TITILER_PGSTAC=true.",
      mutating: false,
      inputSchema: (z) => ({
        collection: z.string().min(1).describe("STAC collection ID"),
        itemId: z.string().min(1).describe("STAC item ID (from search_stac_items)"),
        lon: z.number().describe("Longitude (or X in coord_crs)"),
        lat: z.number().describe("Latitude (or Y in coord_crs)"),
        assets: z.array(z.string().min(1)).optional().describe("Optional asset names"),
        expression: z.string().optional().describe("Optional rio-tiler band-math expression"),
        coord_crs: z.string().optional().describe("Optional CRS of lon/lat (defaults to EPSG:4326)"),
      }),
      toRequest: (args) => {
        const query = { lon: String(args.lon), lat: String(args.lat) };
        if (args.assets) query.assets = args.assets;
        if (args.expression !== undefined) query.expression = args.expression;
        if (args.coord_crs !== undefined) query.coord_crs = args.coord_crs;
        return {
          path: `/titilerpgstac/collections/${encodeURIComponent(args.collection)}/items/${encodeURIComponent(args.itemId)}/point`,
          query,
        };
      },
    },
  },
  async handler(req, res) {
    const { collection, itemId } = req.params;
    const lon = Number(req.query.lon);
    const lat = Number(req.query.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      return res.status(400).send({
        status: "failure",
        message: "Required query parameters numeric 'lon' and numeric 'lat' must be provided.",
      });
    }
    const params = new URLSearchParams();
    appendQueryParams(params, req.query, ["assets", "expression", "coord_crs"]);
    const qs = params.toString();
    return proxyAdjacentJsonGet(
      res,
      `${titilerPgstacBaseUrl()}/collections/${encodeURIComponent(collection)}/items/${encodeURIComponent(itemId)}/point/${encodeURIComponent(String(lon))},${encodeURIComponent(String(lat))}${qs ? `?${qs}` : ""}`,
      "TiTiler-pgSTAC",
      "titiler_pgstac_unavailable"
    );
  },
});

// Export collection with all items
router.get(
  "/collections/:collection/export",
  authorize("data.stac.read"),
  requireStacEnabled,
  async function (req, res, next) {
    const { collection } = req.params;
    if (!isValidStacId(collection)) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid collection identifier.",
      });
    }

    const stacUrl = `http://${
      process.env.IS_DOCKER === "true" ? "stac-fastapi" : "localhost"
    }:${process.env.STAC_PORT || 8881}`;
    const stacOrigin = new URL(stacUrl).origin;
    const encodedCollection = encodeURIComponent(collection);

    try {
      // Fetch collection metadata
      const collectionResponse = await fetch(
        `${stacUrl}/collections/${encodedCollection}`,
        {
          method: "GET",
          headers: { "content-type": "application/json" },
        }
      );

      if (!collectionResponse.ok) {
        throw new Error("Collection not found");
      }

      const collectionData = await collectionResponse.json();

      // Fetch all items with pagination
      let allItems = [];
      let nextUrl = `${stacUrl}/collections/${encodedCollection}/items?limit=10000`;

      while (nextUrl) {
        const itemsResponse = await fetch(nextUrl, {
          method: "GET",
          headers: { "content-type": "application/json" },
        });

        if (!itemsResponse.ok) {
          throw new Error("Failed to fetch items");
        }

        const itemsData = await itemsResponse.json();
        allItems = allItems.concat(itemsData.features || []);

        // Check for next page link and ensure it stays on the internal STAC origin
        const nextLink = itemsData.links?.find((link) => link.rel === "next");
        if (nextLink && typeof nextLink.href === "string") {
          const resolved = new URL(nextLink.href, stacUrl);
          if (resolved.origin !== stacOrigin) {
            throw new Error("Disallowed pagination URL");
          }
          nextUrl = resolved.toString();
        } else {
          nextUrl = null;
        }
      }

    // Combine into export format
    const exportData = {
      collection: collectionData,
      items: allItems,
    };

    res.send({
      status: "success",
      body: exportData,
    });
  } catch (error) {
    logger(
      "error",
      "Failed to export STAC Collection",
      req.originalUrl,
      req,
      error
    );
    res.status(error.message === "Collection not found" ? 404 : 502).send({
      status: "failure",
      message: error.message || "Failed to export STAC Collection",
    });
  }
});

function requireStacEnabled(req, res, next) {
  if (process.env.WITH_STAC !== "true") {
    return res.status(503).send({
      status: "failure",
      code: "stac_disabled",
      message: "STAC is not enabled on this MMGIS server (WITH_STAC is not 'true').",
    });
  }
  return next();
}

function isValidStacId(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed === "." || trimmed === "..") return false;
  if (/[\\/?#\s\0]/.test(trimmed)) return false;
  return true;
}

function stacIdSchema(z, description) {
  return z
    .string()
    .min(1)
    .refine(
      (v) => isValidStacId(v),
      "Invalid STAC identifier: must not be '.', '..', or contain '/', '\\\\', '?', '#', whitespace, or null bytes."
    )
    .describe(description);
}

function bboxToPolygonGeometry(bbox) {
  const [w, s, e, n] = bbox;
  return {
    type: "Polygon",
    coordinates: [
      [
        [w, s],
        [e, s],
        [e, n],
        [w, n],
        [w, s],
      ],
    ],
  };
}

async function proxyStacWrite(res, url, method, payload, extraSuccessFields = null) {
  try {
    const opts = {
      method,
      headers: { "content-type": "application/json" },
    };
    if (payload !== undefined) {
      opts.body = JSON.stringify(payload);
    }
    const resp = await fetch(url, opts);
    const text = await resp.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch (_) {
      parsed = null;
    }
    if (!resp.ok) {
      const code =
        resp.status === 404
          ? "not_found"
          : resp.status === 409
          ? "already_exists"
          : "stac_error";
      return res.status(resp.status).send({
        status: "failure",
        code,
        message:
          (parsed && (parsed.description || parsed.detail || parsed.message)) ||
          text ||
          `STAC server returned HTTP ${resp.status}.`,
        ...(parsed ? { detail: parsed } : {}),
      });
    }
    return res.status(resp.status === 204 ? 200 : resp.status).send({
      status: "success",
      ...(extraSuccessFields || {}),
      ...(parsed && typeof parsed === "object" ? { body: parsed } : {}),
    });
  } catch (err) {
    logger("error", `STAC ${method} ${url} failed`, null, null, err);
    return res.status(502).send(stacUnavailableResponse());
  }
}

defineRoute(router, {
  method: "post",
  path: "/collections",
  capability: "data.stac.write",
  middleware: [requireStacEnabled],
  surfaces: {
    mcp: {
      name: "create_stac_collection",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Create a new STAC collection in MMGIS's adjacent stac-fastapi-pgstac server. Wire it to a tile layer via url 'stac-collection:<id>'. Requires 'data.stac.write' (off by default in MCP_ALLOWED_CAPABILITIES) and WITH_STAC=true.",
      mutating: true,
      inputSchema: (z) => ({
        id: stacIdSchema(z, "Unique STAC collection ID (e.g. 'jezero-cogs')"),
        title: z.string().optional().describe("Human-readable collection title"),
        description: z.string().min(1).describe("Collection description"),
        license: z.string().optional().describe("SPDX license identifier (default 'proprietary')"),
        bbox: z
          .array(z.number())
          .min(4)
          .max(6)
          .optional()
          .describe("Spatial extent bbox [west, south, east, north] (default [-180, -90, 180, 90])"),
        temporalInterval: z
          .tuple([z.string().nullable(), z.string().nullable()])
          .optional()
          .describe("Temporal interval [startISO|null, endISO|null] (default [null, null])"),
        keywords: z.array(z.string()).optional().describe("Optional keywords"),
        summaries: z.record(z.any()).optional().describe("Optional STAC summaries object"),
      }),
      toRequest: (args) => ({ body: args }),
    },
  },
  async handler(req, res) {
    const { id, title, description, license, bbox, temporalInterval, keywords, summaries } =
      req.body || {};
    if (typeof id !== "string" || !isValidStacId(id) || typeof description !== "string" || !description.trim()) {
      return res.status(400).send({
        status: "failure",
        message: "Required field 'id' must be a valid STAC identifier (not '.', '..', or containing path/query characters) and 'description' must be a non-empty string.",
      });
    }
    const collectionBody = {
      type: "Collection",
      stac_version: "1.0.0",
      id: id.trim(),
      description: description.trim(),
      license: license || "proprietary",
      extent: {
        spatial: { bbox: [Array.isArray(bbox) && bbox.length >= 4 ? bbox : [-180, -90, 180, 90]] },
        temporal: {
          interval: [
            Array.isArray(temporalInterval) && temporalInterval.length === 2
              ? temporalInterval
              : [null, null],
          ],
        },
      },
      links: [],
      ...(title ? { title } : {}),
      ...(Array.isArray(keywords) ? { keywords } : {}),
      ...(summaries && typeof summaries === "object" ? { summaries } : {}),
    };
    return proxyStacWrite(res, `${stacBaseUrl()}/collections`, "POST", collectionBody);
  },
});

defineRoute(router, {
  method: "put",
  path: "/collections/:collection",
  capability: "data.stac.write",
  middleware: [requireStacEnabled],
  surfaces: {
    mcp: {
      name: "update_stac_collection",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Replace/update an existing STAC collection's metadata in MMGIS's STAC server. Requires 'data.stac.write' and WITH_STAC=true.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        collection: stacIdSchema(z, "Existing STAC collection ID to update"),
        title: z.string().optional().describe("Collection title"),
        description: z.string().min(1).describe("Collection description"),
        license: z.string().optional().describe("SPDX license identifier (default 'proprietary')"),
        bbox: z
          .array(z.number())
          .min(4)
          .max(6)
          .optional()
          .describe("Spatial extent bbox [west, south, east, north]"),
        temporalInterval: z
          .tuple([z.string().nullable(), z.string().nullable()])
          .optional()
          .describe("Temporal interval [startISO|null, endISO|null]"),
        keywords: z.array(z.string()).optional().describe("Optional keywords"),
        summaries: z.record(z.any()).optional().describe("Optional STAC summaries object"),
      }),
      toRequest: (args) => ({
        path: `/collections/${encodeURIComponent(args.collection)}`,
        body: args,
      }),
    },
  },
  async handler(req, res) {
    const collectionId = req.params.collection;
    if (!isValidStacId(collectionId)) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid STAC collection identifier.",
      });
    }
    const { title, description, license, bbox, temporalInterval, keywords, summaries } =
      req.body || {};
    if (typeof description !== "string" || !description.trim()) {
      return res.status(400).send({
        status: "failure",
        message: "Required field 'description' must be a non-empty string.",
      });
    }
    const collectionBody = {
      type: "Collection",
      stac_version: "1.0.0",
      id: collectionId,
      description: description.trim(),
      license: license || "proprietary",
      extent: {
        spatial: { bbox: [Array.isArray(bbox) && bbox.length >= 4 ? bbox : [-180, -90, 180, 90]] },
        temporal: {
          interval: [
            Array.isArray(temporalInterval) && temporalInterval.length === 2
              ? temporalInterval
              : [null, null],
          ],
        },
      },
      links: [],
      ...(title ? { title } : {}),
      ...(Array.isArray(keywords) ? { keywords } : {}),
      ...(summaries && typeof summaries === "object" ? { summaries } : {}),
    };
    return proxyStacWrite(
      res,
      `${stacBaseUrl()}/collections/${encodeURIComponent(collectionId)}`,
      "PUT",
      collectionBody
    );
  },
});

defineRoute(router, {
  method: "delete",
  path: "/collections/:collection",
  capability: "data.stac.write",
  middleware: [requireStacEnabled],
  surfaces: {
    mcp: {
      name: "delete_stac_collection",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Permanently delete a STAC collection and all of its items from MMGIS's STAC server. Requires 'data.stac.write' and WITH_STAC=true.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        collection: stacIdSchema(z, "STAC collection ID to delete"),
      }),
      toRequest: (args) => ({
        path: `/collections/${encodeURIComponent(args.collection)}`,
      }),
    },
  },
  async handler(req, res) {
    if (!isValidStacId(req.params.collection)) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid STAC collection identifier.",
      });
    }
    return proxyStacWrite(
      res,
      `${stacBaseUrl()}/collections/${encodeURIComponent(req.params.collection)}`,
      "DELETE"
    );
  },
});

defineRoute(router, {
  method: "post",
  path: "/collections/:collection/bulk_items",
  capability: "data.stac.write",
  middleware: [requireStacEnabled],
  surfaces: {
    mcp: {
      name: "upsert_stac_items",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Bulk upsert (or insert) 1..500 STAC items into a collection (e.g. registering COGs discovered with list_mission_files + inspect_raster_metadata). Auto-fills type='Feature', stac_version='1.0.0', collection, and links=[]. For local COGs in Docker, asset href is '/Missions/<mission>/...'. Requires 'data.stac.write' and WITH_STAC=true.",
      mutating: true,
      inputSchema: (z) => ({
        collection: stacIdSchema(z, "Target STAC collection ID"),
        method: z
          .enum(["upsert", "insert"])
          .optional()
          .describe("Bulk write mode: 'upsert' (default, overwrites existing item IDs) or 'insert'"),
        items: z
          .array(
            z.object({
              id: stacIdSchema(z, "Unique STAC item ID"),
              geometry: z
                .record(z.any())
                .optional()
                .describe("GeoJSON geometry (optional; auto-derived as Polygon from bbox when omitted)"),
              bbox: z.array(z.number()).min(4).max(6).describe("Item bounding box [west, south, east, north]"),
              properties: z
                .record(z.any())
                .describe("STAC properties (must include ISO-8601 'datetime' or start_datetime/end_datetime)"),
              assets: z
                .record(
                  z.object({
                    href: z.string().min(1).describe("Asset path/URL (e.g. '/Missions/<mission>/Layers/foo.tif')"),
                    type: z.string().optional().describe("Media type (e.g. 'image/tiff; application=geotiff; profile=cloud-optimized')"),
                    title: z.string().optional(),
                    roles: z.array(z.string()).optional(),
                  }).passthrough()
                )
                .describe("STAC assets map (e.g. { asset: { href, type, roles: ['data'] } })"),
              stac_extensions: z.array(z.string()).optional(),
            }).passthrough()
          )
          .min(1)
          .max(500)
          .describe("Array of 1..500 STAC item objects to write"),
      }),
      toRequest: (args) => ({
        path: `/collections/${encodeURIComponent(args.collection)}/bulk_items`,
        body: { method: args.method || "upsert", items: args.items },
      }),
    },
  },
  async handler(req, res) {
    const collectionId = req.params.collection;
    if (!isValidStacId(collectionId)) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid STAC collection identifier.",
      });
    }
    const rawItems = req.body && req.body.items;
    const method = req.body && req.body.method === "insert" ? "insert" : "upsert";
    const itemList = Array.isArray(rawItems)
      ? rawItems
      : rawItems && typeof rawItems === "object"
      ? Object.values(rawItems)
      : null;

    if (!itemList || itemList.length === 0 || itemList.length > 500) {
      return res.status(400).send({
        status: "failure",
        message: "Provide 'items' as an array (or map) of 1..500 STAC items.",
      });
    }

    const itemsMap = {};
    const itemIds = [];
    for (const item of itemList) {
      if (!item || typeof item !== "object" || !isValidStacId(item.id)) {
        return res.status(400).send({
          status: "failure",
          message: "Every STAC item must include a valid 'id' (not '.', '..', or containing path/query characters).",
        });
      }
      if (!Array.isArray(item.bbox) || item.bbox.length < 4 || !item.properties || !item.assets) {
        return res.status(400).send({
          status: "failure",
          message: `STAC item '${item.id}' must include 'bbox', 'properties', and 'assets'.`,
        });
      }
      const id = item.id.trim();
      const geometry =
        item.geometry && typeof item.geometry === "object"
          ? item.geometry
          : bboxToPolygonGeometry(item.bbox);
      itemsMap[id] = {
        ...item,
        type: "Feature",
        stac_version: item.stac_version || "1.0.0",
        id,
        collection: collectionId,
        geometry,
        links: Array.isArray(item.links) ? item.links : [],
      };
      itemIds.push(id);
    }

    return proxyStacWrite(
      res,
      `${stacBaseUrl()}/collections/${encodeURIComponent(collectionId)}/bulk_items`,
      "POST",
      { items: itemsMap, method },
      { collection: collectionId, method, count: itemIds.length, itemIds }
    );
  },
});

defineRoute(router, {
  method: "delete",
  path: "/collections/:collection/items/:itemId",
  capability: "data.stac.write",
  middleware: [requireStacEnabled],
  surfaces: {
    mcp: {
      name: "delete_stac_item",
      isEnabled: () => process.env.WITH_STAC === "true",
      description:
        "Delete a single STAC item from a collection in MMGIS's STAC server. Requires 'data.stac.write' and WITH_STAC=true.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        collection: stacIdSchema(z, "STAC collection ID"),
        itemId: stacIdSchema(z, "STAC item ID to delete"),
      }),
      toRequest: (args) => ({
        path: `/collections/${encodeURIComponent(args.collection)}/items/${encodeURIComponent(args.itemId)}`,
      }),
    },
  },
  async handler(req, res) {
    if (!isValidStacId(req.params.collection) || !isValidStacId(req.params.itemId)) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid STAC collection or item identifier.",
      });
    }
    return proxyStacWrite(
      res,
      `${stacBaseUrl()}/collections/${encodeURIComponent(req.params.collection)}/items/${encodeURIComponent(req.params.itemId)}`,
      "DELETE"
    );
  },
});

module.exports = router;
