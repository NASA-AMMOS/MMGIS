/***********************************************************
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const Sequelize = require("sequelize");
const { sequelize } = require("../../../../../API/connection");
const logger = require("../../../../../API/logger");
const Utils = require("../../../../../API/utils.js");
const { mergeFieldStats } = require("../lib/stats");

const attributes = {
  name: {
    type: Sequelize.STRING,
    unique: true,
    allowNull: false,
  },
  filename: {
    type: Sequelize.STRING,
    unique: false,
    allowNull: true,
  },
  num_features: {
    type: Sequelize.INTEGER,
    allowNull: true,
  },
  start_time_field: {
    type: Sequelize.STRING,
    unique: false,
    allowNull: true,
  },
  end_time_field: {
    type: Sequelize.STRING,
    unique: false,
    allowNull: true,
  },
  group_id_field: {
    type: Sequelize.STRING,
    unique: false,
    allowNull: true,
  },
  feature_id_field: {
    type: Sequelize.STRING,
    unique: false,
    allowNull: true,
  },
  table: {
    type: Sequelize.STRING,
    unique: true,
    allowNull: false,
  },
  // Dataset-wide statistics per numeric property, as
  // { "path.to.field": { type: "number", min, max, sum, count } }.
  // Written when the geodataset is (re)created or appended to.
  field_stats: {
    type: Sequelize.JSON,
    allowNull: true,
  },
  // Allowed mission UUIDs (auth_missions.uuid): null = all missions, [] = admin-only.
  missions: {
    type: Sequelize.JSONB,
    allowNull: true,
    defaultValue: null,
  },
};

const options = {
  timestamps: true,
};

// setup User model and its fields.
var Geodatasets = sequelize.define("geodatasets", attributes, options);

// Serves time-window overlap (optionally with a bbox) for /times. The expression must
// match the predicate in routes/geodatasets.js getTimes exactly.
const TIME_RANGE_EXPR = `int8range(LEAST(start_time, end_time), GREATEST(start_time, end_time), '[]')`;
function createTimeRangeIndex(table) {
  const safeTable = Utils.forceAlphaNumUnder(table);
  const idx = Utils.forceAlphaNumUnder(`${table}_trange_idx`);
  return sequelize
    .query(
      `CREATE INDEX IF NOT EXISTS ${idx} on ${safeTable} USING gist ((${TIME_RANGE_EXPR}), geom);`,
      { replacements: {} }
    )
    .catch((err) => {
      logger(
        "warn",
        "Time range index could not be created; /times falls back to slower scans.",
        "geodatasets",
        null,
        err
      );
      return null;
    });
}

// success() receives { name, table, tableObj, existed } — `existed` false when
// this call created the geodataset (an append to an unknown name does that).
function makeNewGeodatasetTable(
  name,
  filename,
  num_features,
  startProp,
  endProp,
  groupIdProp,
  featureIdProp,
  action,
  success,
  failure,
  extra = {}
) {
  name = name.replace(/[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi, "");

  const attributes = {
    // JSONB rather than JSON: stored parsed, so a property read is a lookup
    // instead of reparsing the whole document. Tables made before this keep
    // JSON until converted from Configure.
    properties: {
      type: Sequelize.JSONB,
      allowNull: true,
      defaultValue: {},
    },
    start_time: {
      type: Sequelize.BIGINT,
      allowNull: true,
    },
    end_time: {
      type: Sequelize.BIGINT,
      allowNull: true,
    },
    group_id: {
      type: Sequelize.STRING,
      allowNull: true,
    },
    feature_id: {
      type: Sequelize.STRING,
      allowNull: true,
    },
    geometry_type: {
      type: Sequelize.STRING,
      unique: false,
      allowNull: false,
    },
    geom: {
      type: Sequelize.GEOMETRY,
      allowNull: true,
    },
  };

  const options = {
    timestamps: false,
  };

  const createNewEntry = () => {
    sequelize
      .query("SELECT MAX(id) FROM geodatasets")
      .then(([results]) => {
        const max = parseInt(results[0].max);
        let newTable = "g" + ((isNaN(max) ? 0 : max) + 1) + "_geodatasets";

        Geodatasets.create({
          name: name,
          table: newTable,
          filename: filename,
          num_features: num_features,
          start_time_field: startProp,
          end_time_field: endProp,
          group_id_field: groupIdProp,
          feature_id_field: featureIdProp,
          missions: extra.missions !== undefined ? extra.missions : null,
        })
          .then((created) => {
            let GeodatasetTable = sequelize.define(
              newTable,
              attributes,
              options
            );
            sequelize
              .sync()
              .then(() => {
                sequelize
                  .query(
                    `CREATE INDEX ${Utils.forceAlphaNumUnder(
                      `${newTable}_geom_idx`
                    )} on ${Utils.forceAlphaNumUnder(
                      newTable
                    )} USING gist (geom);`,
                    {
                      replacements: {},
                    }
                  )
                  .then(() => {
                    const timeIdx = Utils.forceAlphaNumUnder(
                      `${newTable}_time_idx`
                    );
                    const safeTable = Utils.forceAlphaNumUnder(newTable);
                    sequelize
                      .query(
                        `CREATE INDEX ${timeIdx} on ${safeTable} USING gist (start_time, end_time);`,
                        {
                          replacements: {},
                        }
                      )
                      .catch((gistErr) => {
                        logger(
                          "warn",
                          "GiST temporal index failed (btree_gist may not be installed); falling back to btree index.",
                          "geodatasets",
                          null,
                          gistErr
                        );
                        return sequelize.query(
                          `CREATE INDEX IF NOT EXISTS ${timeIdx} on ${safeTable} (start_time, end_time);`,
                          {
                            replacements: {},
                          }
                        );
                      })
                      .then(() => createTimeRangeIndex(newTable))
                      .then(() => {
                        success({
                          name: name,
                          table: newTable,
                          tableObj: GeodatasetTable,
                          existed: false,
                        });
                        return null;
                      })
                      .catch((err) => {
                        logger(
                          "error",
                          "Failed to create temporal index for geodataset table.",
                          "geodatasets",
                          null,
                          err
                        );
                        failure({
                          status: "failure",
                          message: "Failed to create temporal index",
                        });
                      });
                    return null;
                  })
                  .catch((err) => {
                    logger(
                      "error",
                      "Failed to create spatial index for geodataset table.",
                      "geodatasets",
                      null,
                      err
                    );
                    failure({
                      status: "failure",
                      message: "Failed to create spatial index",
                    });
                  });
              })
              .catch((err) => {
                logger(
                  "error",
                  "Failed to sync geodataset table.",
                  "geodatasets",
                  null,
                  err
                );
                failure({
                  status: "failure",
                  message: "Failed to sync",
                });
              });

            return null;
          })
          .catch((err) => {
            const isUniqueNameErr =
              err &&
              (err.name === "SequelizeUniqueConstraintError" ||
                err.parent?.code === "23505" ||
                err.original?.code === "23505") &&
              (action === "createOnly" ||
                Boolean(err.fields && "name" in err.fields) ||
                (Array.isArray(err.errors) &&
                  err.errors.some((e) => e && e.path === "name")));
            if (isUniqueNameErr) {
              failure({
                status: "failure",
                code: "already_exists",
                httpStatus: 409,
                message: `Geodataset '${name}' already exists (createOnly=true). Omit createOnly to replace, or use append_geodataset.`,
              });
              return;
            }
            logger(
              "error",
              "Failed to create geodataset table.",
              "geodatasets",
              null,
              err
            );
            failure({
              status: "failure",
              message: "Failed to create",
            });
          });
        return null;
      })
      .catch((err) => {
        logger(
          "error",
          "Failed to count existing geodatasets.",
          "geodatasets",
          null,
          err
        );
        failure({
          status: "failure",
          message: "Failed to count existing geodatasets",
        });
      });
  };

  if (action === "createOnly") {
    createNewEntry();
    return;
  }

  Geodatasets.findOne({ where: { name: name } })
    .then((result) => {
      if (result) {
        // Appends keep the stored field mappings; anything else redefines them
        const fields =
          action === "append"
            ? {
                start_time: result.dataValues.start_time_field,
                end_time: result.dataValues.end_time_field,
                group_id: result.dataValues.group_id_field,
                feature_id: result.dataValues.feature_id_field,
              }
            : {
                start_time: startProp,
                end_time: endProp,
                group_id: groupIdProp,
                feature_id: featureIdProp,
              };
        // Ignore some columns if they're unused
        if (fields.start_time == null) delete attributes.start_time;
        if (fields.end_time == null) delete attributes.end_time;
        if (fields.group_id == null) delete attributes.group_id;
        if (fields.feature_id == null) delete attributes.feature_id;

        let GeodatasetTable = sequelize.define(
          result.dataValues.table,
          attributes,
          options
        );
        let updateThese = {
          updatedAt: new Date().toISOString(),
          filename: filename,
        };
        if (action != "append") {
          updateThese.start_time_field = startProp;
          updateThese.end_time_field = endProp;
          updateThese.group_id_field = groupIdProp;
          updateThese.feature_id_field = featureIdProp;
          updateThese.num_features = num_features;
        } else {
          updateThese.num_features = (result.num_features || 0) + num_features;
        }
        Geodatasets.update(updateThese, { where: { name: name }, silent: true })
          .then((r) => {
            sequelize
              .query(
                // Tables from before temporal/group/feature support may lack
                // columns the query routes select unconditionally
                `ALTER TABLE ${Utils.forceAlphaNumUnder(
                  result.dataValues.table
                )} ADD COLUMN IF NOT EXISTS start_time BIGINT, ADD COLUMN IF NOT EXISTS end_time BIGINT, ADD COLUMN IF NOT EXISTS group_id varchar(255), ADD COLUMN IF NOT EXISTS feature_id varchar(255);
                CREATE INDEX IF NOT EXISTS ${Utils.forceAlphaNumUnder(
                  `${result.dataValues.table}_geom_idx`
                )} on ${Utils.forceAlphaNumUnder(
                  result.dataValues.table
                )} USING gist (geom);`,
                {
                  replacements: {},
                }
              )
              .then(() => {
                const promises = [];

                if (startProp != null || endProp != null) {
                  promises.push(createTimeRangeIndex(result.dataValues.table));
                  promises.push(
                    sequelize.query(
                      `CREATE INDEX IF NOT EXISTS ${Utils.forceAlphaNumUnder(
                        `${result.dataValues.table}_time_idx`
                      )} on ${Utils.forceAlphaNumUnder(
                        result.dataValues.table
                      )} USING gist ${
                        startProp != null && endProp != null
                          ? "(start_time, end_time)"
                          : "(end_time)"
                      };`,
                      {
                        replacements: {},
                      }
                    )
                  );
                }

                if (groupIdProp != null) {
                  promises.push(
                    sequelize.query(
                      `CREATE INDEX IF NOT EXISTS ${Utils.forceAlphaNumUnder(
                        `${result.dataValues.table}_group_id_idx`
                      )} on ${Utils.forceAlphaNumUnder(
                        result.dataValues.table
                      )} USING gist (group_id);`,
                      {
                        replacements: {},
                      }
                    )
                  );
                }

                if (featureIdProp != null) {
                  promises.push(
                    sequelize.query(
                      `CREATE INDEX IF NOT EXISTS ${Utils.forceAlphaNumUnder(
                        `${result.dataValues.table}_feature_id_idx`
                      )} on ${Utils.forceAlphaNumUnder(
                        result.dataValues.table
                      )} USING gist (feature_id);`,
                      {
                        replacements: {},
                      }
                    )
                  );
                }

                Promise.all(promises)
                  .then(() => {
                    success({
                      name: result.dataValues.name,
                      table: result.dataValues.table,
                      tableObj: GeodatasetTable,
                      existed: true,
                    });

                    return null;
                  })
                  .catch((err) => {
                    logger(
                      "error",
                      "Failed to recreate some indexes for geodataset table.",
                      "geodatasets",
                      null,
                      err
                    );
                    failure({
                      status: "failure",
                      message: "Failed to recreate some indexes",
                    });
                    return null;
                  });

                return null;
              })
              .catch((err) => {
                logger(
                  "error",
                  "Failed to recreate spatial index for geodataset table.",
                  "geodatasets",
                  null,
                  err
                );
                failure({
                  status: "failure",
                  message: "Failed to recreate spatial index",
                });
              });
          })
          .catch((err) => {
            logger(
              "error",
              "Failed to update geodatasets.",
              "geodatasets",
              null,
              err
            );
            failure({
              status: "failure",
              message: "Failed to update geodatasets",
            });
          });
      } else {
        createNewEntry();
      }

      return null;
    })
    .catch((err) => {
      logger(
        "error",
        "Failed to find existing geodatasets.",
        "geodatasets",
        null,
        err
      );
      failure({
        status: "failure",
        message: "Failed to find existing geodatasets",
        error: err,
        name: name,
      });
    });
}

// Adds to the table, never removes
const up = async () => {
  // filename column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS filename varchar(255) NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.filename column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // num_features column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS num_features INTEGER NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.num_features column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // start_time_field column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS start_time_field varchar(255) NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.start_time_field column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // end_time_field column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS end_time_field varchar(255) NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.end_time_field column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // group_id_field column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS group_id_field varchar(255) NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.group_id_field column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // feature_id_field column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS feature_id_field varchar(255) NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.feature_id_field column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // field_stats column
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS field_stats JSON NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.field_stats column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // missions column (null = all missions, [] = admin-only, [uuid...] = scoped)
  await sequelize
    .query(
      `ALTER TABLE geodatasets ADD COLUMN IF NOT EXISTS missions JSONB NULL;`
    )
    .then(() => {
      return null;
    })
    .catch((err) => {
      logger(
        "error",
        `Failed to add geodatasets.missions column. DB tables may be out of sync!`,
        "geodatasets",
        null,
        err
      );
      return null;
    });

  // Geodataset tables from before temporal/group/feature support lack
  // columns the query routes select unconditionally — add them everywhere
  try {
    const [tables] = await sequelize.query(`SELECT "table" FROM geodatasets;`);
    for (const row of tables) {
      await sequelize
        .query(
          `ALTER TABLE ${Utils.forceAlphaNumUnder(
            row.table
          )} ADD COLUMN IF NOT EXISTS start_time BIGINT, ADD COLUMN IF NOT EXISTS end_time BIGINT, ADD COLUMN IF NOT EXISTS group_id varchar(255), ADD COLUMN IF NOT EXISTS feature_id varchar(255);`
        )
        .catch((err) => {
          logger(
            "error",
            `Failed to add temporal columns to geodataset table ${row.table}. DB tables may be out of sync!`,
            "geodatasets",
            null,
            err
          );
          return null;
        });
    }
  } catch (err) {
    logger(
      "error",
      `Failed to list geodataset tables for temporal column migration.`,
      "geodatasets",
      null,
      err
    );
  }
};

/**
 * Persist dataset-wide field statistics for a geodataset.
 * An append merges with what is stored (extrema widen, sums and counts add);
 * anything else replaces it.
 *
 * Never fails the write it accompanies — statistics are metadata, and a
 * geodataset with stale or missing `field_stats` still works.
 *
 * @param {string} name geodataset name
 * @param {Object} fieldStats statistics of the features just written
 * @param {string|null} action "append" to merge, else replace
 */
