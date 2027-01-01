/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const express = require("express");
const router = express.Router();
const { sameOriginOnly } = require("../../../../../API/connections/routes");
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Cookie, Authorization");
  next();
});
router.use((req, res, next) =>
  req.method === "GET" || req.method === "HEAD" ? next() : sameOriginOnly(req, res, next)
);
const { authorize, resolvers, missionNamesWith, ensurePrincipal } = require("../../../../../API/permissions/authorize");
const dataAccess = require("../../../../../API/permissions/dataAccess");
const missionIdentity = require("../../../../../API/permissions/missions");
const { defineRoute } = require("../../../../../API/routeBuilder");
const { computeLimiter } = require("../../../../../scripts/rateLimiters");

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

const { sequelize } = require("../../../../../API/connection");

const logger = require("../../../../../API/logger");
const Utils = require("../../../../../API/utils.js");
const geodatasets = require("../models/geodatasets");
const Geodatasets = geodatasets.Geodatasets;
const makeNewGeodatasetTable = geodatasets.makeNewGeodatasetTable;
const updateGeodatasetFieldStats = geodatasets.updateGeodatasetFieldStats;

const { jsonbAccessor } = require("../lib/jsonb");
const {
  mvtTileBounds,
  MERCATOR_PROJ,
  MERCATOR_WORLD,
} = require("../lib/mvtTile");
const {
  sanitizeStatFields,
  buildStatsSelect,
  readRowStats,
  collectFieldStats,
  buildFieldStatsScan,
  readFieldStatsScan,
  withAverages,
} = require("../lib/stats");

// Bounds for `in` filter values (`$`-separated list)
const MAX_IN_VALUES = 500;
const MAX_IN_VALUE_LENGTH = 1000;

//Returns a geodataset table as a geojson
router.get("/get/:layer", authorize("data.geodatasets.read"), function (req, res, next) {
  get("get", req, res, next, { layer: req.params.layer });
});
router.get("/get", authorize("data.geodatasets.read"), function (req, res, next) {
  get("get", req, res, next);
});

function get(reqtype, req, res, next, options) {
  let layer = null;
  let type = "geojson";
  let xyz = {};
  let _source = null; // Works just like ES _source
  let stats = null; // Fields to compute per-group numeric statistics for
  let noDuplicates = false;
  let get_group_id = null;
  let get_id = null;
  let filters = null;
  let spatialFilter = null; // Not implemented
  let paginationLimit = null;
  let paginationOffset = null;

  if (reqtype === "post") {
    layer = req.body.layer;
    type = req.body.type || type;
    if (req.body._source && Array.isArray(req.body._source))
      _source = req.body._source;

    if (req.body.stats && Array.isArray(req.body.stats)) stats = req.body.stats;
    else if (req.body.stats && typeof req.body.stats === "string")
      stats = req.body.stats.split(",");

    if (req.body.noDuplicates === true || req.body.noDuplicates === "true")
      noDuplicates = true;

    if (req.body.group_id != null) get_group_id = req.body.group_id;
    if (req.body.id != null) get_id = req.body.id;
    if (req.body.filters != null) filters = req.body.filters;
    if (req.body.spatialFilter != null) spatialFilter = req.body.spatialFilter;
    if (req.body.limit != null) { const _parsed = parseInt(req.body.limit); paginationLimit = Number.isNaN(_parsed) ? null : Math.min(Math.max(_parsed, 1), 10000); }
    if (req.body.offset != null) { const _parsed = parseInt(req.body.offset); paginationOffset = Number.isNaN(_parsed) ? 0 : Math.max(_parsed, 0); }

    if (type === "mvt") {
      xyz = {
        x: parseInt(req.body.x),
        y: parseInt(req.body.y),
        z: parseInt(req.body.z),
      };
    }
  } else if (reqtype === "get") {
    layer = (options && options.layer) || req.query.layer;
    type = req.query.type || type;
    if (req.query._source && typeof req.query._source === "string")
      _source = req.query._source.split(",");
    else if (req.query._source && Array.isArray(req.query._source))
      _source = req.query._source;

    if (req.query.stats && typeof req.query.stats === "string")
      stats = req.query.stats.split(",");
    else if (req.query.stats && Array.isArray(req.query.stats))
      stats = req.query.stats;

    if (req.query.noDuplicates === true || req.query.noDuplicates === "true")
      noDuplicates = true;

    if (req.query.group_id != null) get_group_id = req.query.group_id;
    if (req.query.id != null) get_id = req.query.id;
    if (req.query.filters != null) {
      const filterSplit = req.query.filters.split(",");
      filters = [];
      filterSplit.forEach((f) => {
        if (f === "OR" || f === "AND" || f === "NOT_AND" || f === "NOT_OR") {
          filters.push({
            isGroup: true,
            op: f,
          });
        } else {
          const fSplit = f.split("+");
          filters.push({
            key: fSplit[0],
            op: fSplit[1],
            type: fSplit[2],
            value: fSplit.slice(3).join("+"),
          });
        }
      });
    }
    if (req.query.spatialFilter != null) {
      const spatialFilterSplit = req.query.spatialFilter.split(",");
      spatialFilter = {
        lat: spatialFilterSplit[0],
        lng: spatialFilterSplit[1],
        radius: spatialFilterSplit[2],
      };
    }
    if (req.query.limit != null) { const _parsed = parseInt(req.query.limit); paginationLimit = Number.isNaN(_parsed) ? null : Math.min(Math.max(_parsed, 1), 10000); }
    if (req.query.offset != null) { const _parsed = parseInt(req.query.offset); paginationOffset = Number.isNaN(_parsed) ? 0 : Math.max(_parsed, 0); }

    if (type === "mvt") {
      xyz = {
        x: parseInt(req.query.x),
        y: parseInt(req.query.y),
        z: parseInt(req.query.z),
      };
    }
  }

  // Sanitize _source entries - allow alphanumeric, underscores, dots (path separator), and hyphens
  if (_source && Array.isArray(_source)) {
    _source = _source
      .map((s) => Utils.forceAlphaNumUnder(s, [".", "-"]))
      .filter(Boolean);
    if (_source.length === 0) _source = null;
  }

  // Sanitized the same way as _source. Only geojson responses carry stats.
  stats = sanitizeStatFields(stats);

  //First Find the table name
  Geodatasets.findOne({ where: { name: layer } })
    .then(async (result) => {
      if (result) {
        const principal = await ensurePrincipal(req);
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.geodatasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        let table = result.dataValues.table;
        if (type === "geojson") {
          let properties = "properties";
          if (Array.isArray(_source)) {
            properties = `jsonb_build_object(
            ${_source
              .map((v, i) => {
                if (["feature_id", "group_id"].indexOf(v) === -1) {
                  let toReturn = `:prop_${i}, properties`;
                  const vSplit = v.split(".");
                  vSplit.forEach((vs, idx) => {
                    toReturn += ` -> :prop_${i}_${idx}`;
                  });
                  return toReturn;
                } else return "";
              })
              .filter(Boolean)
              .join(",")} 
            ) AS properties`;
          }

          // Per-group statistics. Grouping matches noDuplicates' notion of a
          // group (group_id when the geodataset has one, else identical geom)
          // whether or not noDuplicates is on.
          const groupField =
            result.dataValues.group_id_field != null ? "group_id" : "geom";
          const statsSelect = buildStatsSelect(stats, groupField);
          // A single feature's statistics still describe its group, so the
          // query aggregates the group and picks the feature out afterwards.
          // One row comes back either way, so there's nothing to deduplicate.
          const statsOuterId = statsSelect.text !== "" && get_id != null && get_group_id == null;

          let distinct = "";
          let distinctField = null;
          if (noDuplicates === true && !statsOuterId) {
            if (result.dataValues.group_id_field != null) {
              distinct = ` DISTINCT ON (group_id)`;
              distinctField = "group_id";
            } else {
              distinct = ` DISTINCT ON (geom)`;
              distinctField = "geom";
            }
          }

          let cols = ["id"];
          if (result.dataValues.group_id_field != null) cols.push("group_id");
          if (result.dataValues.feature_id_field != null)
            cols.push("feature_id");
          cols = cols.join(", ");

          let q = `SELECT${distinct} ${properties}, ST_AsGeoJSON(geom), ${cols}, start_time, end_time${
            statsSelect.text
          } FROM ${Utils.forceAlphaNumUnder(table)}`;

          let hasBounds = false;
          let minx = req.query?.minx;
          let miny = req.query?.miny;
          let maxx = req.query?.maxx;
          let maxy = req.query?.maxy;
          if (minx != null && miny != null && maxx != null && maxy != null) {
            // ST_MakeEnvelope is (xmin, ymin, xmax, ymax, srid)
            q += ` WHERE ST_Intersects(ST_MakeEnvelope(${Utils.forceAlphaNumUnder(
              parseFloat(minx)
            )}, ${Utils.forceAlphaNumUnder(
              parseFloat(miny)
            )}, ${Utils.forceAlphaNumUnder(
              parseFloat(maxx)
            )}, ${Utils.forceAlphaNumUnder(parseFloat(maxy))}, 4326), geom)`;
            hasBounds = true;
          }
          let startProp = "start_time";
          let start_time = "";
          let endProp = "end_time";
          let end_time = "";
          if (req.query?.endtime != null) {
            const starttime = typeof req.query?.starttime === 'string' ? req.query.starttime : null;
            const endtime = typeof req.query?.endtime === 'string' ? req.query.endtime : null;
            const format = typeof req.query?.format === 'string' ? req.query.format : "YYYY-MM-DDTHH:MI:SSZ";
            let t = ` `;
            if (!hasBounds) t += `WHERE `;
            else t += `AND `;

            if (
              starttime == null ||
              starttime.indexOf(`'`) != -1 ||
              endtime == null ||
              endtime.indexOf(`'`) != -1 ||
              format.indexOf(`'`) != -1
            ) {
              res.send({
                status: "failure",
                message: "Missing or malformed time parameters.",
              });
              return;
            }

            start_time = new Date(
              starttime || "1970-01-01T00:00:00Z"
            ).getTime();
            end_time = new Date(endtime).getTime();

            startProp = Utils.forceAlphaNumUnder(
              req.query.startProp || startProp
            );
            endProp = Utils.forceAlphaNumUnder(req.query.endProp || endProp);

            // Validate against dynamically queried column names
            try {
              const tableColumns = await sequelize.getQueryInterface().describeTable(Utils.forceAlphaNumUnder(table));
              const allowedColumns = Object.keys(tableColumns);
              if (!allowedColumns.includes(startProp)) startProp = 'start_time';
              if (!allowedColumns.includes(endProp)) endProp = 'end_time';
            } catch (_e) {
              // If describeTable fails, fall back to defaults
              startProp = 'start_time';
              endProp = 'end_time';
            }

            // prettier-ignore
            t += [
              `((`,
                `${startProp} IS NOT NULL AND ${endProp} IS NOT NULL AND`, 
                  ` ${startProp} >= :start_time`,
                  ` AND ${endProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NULL AND ${endProp} IS NOT NULL AND`,
                  ` ${endProp} >= :start_time`,
                  ` AND ${endProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NOT NULL AND ${endProp} IS NULL AND`,
                  ` ${startProp} >= :start_time`,
                  ` AND ${startProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NULL AND ${endProp} IS NULL`,
              `))`
          ].join('')
            q += t;
          }

          if (get_group_id != null) {
            q += `${
              q.indexOf(" WHERE ") === -1 ? " WHERE " : " AND "
            }group_id = :get_group_id`;
          } else if (get_id != null) {
            q += `${q.indexOf(" WHERE ") === -1 ? " WHERE " : " AND "}${
              statsOuterId
                ? // Its group rather than the feature itself: the aggregates
                  // are windows over what the WHERE clause leaves. Null groups
                  // are one group here as they are to PARTITION BY, so the
                  // comparison has to be the null-safe one.
                  `${groupField} IS NOT DISTINCT FROM (SELECT ${groupField} FROM ${Utils.forceAlphaNumUnder(
                    table
                  )} WHERE id = :get_id)`
                : `id = :get_id`
            }`;
          }

          const replacements = {
            start_time: start_time,
            end_time: end_time,
            get_group_id: get_group_id,
            get_id: get_id,
            ...statsSelect.replacements,
          };

          if (Array.isArray(_source)) {
            _source.forEach((v, i) => {
              const vSplit = v.split(".");
              vSplit.forEach((vs, idx) => {
                replacements[`prop_${i}_${idx}`] = vs;
              });
              replacements[`prop_${i}`] = v;
            });
          }

          // Filters
          if (filters != null && filters.length > 0) {
            let filterSQL = [];
            let currentGroupOp = null;
            let currentGroup = [];

            filters.forEach((f, i) => {
              if (f.isGroup === true) {
                if (
                  currentGroupOp != null &&
                  currentGroupOp != f.op &&
                  currentGroup.length > 0
                ) {
                  filterSQL.push(
                    `${
                      currentGroupOp == "NOT_AND" || currentGroupOp == "NOT_OR"
                        ? "NOT "
                        : ""
                    }(${currentGroup.join(
                      ` ${
                        currentGroupOp == "NOT_AND"
                          ? "AND"
                          : currentGroupOp == "NOT_OR"
                          ? "OR"
                          : currentGroupOp
                      } `
                    )})`
                  );
                  currentGroup = [];
                }
                currentGroupOp = f.op;
              } else {
                let fkey = f.key;
                let derivedKey = false;
                if (fkey === "Latitude (Centroid)") {
                  fkey = `ST_Y(ST_Centroid(geom))`;
                  derivedKey = true;
                } else if (fkey === "Longitude (Centroid)") {
                  fkey = `ST_X(ST_Centroid(geom))`;
                  derivedKey = true;
                }

                // Build JSONB accessor (supports nested keys like "a.b.c")
                const acc = derivedKey ? { text: fkey, replacements: {} } : jsonbAccessor(fkey, `filter_key_${i}`);
                Object.assign(replacements, acc.replacements);
                replacements[`filter_value_${i}`] = f.value;
                const propAccessor = acc.text;

                let op = "=";
                switch (f.op) {
                  case ">":
                    op = ">";
                    break;
                  case "<":
                    op = "<";
                    break;
                  case ">=":
                    op = ">=";
                    break;
                  case "<=":
                    op = "<=";
                    break;
                  case "in":
                    op = "IN";
                    break;
                  case "contains":
                  case "beginswith":
                  case "endswith":
                    op = "LIKE";
                    break;
                  case "!=":
                    op = "!=";
                    break;
                  case "regex":
                    op = "~*";
                    if (typeof f.value === 'string' && f.value.length > 200) {
                      f.value = f.value.substring(0, 200);
                    }
                    break;
                  case "isnull":
                    op = "IS NULL";
                    break;
                  case "isnotnull":
                    op = "IS NOT NULL";
                    break;
                  case "=":
                  default:
                    break;
                }
                let value = "";
                if (op === "IS NULL" || op === "IS NOT NULL") {
                  const qNull = `${
                    derivedKey === true ? `${fkey}` : propAccessor
                  } ${op}`;
                  if (currentGroupOp == null) filterSQL.push(qNull);
                  else currentGroup.push(qNull);
                  return;
                } else if (op === "IN") {
                  const valueSplit = String(f.value ?? "")
                    .split("$")
                    .slice(0, MAX_IN_VALUES)
                    .map((v) => v.substring(0, MAX_IN_VALUE_LENGTH));
                  const values = [];
                  valueSplit.forEach((v, j) => {
                    replacements[`filter_value_${i}_${j}`] = v;
                    values.push(`:filter_value_${i}_${j}`);
                  });
                  value = `(${values.join(",")})`;
                } else if (op === "LIKE") {
                  if (f.op == "contains")
                    replacements[`filter_value_${i}`] = `%${f.value}%`;
                  else if (f.op == "beginswith")
                    replacements[`filter_value_${i}`] = `${f.value}%`;
                  else if (f.op == "endswith")
                    replacements[`filter_value_${i}`] = `%${f.value}`;

                  value = `:filter_value_${i}`;
                } else {
                  replacements[`filter_value_${i}`] = f.value;
                  value = `:filter_value_${i}`;
                }
                if (f.type === "number" && op !== "LIKE") {
                  const q1 = `${
                    derivedKey === true
                      ? `${fkey}`
                      : `(${propAccessor})`
                  }::FLOAT ${op} ${value}`;
                  if (currentGroupOp == null) filterSQL.push(q1);
                  else currentGroup.push(q1);
                } else {
                  const q2 = `${
                    derivedKey === true ? `${fkey}` : propAccessor
                  } ${op} ${value}`;
                  if (currentGroupOp == null) filterSQL.push(q2);
                  else currentGroup.push(q2);
                }
              }
            });
            // Final group
            if (currentGroup.length > 0) {
              filterSQL.push(
                `${
                  currentGroupOp == "NOT_AND" || currentGroupOp == "NOT_OR"
                    ? "NOT "
                    : ""
                }(${currentGroup.join(
                  ` ${
                    currentGroupOp === "NOT_AND"
                      ? "AND"
                      : currentGroupOp === "NOT_OR"
                      ? "OR"
                      : currentGroupOp || "AND"
                  } `
                )})`
              );
            }
            if (filterSQL.length > 0)
              q += `${
                q.indexOf(" WHERE ") === -1 ? " WHERE " : " AND "
              }${filterSQL.join(` AND `)}`;
          }

          if (
            spatialFilter?.lat != null &&
            spatialFilter?.lng != null &&
            spatialFilter?.radius != null
          ) {
            // prettier-ignore
            q += `${
              q.indexOf(" WHERE ") === -1 ? " WHERE " : " AND "
            }ST_Intersects(
              geom,
              ST_Transform(
                ST_Buffer(
                  ST_Transform(
                    ST_SetSRID(ST_MakePoint(${parseFloat(spatialFilter.lng)}, ${parseFloat(spatialFilter.lat)}), 4326), 3857
                  ),
                  ${parseFloat(spatialFilter.radius)}
                ),
                4326
              ))`;
          }

          if (statsOuterId)
            q = `SELECT * FROM (${q}) AS grouped WHERE id = :get_id`;

          if (req.query?.limited) {
            q += ` ORDER BY id DESC LIMIT 3;`;
          } else if (distinctField != null) {
            q += ` ORDER BY ${distinctField}, id DESC`;
            if (Number.isFinite(paginationLimit) && paginationLimit > 0) {
              q += ` LIMIT :paginationLimit`;
              replacements.paginationLimit = paginationLimit;
              if (Number.isFinite(paginationOffset) && paginationOffset >= 0) {
                q += ` OFFSET :paginationOffset`;
                replacements.paginationOffset = paginationOffset;
              }
            }
            q += `;`;
          } else {
            q += ` ORDER BY id DESC`;
            if (Number.isFinite(paginationLimit) && paginationLimit > 0) {
              q += ` LIMIT :paginationLimit`;
              replacements.paginationLimit = paginationLimit;
              if (Number.isFinite(paginationOffset) && paginationOffset >= 0) {
                q += ` OFFSET :paginationOffset`;
                replacements.paginationOffset = paginationOffset;
              }
            }
            q += `;`;
          }

          sequelize
            .query(q, {
              replacements: replacements,
            })
            .then(([results]) => {
              let geojson = { type: "FeatureCollection", features: [] };
              for (let i = 0; i < results.length; i++) {
                let properties = results[i].properties;
                properties._ = properties._ || {};
                properties._.idx = results[i].id;
                if (stats != null) {
                  const rowStats = readRowStats(results[i], stats);
                  if (rowStats != null) properties._.stats = rowStats;
                }
                if (results[i].start_time != null)
                  properties._.start_time = results[i].start_time;
                if (results[i].end_time != null)
                  properties._.end_time = results[i].end_time;
                let feature = {};
                feature.type = "Feature";
                feature.properties = properties;
                if (Array.isArray(_source)) {
                  if (_source.indexOf("group_id") !== -1)
                    feature.properties.group_id = results[i].group_id;
                  if (_source.indexOf("feature_id") !== -1)
                    feature.properties.feature_id =
                      result.dataValues.feature_id_field != null
                        ? results[i].feature_id
                        : results[i].id;

                  _source.forEach((s) => {
                    if (s && s.split(".").length > 1) {
                      const savedValue = feature.properties[s];
                      delete feature.properties[s];
                      Utils.setIn2(feature.properties, s, savedValue, true);
                    }
                  });
                }
                feature.geometry = JSON.parse(results[i].st_asgeojson);
                geojson.features.push(feature);
              }
              if (get_id != null)
                geojson.feature_id_field = result.dataValues.feature_id_field;
              if (get_group_id != null)
                geojson.group_id_field = result.dataValues.group_id_field;

              if (
                paginationLimit != null &&
                Number.isFinite(paginationLimit) &&
                paginationLimit > 0
              ) {
                geojson.limit = paginationLimit;
                geojson.offset = paginationOffset || 0;
              }

              res.setHeader("Access-Control-Allow-Origin", "*");

              if (reqtype == "post") {
                res.send({
                  status: "success",
                  body: geojson,
                });
              } else {
                res.send(geojson);
              }

              return null;
            })
            .catch((err) => {
              logger(
                "error",
                "Geodataset query SQL error.",
                req.originalUrl,
                req,
                err
              );
              res.send({
                status: "failure",
                message: "Failed to query Geodataset.",
              });
            });
        } else if (
          type == "mvt" &&
          xyz.x != null &&
          xyz.y != null &&
          xyz.z != null
        ) {
          // Encoded against the tile's Web Mercator envelope, which is where
          // vector tile clients place its rows (see lib/mvtTile.js). Geometry
          // is clipped to the same world box for every tile before the
          // transform, so ST_AsMVTGeom cuts neighboring tiles from the same
          // projected edges and they meet at their shared border.
          const tile = [xyz.x, xyz.y, xyz.z].map((v) => parseInt(v, 10));
          if (!tile.every(Number.isInteger)) {
            res.send({ status: "failure", message: "Invalid tile x, y or z." });
            return null;
          }
          const { mercator, select } = mvtTileBounds(...tile);

          sequelize
            .query(
              "SELECT ST_AsMVT(q, :layer, 4096, 'geommvt') FROM (" +
                "SELECT id, properties, " +
                "ST_AsMVTGeom(" +
                // MERCATOR_PROJ is 3857 without wrapping longitude, so a line
                // past the antimeridian isn't flung across the world.
                "ST_SetSRID(ST_Transform(ST_ClipByBox2D(geom, " +
                "ST_MakeEnvelope(:worldXmin, :worldYmin, :worldXmax, :worldYmax, 4326)" +
                "), :mercatorProj), 3857), " +
                "ST_MakeEnvelope(:xmin, :ymin, :xmax, :ymax, 3857), " +
                "4096, 256, true" +
                ") AS geommvt " +
                "FROM " +
                Utils.forceAlphaNumUnder(table) +
                // By bounding box only: an edge's projected path differs from
                // its path in degrees, but never leaves its endpoints' box.
                // ST_AsMVTGeom gives NULL for rows that miss the tile.
                " WHERE geom && " +
                "ST_MakeEnvelope(:selXmin, :selYmin, :selXmax, :selYmax, 4326)" +
                ") AS q WHERE geommvt IS NOT NULL;",
              {
                replacements: {
                  layer: layer,
                  xmin: mercator.xmin,
                  ymin: mercator.ymin,
                  xmax: mercator.xmax,
                  ymax: mercator.ymax,
                  selXmin: select.xmin,
                  selYmin: select.ymin,
                  selXmax: select.xmax,
                  selYmax: select.ymax,
                  worldXmin: MERCATOR_WORLD.xmin,
                  worldYmin: MERCATOR_WORLD.ymin,
                  worldXmax: MERCATOR_WORLD.xmax,
                  worldYmax: MERCATOR_WORLD.ymax,
                  mercatorProj: MERCATOR_PROJ,
                },
              }
            )
            .then(([results]) => {
              res.setHeader("Content-Type", "application/x-protobuf");
              res.setHeader("Access-Control-Allow-Origin", "*");

              if (reqtype == "post") {
                res.send({
                  status: "success",
                  body: results,
                });
              } else {
                res.send(Buffer.from(results[0].st_asmvt, "binary"));
              }
              return null;
            })
            .catch((err) => {
              logger(
                "error",
                "Geodataset SQL error.",
                req.originalUrl,
                req,
                err
              );
              res.send({ status: "failure", message: "SQL error" });
            });
        } else {
          res.send({
            status: "failure",
            message: "Unknown type or missing xyz.",
          });
        }
      } else {
        res.send({ status: "failure", message: "Not Found" });
      }

      return null;
    })
    .catch((err) => {
      logger("error", "Failure finding geodataset.", req.originalUrl, req, err);
      res.send({ status: "failure", message: "Failure finding geodataset." });
    });
}

