require("dotenv").config();
const logger = require("../API/logger");
const path = require("node:path");
const { spawn } = require("node:child_process");

function adjacentServers() {
  const IS_WINDOWS = /^win/i.test(process.platform) ? true : false;
  const EXT = IS_WINDOWS ? ".bat" : ".sh";
  const SHELL = IS_WINDOWS
    ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "cmd.exe")
    : "/bin/sh";

  const adjacentServers = [
    {
      name: "stac",
      script: `start-stac${EXT}`,
      port: process.env.STAC_PORT || 8881,
      env: "WITH_STAC",
    },
    {
      name: "tipg",
      script: `start-tipg${EXT}`,
      port: process.env.TIPG_PORT || 8882,
      env: "WITH_TIPG",
    },
    {
      name: "titiler",
      script: `start-titiler${EXT}`,
      port: process.env.TITILER_PORT || 8883,
      env: "WITH_TITILER",
    },
    {
      name: "titiler-pgstac",
      script: `start-titiler-pgstac${EXT}`,
      port: process.env.TITILER_PGSTAC_PORT || 8884,
      env: "WITH_TITILER_PGSTAC",
    },
    {
      name: "titiler-xarray",
      command: `cd adjacent-servers/titiler-xarray/ && ${CMD}start-titiler-xarray${EXT}`,
      port: process.env.TITILER_XARRAY_PORT || 8885,
      env: "WITH_TITILER_XARRAY",
    },
  ];

  const serverProcesses = [];
  adjacentServers.forEach((s) => {
    if (process.env[s.env] === "true") {
      const port = Number.parseInt(s.port, 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        logger(
          "error",
          `Not starting ${s.name} server: invalid port "${s.port}".`,
          "adjacent-servers"
        );
        return;
      }
      logger(
        "info",
        `Starting ${s.name} server on port ${s.port}...`,
        "adjacent-servers"
      );
      const cwd = path.join(__dirname, s.name);
      const args = IS_WINDOWS
        ? ["/d", "/s", "/c", s.script, `${port}`]
        : [s.script, `${port}`];
      let cmd = spawn(SHELL, args, { cwd });
      serverProcesses.push(cmd);

      cmd.stdout.on("data", (data) => {
        if (`${data}`.indexOf("running") != -1)
          process.stdout.write(`${s.name} - ${data}`);
      });

      cmd.stderr.on("data", (data) => {
        if (`${data}`.indexOf("running") != -1)
          process.stdout.write(`${s.name} - ${data}`);
      });

      cmd.on("error", (err) => {
        process.stdout.write(`${s.name} ERROR - ${err}`);
        logger("error", `[${s.name}] ${err}`, "adjacent-servers");
      });
    }
  });
}

module.exports = adjacentServers;
