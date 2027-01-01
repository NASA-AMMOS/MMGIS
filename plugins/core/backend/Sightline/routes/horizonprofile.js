const express = require("express");
const router = express.Router();
const { authorize } = require("../../../../../API/permissions/authorize");
const { execFile } = require("child_process");
const path = require("path");

const logger = require("../../../../../API/logger");
const { computeLimiter } = require("../../../../../scripts/rateLimiters");
const {
  runWithSlot,
  computeEnv,
  DEFAULT_TIMEOUT_MS,
} = require("../../../../../API/computeQueue");
const computeClient = require("../../../../../API/computeClient");
const validateMissionsPath = require("../../../../../API/validateMissionsPath");
const validateMergeDems = require("../validateMergeDems");
const { isUnsafeGdalIndirectFile } = require("../../../../../API/validateGdalDatasetPath");
const { canReadMissionPath } = require("../../Config/routes/configs");

const resolvedRootDir = path.resolve(`${__dirname}/../../../../..`);
const scriptsDir = path.join(__dirname, "..", "scripts");

function scrubServerPath(msg) {
  if (typeof msg !== "string") return msg;
  return msg.split(resolvedRootDir).join("");
}

function sendProfile(res, body) {
  if (body.length < 4096) {
    try {
      const parsed = JSON.parse(body.toString("utf8"));
      if (parsed && parsed.error) {
        return res.status(400).json({ ...parsed, message: scrubServerPath(parsed.message) });
      }
    } catch (_) {}
  }
  res.setHeader("Content-Type", "application/json");
  res.send(body);
}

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
  if (!(await canReadMissionPath(req, pathResult.resolved))) {
    return res.status(403).json({ error: true, message: "Unauthorized" });
  }
  if (isUnsafeGdalIndirectFile(pathResult.decoded, pathResult.resolved)) {
    return res.status(400).json({ error: true, message: "Invalid path: VRT and XML GDAL descriptors are not permitted." });
  }

  const mergeResult = await validateMergeDems(req.body.mergeDems, (demPath) =>
    canReadMissionPath(req, demPath)
  );
  if (mergeResult.error) {
    return res.status(mergeResult.status).json({ error: true, message: mergeResult.error });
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

  const runSubprocess = () => runWithSlot(req, res, (release) => {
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
        JSON.stringify(mergeResult.resolved),
      ],
      { timeout: DEFAULT_TIMEOUT_MS, env: computeEnv() },
      function (error, stdout, stderr) {
        release();
        if (res.headersSent) return;
        if (error) {
          logger("error", "horizonprofile failure:", "server", null, error);
          res.status(400).send();
        } else {
          sendProfile(res, stdout);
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

  if (!computeClient.isEnabled()) {
    return runSubprocess();
  }

  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) ac.abort();
  });

  computeClient
    .call(
      "core-sightline:horizonprofile",
      {
        path: pathResult.resolved,
        mergeDems: mergeResult.resolved,
        lat,
        lng,
        observerHeight,
        numAzimuths,
        maxRadius,
        minSkipRadius,
        planetRadius,
      },
      { signal: ac.signal, timeoutMs: DEFAULT_TIMEOUT_MS }
    )
    .then(({ body, headers }) => {
      if (res.headersSent) return;
      if (headers && headers["x-compute-cache"]) {
        res.setHeader("X-Compute-Cache", headers["x-compute-cache"]);
      }
      sendProfile(res, body);
    })
    .catch((err) => {
      if (ac.signal.aborted || (err && err.code === "ABORTED")) return;
      if (computeClient.isFallbackError(err)) {
        logger("warn", "mmgis-compute unavailable for horizonprofile, falling back to local python:", "server", null, err.message);
        return runSubprocess();
      }
      logger("error", "mmgis-compute horizonprofile error:", "server", null, err);
      if (!res.headersSent) {
        const status = err.status === 503 ? 503 : 400;
        if (status === 503) res.setHeader("Retry-After", "5");
        res.status(status).send();
      }
    });
});

module.exports = router;
