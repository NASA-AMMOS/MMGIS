// With a simple query parser, jQuery array parameters retain their brackets.
function sourceFromQuery(query) {
  const source = query._source ?? query["_source[]"];
  if (typeof source === "string") return source.split(",");
  return Array.isArray(source) ? source : null;
}

// Keep literal label keys separate from _source, where dots mean nested paths.
function labelProjection(source, options) {
  const replacements = {};
  const fields = [];
  if (Array.isArray(source)) {
    const keys = new Set([options?.useKeyAsID, options?.useKeyAsDisplay]);
    for (const key of keys) {
      if (typeof key !== "string" || !key) continue;
      // These columns hold database IDs, not the same-named JSON properties.
      const databaseId = key === "feature_id" || key === "group_id";
      if (!databaseId && source.includes(key) && !key.includes(".")) continue;
      const param = `labelKey${fields.length}`;
      replacements[param] = key;
      const literal = `CAST(:${param} AS text)`;
      fields.push(`${literal}, properties -> ${literal}`);
    }
  }
  return {
    text: fields.length ? `, jsonb_build_object(${fields.join(", ")}) AS label_values` : "",
    replacements,
  };
}

// A selected JSON object already includes its descendants. Rebuilding a
// child under a null parent would both change its shape and fail the lookup.
function projectionRoots(source) {
  const keys = new Set(source);
  return [...keys].filter((key) => {
    for (let dot = key.indexOf("."); dot !== -1; dot = key.indexOf(".", dot + 1)) {
      if (keys.has(key.slice(0, dot))) return false;
    }
    return true;
  });
}

function setRowMetadata(properties, row) {
  properties._ = { ...properties._, idx: row.id };
  if (row.label_values != null) properties._.labelValues = row.label_values;
}

module.exports = { labelProjection, sourceFromQuery, projectionRoots, setRowMetadata };