defineRoute(router, {
  method: "post",
  path: "/intersect",
  capability: "data.geodatasets.read",
  surfaces: {
    mcp: {
      name: "intersect_geodataset",
      description:
        "Query GeoDataset features intersecting a GeoJSON geometry (optional time/dedup filters).",
      mutating: false,
      inputSchema: (z) => ({
        layer: z.string().min(1).describe("Bare GeoDataset name"),
        intersect: z.union([z.string().min(1), z.record(z.string(), z.any())]).describe("GeoJSON Geometry or JSON string"),
        noDuplicates: z.boolean().optional().describe("Deduplicate results"),
        starttime: z.string().optional().describe("ISO start time"),
        endtime: z.string().optional().describe("ISO end time"),
        startProp: z.string().optional().describe("Start-time property"),
        endProp: z.string().optional().describe("End-time property"),
      }),
      toRequest: (args) => ({
        body: {
          layer: args.layer,
          intersect:
            typeof args.intersect === "string"
              ? args.intersect
              : JSON.stringify(args.intersect),
          ...(args.noDuplicates !== undefined ? { noDuplicates: args.noDuplicates } : {}),
          ...(args.starttime !== undefined ? { starttime: args.starttime } : {}),
          ...(args.endtime !== undefined ? { endtime: args.endtime } : {}),
          ...(args.startProp !== undefined ? { startProp: args.startProp } : {}),
          ...(args.endProp !== undefined ? { endProp: args.endProp } : {}),
        },
      }),
    },
  },
  handler: function (req, res, next) {
  let layer = req.body.layer;
  let noDuplicates = null;

  if (req.body.noDuplicates === true || req.body.noDuplicates === "true")
    noDuplicates = true;

  //First Find the table name
  Geodatasets.findOne({ where: { name: layer } })
    .then(async (result) => {
      if (result) {
        const principal = await ensurePrincipal(req);
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.geodatasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        let table = result.dataValues.table;

        let distinct = "";
        if (noDuplicates === true) {
          if (result.dataValues.group_id_field != null)
            distinct = ` DISTINCT ON (group_id)`;
          else distinct = ` DISTINCT ON (geom)`;
        }

        let q = `SELECT${distinct} properties, ST_AsGeoJSON(geom) FROM ${Utils.forceAlphaNumUnder(
          table
        )}`;

        // Intersect
        q += ` WHERE ST_Intersects(geom, ST_GeomFromGeoJSON(:intersect))`;

        let startProp = "start_time";
        let start_time = "";
        let endProp = "end_time";
        let end_time = "";
        if (req.body?.endtime != null) {
          const starttime = typeof req.body?.starttime === 'string' ? req.body.starttime : null;
          const endtime = typeof req.body?.endtime === 'string' ? req.body.endtime : null;
          const format = typeof req.body?.format === 'string' ? req.body.format : "YYYY-MM-DDTHH:MI:SSZ";
          let t = ` `;
          t += `AND `;

          if (
            starttime == null ||
            starttime.indexOf(`'`) != -1 ||
            endtime == null ||
            endtime.indexOf(`'`) != -1 ||
            format.indexOf(`'`) != -1
          ) {
            res.send({
              status: "failure",
              message: "Missing or malformed time parameters.",
            });
            return;
          }

          start_time = new Date(
            starttime || "1970-01-01T00:00:00Z"
          ).getTime();
          end_time = new Date(endtime).getTime();

          startProp = Utils.forceAlphaNumUnder(req.body.startProp || startProp);
          endProp = Utils.forceAlphaNumUnder(req.body.endProp || endProp);

          // Validate against dynamically queried column names
          try {
            const tableColumns = await sequelize.getQueryInterface().describeTable(Utils.forceAlphaNumUnder(table));
            const allowedColumns = Object.keys(tableColumns);
            if (!allowedColumns.includes(startProp)) startProp = 'start_time';
            if (!allowedColumns.includes(endProp)) endProp = 'end_time';
          } catch (_e) {
            // If describeTable fails, fall back to defaults
            startProp = 'start_time';
            endProp = 'end_time';
          }
          // prettier-ignore
          t += [
              `((`,
                `${startProp} IS NOT NULL AND ${endProp} IS NOT NULL AND`, 
                  ` ${startProp} >= :start_time`,
                  ` AND ${endProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NULL AND ${endProp} IS NOT NULL AND`,
                  ` ${endProp} >= :start_time`,
                  ` AND ${endProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NOT NULL AND ${endProp} IS NULL AND`,
                  ` ${startProp} >= :start_time`,
                  ` AND ${startProp} <= :end_time`,
              `)`,
              ` OR `,
              `(`,
                `${startProp} IS NULL AND ${endProp} IS NULL`,
              `))`
          ].join('')
          q += t;
        }

        const replacements = {
          intersect:
            typeof req.body.intersect === "string"
              ? req.body.intersect
              : JSON.stringify(req.body.intersect),
          start_time: start_time,
          end_time: end_time,
        };

        q += `;`;

        sequelize
          .query(q, {
            replacements: replacements,
          })
          .then(([results]) => {
            let geojson = { type: "FeatureCollection", features: [] };
            for (let i = 0; i < results.length; i++) {
              let properties = results[i].properties;
              properties._ = properties._ || {};
              properties._.idx = results[i].id;
              let feature = {};
              feature.type = "Feature";
              feature.properties = properties;

              feature.geometry = JSON.parse(results[i].st_asgeojson);
              geojson.features.push(feature);
            }

            res.setHeader("Access-Control-Allow-Origin", "*");

            res.send({
              status: "success",
              body: geojson,
            });

            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "Geodataset query SQL error.",
              req.originalUrl,
              req,
              err
            );
            res.send({
              status: "failure",
              message: "Failed to query Geodataset.",
            });
          });
      } else {
        res.send({ status: "failure", message: "Not Found" });
      }

      return null;
    })
    .catch((err) => {
      logger("error", "Failure finding geodataset.", req.originalUrl, req, err);
      res.send({ status: "failure", message: "Failure finding geodataset." });
    });
  },
});

