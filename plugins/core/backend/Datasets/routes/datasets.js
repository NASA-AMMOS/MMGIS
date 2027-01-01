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

const Busboy = require("busboy");
const inspect = require("util").inspect;

const { sequelize } = require("../../../../../API/connection");

const Utils = require("../../../../../API/utils.js");
const logger = require("../../../../../API/logger");
const datasets = require("../models/datasets");
const csvtojson = require("csvtojson");
const Datasets = datasets.Datasets;
const makeNewDatasetTable = datasets.makeNewDatasetTable;

//Returns dataset rows based on search
defineRoute(router, {
  method: "post",
  path: "/get",
  capability: "data.datasets.read",
  handler(req, res, next) {
    get(req, res, next);
  },
  surfaces: {
    mcp: {
      name: "search_dataset",
      description:
        "Query rows in a hosted MMGIS tabular dataset. Pass `column` + `search` for exact-value matching, or omit both to sample up to `limit` rows (default 20 when browsing, 100 when filtering).",
      mutating: false,
      inputSchema: (z) => ({
        dataset: z.string().min(1).describe("Bare dataset name (from list_datasets)"),
        column: z.string().min(1).optional().describe("Exact column name to filter on (omit with `search` to sample rows)"),
        search: z.string().optional().describe("Exact value to match in `column`"),
        limit: z.number().int().positive().max(100).optional().describe("Max rows to return (1–100)"),
      }),
      toRequest: (args) => {
        const hasColumn = Boolean(args.column);
        const hasSearch = args.search !== undefined;
        if (hasColumn !== hasSearch) {
          return {
            errorResponse: {
              status: 400,
              body: {
                status: "failure",
                message:
                  "Provide both 'column' and 'search' to filter rows, or omit both to sample rows.",
              },
            },
          };
        }
        const query = {
          dataset: args.dataset,
          limit: args.limit || (hasColumn ? 100 : 20),
        };
        if (hasColumn) {
          query.column = args.column;
          query.search = args.search;
        }
        return {
          body: {
            queries: JSON.stringify([query]),
          },
        };
      },
      async formatResult(res, args, { req, router: targetRouter, baseUrl, invokeRouter }) {
        if (res.status < 400 && Array.isArray(res.body?.body) && res.body.body.length === 0) {
          const listRes = await invokeRouter(targetRouter, {
            method: "POST",
            path: "/entries",
            baseUrl,
            body: {},
            sourceReq: req,
          });
          const entries = Array.isArray(listRes.body?.body?.entries) ? listRes.body.body.entries : [];
          const matched = entries.find((e) => e && e.name === args.dataset);
          if (!matched) {
            return {
              status: 404,
              body: {
                status: "failure",
                message: `Dataset '${args.dataset}' not found. Call list_datasets to see available datasets.`,
              },
            };
          }
          const availableColumns = Array.isArray(matched.columns) ? matched.columns : null;
          return {
            status: 400,
            body: {
              status: "failure",
              message: availableColumns && availableColumns.length > 0
                ? `Query failed for dataset '${args.dataset}' on column '${args.column}'. Available columns: ${availableColumns.join(", ")}.`
                : `Query failed for dataset '${args.dataset}' on column '${args.column}'. Verify that column '${args.column}' exists.`,
              ...(availableColumns ? { availableColumns } : {}),
            },
          };
        }
        // Omit internal PostgreSQL table name from MCP response.
        if (res.status < 400 && Array.isArray(res.body?.body)) {
          return {
            status: res.status,
            body: {
              ...res.body,
              body: res.body.body.map((item) => {
                if (!item || typeof item !== "object" || !("table" in item)) return item;
                const { table: _omitted, ...rest } = item;
                return rest;
              }),
            },
          };
        }
        return res;
      },
    },
  },
});
const MAX_GET_QUERIES = 100;

// Returns the table's real column matching `requested`, or null. Identifiers
// can't be bound as parameters, so only a name read back from the catalog is
// ever placed in a statement.
async function resolveColumn(table, requested) {
  const name = String(requested == null ? "" : requested).trim();
  if (!name) return null;
  const [rows] = await sequelize.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = :tableName;",
    { replacements: { tableName: table } }
  );
  const match = (rows || []).find((r) => r && r.column_name === name);
  return match ? Utils.forceAlphaNumUnder(match.column_name) : null;
}