async function updateGeodatasetFieldStats(name, fieldStats, action) {
  try {
    const written = fieldStats || {};
    if (action !== "append") {
      await Geodatasets.update(
        { field_stats: written },
        { where: { name: name }, silent: true }
      );
      return written;
    }

    // Merging reads what is stored, so hold the row for the write — otherwise
    // concurrent appends both merge into the same value and one is lost.
    return await sequelize.transaction(async (t) => {
      const existing = await Geodatasets.findOne({
        where: { name: name },
        lock: t.LOCK.UPDATE,
        transaction: t,
      });
      const stored = existing ? existing.dataValues.field_stats : null;
      // Absent statistics mean the features already in the table were never
      // summarized (written before field_stats existed); the appended features
      // alone would misreport the domain, so leave it absent until a recreate.
      if (stored == null) return null;

      const nextStats = mergeFieldStats(stored, written);
      await Geodatasets.update(
        { field_stats: nextStats },
        { where: { name: name }, silent: true, transaction: t }
      );
      return nextStats;
    });
  } catch (err) {
    logger(
      "error",
      "Failed to update geodataset field statistics.",
      "geodatasets",
      null,
      err
    );
    return null;
  }
}

// export User model for use in other files.
module.exports = {
  Geodatasets: Geodatasets,
  makeNewGeodatasetTable: makeNewGeodatasetTable,
  updateGeodatasetFieldStats,
  TIME_RANGE_EXPR,
  up,
};