/*
req.query.layer
req.query.limit
req.query.minx
req.query.miny
req.query.maxx
req.query.maxy
req.query.starttime
req.query.endtime
*/
defineRoute(router, {
  method: "get",
  path: "/aggregations",
  capability: "data.geodatasets.read",
  surfaces: {
    mcp: {
      name: "aggregate_geodataset",
      description:
        "Compute categorical property value counts in a GeoDataset (optional bbox/time window). Use inspect_geodataset for numeric min/max/avg stats.",
      mutating: false,
      inputSchema: (z) => ({
        layer: z.string().min(1).describe("Bare GeoDataset name"),
        minx: z.number().optional().describe("Bbox min lon"),
        miny: z.number().optional().describe("Bbox min lat"),
        maxx: z.number().optional().describe("Bbox max lon"),
        maxy: z.number().optional().describe("Bbox max lat"),
        starttime: z.string().optional().describe("ISO start time"),
        endtime: z.string().optional().describe("ISO end time"),
        limit: z.number().int().positive().max(10000).optional().describe("Feature limit"),
      }),
      toRequest: (args) => ({
        query: {
          layer: args.layer,
          ...(args.minx !== undefined ? { minx: String(args.minx) } : {}),
          ...(args.miny !== undefined ? { miny: String(args.miny) } : {}),
          ...(args.maxx !== undefined ? { maxx: String(args.maxx) } : {}),
          ...(args.maxy !== undefined ? { maxy: String(args.maxy) } : {}),
          ...(args.starttime !== undefined ? { starttime: args.starttime } : {}),
          ...(args.endtime !== undefined ? { endtime: args.endtime } : {}),
          ...(args.limit !== undefined ? { limit: String(args.limit) } : {}),
        },
      }),
    },
  },
  handler: function (req, res, next) {
  //First Find the table name
  Geodatasets.findOne({ where: { name: req.query.layer } })
    .then(async (result) => {
      if (result) {
        const principal = await ensurePrincipal(req);
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.geodatasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        let table = result.dataValues.table;
        let q = `SELECT properties FROM ${Utils.forceAlphaNumUnder(table)}`;

        let hasBounds = false;
        let minx = req.query?.minx;
        let miny = req.query?.miny;
        let maxx = req.query?.maxx;
        let maxy = req.query?.maxy;
        if (minx != null && miny != null && maxx != null && maxy != null) {
          // ST_MakeEnvelope is (xmin, ymin, xmax, ymax, srid)
          q += ` WHERE ST_Intersects(ST_MakeEnvelope(${Utils.forceAlphaNumUnder(
            parseFloat(minx)
          )}, ${Utils.forceAlphaNumUnder(
            parseFloat(miny)
          )}, ${Utils.forceAlphaNumUnder(
            parseFloat(maxx)
          )}, ${Utils.forceAlphaNumUnder(parseFloat(maxy))}, 4326), geom)`;
          hasBounds = true;
        }
        let startProp = "start_time";
        let start_time = "";
        let endProp = "end_time";
        let end_time = "";
        if (req.query?.endtime != null) {
          const starttime = typeof req.query?.starttime === 'string' ? req.query.starttime : null;
          const endtime = typeof req.query?.endtime === 'string' ? req.query.endtime : null;
          const format = typeof req.query?.format === 'string' ? req.query.format : "YYYY-MM-DDTHH:MI:SSZ";
          let t = ` `;
          if (!hasBounds) t += `WHERE `;
          else t += `AND `;

          if (
            starttime == null ||
            starttime.indexOf(`'`) != -1 ||
            endtime == null ||
            endtime.indexOf(`'`) != -1 ||
            format.indexOf(`'`) != -1
          ) {
            res.send({
              status: "failure",
              message: "Missing or malformed time parameters.",
            });
            return;
          }

          start_time = new Date(
            starttime || "1970-01-01T00:00:00Z"
          ).getTime();
          end_time = new Date(endtime).getTime();

          startProp = Utils.forceAlphaNumUnder(
            req.query.startProp || startProp
          );
          endProp = Utils.forceAlphaNumUnder(req.query.endProp || endProp);

          // Validate against dynamically queried column names
          try {
            const tableColumns = await sequelize.getQueryInterface().describeTable(Utils.forceAlphaNumUnder(table));
            const allowedColumns = Object.keys(tableColumns);
            if (!allowedColumns.includes(startProp)) startProp = 'start_time';
            if (!allowedColumns.includes(endProp)) endProp = 'end_time';
          } catch (_e) {
            // If describeTable fails, fall back to defaults
            startProp = 'start_time';
            endProp = 'end_time';
          }
          // prettier-ignore
          t += [
            `((`,
              `${startProp} IS NOT NULL AND ${endProp} IS NOT NULL AND`, 
                ` ${startProp} >= :start_time`,
                ` AND ${endProp} <= :end_time`,
            `)`,
            ` OR `,
            `(`,
              `${startProp} IS NULL AND ${endProp} IS NOT NULL AND`,
                ` ${endProp} >= :start_time`,
                ` AND ${endProp} <= :end_time`,
            `)`,
            ` OR `,
            `(`,
              `${startProp} IS NOT NULL AND ${endProp} IS NULL AND`,
                ` ${startProp} >= :start_time`,
                ` AND ${startProp} <= :end_time`,
            `)`,
            ` OR `,
            `(`,
              `${startProp} IS NULL AND ${endProp} IS NULL`,
            `))`
        ].join('')
          q += t;
        }

        q += ` ORDER BY RANDOM() DESC LIMIT :limit;`;

        const parsedAggLimit = req.query.limit != null ? Number.parseInt(req.query.limit, 10) : 500;
        const clampedAggLimit = Number.isInteger(parsedAggLimit)
          ? Math.min(Math.max(1, parsedAggLimit), 10000)
          : 500;

        sequelize
          .query(q, {
            replacements: {
              limit: clampedAggLimit,
              start_time: start_time,
              end_time: end_time,
            },
          })
          .then(([results]) => {
            let aggs = Object.create(null);
            // Recursively aggregate values from nested objects
            function aggProps(obj, prefix) {
              for (let p of Object.keys(obj)) {
                let value = obj[p];
                const fullKey = prefix ? `${prefix}.${p}` : p;
                if (
                  value != null &&
                  typeof value === "object" &&
                  !Array.isArray(value)
                ) {
                  aggProps(value, fullKey);
                  continue;
                }
                let type = null;

                if (!isNaN(value) && !isNaN(parseFloat(value))) type = "number";
                else if (typeof value === "string") type = "string";
                else if (typeof value === "number") type = "number";
                else if (typeof value === "boolean") type = "boolean";

                if (type != null) {
                  aggs[fullKey] = aggs[fullKey] || { type: type, aggs: Object.create(null) };
                  if (aggs[fullKey].type === "number" && type === "string")
                    aggs[fullKey].type = type;
                  aggs[fullKey].aggs[value] = aggs[fullKey].aggs[value] || 0;
                  aggs[fullKey].aggs[value]++;
                }
              }
            }
            results.forEach((feature) => {
              if (feature.properties) aggProps(feature.properties, "");
            });

            // sort
            Object.keys(aggs).forEach((agg) => {
              const sortedAggs = {};
              Object.keys(aggs[agg].aggs)
                .sort()
                .reverse()
                .forEach((agg2) => {
                  sortedAggs[agg2] = aggs[agg].aggs[agg2];
                });
              aggs[agg].aggs = sortedAggs;
            });
            aggs["Latitude (Centroid)"] = {
              type: "number",
              aggs: {},
            };
            aggs["Longitude (Centroid)"] = {
              type: "number",
              aggs: {},
            };

            res.send({ status: "success", aggregations: aggs });
          })
          .catch((err) => {
            logger(
              "error",
              "Failure querying geodataset aggregations.",
              req.originalUrl,
              req,
              err
            );
            res.send({
              status: "failure",
              message: "Failure querying geodataset aggregations.",
            });
          });
      } else {
        res.send({ status: "failure", message: "Not Found" });
      }
      return null;
    })
    .catch((err) => {
      logger("error", "Failure finding geodataset.", req.originalUrl, req, err);
      res.send({ status: "failure", message: "Failure finding geodataset." });
    });
  },
});

/** A geodataset table's feature count, or null if it could not be read. */
async function countRows(table) {
  const [rows] = await sequelize.query(
    `SELECT COUNT(*)::TEXT AS count FROM ${Utils.forceAlphaNumUnder(table)}`
  );
  const count = parseInt(rows?.[0]?.count, 10);
  return Number.isFinite(count) ? count : null;
}