async function get(req, res, next) {
  const principal = await ensurePrincipal(req);
  let queries;
  try {
    queries = JSON.parse(req.body.queries);
  } catch (err) {
    queries = null;
  }
  if (!Array.isArray(queries) || queries.length > MAX_GET_QUERIES) {
    res.send({
      status: "failure",
      message: `'queries' must be a JSON array of at most ${MAX_GET_QUERIES} queries.`,
    });
    return;
  }

  let results = [];
  loopedGet(0);

  function loopedGet(i) {
    if (i >= queries.length) {
      res.send({
        status: "success",
        body: results,
      });
      return;
    }
    //First Find the table name
    Datasets.findOne({ where: { name: queries[i].dataset } })
      .then((result) => {
        if (result) {
          if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.datasets.write")) {
            res.status(403).send({ status: "failure", message: "Unauthorized" });
            return null;
          }
          const column = queries[i].column;
          const rowLimit = Math.min(
            Math.max(parseInt(queries[i].limit, 10) || 100, 1),
            10000
          );
          const rowOffset = Math.max(parseInt(queries[i].offset, 10) || 0, 0);
          const safeTable = Utils.forceAlphaNumUnder(result.dataValues.table);
          const queryPromise = column
            ? resolveColumn(safeTable, column).then((verifiedCol) => {
                if (!verifiedCol) throw new Error("Unknown column");
                const search = queries[i].search;
                return sequelize.query(
                  `SELECT * FROM "${safeTable}" WHERE "${verifiedCol}"::text = :search ORDER BY id ASC LIMIT :rowLimit OFFSET :rowOffset`,
                  {
                    replacements: {
                      search: search == null ? null : String(search),
                      rowLimit,
                      rowOffset,
                    },
                  }
                );
              })
            : sequelize.query(
                "SELECT * FROM " +
                  safeTable +
                  " ORDER BY id ASC LIMIT :rowLimit OFFSET :rowOffset",
                {
                  replacements: { rowLimit, rowOffset },
                }
              );
          queryPromise
            .then(([r]) => {
              results.push({
                ...queries[i],
                table: result.dataValues.table,
                results: r,
              });
              loopedGet(i + 1);
              return null;
            })
            .catch((err) => {
              loopedGet(i + 1);
              return null;
            });
        } else {
          loopedGet(i + 1);
        }
        return null;
      })
      .catch((err) => {
        loopedGet(i + 1);
        return null;
      });
  }
}

