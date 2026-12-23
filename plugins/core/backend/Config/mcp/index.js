// Composite MCP tools contributed by the Config backend plugin.
// Thin 1-to-1 endpoints are co-located inline in ../routes/configs.js via API/routeBuilder.js.
const buildLayerTools = require("./layers");
const buildMetaconfigTools = require("./metaconfig");
const buildMissionWriteTools = require("./missionWrites");

module.exports = function buildConfigCompositeMcpTools(z, helpers) {
  return [
    ...buildLayerTools(z, helpers),
    ...buildMetaconfigTools(z, helpers),
    ...buildMissionWriteTools(z, helpers),
  ];
};
