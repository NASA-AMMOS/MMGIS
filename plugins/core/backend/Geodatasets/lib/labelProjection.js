// Keep literal label keys separate from _source, where dots mean nested paths.
function labelProjection(source, options) {
  const replacements = {};
  const fields = [];
  if (Array.isArray(source)) {
    const keys = new Set([options?.useKeyAsID, options?.useKeyAsDisplay]);
    for (const key of keys) {
      if (typeof key !== "string" || !key) continue;
      if (source.includes(key) && !key.includes(".")) continue;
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

module.exports = { labelProjection };