//Returns a list of entries in the datasets table
defineRoute(router, {
  method: "post",
  path: "/entries",
  capability: "data.datasets.read",
  surfaces: {
    mcp: {
      name: "list_datasets",
      description:
        "List tabular datasets hosted in MMGIS (name, updated timestamp, columns, num_rows, and mission layer occurrences). Wire datasets onto vector layers using the bare <name> in variables.datasetLinks[].dataset (no 'datasets:' prefix).",
      mutating: false,
      inputSchema: (z) => ({
        query: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter on dataset name"),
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
        let entries = rawEntries;
        if (args.query) {
          const q = args.query.toLowerCase();
          entries = entries.filter((e) => e && e.name && String(e.name).toLowerCase().includes(q));
        }
        entries = entries.map((e) =>
          e && typeof e === "object" && e.occurrences
            ? { ...e, occurrences: filterOccurrences(e.occurrences, mcpPolicy, cfg) }
            : e
        );
        return { status: 200, body: { status: "success", count: entries.length, entries } };
      },
    },
  },
  async handler(req, res, next) {
  const principal = await ensurePrincipal(req);
  const allMissionsList = await missionIdentity.all();
  Datasets.findAll()
    .then(async (sets) => {
      if (sets) {
        let entries = [];
        const tableByName = new Map();
        const tableNames = [];
        for (let i = 0; i < sets.length; i++) {
          if (!dataAccess.canReadData(principal, sets[i].missions, "data.datasets.write")) {
            continue;
          }
          const missionMeta = await dataAccess.formatEntryMissions(
            principal,
            sets[i].missions,
            "data.datasets.write",
            allMissionsList
          );
          entries.push({
            name: sets[i].name,
            updated: sets[i].updatedAt,
            ...missionMeta,
          });
          if (sets[i].table) {
            const safeTable = Utils.forceAlphaNumUnder(sets[i].table);
            tableByName.set(sets[i].name, safeTable);
            tableNames.push(safeTable);
          }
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
            // Attach column schemas from information_schema (excluding internal Sequelize columns)
            if (tableNames.length > 0) {
              try {
                const [colRows] = await sequelize.query(
                  `
                  SELECT table_name, column_name
                  FROM information_schema.columns
                  WHERE table_schema = current_schema()
                    AND table_name IN (:tables)
                  ORDER BY table_name ASC, ordinal_position ASC;
                  `,
                  { replacements: { tables: tableNames } }
                );
                const internalCols = new Set(["id", "createdAt", "updatedAt"]);
                const colsByTable = new Map();
                for (const row of colRows || []) {
                  if (!row || internalCols.has(row.column_name)) continue;
                  if (!colsByTable.has(row.table_name)) colsByTable.set(row.table_name, []);
                  colsByTable.get(row.table_name).push(row.column_name);
                }
                for (const entry of entries) {
                  const tbl = tableByName.get(entry.name);
                  if (tbl && colsByTable.has(tbl)) {
                    entry.columns = colsByTable.get(tbl);
                  }
                  if (tbl) {
                    try {
                      const [countRows] = await sequelize.query(
                        `SELECT COUNT(*)::int AS num_rows FROM "${tbl}";`
                      );
                      if (countRows && countRows[0] && countRows[0].num_rows != null) {
                        entry.num_rows = countRows[0].num_rows;
                      }
                    } catch (_countErr) {
                      // Ignore count failure for individual missing/unreadable tables
                    }
                  }
                }
              } catch (colErr) {
                logger(
                  "warn",
                  "Failed to load dataset column schemas.",
                  req.originalUrl,
                  req,
                  colErr
                );
              }
            }
            // Populate occurrences, only in missions the caller can view
            const viewable = await missionNamesWith(req, "mission.view");
            results.forEach((m) => {
              if (viewable != null && !viewable.includes(m.mission)) return;
              Utils.traverseLayers(m.config.layers, (layer, path) => {
                entries.forEach((entry) => {
                  entry.occurrences = entry.occurrences || {};
                  entry.occurrences[m.mission] =
                    entry.occurrences[m.mission] || [];
                  if (layer?.variables?.datasetLinks?.length != null) {
                    layer.variables.datasetLinks.forEach((d) => {
                      if (d.dataset === entry.name) {
                        entry.occurrences[m.mission].push({
                          name: layer.name,
                          uuid: layer.uuid,
                          path: path,
                        });
                      }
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
      logger("error", "Failure finding datasets.", req.originalUrl, req, err);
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
 */
router.post("/search", authorize("data.datasets.read"), async function (req, res, next) {
  const principal = await ensurePrincipal(req);
  //First Find the table name
  Datasets.findOne({ where: { name: req.body.layer } })
    .then((result) => {
      if (result) {
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.datasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        const safeTable = Utils.forceAlphaNumUnder(result.dataValues.table);
        const requestedKey = String(req.body.key || "").trim();
        const rowLimit = Math.min(
          Math.max(parseInt(req.body.limit, 10) || 5000, 1),
          10000
        );
        if (!requestedKey) {
          res.send({
            status: "failure",
            message: "Missing search key.",
          });
          return null;
        }

        resolveColumn(safeTable, requestedKey)
          .then((verifiedCol) => {
            if (!verifiedCol) {
              res.send({
                status: "failure",
                message: "Invalid search key.",
              });
              return null;
            }
            return sequelize
              .query(
                `SELECT * FROM "${safeTable}" WHERE "${verifiedCol}"::text = :value ORDER BY id ASC LIMIT :rowLimit;`,
                {
                  replacements: {
                    value:
                      req.body.value != null ? String(req.body.value) : "",
                    rowLimit,
                  },
                }
              )
              .then(([results]) => {
                res.send({
                  status: "success",
                  body: results || [],
                });

                return null;
              });
          })
          .catch((err) => {
            logger(
              "error",
              "SQL error search through dataset.",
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
      logger("error", "Failure finding dataset.", req.originalUrl, req, err);
      res.send({
        status: "failure",
      });
    });
});

/*
 * req.query.layer
 */
router.get("/download", authorize("data.datasets.read"), async function (req, res, next) {
  const principal = await ensurePrincipal(req);
  //First Find the table name
  Datasets.findOne({ where: { name: req.query.layer } })
    .then((result) => {
      if (result) {
        if (!dataAccess.canReadData(principal, result.dataValues.missions, "data.datasets.write")) {
          res.status(403).send({ status: "failure", message: "Unauthorized" });
          return null;
        }
        let table = result.dataValues.table;

        sequelize
          .query("SELECT * FROM " + Utils.forceAlphaNumUnder(table), {
            replacements: {},
          })
          .then(([results]) => {
            res.send({
              status: "success",
              body: results,
            });

            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "SQL error downloading dataset.",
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
      logger("error", "Failure finding dataset.", req.originalUrl, req, err);
      res.send({
        status: "failure",
      });
    });
});

router.post("/upload", authorize.anyMission("data.datasets.write", "enforced per dataset"), function (req, res, next) {
  // Disable timeout
  req.setTimeout(0);

  let fields = {
    name: null,
    header: null,
    upsert: null,
  };

  let tableName = null;
  let tableObj = null;
  let populateInterval = null;
  let startPopulateInterval = null;

  if (!req.isLongTermToken) {
    return res.status(403).send({
      status: "failure",
      message: "Long-term token required for dataset upload.",
    });
  }

  if (req.isLongTermToken) {
    let internalHeader = [];
    const maxRowsAtATime = 10000;
    let working = false;
    let uploaded = "";
    let uploadFinished = false;
    let busboy;
    try {
      busboy = Busboy({ headers: req.headers });
    } catch (err) {
      return res.status(400).send({
        status: "failure",
        message: "Invalid Content-Type for file upload.",
      });
    }
    busboy.on("file", function (fieldname, file) {
      file.on("error", function () {});
      file.on("data", function (data) {
        uploaded += data.toString("utf8");
        populateNext();
      });
      file.on("end", function () {});
    });
    busboy.on(
      "field",
      function (fieldname, val) {
        if (['__proto__', 'constructor', 'prototype'].includes(fieldname)) return;
        fields[fieldname] = val;
      }
    );
    busboy.on("close", function () {
      uploadFinished = true;
      if (res.headersSent) return;
      if (
        fields.name != null &&
        fields.header != null &&
        fields.upsert != null
      ) {
        begin();
      } else {
        res.status(400).send({
          status: "failure",
          message: "Missing required upload fields ('name', 'header', 'upsert').",
        });
      }
    });
    busboy.on("error", function (err) {
      logger("error", "Busboy error during dataset upload.", req.originalUrl, req, err);
      if (!res.headersSent) {
        res.status(400).send({
          status: "failure",
          message: "Error parsing upload.",
        });
      }
    });
    req.pipe(busboy);

    let totalPopulates = 0;
    let successfulPopulates = 0;
    function populateNext() {
      if (working || tableObj == null) return;
      working = true;

      if (uploadFinished && uploaded.indexOf("\n") == -1) {
        clearInterval(populateInterval);
        if (fields.upsert === "true") {
          let condition = "";
          fields.header.forEach((elm) => {
            elm = Utils.forceAlphaNumUnder(elm);
            condition +=
              ' AND ( a."' +
              elm +
              '" = b."' +
              elm +
              '" OR ( a."' +
              elm +
              '" is null AND b."' +
              elm +
              '" is null ) )';
          });

          sequelize
            .query(
              "DELETE FROM " +
                Utils.forceAlphaNumUnder(tableName) +
                " a USING " +
                Utils.forceAlphaNumUnder(tableName) +
                " b " +
                "WHERE b.id < a.id" +
                condition,
              {
                replacements: {},
              }
            )
            .then(() => {
              res.send({
                status:
                  successfulPopulates == totalPopulates ? "success" : "failure",
                message:
                  successfulPopulates +
                  " out of " +
                  totalPopulates +
                  " chunks successfully uploaded. Data has been upserted too.",
                body: {},
              });
              res.end();
            })
            .catch((err) => {
              logger(
                "error",
                "Upload but failed to remove duplicated rows.",
                req.originalUrl,
                req,
                err
              );
              res.send({
                status: "failed",
                message: "Upload but failed to remove duplicated rows.",
              });
            });
        } else {
          res.send({
            status:
              successfulPopulates == totalPopulates ? "success" : "failure",
            message:
              successfulPopulates +
              " out of " +
              totalPopulates +
              " chunks successfully uploaded",
            body: {},
          });
          res.end();
        }
        return;
      }

      if (internalHeader.length == 0 && uploaded.indexOf("\n") > -1) {
        let nl = uploaded.indexOf("\n");
        internalHeader = uploaded.substring(0, nl).split(",");
        uploaded = uploaded.substring(nl + 2);
        working = false;
      } else {
        let csv = [];
        while (csv.length < maxRowsAtATime && uploaded.indexOf("\n") > -1) {
          let nl = uploaded.indexOf("\n");
          let row = uploaded.substring(0, nl).split(",");
          uploaded = uploaded.substring(nl + 2);
          let r = {};
          for (let i in internalHeader) r[internalHeader[i]] = row[i];
          csv.push(r);
        }
        totalPopulates++;
        populateDatasetTable(tableObj, csv, function (success) {
          working = false;
          if (success) successfulPopulates++;
        });
      }
    }
    startPopulateInterval = () => {
      if (!populateInterval) {
        populateInterval = setInterval(populateNext, 100);
      }
    };
  }

  let beginCalled = false;
  async function begin() {
    if (beginCalled || res.headersSent) return;
    beginCalled = true;
    try {
      fields.header = JSON.parse(fields.header);
      if (typeof fields.header.forEach != "function") throw "Not an array";
    } catch (err) {
      res.send({
        status: "failed",
        message: "The field 'header' is not valid json array.",
      });
      res.end();
      return;
    }

    const principal = await ensurePrincipal(req);
    const cleanName = String(fields.name || "").replace(/[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi, "");
    const existing = await Datasets.findOne({ where: { name: cleanName } });
    let createMissions = undefined;
    if (existing) {
      if (!dataAccess.canWriteExistingData(principal, existing.missions, "data.datasets.write")) {
        res.status(403).send({ status: "failure", message: "Unauthorized" });
        res.end();
        return;
      }
    } else {
      const parsedMissions = await dataAccess.resolveMissionInputToUUIDs(fields.missions, {
        principal,
        writeCap: "data.datasets.write",
      });
      if (!parsedMissions.ok) {
        res.status(parsedMissions.status || 400).send({ status: "failure", message: parsedMissions.message });
        res.end();
        return;
      }
      const decided = dataAccess.resolveCreateMissions(principal, parsedMissions.uuids, "data.datasets.write");
      if (!decided.ok) {
        res.status(decided.status || 403).send({ status: "failure", message: decided.message });
        res.end();
        return;
      }
      createMissions = decided.missions;
    }

    makeNewDatasetTable(
      fields.name,
      fields.header,
      async function (result) {
        let checkEnding = result.table.split("_");
        if (checkEnding[checkEnding.length - 1] !== "datasets") {
          logger("error", "Malformed table name.", req.originalUrl, req);
          res.send({
            status: "failed",
            message: "Malformed table name",
          });
          return;
        }

        tableName = result.table;
        if (startPopulateInterval) {
          startPopulateInterval();
        }

      if (fields.upsert === "true") {
        tableObj = result.tableObj;
      } else {
        sequelize
          .query(
            "TRUNCATE TABLE " +
              Utils.forceAlphaNumUnder(result.table) +
              " RESTART IDENTITY",
            {
              replacements: {},
            }
          )
          .then(() => {
            tableObj = result.tableObj;
          })
          .catch((err) => {
            logger("error", "Recreation error.", req.originalUrl, req, err);
            clearInterval(populateInterval);
            if (!res.headersSent) res.send(result);
          });
      }
    },
    function (result) {
      clearInterval(populateInterval);
      if (!res.headersSent) {
        if (result && result.httpStatus) {
          const { httpStatus, ...payload } = result;
          res.status(httpStatus).send(payload);
        } else {
          res.status(500).send(result);
        }
      }
    },
    { missions: createMissions, createOnly: !existing });
  }

  function populateDatasetTable(Table, csv, cb) {
    Table.bulkCreate(csv, {
      returning: true,
    })
      .then(function (response) {
        cb(true);
      })
      .catch(function (err) {
        logger(
          "error",
          "Datasets: Failed to populate a dataset table!",
          req.originalUrl,
          req,
          err
        );
        cb(false);
        return null;
      });
  }
});

defineRoute(router, {
  method: "post",
  path: "/recreate",
  capability: "data.datasets.write",
  auth: authorize.anyMission("data.datasets.write", "enforced per dataset"),
  surfaces: {
    mcp: {
      name: "recreate_dataset",
      description:
        "Create, replace (mode='full'), or append rows to (mode='append') a tabular MMGIS dataset from an array of JSON row objects. Columns default to the keys of the first row if omitted.",
      mutating: true,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        name: z.string().min(1).describe("Dataset name (alphanumeric/underscores)"),
        rows: z
          .array(z.record(z.string(), z.any()))
          .min(1)
          .describe("Array of row objects to insert"),
        columns: z
          .array(z.string().min(1))
          .optional()
          .describe("Optional ordered list of column names (defaults to keys of rows[0])"),
        mode: z
          .enum(["full", "append"])
          .optional()
          .describe("'full' (default) truncates and replaces all rows; 'append' adds rows"),
      }),
      toRequest: (args) => {
        const header =
          Array.isArray(args.columns) && args.columns.length > 0
            ? args.columns
            : Object.keys((args.rows && args.rows[0]) || {});
        return {
          body: {
            name: args.name,
            header,
            mode: args.mode || "full",
            csv: JSON.stringify(args.rows || []),
          },
        };
      },
      formatResult(res, args) {
        if (res.status >= 400 || res.body?.status !== "success") return res;
        const storedName = String(args.name || "").replace(
          /[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi,
          ""
        );
        const columns =
          Array.isArray(args.columns) && args.columns.length > 0
            ? args.columns
            : Object.keys((args.rows && args.rows[0]) || {});
        const rowsSubmitted = Array.isArray(args.rows) ? args.rows.length : 0;
        const mode = args.mode || "full";
        return {
          status: res.status,
          body: {
            status: "success",
            message:
              res.body.message ||
              `Dataset '${storedName}' updated (${mode}: ${rowsSubmitted} row(s)).`,
            body: {
              ...(res.body.body && typeof res.body.body === "object" ? res.body.body : {}),
              name: storedName,
              mode,
              rowsSubmitted,
              columns,
            },
          },
        };
      },
    },
  },
  handler: async function (req, res, next) {
    // Disable timeout
    if (typeof req.setTimeout === "function") {
      req.setTimeout(0);
    }

    const header = req.body.header || (req.fields && JSON.parse(req.fields.header));
    if (!Array.isArray(header) || header.length === 0) {
      res.status(400).send({
        status: "failure",
        message: "Dataset 'header' (columns) must be a non-empty array of column names.",
      });
      return;
    }

    if (req.body.mode !== "full" && req.body.mode !== "append") {
      return res.status(400).send({
        status: "failure",
        message: "The field 'mode' must be 'full' or 'append'.",
      });
    }

    const principal = await ensurePrincipal(req);
    const rawName = req.body.name || (req.fields && req.fields.name);
    const cleanName = String(rawName || "").replace(/[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi, "");
    const existing = await Datasets.findOne({ where: { name: cleanName } });
    const rawMissions = req.body.missions !== undefined ? req.body.missions : req.fields && req.fields.missions;
    let targetMissions = undefined;

    if (existing) {
      if (!dataAccess.canWriteExistingData(principal, existing.missions, "data.datasets.write")) {
        return res.status(403).send({ status: "failure", message: "Unauthorized" });
      }
      if (rawMissions !== undefined) {
        const parsedMissions = await dataAccess.resolveMissionInputToUUIDs(rawMissions, {
          principal,
          writeCap: "data.datasets.write",
        });
        if (!parsedMissions.ok) {
          return res.status(parsedMissions.status || 400).send({ status: "failure", message: parsedMissions.message });
        }
        const decided = dataAccess.resolveUpdateMissions(
          principal,
          existing.missions,
          parsedMissions.uuids,
          "data.datasets.write"
        );
        if (!decided.ok) {
          return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
        }
        targetMissions = decided.missions;
      }
    } else {
      const parsedMissions = await dataAccess.resolveMissionInputToUUIDs(rawMissions, {
        principal,
        writeCap: "data.datasets.write",
      });
      if (!parsedMissions.ok) {
        return res.status(parsedMissions.status || 400).send({ status: "failure", message: parsedMissions.message });
      }
      const decided = dataAccess.resolveCreateMissions(
        principal,
        parsedMissions.uuids,
        "data.datasets.write"
      );
      if (!decided.ok) {
        return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
      }
      targetMissions = decided.missions;
    }

    makeNewDatasetTable(
      rawName,
      header,
      async function (result) {
        let checkEnding = result.table.split("_");
        if (checkEnding[checkEnding.length - 1] !== "datasets") {
          logger("error", "Malformed table name.", req.originalUrl, req);
          res.send({
            status: "failed",
            message: "Malformed table name",
          });
          return;
        }

        if (req.body.mode == "full") {
          sequelize
            .query(
              "TRUNCATE TABLE " +
                Utils.forceAlphaNumUnder(result.table) +
                " RESTART IDENTITY",
              {
                replacements: {},
              }
            )
            .then(() => {
              populateDatasetTable(
                result.tableObj,
                JSON.parse(req.body.csv),
                function (success) {
                  res.send({
                    status: success == true ? "success" : "failure",
                    message: "",
                    body: {},
                  });
                }
              );

              return null;
            })
            .catch((err) => {
              logger("error", "Recreation error.", req.originalUrl, req, err);
              res.send(result);
            });
        } else if (req.body.mode == "append") {
          populateDatasetTable(
            result.tableObj,
            JSON.parse(req.body.csv),
            function (success) {
              res.send({
                status: success == true ? "success" : "failure",
                message: "",
                body: {},
              });
            }
          );
        }
      },
      function (result) {
        if (result && result.httpStatus) {
          const { httpStatus, ...payload } = result;
          res.status(httpStatus).send(payload);
        } else {
          res.send(result);
        }
      },
      { missions: targetMissions, createOnly: !existing }
    );

    function populateDatasetTable(Table, csv, cb) {
      Table.bulkCreate(csv, {
        returning: true,
      })
        .then(function (response) {
          cb(true);
        })
        .catch(function (err) {
          logger(
            "error",
            "Datasets: Failed to populate a dataset table!",
            req.originalUrl,
            req,
            err
          );
          cb(false);
          return null;
        });
    }
  },
});

router.post(
  "/missions/:name",
  authorize.anyMission("data.datasets.write", "enforced per dataset"),
  async function (req, res) {
    try {
      const principal = await ensurePrincipal(req);
      const existing = await Datasets.findOne({ where: { name: req.params.name } });
      if (!existing) {
        if (!dataAccess.canWriteExistingData(principal, null, "data.datasets.write")) {
          return res.status(403).send({ status: "failure", message: "Unauthorized" });
        }
        return res.status(404).send({ status: "failure", message: "Dataset not found." });
      }
      if (!dataAccess.canEditDataMissions(principal, existing.missions, "data.datasets.write")) {
        return res.status(403).send({ status: "failure", message: "Unauthorized" });
      }
      const parsed = await dataAccess.resolveMissionInputToUUIDs(req.body?.missions, {
        principal,
        writeCap: "data.datasets.write",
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
        "data.datasets.write"
      );
      if (!decided.ok) {
        return res.status(decided.status || 403).send({ status: "failure", message: decided.message });
      }
      await Datasets.update({ missions: decided.missions }, { where: { id: existing.id } });
      const formatted = await dataAccess.formatEntryMissions(
        principal,
        decided.missions,
        "data.datasets.write"
      );
      return res.send({
        status: "success",
        body: { name: existing.name, ...formatted },
      });
    } catch (err) {
      logger("error", "Failed to update dataset mission access.", req.originalUrl, req, err);
      return res.status(500).send({ status: "failure", message: "Failed to update dataset mission access." });
    }
  }
);

module.exports = router;
