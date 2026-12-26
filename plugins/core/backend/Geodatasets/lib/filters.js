/**
 * Layer filters for geodataset queries.
 *
 * Extracted from routes/geodatasets.js so that GET /get and stepping through
 * features with POST /search filter the same way.
 */

const { jsonbAccessor } = require("./jsonb");

const MAX_IN_VALUES = 500;
const MAX_IN_VALUE_LENGTH = 1000;

// Parses "key+op+type+value,OR,key+op+type+value"
function parseFilters(encoded) {
  return encoded.split(",").map((f) => {
    if (f === "OR" || f === "AND" || f === "NOT_AND" || f === "NOT_OR")
      return { isGroup: true, op: f };
    const fSplit = f.split("+");
    return {
      key: fSplit[0],
      op: fSplit[1],
      type: fSplit[2],
      value: fSplit.slice(3).join("+"),
    };
  });
}

// Parses "lat,lng,radius"
function parseSpatialFilter(encoded) {
  const [lat, lng, radius] = encoded.split(",");
  return { lat, lng, radius };
}

/**
 * @param {object[]|null} filters from parseFilters
 * @param {object|null} spatialFilter from parseSpatialFilter
 * @returns {{conditions: string[], replacements: object}} conditions to AND
 */
function buildFilters(filters, spatialFilter) {
  const conditions = [];
  const replacements = {};

  if (filters != null && filters.length > 0) {
    let currentGroupOp = null;
    let currentGroup = [];

    filters.forEach((f, i) => {
      if (f.isGroup === true) {
        if (
          currentGroupOp != null &&
          currentGroupOp != f.op &&
          currentGroup.length > 0
        ) {
          conditions.push(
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
        } else if (fkey === "geometry.type") {
          fkey = `REPLACE(ST_GeometryType(geom), 'ST_', '')`;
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
          if (currentGroupOp == null) conditions.push(qNull);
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
          if (currentGroupOp == null) conditions.push(q1);
          else currentGroup.push(q1);
        } else {
          const q2 = `${
            derivedKey === true ? `${fkey}` : propAccessor
          } ${op} ${value}`;
          if (currentGroupOp == null) conditions.push(q2);
          else currentGroup.push(q2);
        }
      }
    });
    // Final group
    if (currentGroup.length > 0) {
      conditions.push(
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
  }

  if (
    spatialFilter?.lat != null &&
    spatialFilter?.lng != null &&
    spatialFilter?.radius != null
  ) {
    // prettier-ignore
    conditions.push(`ST_Intersects(
        geom,
        ST_Transform(
          ST_Buffer(
            ST_Transform(
              ST_SetSRID(ST_MakePoint(${parseFloat(spatialFilter.lng)}, ${parseFloat(spatialFilter.lat)}), 4326), 3857
            ),
            ${parseFloat(spatialFilter.radius)}
          ),
          4326
        ))`);
  }

  return { conditions, replacements };
}

module.exports = { parseFilters, parseSpatialFilter, buildFilters };