// Recomputes a geodataset's dataset-wide field statistics from the rows it
// already holds — what a geodataset ingested before `field_stats` existed needs,
// since an append only merges the features it appends.
defineRoute(router, {
  method: "post",
  path: "/recompute_stats/:name",
  capability: "data.geodatasets.write",
  auth: authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  surfaces: {
    mcp: {
      name: "recompute_geodataset_stats",
      description:
        "Rescan all features in a geodataset to recompute stored numeric field_stats (min, max, avg, sum, stddev) and feature count. Useful after bulk appends or before configuring dynamicStyle rules with domain.source='fieldStats'.",
      mutating: true,
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Geodataset name"),
      }),
      toRequest: (args) => ({
        path: `/recompute_stats/${encodeURIComponent(args.name)}`,
      }),
    },
  },
  handler: function (req, res, next) {
  Geodatasets.findOne({ where: { name: req.params.name } })
    .then(async (result) => {
      if (result == null) {
        res.send({
          status: "failure",
          message: `Geodataset '${req.params.name}' not found.`,
        });
        return null;
      }
      const principal = await ensurePrincipal(req);
      if (!dataAccess.canWriteExistingData(principal, result.dataValues.missions, "data.geodatasets.write")) {
        res.status(403).send({ status: "failure", message: "Unauthorized" });
        return null;
      }
      const scan = buildFieldStatsScan(
        Utils.forceAlphaNumUnder(result.dataValues.table)
      );
      const [rows] = await sequelize.query(scan.text, {
        replacements: scan.replacements,
      });
      const field_stats = readFieldStatsScan(rows);
      // A rescan has seen every feature, so it replaces rather than merges.
      await updateGeodatasetFieldStats(
        result.dataValues.name,
        field_stats,
        "recreate"
      );
      // How many features held no number is the feature count minus what each
      // field counted, so a stored count from before the column existed (or one
      // that has drifted) would report nulls that aren't there.
      const numFeatures = await countRows(result.dataValues.table);
      if (numFeatures != null && numFeatures !== result.dataValues.num_features)
        await Geodatasets.update(
          { num_features: numFeatures },
          { where: { name: result.dataValues.name }, silent: true }
        );
      logger(
        "info",
        `Recomputed field statistics for geodataset '${result.dataValues.name}'.`
      );
      res.send({
        status: "success",
        message: `Recomputed statistics for ${
          Object.keys(field_stats).length
        } numeric field(s).`,
        field_stats: withAverages(
          field_stats,
          numFeatures != null ? numFeatures : result.dataValues.num_features
        ),
      });
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to recompute field statistics for '${req.params.name}'.`,
        "geodatasets",
        req,
        err
      );
      res.send({
        status: "failure",
        message: "Failed to recompute field statistics.",
      });
      return null;
    });
  },
});

/**
 * Storage type of the `properties` column of each named table, as
 * { table: "json" | "jsonb" }. Tables without the column are left out.
 */
async function propertiesTypes(tables) {
  const named = (tables || []).filter(Boolean);
  if (named.length === 0) return {};
  const [rows] = await sequelize.query(
    // Schema-qualified: a same-named table in another schema would otherwise
    // decide the answer.
    `SELECT table_name, data_type FROM information_schema.columns
      WHERE column_name = 'properties' AND table_schema = current_schema()
        AND table_name IN (:tables)`,
    { replacements: { tables: named } }
  );
  const types = {};
  rows.forEach((r) => (types[r.table_name] = r.data_type));
  return types;
}

// Converts a geodataset's `properties` column from `json` to `jsonb`. `json` is
// text that every property read reparses; `jsonb` is stored parsed, which is
// several times faster for the per-group statistics and every other read.
// The table is rewritten under an exclusive lock, so this is an explicit
// administrator action rather than something that happens on its own.
defineRoute(router, {
  method: "post",
  path: "/convert_properties/:name",
  capability: "data.geodatasets.write",
  auth: authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  surfaces: {
    mcp: {
      name: "convert_geodataset_properties",
      description:
        "Convert a geodataset's properties column from json to jsonb for faster queries and statistics (no-op if already jsonb; rewrites the table under an exclusive lock).",
      mutating: true,
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Geodataset name"),
      }),
      toRequest: (args) => ({
        path: `/convert_properties/${encodeURIComponent(args.name)}`,
      }),
    },
  },
  handler: function (req, res, next) {
  Geodatasets.findOne({ where: { name: req.params.name } })
    .then(async (result) => {
      if (result == null) {
        res.send({
          status: "failure",
          message: `Geodataset '${req.params.name}' not found.`,
        });
        return null;
      }
      const principal = await ensurePrincipal(req);
      if (!dataAccess.canWriteExistingData(principal, result.dataValues.missions, "data.geodatasets.write")) {
        res.status(403).send({ status: "failure", message: "Unauthorized" });
        return null;
      }
      const table = Utils.forceAlphaNumUnder(result.dataValues.table);
      const types = await propertiesTypes([table]);
      if (types[table] == null) {
        res.send({
          status: "failure",
          message: `Geodataset '${result.dataValues.name}' has no properties column.`,
        });
        return null;
      }
      if (types[table] === "jsonb") {
        res.send({
          status: "success",
          message: `'${result.dataValues.name}' already stores its properties as jsonb.`,
          properties_type: "jsonb",
        });
        return null;
      }
      await sequelize.query(
        `ALTER TABLE ${table} ALTER COLUMN properties TYPE jsonb USING properties::jsonb`
      );
      logger(
        "info",
        `Converted properties of geodataset '${result.dataValues.name}' to jsonb.`
      );
      res.send({
        status: "success",
        message: `Converted '${result.dataValues.name}' properties to jsonb.`,
        properties_type: "jsonb",
      });
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to convert properties of '${req.params.name}' to jsonb.`,
        "geodatasets",
        req,
        err
      );
      res.send({
        status: "failure",
        message: "Failed to convert properties to jsonb.",
      });
      return null;
    });
  },
});

// Bulk schema endpoint — returns field names, types and source layers for
// multiple geodataset layers in a single call.
// GET /api/geodatasets/schema?layers=layer1,layer2,...
defineRoute(router, {
  method: "get",
  path: "/schema",
  capability: "data.geodatasets.read",
  surfaces: {
    mcp: {
      name: "inspect_geodataset",
      description:
        "Inspect a hosted PostGIS geodataset's property schema, dataset-wide field statistics (min/max/avg/types), and optional sample GeoJSON features so you can configure accurate layer styles, variables, and labels.",
      mutating: false,
      inputSchema: (z) => ({
        name: z.string().min(1).describe("GeoDataset name (from list_geodatasets, without 'geodatasets:' prefix)."),
        sampleLimit: z
          .number()
          .int()
          .min(0)
          .max(10)
          .optional()
          .describe("Optional number of sample features to include (0–10, default 3)"),
      }),
      toRequest: (args) => ({ query: { layers: args.name } }),
      async formatResult(schemaRes, args, { req, router: targetRouter, baseUrl, invokeRouter }) {
        if (schemaRes.status >= 400 || !schemaRes.body) return schemaRes;
        const limit = args.sampleLimit ?? 3;
        let sampleFeatures = [];
        if (limit > 0) {
          const sampleRes = await invokeRouter(targetRouter, {
            method: "GET",
            path: "/get",
            baseUrl,
            query: { layer: args.name, limit: String(limit) },
            sourceReq: req,
          });
          if (sampleRes.status < 400 && Array.isArray(sampleRes.body?.features)) {
            sampleFeatures = sampleRes.body.features.slice(0, limit);
          }
        }
        const schema = schemaRes.body.schema || {};
        const fieldStats =
          (schemaRes.body.field_stats && schemaRes.body.field_stats[args.name]) ||
          schemaRes.body.field_stats ||
          {};
        if (
          Object.keys(schema).length === 0 &&
          Object.keys(fieldStats).length === 0 &&
          sampleFeatures.length === 0
        ) {
          return {
            status: 404,
            body: {
              status: "failure",
              message: `Geodataset '${args.name}' not found or has no features.`,
            },
          };
        }
        return {
          status: 200,
          body: {
            status: "success",
            name: args.name,
            url: `geodatasets:${args.name}`,
            schema,
            field_stats: fieldStats,
            sampleCount: sampleFeatures.length,
            sampleFeatures,
          },
        };
      },
    },
  },
  handler(req, res, next) {
  const layersParam = req.query.layers;
  if (!layersParam) {
    res.send({ status: "failure", message: "Missing 'layers' parameter." });
    return;
  }

  const layerNames = layersParam
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  if (layerNames.length === 0) {
    res.send({ status: "failure", message: "No valid layer names provided." });
    return;
  }

  // Cap at 100 layers to prevent abuse
  const cappedLayerNames = layerNames.slice(0, 100);

  const Op = require("sequelize").Op;
  Geodatasets.findAll({ where: { name: { [Op.in]: cappedLayerNames } } })
    .then(async (rawResults) => {
      const principal = await ensurePrincipal(req);
      const results = (rawResults || []).filter((r) =>
        dataAccess.canReadData(principal, r.dataValues.missions, "data.geodatasets.write")
      );
      if (!results || results.length === 0) {
        res.send({ status: "success", schema: {}, field_stats: {} });
        return;
      }

      // schema: { fieldName: { type, layers: [{ name, displayName }] } }
      const schema = {};
      // field_stats: { layerName: { fieldName: { type, min, max, sum, sumsq,
      // count, nullCount, avg, stddev } } }
      // Dataset-wide, so unlike `schema` (sampled) it covers every feature.
      const field_stats = {};
      results.forEach((result) => {
        const stats = withAverages(
          result.dataValues.field_stats,
          result.dataValues.num_features
        );
        if (stats != null && Object.keys(stats).length > 0)
          field_stats[result.dataValues.name] = stats;
      });
      const promises = results.map((result) => {
        const table = result.dataValues.table;
        const layerName = result.dataValues.name;
        // Sample multiple rows to discover JSONB keys and types
        const q = `SELECT properties FROM ${Utils.forceAlphaNumUnder(
          table
        )} LIMIT 50`;
        return sequelize
          .query(q)
          .then(([rows]) => {
            const seenKeys = new Set();
            // Recursively discover keys from nested objects
            function discoverKeys(obj, prefix) {
              for (const key in obj) {
                const value = obj[key];
                const fullKey = prefix ? `${prefix}.${key}` : key;
                if (value == null) continue;
                if (
                  typeof value === "object" &&
                  !Array.isArray(value)
                ) {
                  discoverKeys(value, fullKey);
                  continue;
                }
                let type = "string";
                if (typeof value === "number") type = "number";
                else if (typeof value === "boolean") type = "boolean";
                else if (!isNaN(value) && !isNaN(parseFloat(value)))
                  type = "number";

                if (!schema[fullKey]) {
                  schema[fullKey] = { type: type, layers: [] };
                }
                if (
                  schema[fullKey].type === "number" &&
                  type === "string"
                ) {
                  schema[fullKey].type = type;
                }
                if (!seenKeys.has(fullKey)) {
                  schema[fullKey].layers.push(layerName);
                  seenKeys.add(fullKey);
                }
              }
            }
            rows.forEach((row) => {
              if (!row.properties) return;
              discoverKeys(row.properties, "");
            });
          })
          .catch(() => {
            // Skip layers that fail
          });
      });

      await Promise.all(promises);

      res.setHeader("Access-Control-Allow-Origin", "*");
      res.send({ status: "success", schema: schema, field_stats: field_stats });
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        "Failure querying geodataset schema.",
        req.originalUrl,
        req,
        err
      );
      res.send({
        status: "failure",
        message: "Failure querying geodataset schema.",
      });
    });
  },
});

// Bulk aggregations endpoint — returns aggregated field values across
// multiple geodataset layers in a single call.
// GET /api/geodatasets/bulk_aggregations?layers=layer1,layer2,...&limit=500
// With `fields`, returns every distinct value combination of those fields
// (paginated via limit/offset) instead of a random row sample.
router.get("/bulk_aggregations", authorize("data.geodatasets.read"), function (req, res, next) {
  const layersParam = req.query.layers;
  if (!layersParam) {
    res.send({ status: "failure", message: "Missing 'layers' parameter." });
    return;
  }

  const layerNames = layersParam
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  if (layerNames.length === 0) {
    res.send({ status: "failure", message: "No valid layer names provided." });
    return;
  }

  const cappedLayerNames = layerNames.slice(0, 100);

  if (req.query.fields) {
    bulkDistinctFieldValues(req, res, cappedLayerNames);
    return;
  }

  const _sl = req.query.limit != null ? parseInt(req.query.limit) : 500;
  const sampleLimit = Number.isNaN(_sl) ? 500 : Math.min(Math.max(_sl, 1), 1000);

  const Op = require("sequelize").Op;
  Geodatasets.findAll({ where: { name: { [Op.in]: cappedLayerNames } } })
    .then(async (rawResults) => {
      const principal = await ensurePrincipal(req);
      const results = (rawResults || []).filter((r) =>
        dataAccess.canReadData(principal, r.dataValues.missions, "data.geodatasets.write")
      );
      if (!results || results.length === 0) {
        res.send({ status: "success", aggregations: {} });
        return;
      }

      // Optional time filtering
      const starttime = req.query.starttime;
      const endtime = req.query.endtime;
      const startProp = req.query.startProp || "start_time";
      const endProp = req.query.endProp || "end_time";

      const aggs = {};
      const allRows = [];
      const promises = results.map((result) => {
        const table = result.dataValues.table;
        let q = `SELECT properties FROM ${Utils.forceAlphaNumUnder(table)}`;
        const replacements = { limit: sampleLimit };

        // Add time bounds WHERE clause when provided.
        // Time fields are top-level table columns (not inside JSONB properties).
        if (starttime && endtime) {
          const spSafe = Utils.forceAlphaNumUnder(startProp);
          const epSafe = Utils.forceAlphaNumUnder(endProp);
          q += ` WHERE ${spSafe} >= :starttime AND ${epSafe} <= :endtime`;
          replacements.starttime = new Date(starttime).getTime();
          replacements.endtime = new Date(endtime).getTime();
        }

        q += ` ORDER BY RANDOM() DESC LIMIT :limit;`;
        return sequelize
          .query(q, { replacements })
          .then(([rows]) => {
            // Recursively aggregate values from nested objects
            function aggProps(obj, prefix) {
              for (let p in obj) {
                let value = obj[p];
                const fullKey = prefix ? `${prefix}.${p}` : p;
                if (
                  value != null &&
                  typeof value === "object" &&
                  !Array.isArray(value)
                ) {
                  aggProps(value, fullKey);
                  continue;
                }
                let type = null;

                if (!isNaN(value) && !isNaN(parseFloat(value))) type = "number";
                else if (typeof value === "string") type = "string";
                else if (typeof value === "number") type = "number";
                else if (typeof value === "boolean") type = "boolean";

                if (type != null) {
                  aggs[fullKey] = aggs[fullKey] || { type: type, aggs: {} };
                  if (aggs[fullKey].type === "number" && type === "string")
                    aggs[fullKey].type = type;
                  aggs[fullKey].aggs[value] = aggs[fullKey].aggs[value] || 0;
                  aggs[fullKey].aggs[value]++;
                }
              }
            }
            rows.forEach((row) => {
              if (row.properties) {
                aggProps(row.properties, "");
                allRows.push(row.properties);
              }
            });
          })
          .catch(() => {
            // Skip layers that fail
          });
      });

      await Promise.all(promises);

      // Sort values within each field
      Object.keys(aggs).forEach((agg) => {
        const sortedAggs = {};
        Object.keys(aggs[agg].aggs)
          .sort()
          .reverse()
          .forEach((agg2) => {
            sortedAggs[agg2] = aggs[agg].aggs[agg2];
          });
        aggs[agg].aggs = sortedAggs;
      });

      res.send({ status: "success", aggregations: aggs, rows: allRows });
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        "Failure querying bulk geodataset aggregations.",
        req.originalUrl,
        req,
        err
      );
      res.send({
        status: "failure",
        message: "Failure querying bulk geodataset aggregations.",
      });
    });
});

const BULK_DISTINCT_DEFAULT_LIMIT = 5000;
const BULK_DISTINCT_MAX_LIMIT = 10000;
const BULK_DISTINCT_MAX_FIELDS = 20;
const BULK_DISTINCT_MAX_LAYERS = 10;
const BULK_DISTINCT_STATEMENT_TIMEOUT_MS = 30000;

// Resolves requested time columns to actual columns of `table`, else defaults.
async function resolveTimeColumns(table, startProp, endProp) {
  const pick = (columns, requested, fallback) => {
    const i = columns.indexOf(Utils.forceAlphaNumUnder(requested || fallback));
    return i >= 0 ? columns[i] : fallback;
  };
  try {
    const columns = Object.keys(
      await sequelize.getQueryInterface().describeTable(table)
    );
    return {
      startCol: pick(columns, startProp, "start_time"),
      endCol: pick(columns, endProp, "end_time"),
    };
  } catch (_e) {
    // Table can't be described (e.g. missing): use the default time columns.
    return { startCol: "start_time", endCol: "end_time" };
  }
}

