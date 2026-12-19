const logger = require("../../../../API/logger");
const mcpPolicy = require("./policy");
const { createMcpRouter } = require("./routes/mcp");

const setup = {
  onceInit: (s) => {
    const cfg = mcpPolicy.config();
    if (!cfg.enabled) return;

    const errors = mcpPolicy.validate();
    if (errors.length > 0) {
      logger(
        "infrastructure_error",
        `MMGIS cannot start because of insecure or invalid MCP settings:\n  - ${errors.join("\n  - ")}\nSee docs/pages/Setup/MCP/MCP.md and docs/pages/Setup/ENVs/ENVs.md.`,
        "Mcp"
      );
      process.exit(1);
    }

    for (const warning of mcpPolicy.warnings()) {
      logger("warn", warning, "Mcp");
    }

    const router = createMcpRouter();
    s.app.use(
      s.ROOT_PATH + "/api/mcp",
      s.checkHeadersCodeInjection,
      s.registerRouter("/api/mcp", router)
    );

    logger(
      "info",
      `MMGIS MCP endpoint mounted at ${s.ROOT_PATH}/api/mcp (readOnly=${cfg.readOnly}, allowedCapabilities=${cfg.allowedCapabilities.join(",")}, allowedMissions=${cfg.allowedMissions ? cfg.allowedMissions.join(",") : "*"}, allowedAuthProviders=${cfg.allowedAuthProviders ? cfg.allowedAuthProviders.join(",") : "*"})`,
      "Mcp"
    );
  },
  onceStarted: () => {},
  onceSynced: () => {},
};

module.exports = setup;
