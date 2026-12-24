const express = require("express");
const router = express.Router();
const { authorize, resolvers, can } = require("../../../../../API/permissions/authorize");
const { execFile } = require("child_process");
const path = require("path");

const logger = require("../../../../../API/logger");
const { computeLimiter } = require("../../../../../scripts/rateLimiters");
const {
  runWithSlot,
  computeEnv,
  DEFAULT_TIMEOUT_MS,
} = require("../../../../../API/computeQueue");
const validateMissionsPath = require("../../../../../API/validateMissionsPath");

const scriptsDir = path.join(__dirname, "..", "scripts");

router.post(
  "/horizonprofile",
  authorize.inHandler("site.view", "mission.view on DEM path"),
  computeLimiter,
  async function (req, res) {
  // Validate required fields
  if (req.body.path == null || req.body.lat == null || req.body.lng == null) {
    return res.status(400).json({ error: true, message: "path, lat, and lng are required" });
  }

  // Path security via shared helper
  const pathResult = validateMissionsPath(req.body.path);
  if (pathResult.error) {
    return res.status(400).json({ error: true, message: pathResult.error });
  }

  // Validate and cap numeric parameters before DB/RBAC lookups (check finiteness before clamping)
  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const observerHeight = Number(req.body.observerHeight ?? 0);
  const rawNumAzimuths = Number(req.body.numAzimuths ?? 360);
  const rawMaxRadius = Number(req.body.maxRadius ?? 5000);
  const minSkipRadius = Number(req.body.minSkipRadius ?? 0);
  const planetRadius = Number(req.body.planetRadius ?? 0);

  if (
    [lat, lng, observerHeight, rawNumAzimuths, rawMaxRadius, minSkipRadius, planetRadius].some((v) => !isFinite(v)) ||
    rawNumAzimuths <= 0 ||
    rawMaxRadius <= 0 ||
    minSkipRadius < 0 ||
    planetRadius < 0
  ) {
    return res.status(400).json({ error: true, message: "All numeric parameters must be valid finite numbers" });
  }
  const numAzimuths = Math.min(rawNumAzimuths, 3600);
  const maxRadius = Math.min(rawMaxRadius, 500000);

  const missionName = validateMissionsPath.extractMissionFromPath(pathResult.decoded);
  const missionRes =
    missionName && missionName !== "__invalid_path__"
      ? await resolvers.mission(() => missionName)(req)
      : null;
  if (missionRes) {
    if (!(await can(req, "mission.view", missionRes))) {
      return res.status(403).json({ error: true, message: "Forbidden" });
    }
  } else if (
    !require("../../../../../API/permissions/siteAccess").guestsAllowed() &&
    !(await can(req, "site.admin"))
  ) {
    return res.status(403).json({ error: true, message: "Forbidden" });
  }

  runWithSlot(req, res, (release) => {
    const child = execFile(
      "python",
      [
        path.join(scriptsDir, "HorizonProfile.py"),
        pathResult.resolved,
        String(lat),
        String(lng),
        String(observerHeight),
        String(numAzimuths),
        String(maxRadius),
        String(minSkipRadius),
        String(planetRadius),
      ],
      { timeout: DEFAULT_TIMEOUT_MS, env: computeEnv() },
      function (error, stdout, stderr) {
        release();
        if (res.headersSent) return;
        if (error) {
          logger("error", "horizonprofile failure:", "server", null, error);
          res.status(400).send();
        } else {
          res.send(stdout);
        }
      }
    );
    res.on("close", () => {
      if (!res.writableEnded && !child.killed) {
        try {
          child.kill();
        } catch (_) {}
      }
    });
  });
});

module.exports = router;