// Distinct value combinations of `fields` (dot paths into properties) across
// the given geodataset layers, ordered for stable limit/offset pagination.
// Each row is { values: [value per field, in `fields` order], count }.
function bulkDistinctFieldValues(req, res, layerNames) {
  const fields = String(req.query.fields)
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);
  if (fields.length === 0) {
    res.send({ status: "failure", message: "No valid fields provided." });
    return;
  }
  if (fields.length > BULK_DISTINCT_MAX_FIELDS) {
    res.send({
      status: "failure",
      message: `Too many fields (max ${BULK_DISTINCT_MAX_FIELDS}).`,
    });
    return;
  }
  if (layerNames.length > BULK_DISTINCT_MAX_LAYERS) {
    res.send({
      status: "failure",
      message: `Too many layers for fields mode (max ${BULK_DISTINCT_MAX_LAYERS}).`,
    });
    return;
  }

  const parsedLimit = Number.parseInt(req.query.limit, 10);
  const limit = Number.isNaN(parsedLimit)
    ? BULK_DISTINCT_DEFAULT_LIMIT
    : Math.min(Math.max(parsedLimit, 1), BULK_DISTINCT_MAX_LIMIT);
  const parsedOffset = Number.parseInt(req.query.offset, 10);
  const offset = Number.isNaN(parsedOffset) ? 0 : Math.max(parsedOffset, 0);

  const { starttime, endtime } = req.query;
  const timeFiltered = Boolean(starttime && endtime);

  const Op = require("sequelize").Op;
  Geodatasets.findAll({ where: { name: { [Op.in]: layerNames } } })
    .then(async (rawResults) => {
      const principal = await ensurePrincipal(req);
      const results = (rawResults || []).filter((r) =>
        dataAccess.canReadData(principal, r.dataValues.missions, "data.geodatasets.write")
      );
      if (!results || results.length === 0) {
        res.send({
          status: "success",
          fields,
          rows: [],
          limit,
          offset,
          hasMore: false,
        });
        return;
      }

      const replacements = { limit: limit + 1, offset };
      fields.forEach((f, i) => {
        replacements[`f${i}`] = f.split(".");
      });
      if (timeFiltered) {
        replacements.starttime = new Date(starttime).getTime();
        replacements.endtime = new Date(endtime).getTime();
      }

      const cols = fields.map((_f, i) => `v${i}`);
      const selects = cols
        .map((c, i) => `properties #>> ARRAY[:f${i}]::text[] AS ${c}`)
        .join(", ");
      const subqueries = await Promise.all(
        results.map(async (result) => {
          const table = Utils.forceAlphaNumUnder(result.dataValues.table);
          let sq = `SELECT ${selects} FROM ${table}`;
          if (timeFiltered) {
            const { startCol, endCol } = await resolveTimeColumns(
              table,
              req.query.startProp,
              req.query.endProp
            );
            sq += ` WHERE ${startCol} >= :starttime AND ${endCol} <= :endtime`;
          }
          return sq;
        })
      );

      const q = `SELECT ${cols.join(", ")}, COUNT(*)::int AS count FROM (${subqueries.join(
        " UNION ALL "
      )}) AS combined WHERE ${cols
        .map((c) => `${c} IS NOT NULL`)
        .join(" OR ")} GROUP BY ${cols.join(", ")} ORDER BY ${cols.join(
        ", "
      )} LIMIT :limit OFFSET :offset;`;

      // Bound the GROUP BY so a large or repeated request can't tie up the database.
      const dbRows = await sequelize.transaction(async (transaction) => {
        await sequelize.query(
          `SET LOCAL statement_timeout = ${BULK_DISTINCT_STATEMENT_TIMEOUT_MS}`,
          { transaction }
        );
        const [r] = await sequelize.query(q, { replacements, transaction });
        return r;
      });
      const hasMore = dbRows.length > limit;
      const rows = dbRows.slice(0, limit).map((dbRow) => ({
        values: cols.map((c) => dbRow[c]),
        count: dbRow.count,
      }));

      res.send({ status: "success", fields, rows, limit, offset, hasMore });
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        "Failure querying distinct bulk geodataset field values.",
        req.originalUrl,
        req,
        err
      );
      res.send({
        status: "failure",
        message: "Failure querying bulk geodataset aggregations.",
      });
    });
}

