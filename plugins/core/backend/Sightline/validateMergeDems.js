const validateMissionsPath = require("../../../../API/validateMissionsPath");

const MAX_MERGE_DEMS = 8;

/**
 * Validate the optional `mergeDems` request field: further DEMs to merge with
 * the main one.
 *
 * @param {*} mergeDems - Raw request value.
 * @returns {{ error: string }|{ resolved: string[] }}
 */
function validateMergeDems(mergeDems) {
  if (mergeDems == null) return { resolved: [] };
  if (!Array.isArray(mergeDems) || mergeDems.length > MAX_MERGE_DEMS) {
    return { error: "mergeDems must be an array of at most " + MAX_MERGE_DEMS + " DEM paths" };
  }
  const resolved = [];
  for (const dem of mergeDems) {
    const result = validateMissionsPath(dem);
    if (result.error) return { error: result.error };
    resolved.push(result.resolved);
  }
  return { resolved };
}

module.exports = validateMergeDems;
