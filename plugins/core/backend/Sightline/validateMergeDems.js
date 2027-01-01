const validateMissionsPath = require("../../../../API/validateMissionsPath");
const { isUnsafeGdalIndirectFile } = require("../../../../API/validateGdalDatasetPath");

const MAX_MERGE_DEMS = 8;

/**
 * Validate the optional `mergeDems` request field: further DEMs to merge with
 * the main one. Each must pass the same checks as the main DEM.
 *
 * @param {*} mergeDems - Raw request value.
 * @param {(resolvedPath: string) => Promise<boolean>} canRead - Whether the
 *   requester may read a path.
 * @returns {Promise<{ status: number, error: string }|{ resolved: string[] }>}
 */
async function validateMergeDems(mergeDems, canRead) {
  if (mergeDems == null) return { resolved: [] };
  if (!Array.isArray(mergeDems) || mergeDems.length > MAX_MERGE_DEMS) {
    return {
      status: 400,
      error: "mergeDems must be an array of at most " + MAX_MERGE_DEMS + " DEM paths",
    };
  }
  const resolved = [];
  for (const dem of mergeDems) {
    const result = validateMissionsPath(dem);
    if (result.error) return { status: 400, error: result.error };
    if (!(await canRead(result.resolved))) {
      return { status: 403, error: "Unauthorized" };
    }
    if (isUnsafeGdalIndirectFile(result.decoded, result.resolved)) {
      return {
        status: 400,
        error: "Invalid path: VRT and XML GDAL descriptors are not permitted.",
      };
    }
    resolved.push(result.resolved);
  }
  return { resolved };
}

module.exports = validateMergeDems;