//Returns a list of entries in the geodatasets table
defineRoute(router, {
  method: "post",
  path: "/entries",
  capability: "data.geodatasets.read",
  surfaces: {
    mcp: {
      name: "list_geodatasets",
      description:
        "List hosted PostGIS geodatasets available in MMGIS (name, feature count, updated timestamp, and mission layer occurrences) so you can wire real 'geodatasets:<name>' URLs when configuring vector layers.",
      mutating: false,
      inputSchema: (z) => ({
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on geodataset name or filename"),
        includeFieldStats: z
          .boolean()
          .optional()
          .describe("When true, include full field_stats and properties_type metadata (default false for compact output)"),
      }),
      toRequest: () => ({ body: {} }),
      formatResult(res, args, { cfg, mcpPolicy }) {
        if (res.status >= 400 || !res.body) return res;
        if (res.body.status === "failure" && !res.body.message) {
          return { status: 200, body: { status: "success", count: 0, entries: [] } };
        }
        const rawEntries = Array.isArray(res.body?.body?.entries)
          ? res.body.body.entries
          : Array.isArray(res.body?.entries)
          ? res.body.entries
          : null;
        if (!rawEntries) return res;
        let filtered = rawEntries;
        if (args.query) {
          const q = args.query.toLowerCase();
          filtered = filtered.filter(
            (e) =>
              (e.name && e.name.toLowerCase().includes(q)) ||
              (e.filename && e.filename.toLowerCase().includes(q))
          );
        }
        const entries = args.includeFieldStats
          ? filtered.map((e) =>
              e && typeof e === "object" && e.occurrences
                ? { ...e, occurrences: filterOccurrences(e.occurrences, mcpPolicy, cfg) }
                : e
            )
          : filtered.map((e) => ({
              name: e.name,
              url: `geodatasets:${e.name}`,
              filename: e.filename || null,
              num_features: e.num_features ?? null,
              updated: e.updated || null,
              occurrences: filterOccurrences(e.occurrences || {}, mcpPolicy, cfg),
            }));
        return { status: 200, body: { status: "success", count: entries.length, entries } };
      },
    },
  },
  async handler(req, res, next) {
  const principal = await ensurePrincipal(req);
  const allMissionsList = await missionIdentity.all();
  Geodatasets.findAll()
    .then(async (sets) => {
      if (sets && sets.length > 0) {
        const readableSets = sets.filter((s) =>
          dataAccess.canReadData(principal, s.missions, "data.geodatasets.write")
        );
        const types = readableSets.length > 0
          ? await propertiesTypes(readableSets.map((s) => s.table))
          : {};
        let entries = [];
        for (let i = 0; i < readableSets.length; i++) {
          const missionMeta = await dataAccess.formatEntryMissions(
            principal,
            readableSets[i].missions,
            "data.geodatasets.write",
            allMissionsList
          );
          entries.push({
            properties_type: types[readableSets[i].table],
            name: readableSets[i].name,
            updated: readableSets[i].updatedAt,
            filename: readableSets[i].filename,
            num_features: readableSets[i].num_features,
            start_time_field: readableSets[i].start_time_field,
            end_time_field: readableSets[i].end_time_field,
            group_id_field: readableSets[i].group_id_field,
            feature_id_field: readableSets[i].feature_id_field,
            field_stats: withAverages(readableSets[i].field_stats, readableSets[i].num_features),
            ...missionMeta,
          });
        }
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
            // Populate occurrences, only in missions the caller can view
            const viewable = await missionNamesWith(req, "mission.view");
            results.forEach((m) => {
              if (viewable != null && !viewable.includes(m.mission)) return;
              Utils.traverseLayers(m.config.layers, (layer, path) => {
                entries.forEach((entry) => {
                  entry.occurrences = entry.occurrences || {};
                  entry.occurrences[m.mission] =
                    entry.occurrences[m.mission] || [];
                  if (layer.url === `geodatasets:${entry.name}`) {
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
              body: { entries: entries },
            });
            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "Failed to find missions.",
              req.originalUrl,
              req,
              err
            );
            res.send({
              status: "failure",
              message: "Failed to find missions.",
            });
            return null;
          });
      } else {
        res.send({
          status: "failure",
        });
      }
    })
    .catch((err) => {
      logger(
        "error",
        "Failure finding geodatasets.",
        req.originalUrl,
        req,
        err
      );
      res.send({
        status: "failure",
      });
    });
  },
});

/*
 * req.body.layer
 * req.body.key
 * req.body.value
 * req.body.id (specific feature id instead of key:value)
 * req.body.orderBy
 * req.body.restrictToGeometryType
 * req.body.offset (i.e. if -1, then return feature previous to key:val) (can also be 'first' or 'last')
 */
defineRoute(router, {
  method: "post",
  path: "/search",
  capability: "data.geodatasets.read",
  surfaces: {
    mcp: {
      name: "search_geodataset",
      description:
        "Search PostGIS GeoDataset features by property, geometry type, or bbox. Use `limit`, `fields`, and `includeGeometry: false` for compact results.",
      mutating: false,
      inputSchema: (z) => ({
        layer: z.string().min(1).describe("Bare GeoDataset name"),
        key: z.string().optional().describe("Property key (supports dot-notation)"),
        value: z.string().optional().describe("Value to match against key"),
        operator: z
          .enum(["=", "!=", "<", ">", "<=", ">=", "contains", "beginswith", "endswith", "in", "isnull", "isnotnull", "regex"])
          .optional()
          .describe("Comparison operator (default '=')"),
        type: z.enum(["string", "number"]).optional().describe("'number' for numeric comparisons"),
        restrictToGeometryType: z
          .enum(["Point", "LineString", "Polygon", "MultiPoint", "MultiLineString", "MultiPolygon"])
          .optional()
          .describe("Geometry type filter"),
        minx: z.number().optional().describe("Bbox min lon"),
        miny: z.number().optional().describe("Bbox min lat"),
        maxx: z.number().optional().describe("Bbox max lon"),
        maxy: z.number().optional().describe("Bbox max lat"),
        last: z.boolean().optional().describe("If true, return the most recently added feature."),
        limit: z
          .number()
          .int()
          .positive()
          .max(500)
          .optional()
          .describe("Optional maximum number of features to return."),
        fields: z
          .array(z.string().min(1))
          .max(50)
          .optional()
          .describe("Optional list of property dot-paths to include on each feature's `properties` (omits unrequested properties)."),
        includeGeometry: z
          .boolean()
          .optional()
          .describe("Set to false to omit GeoJSON `geometry` from returned features (default true)."),
      }),
      toRequest: (args) => ({
        body: {
          layer: args.layer,
          ...(args.key !== undefined ? { key: args.key } : {}),
          ...(args.value !== undefined ? { value: args.value } : {}),
          ...(args.operator !== undefined ? { operator: args.operator } : {}),
          ...(args.type !== undefined ? { type: args.type } : {}),
          ...(args.restrictToGeometryType !== undefined
            ? { restrictToGeometryType: args.restrictToGeometryType }
            : {}),
          ...(args.minx !== undefined ? { minx: args.minx } : {}),
          ...(args.miny !== undefined ? { miny: args.miny } : {}),
          ...(args.maxx !== undefined ? { maxx: args.maxx } : {}),
          ...(args.maxy !== undefined ? { maxy: args.maxy } : {}),
          ...(args.last !== undefined ? { last: args.last } : {}),
        },
      }),
      formatResult(res, args) {
        if (
          res.status >= 400 ||
          !res.body ||
          res.body.status === "failure" ||
          !Array.isArray(res.body.body)
        ) {
          return res;
        }
        const hasFields = Array.isArray(args.fields) && args.fields.length > 0;
        const dropGeom = args.includeGeometry === false;
        const hasLimit = typeof args.limit === "number";
        if (!hasFields && !dropGeom && !hasLimit) return res;

        const allFeatures = res.body.body;
        const fetchedCount = allFeatures.length;
        const hitSqlCap = fetchedCount >= 5000;
        const truncated = hasLimit && fetchedCount > args.limit;
        let features = truncated ? allFeatures.slice(0, args.limit) : allFeatures;

        if (hasFields || dropGeom) {
          const { projectConfigFields } = require("../../Config/mcp/helpers");
          features = features.map((f) => {
            if (!f || typeof f !== "object") return f;
            const next = { ...f };
            if (dropGeom) delete next.geometry;
            if (hasFields && next.properties && typeof next.properties === "object") {
              next.properties = projectConfigFields(next.properties, args.fields);
            }
            return next;
          });
        }

        const countMeta = truncated
          ? hitSqlCap
            ? { matchedAtLeast: fetchedCount, truncated: true }
            : { totalMatching: fetchedCount, truncated: true }
          : {};

        return {
          ...res,
          body: {
            ...res.body,
            count: features.length,
            ...countMeta,
            body: features,
          },
        };
      },
    },
  },
  handler: function (req, res, next) {
  //First Find the table name
  Geodatasets.findOne({ where: { name: req.body.layer } })
    .then(async (result) => {
      if (result) {
        const principal = await ensurePrincipal(req);
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.geodatasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        let table = result.dataValues.table;

        let offset = req.body.offset;
        const origOffset = offset;
        if (offset === "first") offset = -1;
        else if (offset === "last") offset = 1;

        let featureId = req.body.id;

        if (offset != null && featureId == null) {
          res.send({
            status: "failure",
            message: "If 'offset' is set, 'id' must also be set.",
          });
          return;
        }
        offset = offset != null ? parseInt(offset) : null;
        featureId = featureId != null ? parseInt(featureId) : null;

        let orderBy = "id";
        if (req.body.orderBy != null) orderBy = `properties->>:orderBy`;

        let minx = req.body?.minx;
        let miny = req.body?.miny;
        let maxx = req.body?.maxx;
        let maxy = req.body?.maxy;
        let where = "";
        if (minx != null && miny != null && maxx != null && maxy != null) {
          // ST_MakeEnvelope is (xmin, ymin, xmax, ymax, srid)
          where = ` WHERE ST_Intersects(ST_MakeEnvelope(${Utils.forceAlphaNumUnder(
            parseFloat(minx)
          )}, ${Utils.forceAlphaNumUnder(
            parseFloat(miny)
          )}, ${Utils.forceAlphaNumUnder(
            parseFloat(maxx)
          )}, ${Utils.forceAlphaNumUnder(parseFloat(maxy))}, 4326), geom)`;
        }

        const geometryTypes = [
          "Point",
          "LineString",
          "Polygon",
          "MultiPoint",
          "MultiLineString",
          "MultiPolygon",
        ];

        const hasGeomTypeFilter =
          geometryTypes.indexOf(req.body.restrictToGeometryType) != -1;
        const geomTypeAnd = hasGeomTypeFilter
          ? " AND geometry_type = :geomtype"
          : "";

        // Build operator clause for search (supports nested keys via jsonbAccessor)
        const validOps = ["=", "!=", "<", ">", "<=", ">=", "contains", "beginswith", "endswith", ",", "in", "isnull", "isnotnull", "regex"];
        let searchOp = req.body.operator || "=";
        if (validOps.indexOf(searchOp) === -1) searchOp = "=";
        const allowedOps = ["=", "!=", "<", ">", "<=", ">="];
        const searchKey = req.body.key || "";
        const keyAcc = jsonbAccessor(searchKey, "key");
        const keyExpr = keyAcc.text; // e.g. "properties->>'name'" or "properties->'meta'->>'author'"
        let opClause;

        if (allowedOps.indexOf(searchOp) !== -1) {
          opClause = `${keyExpr} ${searchOp} :value`;
        } else if (searchOp === "contains") {
          opClause = `${keyExpr} ILIKE '%' || :value || '%'`;
        } else if (searchOp === "beginswith") {
          opClause = `${keyExpr} ILIKE :value || '%'`;
        } else if (searchOp === "endswith") {
          opClause = `${keyExpr} ILIKE '%' || :value`;
        } else if (searchOp === "," || searchOp === "in") {
          opClause = `${keyExpr} IN (:valueList)`;
        } else if (searchOp === "regex") {
          opClause = `${keyExpr} ~* :value`;
        } else if (searchOp === "isnull") {
          opClause = `${keyExpr} IS NULL`;
        } else if (searchOp === "isnotnull") {
          opClause = `${keyExpr} IS NOT NULL`;
        } else {
          opClause = `${keyExpr} = :value`;
        }

        // For numeric operators, cast to numeric only when the field type is number
        if (["<", ">", "<=", ">="].indexOf(searchOp) !== -1 && req.body.type === "number") {
          opClause = `(${keyExpr})::NUMERIC ${searchOp} :value::NUMERIC`;
        }

        const hasSearchKey = typeof req.body.key === "string" && req.body.key.trim().length > 0;
        const bboxCondition = where ? where.replace(/^\s*WHERE\s+/i, "") : "";
        const buildNormalWhere = (clause) => {
          const parts = [];
          if (hasSearchKey) parts.push(clause);
          if (bboxCondition) parts.push(bboxCondition);
          if (hasGeomTypeFilter) parts.push("geometry_type = :geomtype");
          return parts.length > 0 ? ` WHERE ${parts.join(" AND ")}` : "";
        };

        let q =
          `SELECT properties, ST_AsGeoJSON(geom), id, start_time, end_time FROM ${Utils.forceAlphaNumUnder(
            table
          )}` +
          (req.body.last || offset != null
            ? `${where || (hasGeomTypeFilter ? ' WHERE geometry_type = :geomtype' : '')}${where ? geomTypeAnd : ''} ORDER BY id ${
                offset != null && !req.body.last ? "ASC" : "DESC LIMIT 1"
              }`
            : `${buildNormalWhere(opClause)} LIMIT 5000`);

        const sanitizedValue =
          typeof req.body.value === "string"
            ? req.body.value
            : null;

        const replacements = {
          orderBy: orderBy || "id",
          geomtype: req.body.restrictToGeometryType,
          value: sanitizedValue,
          ...keyAcc.replacements,
        };

        // For IN operator, split value by comma into a bounded list (max 500)
        if (searchOp === "," || searchOp === "in") {
          const parsedList = sanitizedValue
            ? sanitizedValue.split(",").map((v) => v.trim()).filter(Boolean).slice(0, 500)
            : [];
          replacements.valueList = parsedList.length > 0 ? parsedList : [""];
        }

        // For regex operator, cap length to prevent ReDoS and strip delimiters
        if (searchOp === "regex" && sanitizedValue) {
          let regexValue = sanitizedValue;
          if (regexValue.length > 200) regexValue = regexValue.substring(0, 200);
          replacements.value = regexValue;
          const regexMatch = regexValue.match(/^\/(.+)\/([gimsuy]*)$/);
          if (regexMatch) {
            replacements.value = regexMatch[1];
            // Use case-sensitive (~) if no 'i' flag, case-insensitive (~*) otherwise
            if (!regexMatch[2].includes("i")) {
              opClause = `${keyExpr} ~ :value`;
              // Rebuild query with updated opClause
              q = `SELECT properties, ST_AsGeoJSON(geom), id, start_time, end_time FROM ${Utils.forceAlphaNumUnder(
                table
              )}` +
              (req.body.last || offset != null
                ? `${where || (hasGeomTypeFilter ? ' WHERE geometry_type = :geomtype' : '')}${where ? geomTypeAnd : ''} ORDER BY id ${
                    offset != null && !req.body.last ? "ASC" : "DESC LIMIT 1"
                  }`
                : `${buildNormalWhere(opClause)} LIMIT 5000`);
            }
          }
        }

        sequelize
          .query(q + ";", {
            replacements,
          })
          .then(([results]) => {
            let r = [];
            for (let i = 0; i < results.length; i++) {
              let properties = results[i].properties;
              properties._ = properties._ || {};
              properties._.idx = results[i].id;
              // Include time columns so clients can check whether a
              // feature falls within the active time range.
              if (results[i].start_time != null)
                properties._.start_time = results[i].start_time;
              if (results[i].end_time != null)
                properties._.end_time = results[i].end_time;
              let feature = {};
              feature.type = "Feature";
              feature.properties = properties;
              feature.geometry = JSON.parse(results[i].st_asgeojson);
              r.push(feature);
            }

            if (offset != null) {
              if (orderBy != "id") {
                r.sort((a, b) => {
                  let sign = 1;
                  if (offset > 0) sign = -1;
                  const af = Utils.getIn(a, `properties.${orderBy}`, 0);
                  const bf = Utils.getIn(b, `properties.${orderBy}`, 1);
                  if (typeof af === "string" || typeof bf === "string") {
                    return af.localeCompare(bf) * sign;
                  } else return (af - bf) * sign;
                });
              }

              const rLen = r.length;
              if (origOffset === "first" || origOffset === "last") {
                r = [r[rLen - 1]];
              } else {
                for (let i = 0; i < rLen; i++) {
                  if (r[i].properties._.idx === featureId) {
                    r = [
                      r[Math.min(Math.max(0, i + Math.abs(offset)), rLen - 1)],
                    ]; //abs because we already sort differently by it
                    break;
                  }
                }
              }
            }

            res.send({
              status: "success",
              body: r,
            });

            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "SQL error search through geodataset.",
              req.originalUrl,
              req,
              err
            );
            res.send({
              status: "failure",
              message: "SQL error.",
            });
          });
      } else {
        res.send({
          status: "failure",
          message: "Layer not found.",
        });
      }

      return null;
    })
    .catch((err) => {
      logger("error", "Failure finding geodataset.", req.originalUrl, req, err);
      res.send({
        status: "failure",
      });
    });
  },
});

defineRoute(router, {
  method: "get",
  path: "/validate/:name",
  capability: "data.geodatasets.read",
  middleware: [computeLimiter],
  surfaces: {
    mcp: {
      name: "validate_geodataset",
      description:
        "Run PostGIS geometry & coordinate-range diagnostics (ST_IsValid, null/empty, bbox, SRIDs, types, inverted [lat,lon] warnings). Use search_geodataset with out-of-range bbox bounds to locate out-of-range features.",
      mutating: false,
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Bare GeoDataset name"),
      }),
      toRequest: (args) => ({
        path: `/validate/${encodeURIComponent(args.name)}`,
      }),
    },
  },
  handler: async function (req, res, next) {
    try {
      const name = req.params.name;
      const result = await Geodatasets.findOne({ where: { name } });
      if (!result) {
        return res.status(404).send({
          status: "failure",
          message: `Geodataset '${name}' not found.`,
        });
      }
      const principal = await ensurePrincipal(req);
      if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.geodatasets.write")) {
        return res.status(403).send({ status: "failure", message: "Unauthorized" });
      }

      const safeTable = Utils.forceAlphaNumUnder(result.dataValues.table);
      const [summaryRows] = await sequelize.query(`
        SELECT
          COUNT(*)::INT AS total_features,
          COUNT(*) FILTER (WHERE geom IS NULL)::INT AS null_geometries,
          COUNT(*) FILTER (WHERE geom IS NOT NULL AND ST_IsEmpty(geom))::INT AS empty_geometries,
          COUNT(*) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsValid(geom))::INT AS invalid_geometries,
          COUNT(*) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom) AND (ST_YMin(geom) < -90 OR ST_YMax(geom) > 90))::INT AS out_of_lat_range,
          COUNT(*) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom) AND (ST_XMin(geom) < -180 OR ST_XMax(geom) > 360))::INT AS out_of_lon_range,
          MIN(ST_XMin(geom)) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)) AS min_x,
          MIN(ST_YMin(geom)) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)) AS min_y,
          MAX(ST_XMax(geom)) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)) AS max_x,
          MAX(ST_YMax(geom)) FILTER (WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)) AS max_y,
          ARRAY_AGG(DISTINCT GeometryType(geom)) FILTER (WHERE geom IS NOT NULL) AS geometry_types,
          ARRAY_AGG(DISTINCT ST_SRID(geom)) FILTER (WHERE geom IS NOT NULL) AS srids
        FROM ${safeTable}
      `);

      const row = summaryRows?.[0] || {};
      const invalidCount = Number(row.invalid_geometries || 0);
      const outOfLatCount = Number(row.out_of_lat_range || 0);
      const outOfLonCount = Number(row.out_of_lon_range || 0);
      const nullCount = Number(row.null_geometries || 0);
      const emptyCount = Number(row.empty_geometries || 0);

      let invalidSamples = [];
      if (invalidCount > 0) {
        const [samples] = await sequelize.query(`
          SELECT id, ST_IsValidReason(geom) AS reason
          FROM ${safeTable}
          WHERE geom IS NOT NULL AND NOT ST_IsValid(geom)
          ORDER BY id ASC
          LIMIT 5
        `);
        invalidSamples = samples || [];
      }

      const warnings = [];
      if (outOfLatCount > 0) {
        warnings.push(
          `${outOfLatCount} feature(s) have Y (latitude) outside [-90, 90] — coordinates may be inverted [lat, lon] instead of GeoJSON [lon, lat].`
        );
      }
      if (outOfLonCount > 0) {
        warnings.push(
          `${outOfLonCount} feature(s) have X (longitude) outside [-180, 360] — data may be in a projected CRS instead of geographic degrees.`
        );
      }
      if (invalidCount > 0) {
        warnings.push(
          `${invalidCount} feature(s) failed PostGIS ST_IsValid (see invalidSamples).`
        );
      }
      if (nullCount > 0 || emptyCount > 0) {
        warnings.push(
          `${nullCount} null and ${emptyCount} empty geometry feature(s) detected.`
        );
      }

      const bbox =
        row.min_x != null && row.min_y != null && row.max_x != null && row.max_y != null
          ? [Number(row.min_x), Number(row.min_y), Number(row.max_x), Number(row.max_y)]
          : null;

      return res.send({
        status: "success",
        body: {
          name,
          valid: warnings.length === 0,
          totalFeatures: Number(row.total_features || 0),
          nullGeometries: nullCount,
          emptyGeometries: emptyCount,
          invalidGeometries: invalidCount,
          outOfLatRangeCount: outOfLatCount,
          outOfLonRangeCount: outOfLonCount,
          bbox,
          geometryTypes: row.geometry_types || [],
          srids: row.srids || [],
          warnings,
          invalidSamples,
        },
      });
    } catch (err) {
      logger("error", "Failed to validate geodataset.", req.originalUrl, req, err);
      return res.status(500).send({
        status: "failure",
        message: "Failed to validate geodataset.",
      });
    }
  },
});

function normalizeAndValidateMcpGeoJson(geojson) {
  const fc =
    geojson && geojson.type === "Feature"
      ? { type: "FeatureCollection", features: [geojson] }
      : geojson;
  if (!fc || fc.type !== "FeatureCollection" || !Array.isArray(fc.features)) {
    return {
      errorResponse: {
        status: 400,
        body: {
          status: "failure",
          message:
            "geojson must be a GeoJSON FeatureCollection with a 'features' array (or a single Feature).",
        },
      },
    };
  }
  for (let i = 0; i < fc.features.length; i++) {
    const f = fc.features[i];
    if (
      !f ||
      typeof f !== "object" ||
      !f.geometry ||
      typeof f.geometry !== "object" ||
      typeof f.geometry.type !== "string" ||
      !f.geometry.type
    ) {
      return {
        errorResponse: {
          status: 400,
          body: {
            status: "failure",
            message: `Feature at index ${i} is missing a valid geometry (non-null geometry with a string 'type' is required).`,
          },
        },
      };
    }
  }
  return { fc };
}

