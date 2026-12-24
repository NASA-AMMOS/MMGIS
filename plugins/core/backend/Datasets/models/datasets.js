/***********************************************************
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const Sequelize = require("sequelize");
const { sequelize } = require("../../../../../API/connection");
const logger = require("../../../../../API/logger");

const attributes = {
  name: {
    type: Sequelize.STRING,
    unique: true,
    allowNull: false,
  },
  table: {
    type: Sequelize.STRING,
    unique: true,
    allowNull: false,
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
var Datasets = sequelize.define("datasets", attributes, options);

function makeNewDatasetTable(name, columns, success, failure, extra = {}) {
  const onFailure = typeof failure === "function" ? failure : () => {};
  name = name.replace(/[`~!@#$%^&*()|+\-=?;:'",.<>\{\}\[\]\\\/]/gi, "");

  let attributes = {};

  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  columns.forEach((element) => {
    if (DANGEROUS_KEYS.has(element)) return;
    attributes[element] = {
      type: Sequelize.STRING,
      unique: false,
      allowNull: true,
    };
  });

  const options = {
    timestamps: false,
  };

  Datasets.findOne({ where: { name: name } })
    .then((result) => {
      if (result) {
        if (extra.createOnly) {
          onFailure({
            status: "failure",
            httpStatus: 409,
            message: `Dataset '${name}' already exists.`,
          });
          return null;
        }
        let DatasetTable = sequelize.define(
          result.dataValues.table,
          attributes,
          options
        );
        const updateFields = { updatedAt: new Date().toISOString() };
        if (extra.missions !== undefined) {
          updateFields.missions = extra.missions;
        }
        Datasets.update(
          updateFields,
          { where: { name: name }, silent: true }
        )
          .then((r) => {
            success({
              name: result.dataValues.name,
              table: result.dataValues.table,
              tableObj: DatasetTable,
            });

            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "Failed to update datasets.",
              "datasets",
              null,
              err
            );
            onFailure({
              status: "failure",
              message: "Failed to update datasets",
            });
          });
      } else {
        sequelize
          .query("SELECT COUNT(*) FROM datasets")
          .then(([results]) => {
            let newTable = "d" + (parseInt(results[0].count) + 1) + "_datasets";
            Datasets.create({
              name: name,
              table: newTable,
              missions: extra.missions !== undefined ? extra.missions : null,
            })
              .then((created) => {
                let DatasetTable = sequelize.define(
                  newTable,
                  attributes,
                  options
                );
                sequelize
                  .sync()
                  .then(() => {
                    success({
                      name: name,
                      table: newTable,
                      tableObj: DatasetTable,
                    });
                    return null;
                  })
                  .catch((err) => {
                    logger(
                      "error",
                      "Failed to sync dataset table.",
                      "datasets",
                      null,
                      err
                    );
                    onFailure({
                      status: "failure",
                      message: "Failed to sync",
                    });
                  });

                return null;
              })
              .catch((err) => {
                if (
                  err &&
                  (err.name === "SequelizeUniqueConstraintError" ||
                    (err.original && err.original.code === "23505"))
                ) {
                  onFailure({
                    status: "failure",
                    httpStatus: 409,
                    message: `Dataset '${name}' already exists.`,
                  });
                  return;
                }
                logger(
                  "error",
                  "Failed to create dataset table.",
                  "datasets",
                  null,
                  err
                );
                onFailure({
                  status: "failure",
                  message: "Failed to create",
                });
              });
            return null;
          })
          .catch((err) => {
            logger(
              "error",
              "Failed to count existing datasets.",
              "datasets",
              null,
              err
            );
            failure({
              status: "failure",
              message: "Failed to count existing datasets",
            });
          });
      }

      return null;
    })
    .catch((err) => {
      logger(
        "error",
        "Failed to find existing datasets.",
        "datasets",
        null,
        err
      );
      failure({
        status: "failure",
        message: "Failed to find existing datasets",
        error: err,
        name: name,
      });
    });
}

const up = async () => {
  await sequelize
    .query(`ALTER TABLE datasets ADD COLUMN IF NOT EXISTS missions JSONB NULL;`)
    .catch((err) => {
      logger(
        "error",
        `Failed to add datasets.missions column. DB tables may be out of sync!`,
        "datasets",
        null,
        err
      );
      return null;
    });
};

// export User model for use in other files.
module.exports = {
  Datasets: Datasets,
  makeNewDatasetTable: makeNewDatasetTable,
  up,
};