defineRoute(router, {
  method: "post",
  path: "/append/:name",
  capability: "data.geodatasets.write",
  auth: authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  surfaces: {
    mcp: {
      name: "append_geodataset",
      description:
        "Append GeoJSON FeatureCollection (or single Feature) to a geodataset (url: 'geodatasets:<name>').",
      mutating: true,
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Geodataset name"),
        geojson: z.record(z.string(), z.any()).describe("GeoJSON FeatureCollection or Feature"),
        startProp: z.string().optional().describe("Start timestamp property"),
        endProp: z.string().optional().describe("End timestamp property"),
        groupIdProp: z.string().optional().describe("Group ID property"),
        featureIdProp: z.string().optional().describe("Feature ID property"),
        filename: z.string().optional().describe("Source filename"),
      }),
      toRequest: (args) => {
        const validated = normalizeAndValidateMcpGeoJson(args.geojson);
        if (validated.errorResponse) return validated;
        const fc = validated.fc;
        const query = {};
        if (args.startProp) query.start_prop = args.startProp;
        if (args.endProp) query.end_prop = args.endProp;
        if (args.groupIdProp) query.group_id_prop = args.groupIdProp;
        if (args.featureIdProp) query.feature_id_prop = args.featureIdProp;
        if (args.filename) query.filename = args.filename;
        return {
          path: `/append/${encodeURIComponent(args.name)}`,
          query,
          body: fc,
        };
      },
      async formatResult(res, args) {
        if (res.status >= 400 || res.body?.status !== "success") return res;
        const storedName = String(args.name || "").replace(
          /[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi,
          ""
        );
        const featuresSubmitted = Array.isArray(args.geojson?.features)
          ? args.geojson.features.length
          : args.geojson?.type === "Feature"
          ? 1
          : 0;
        let totalFeatures;
        try {
          const rec = await Geodatasets.findOne({ where: { name: storedName } });
          if (rec && typeof rec.num_features === "number") {
            totalFeatures = rec.num_features;
          }
        } catch {
          // DB may be unavailable in unit tests
        }
        return {
          status: res.status,
          body: {
            status: "success",
            message:
              res.body.message ||
              `Appended ${featuresSubmitted} feature(s) to geodataset '${storedName}'${
                totalFeatures !== undefined ? ` (total: ${totalFeatures})` : ""
              }.`,
            body: {
              ...(res.body.body && typeof res.body.body === "object" ? res.body.body : {}),
              name: storedName,
              url: `geodatasets:${storedName}`,
              action: "append",
              featuresSubmitted,
              ...(totalFeatures !== undefined ? { totalFeatures } : {}),
            },
          },
        };
      },
    },
  },
  handler: function (req, res, next) {
    req.body = {
      name: req.params.name,
      startProp: req.query.start_prop || null,
      endProp: req.query.end_prop || null,
      groupIdProp: req.query.group_id_prop || null,
      featureIdProp: req.query.feature_id_prop || null,
      filename: req.query.filename || null,
      geojson: typeof req.body === "string" ? JSON.parse(req.body) : req.body,
      action: "append",
    };
    Promise.resolve(recreate(req, res, next)).catch(next);
  },
});

router.post("/append/:name/:start_end_prop", authorize.anyMission("data.geodatasets.write", "enforced per geodataset"), function (req, res, next) {
  req.body = {
    name: req.params.name,
    startProp: req.params.start_end_prop.split(",")[0] || null,
    endProp: req.params.start_end_prop.split(",")[1] || null,
    groupIdProp: null,
    featureIdProp: null,
    geojson: req.body,
    action: "append",
  };
  Promise.resolve(recreate(req, res, next)).catch(next);
});

router.post("/recreate/:name", authorize.anyMission("data.geodatasets.write", "enforced per geodataset"), function (req, res, next) {
  req.body = {
    name: req.params.name,
    startProp: null,
    endProp: null,
    groupIdProp: null,
    featureIdProp: null,
    geojson: req.body,
    action: "recreate",
  };
  Promise.resolve(recreate(req, res, next)).catch(next);
});

router.post("/recreate/:name/:start_end_prop", authorize.anyMission("data.geodatasets.write", "enforced per geodataset"), function (req, res, next) {
  req.body = {
    name: req.params.name,
    startProp: req.params.start_end_prop.split(",")[0] || null,
    endProp: req.params.start_end_prop.split(",")[1] || null,
    groupIdProp: null,
    featureIdProp: null,
    geojson: req.body,
    action: "recreate",
  };
  Promise.resolve(recreate(req, res, next)).catch(next);
});

defineRoute(router, {
  method: "post",
  path: "/recreate",
  capability: "data.geodatasets.write",
  auth: authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  surfaces: {
    mcp: {
      name: "create_geodataset",
      description:
        "Create or replace a geodataset from GeoJSON (computes field_stats; url: 'geodatasets:<name>'). Set createOnly=true to fail with 409 if it already exists.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Geodataset name"),
        geojson: z.record(z.string(), z.any()).describe("GeoJSON FeatureCollection or Feature"),
        createOnly: z.boolean().optional().describe("Fail with 409 if geodataset already exists"),
        startProp: z.string().optional().describe("Start timestamp property"),
        endProp: z.string().optional().describe("End timestamp property"),
        groupIdProp: z.string().optional().describe("Group ID property"),
        featureIdProp: z.string().optional().describe("Feature ID property"),
        filename: z.string().optional().describe("Source filename"),
      }),
      toRequest: (args) => {
        const validated = normalizeAndValidateMcpGeoJson(args.geojson);
        if (validated.errorResponse) return validated;
        const fc = validated.fc;
        return {
          body: {
            name: args.name,
            geojson: fc,
            startProp: args.startProp || null,
            endProp: args.endProp || null,
            groupIdProp: args.groupIdProp || null,
            featureIdProp: args.featureIdProp || null,
            filename: args.filename || null,
            action: args.createOnly ? "createOnly" : "recreate",
            ...(args.createOnly ? { createOnly: true } : {}),
          },
        };
      },
      formatResult(res, args) {
        if (res.status >= 400 || res.body?.status !== "success") return res;
        const storedName = String(args.name || "").replace(
          /[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi,
          ""
        );
        const featuresSubmitted = Array.isArray(args.geojson?.features)
          ? args.geojson.features.length
          : args.geojson?.type === "Feature"
          ? 1
          : 0;
        return {
          status: res.status,
          body: {
            status: "success",
            message:
              res.body.message ||
              `Created/replaced geodataset '${storedName}' with ${featuresSubmitted} feature(s).`,
            body: {
              ...(res.body.body && typeof res.body.body === "object" ? res.body.body : {}),
              name: storedName,
              url: `geodatasets:${storedName}`,
              action: "recreate",
              featuresSubmitted,
            },
          },
        };
      },
    },
  },
  handler: function (req, res, next) {
    Promise.resolve(recreate(req, res, next)).catch(next);
  },
});

async function recreate(req, res, next) {
  let startProp = req.body.startProp;
  let endProp = req.body.endProp;
  let groupIdProp = req.body.groupIdProp;
  let featureIdProp = req.body.featureIdProp;
  let filename = req.body.filename;

  if (typeof req.body.name !== "string" || !req.body.name.trim()) {
    return res.status(400).send({ status: "failure", message: "The field 'name' must be a non-empty string." });
  }

  const principal = await ensurePrincipal(req);
  const cleanName = req.body.name.replace(
    /[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi,
    ""
  );
  if (!cleanName) {
    return res.status(400).send({ status: "failure", message: "The field 'name' must contain valid characters." });
  }
  const existing = await Geodatasets.findOne({ where: { name: cleanName } });
  let targetMissions = undefined;
  if (existing) {
    if (!dataAccess.canWriteExistingData(principal, existing.missions, "data.geodatasets.write")) {
      return res.status(403).send({ status: "failure", message: "Unauthorized" });
    }
    if (req.body.missions !== undefined) {
      const parsed = await dataAccess.resolveMissionInputToUUIDs(req.body.missions, {
        principal,
        writeCap: "data.geodatasets.write",
      });
      if (!parsed.ok) {
        return res.status(parsed.status || 400).send({ status: "failure", message: parsed.message });
      }
      const decided = dataAccess.resolveUpdateMissions(
        principal,
        existing.missions,
        parsed.uuids,
        "data.geodatasets.write"
      );
      if (!decided.ok) {
        return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
      }
      targetMissions = decided.missions;
    }
  } else {
    const parsed = await dataAccess.resolveMissionInputToUUIDs(req.body.missions, {
      principal,
      writeCap: "data.geodatasets.write",
    });
    if (!parsed.ok) {
      return res.status(parsed.status || 400).send({ status: "failure", message: parsed.message });
    }
    const decided = dataAccess.resolveCreateMissions(
      principal,
      parsed.uuids,
      "data.geodatasets.write"
    );
    if (!decided.ok) {
      return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
    }
    targetMissions = decided.missions;
  }

  let features = null;
  try {
    features =
      typeof req.body.geojson === "string"
        ? JSON.parse(req.body.geojson).features
        : req.body.geojson.features;
  } catch (err) {
    logger("error", "Failure: Malformed file.", req.originalUrl, req, err);
    res.send({
      status: "failure",
      message: "Failure: Malformed file.",
      body: {},
    });
    return;
  }
  if (!features) {
    //Must be a single feature from an append.  Make an array
    features = [JSON.parse(req.body.geojson)];
  } else {
    startProp = req?.body?.geojson?.startProp || startProp;
    endProp = req?.body?.geojson?.endProp || endProp;
    groupIdProp = req?.body?.geojson?.groupIdProp || groupIdProp;
    featureIdProp = req?.body?.geojson?.featureIdProp || featureIdProp;
  }

  if (startProp == "") startProp = null;
  if (endProp == "") endProp = null;
  if (groupIdProp == "") groupIdProp = null;
  if (featureIdProp == "") featureIdProp = null;

  const effectiveAction =
    !existing || req?.body?.createOnly === true || req?.body?.action === "createOnly"
      ? "createOnly"
      : req?.body?.action || null;

  // Re-verify existing row permissions right before mutating (mitigates concurrent setMissions TOCTOU)
  if (existing) {
    const fresh = await Geodatasets.findOne({ where: { name: cleanName } });
    if (
      !fresh ||
      !dataAccess.canWriteExistingData(principal, fresh.missions, "data.geodatasets.write") ||
      JSON.stringify(fresh.missions) !== JSON.stringify(existing.missions)
    ) {
      return res.status(409).send({
        status: "failure",
        message: "Geodataset mission access changed concurrently. Please retry.",
      });
    }
  }

  makeNewGeodatasetTable(
    cleanName,
    filename,
    features.length,
    startProp,
    endProp,
    groupIdProp,
    featureIdProp,
    effectiveAction,
    async function (result) {
      if (existing && targetMissions !== undefined) {
        await Geodatasets.update(
          { missions: targetMissions },
          { where: { name: result.name, missions: existing.missions }, silent: true }
        );
      }
      let checkEnding = result.table.split("_");
      if (checkEnding[checkEnding.length - 1] !== "geodatasets") {
        logger("error", "Malformed table name.", req.originalUrl, req);
        res.send({
          status: "failed",
          message: "Malformed table name",
        });
        return;
      }

      let drop_qry = `TRUNCATE TABLE ${Utils.forceAlphaNumUnder(
        result.table
      )} RESTART IDENTITY`;
      if (req.body.hasOwnProperty("action") && req.body.action == "append") {
        drop_qry = "";
      }

      sequelize
        .query(drop_qry, {
          replacements: {},
        })
        .then(() => {
          populateGeodatasetTable(
            result.tableObj,
            features,
            startProp,
            endProp,
            groupIdProp,
            featureIdProp,
            function (success) {
              res.send({
                status: success == true ? "success" : "failure",
                message: "",
                body: {},
              });
            },
            {
              name: result.name,
              // An append that created the geodataset holds all of its
              // features, so its statistics replace rather than merge.
              action: result.existed ? req?.body?.action || null : null,
            }
          );

          return null;
        })
        .catch((err) => {
          logger("error", "Recreation error.", req.originalUrl, req, err.stack);
          res.send(result);
        });
    },
    function (result) {
      if (result && result.httpStatus) {
        const { httpStatus, ...payload } = result;
        res.status(httpStatus).send(payload);
      } else {
        res.send(result);
      }
    },
    { missions: targetMissions }
  );
}

function populateGeodatasetTable(
  Table,
  features,
  startProp,
  endProp,
  groupIdProp,
  featureIdProp,
  cb,
  options
) {
  let rows = [];

  for (var i = 0; i < features.length; i++) {
    let start_time =
      startProp != null
        ? Utils.getIn(features[i].properties, startProp, null)
        : null;
    if (start_time != null) {
      start_time = new Date(start_time).getTime();
      start_time = isNaN(start_time) ? null : start_time;
    }
    let end_time =
      endProp != null
        ? Utils.getIn(features[i].properties, endProp, null)
        : null;
    if (end_time != null) {
      end_time = new Date(end_time).getTime();
      end_time = isNaN(end_time) ? null : end_time;
    }

    // group_id can be comma-separated to merge various props into one. i.e. "track,frame"
    let group_id = null;
    if (groupIdProp != null) {
      const vals = [];
      groupIdProp.split(",").forEach((v) => {
        vals.push(Utils.getIn(features[i].properties, v, null));
      });
      group_id = vals.join("_");
      if (group_id == "") group_id = null;
      if (group_id != null) {
        group_id = String(group_id);
      }
    }

    // feature_id can be comma-separated to merge various props into one. i.e. "track,id"
    let feature_id = null;
    if (featureIdProp != null) {
      const vals = [];
      featureIdProp.split(",").forEach((v) => {
        vals.push(Utils.getIn(features[i].properties, v, null));
      });
      feature_id = vals.join("_");
      if (feature_id == "") feature_id = null;
      if (feature_id != null) {
        feature_id = String(feature_id);
      }
    }

    const row = {
      properties: features[i].properties,
      geometry_type: features[i].geometry.type,
      geom: {
        crs: { type: "name", properties: { name: "EPSG:4326" } },
        type: features[i].geometry.type,
        coordinates: features[i].geometry.coordinates,
      },
    };

    if (startProp) row.start_time = start_time;
    if (endProp) row.end_time = end_time;
    if (groupIdProp) row.group_id = group_id;
    if (featureIdProp) row.feature_id = feature_id;

    rows.push(row);
  }

  Table.bulkCreate(rows, { returning: true })
    .then(function (response) {
      sequelize
        .query(`VACUUM ANALYZE ${Utils.forceAlphaNumUnder(Table.tableName)};`, {
          replacements: {},
        })
        .then(async () => {
          // Dataset-wide statistics of every numeric property. Metadata only:
          // a failure here does not fail the write.
          if (options && options.name) {
            try {
              await updateGeodatasetFieldStats(
                options.name,
                collectFieldStats(features),
                options.action
              );
            } catch (statsErr) {
              logger(
                "error",
                "Geodatasets: Failed to compute field statistics.",
                null,
                null,
                statsErr
              );
            }
          }
          cb(true);
          return null;
        })
        .catch((err) => {
          logger(
            "error",
            "Geodatasets: Failed to vacuum a geodataset spatial index!",
            null,
            null,
            err
          );
          cb(false);
          return null;
        });
    })
    .catch(function (err) {
      logger(
        "error",
        "Geodatasets: Failed to populate a geodataset table!",
        null,
        null,
        err
      );
      cb(false);
      return null;
    });
}

defineRoute(router, {
  method: "delete",
  path: "/remove/:name",
  capability: "data.geodatasets.write",
  auth: authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  surfaces: {
    mcp: {
      name: "delete_geodataset",
      description:
        "Permanently delete a geodataset and drop its PostGIS table. Destructive and irreversible: confirmName must exactly match name.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Geodataset name to delete"),
        confirmName: z
          .string()
          .min(1)
          .describe("Must exactly match 'name' to confirm permanent deletion"),
      }),
      toRequest: (args) => ({
        path: `/remove/${encodeURIComponent(args.name)}`,
        body: { _mcpConfirmName: args.confirmName },
      }),
    },
  },
  handler: function (req, res, next) {
    if (
      req.body &&
      req.body._mcpConfirmName !== undefined &&
      req.body._mcpConfirmName !== req.params.name
    ) {
      res.status(400).send({
        status: "failure",
        message: `Confirmation failed: confirmName ('${req.body._mcpConfirmName}') must exactly match name ('${req.params.name}').`,
      });
      return;
    }
  Geodatasets.findOne({ where: { name: req.params.name } })
    .then(async (result) => {
      if (result) {
        const principal = await ensurePrincipal(req);
        if (!dataAccess.canWriteExistingData(principal, result.dataValues.missions, "data.geodatasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        sequelize
          .query(
            `DROP TABLE IF EXISTS ${Utils.forceAlphaNumUnder(
              result.dataValues.table
            )};`,
            {
              replacements: {},
            }
          )
          .then(() => {
            Geodatasets.destroy({ where: { name: req.params.name } })
              .then(() => {
                logger(
                  "info",
                  `Successfully deleted geodataset '${req.params.name}'.`
                );
                res.send({
                  status: "success",
                  message: `Successfully deleted geodataset '${req.params.name}'.`,
                });
              })
              .catch((err) => {
                logger(
                  "error",
                  `Failed to delete geodataset table entry '${req.params.name}'.`,
                  "geodatasets",
                  null,
                  err
                );
                res.send({
                  status: "failure",
                  message: `Failed to delete geodataset entry '${req.params.name}'.`,
                });
                return null;
              });
            return null;
          })
          .catch((err) => {
            logger(
              "error",
              `Failed to delete geodataset table '${req.params.name}'.`,
              "geodatasets",
              null,
              err
            );
            res.send({
              status: "failure",
              message: `Failed to delete geodataset '${req.params.name}'.`,
            });
            return null;
          });
      } else {
        logger(
          "info",
          `Tried to delete nonexistent geodataset table: ${req.params.name}`,
          "geodatasets",
          null,
          null
        );
        res.send({
          status: "failure",
          message: `No geodataset named '${req.params.name}' to delete.`,
        });
        return null;
      }
    })
    .catch((err) => {
      logger(
        "error",
        "Failed to find existing geodatasets.",
        "geodatasets",
        null,
        err
      );
      res.send({
        status: "failure",
        message: "Failed to find existing geodatasets",
        error: err,
        name: req.params.name,
      });
      return null;
    });
  },
});

const MAX_TIME_BINS = 240;
async function getTimes(req, res, options) {
  const layer = (options && options.layer) || req.query.layer;
  if (!layer || typeof layer !== "string") {
    return res.send({
      status: "failure",
      message: "Missing required 'layer' parameter.",
    });
  }

  const rawStart = req.query.starttime;
  const rawEnd = req.query.endtime;
  // Epoch milliseconds or a date string; exactly four digits ("2024") is a year, not milliseconds
  const parseTs = (v) => {
    if (v == null || v === "") return NaN;
    const str = String(v).trim();
    const asNum = Number(str);
    if (Number.isFinite(asNum) && !/^\d{4}$/.test(str)) return asNum;
    const parsed = new Date(str).getTime();
    return Number.isFinite(parsed) ? parsed : NaN;
  };

  const start_time = parseTs(rawStart);
  const end_time = parseTs(rawEnd);
  if (
    !Number.isFinite(start_time) ||
    !Number.isFinite(end_time) ||
    Math.abs(start_time) > Number.MAX_SAFE_INTEGER ||
    Math.abs(end_time) > Number.MAX_SAFE_INTEGER ||
    start_time > end_time
  ) {
    return res.send({
      status: "failure",
      message: "Missing or malformed 'starttime' / 'endtime' parameters.",
    });
  }

  const parsedBins = parseInt(req.query.bins, 10);
  const bins = Number.isFinite(parsedBins)
    ? Math.min(Math.max(parsedBins, 8), MAX_TIME_BINS)
    : 60;

  const parsedMax = parseInt(req.query.maxFeatures, 10);
  const maxFeatures = Number.isFinite(parsedMax)
    ? Math.min(Math.max(parsedMax, 0), 500)
    : 200;

  const hasBounds =
    req.query.minx != null &&
    req.query.miny != null &&
    req.query.maxx != null &&
    req.query.maxy != null;
  let minx, miny, maxx, maxy;
  if (hasBounds) {
    minx = parseFloat(req.query.minx);
    miny = parseFloat(req.query.miny);
    maxx = parseFloat(req.query.maxx);
    maxy = parseFloat(req.query.maxy);
    if (
      !Number.isFinite(minx) ||
      !Number.isFinite(miny) ||
      !Number.isFinite(maxx) ||
      !Number.isFinite(maxy)
    ) {
      return res.send({
        status: "failure",
        message: "Malformed bounding box parameters.",
      });
    }
  }

  try {
    const result = await Geodatasets.findOne({ where: { name: layer } });
    if (!result) {
      return res.send({
        status: "failure",
        message: `Geodataset '${layer}' not found.`,
      });
    }
    const principal = await ensurePrincipal(req);
    if (
      !dataAccess.canReadData(
        principal,
        result.dataValues.missions,
        "data.geodatasets.write"
      )
    ) {
      return res.status(403).send({ status: "failure", message: "Unauthorized" });
    }

    const safeTable = Utils.forceAlphaNumUnder(result.dataValues.table);
    const hasFeatureId = result.dataValues.feature_id_field != null;

    const whereClauses = [
      // Index-served range overlap (<table>_trange_idx); the OR below is the exact test
      `${geodatasets.TIME_RANGE_EXPR} && int8range(:range_start::bigint, :range_end::bigint, '[]')`,
      `(` +
        `(start_time IS NOT NULL AND end_time IS NOT NULL AND start_time <= :end_time AND end_time >= :start_time)` +
        ` OR (start_time IS NULL AND end_time IS NOT NULL AND end_time >= :start_time AND end_time <= :end_time)` +
        ` OR (start_time IS NOT NULL AND end_time IS NULL AND start_time >= :start_time AND start_time <= :end_time)` +
        `)`,
    ];
    const replacements = {
      start_time,
      end_time,
      range_start: Math.floor(start_time),
      range_end: Math.ceil(end_time),
    };

    if (hasBounds) {
      whereClauses.push(
        `ST_Intersects(ST_MakeEnvelope(:minx, :miny, :maxx, :maxy, 4326), geom)`
      );
      replacements.minx = minx;
      replacements.miny = miny;
      replacements.maxx = maxx;
      replacements.maxy = maxy;
    }

    const whereSql = `WHERE ${whereClauses.join(" AND ")}`;

    const span = Math.max(1, end_time - start_time);
    const binWidth = span / bins;

    // One scan gives the total and the histogram of how many features are active in
    // each bin: a feature counts in every bin it overlaps. Rows are grouped by
    // (first bin, last bin) and turned into per-bin +1/-1 deltas summed cumulatively,
    // so cost does not grow with feature duration. No geom is serialized.
    const binExpr = (col) =>
      `LEAST(:bins - 1, GREATEST(0, FLOOR((${col} - :start_time) / :binWidth)))::int`;
    const [groups] = await sequelize.query(
      `SELECT ${binExpr("COALESCE(start_time, end_time)")} AS sb, ` +
        `${binExpr("COALESCE(end_time, start_time)")} AS eb, COUNT(*)::int AS n ` +
        `FROM ${safeTable} ${whereSql} GROUP BY 1, 2`,
      { replacements: { ...replacements, bins, binWidth } }
    );
    const delta = new Array(MAX_TIME_BINS + 1).fill(0);
    let total = 0;
    for (const g of groups || []) {
      delta[g.sb] += g.n;
      delta[g.eb + 1] -= g.n;
      total += g.n;
    }

    if (total === 0) {
      return res.send({
        status: "success",
        body: {
          mode: maxFeatures === 0 ? "bins" : "features",
          binning: "overlap",
          total: 0,
          times: [],
          features: [],
        },
      });
    }

    const times = [];
    for (let b = 0, active = 0; b < bins; b++) {
      active += delta[b];
      if (active > 0)
        times.push({ t: Math.round(start_time + (b + 0.5) * binWidth), n: active });
    }

    if (total > maxFeatures || maxFeatures === 0) {
      return res.send({
        status: "success",
        body: { mode: "bins", binning: "overlap", total, times, features: [] },
      });
    }

    // Small enough for Tier 2/3 Gantt bars & points: return lightweight metadata without geometry
    let nameExpr = `COALESCE(properties->>'name', properties->>'Name', properties->>'title', properties->>'id')`;
    const featReplacements = { ...replacements, maxFeatures };
    const rawNameProp =
      typeof req.query.nameProp === "string" && req.query.nameProp.trim() !== ""
        ? req.query.nameProp.trim()
        : null;
    if (rawNameProp && /^[A-Za-z0-9_.\- ]+$/.test(rawNameProp)) {
      const nameAcc = jsonbAccessor(rawNameProp, "name_prop");
      nameExpr = `COALESCE(${nameAcc.text}, ${nameExpr})`;
      Object.assign(featReplacements, nameAcc.replacements);
    }

    const idCols = hasFeatureId ? "id, feature_id" : "id, NULL AS feature_id";
    const [featRows] = await sequelize.query(
      `SELECT ${idCols}, ${nameExpr} AS name, start_time, end_time ` +
        `FROM ${safeTable} ${whereSql} ` +
        `ORDER BY COALESCE(start_time, end_time) ASC LIMIT :maxFeatures`,
      { replacements: featReplacements }
    );

    const features = (featRows || []).map((r) => ({
      id: r.id,
      feature_id: r.feature_id != null ? String(r.feature_id) : null,
      name: r.name != null ? String(r.name) : null,
      start_time: r.start_time != null ? Number(r.start_time) : null,
      end_time: r.end_time != null ? Number(r.end_time) : null,
    }));

    return res.send({
      status: "success",
      body: { mode: "features", binning: "overlap", total, times, features },
    });
  } catch (err) {
    logger(
      "error",
      `Failed to query geodataset times for '${layer}'.`,
      "geodatasets",
      null,
      err
    );
    return res.send({
      status: "failure",
      message: `Failed to query geodataset times for '${layer}'.`,
    });
  }
}

router.get(
  "/times/:layer",
  authorize("data.geodatasets.read"),
  computeLimiter,
  function (req, res) {
    getTimes(req, res, { layer: req.params.layer });
  }
);
router.get(
  "/times",
  authorize("data.geodatasets.read"),
  computeLimiter,
  function (req, res) {
    getTimes(req, res);
  }
);

router.post(
  "/missions/:name",
  authorize.anyMission("data.geodatasets.write", "enforced per geodataset"),
  async function (req, res) {
    try {
      const principal = await ensurePrincipal(req);
      const existing = await Geodatasets.findOne({ where: { name: req.params.name } });
      if (!existing) {
        if (!dataAccess.canWriteExistingData(principal, null, "data.geodatasets.write")) {
          return res.status(403).send({ status: "failure", message: "Unauthorized" });
        }
        return res.status(404).send({ status: "failure", message: "Geodataset not found." });
      }
      if (!dataAccess.canEditDataMissions(principal, existing.missions, "data.geodatasets.write")) {
        return res.status(403).send({ status: "failure", message: "Unauthorized" });
      }
      const parsed = await dataAccess.resolveMissionInputToUUIDs(req.body?.missions, {
        principal,
        writeCap: "data.geodatasets.write",
      });
      if (!parsed.ok || !parsed.specified) {
        return res.status(parsed.status || 400).send({
          status: "failure",
          message: parsed.message || "'missions' is required (null or array of mission names/UUIDs).",
        });
      }
      const decided = dataAccess.resolveUpdateMissions(
        principal,
        existing.missions,
        parsed.uuids,
        "data.geodatasets.write"
      );
      if (!decided.ok) {
        return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
      }
      await Geodatasets.update({ missions: decided.missions }, { where: { id: existing.id } });
      const formatted = await dataAccess.formatEntryMissions(
        principal,
        decided.missions,
        "data.geodatasets.write"
      );
      return res.send({
        status: "success",
        body: { name: existing.name, ...formatted },
      });
    } catch (err) {
      logger("error", "Failed to update geodataset mission access.", req.originalUrl, req, err);
      return res.status(500).send({ status: "failure", message: "Failed to update geodataset mission access." });
    }
  }
);

module.exports = router;
module.exports.populateGeodatasetTable = populateGeodatasetTable;
module.exports.getTimes = getTimes;
