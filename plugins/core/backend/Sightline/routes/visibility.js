const express = require("express");
const router = express.Router();
const { authorize } = require("../../../../../API/permissions/authorize");
const { spawn } = require("child_process");
const path = require("path");
const zlib = require("zlib");

const logger = require("../../../../../API/logger");
const { computeLimiter } = require("../../../../../scripts/rateLimiters");
const { runWithSlot, computeEnv } = require("../../../../../API/computeQueue");
const computeClient = require("../../../../../API/computeClient");
const validateMissionsPath = require("../../../../../API/validateMissionsPath");
const validateMergeDems = require("../validateMergeDems");
const { isUnsafeGdalIndirectFile } = require("../../../../../API/validateGdalDatasetPath");
const { canReadMissionPath } = require("../../Config/routes/configs");

const resolvedRootDir = path.resolve(`${__dirname}/../../../../..`);
function scrubServerPath(msg) {
  if (typeof msg !== "string") return msg;
  return msg.split(resolvedRootDir).join("");
}

const rootDir = `${__dirname}/../../../../..`;
const scriptsDir = path.join(__dirname, "..", "scripts");

// Dedicated single-ray, native-resolution visibility timeline.
// For each timestep it casts one ray from the observer toward the source's
// azimuth at the DEM's native resolution and reports whether the source is
// above the local horizon. Independent of the sightmap's viewport-dependent
// grid, and supports a denser temporal sampling than the sweep itself.
router.post(
  "/visibility",
  authorize.inHandler("site.view", "mission.view on DEM path"),
  computeLimiter,
  async function (req, res) {
  if (
    req.body.dem == null ||
    req.body.lat == null ||
    req.body.lng == null ||
    req.body.target == null ||
    req.body.startTime == null ||
    req.body.endTime == null ||
    req.body.stepSeconds == null
  ) {
    return res.status(400).json({
      error: true,
      message: "dem, lat, lng, target, startTime, endTime, and stepSeconds are required",
    });
  }

  let stepSec = Number(req.body.stepSeconds);
  if (!isFinite(stepSec) || stepSec <= 0) {
    return res.status(400).json({ error: true, message: "stepSeconds must be a positive number" });
  }
  const startMs = new Date(String(req.body.startTime)).getTime();
  const endMs = new Date(String(req.body.endTime)).getTime();
  if (isNaN(startMs) || isNaN(endMs) || startMs > endMs) {
    return res.status(400).json({ error: true, message: "Invalid startTime/endTime range" });
  }
  const MAX_SAMPLES = 32768;
  let frameCount = Math.floor((endMs - startMs) / (stepSec * 1000)) + 1;
  if (frameCount > MAX_SAMPLES) {
    // Instead of rejecting, coarsen the step so the series is capped at
    // MAX_SAMPLES evenly-spaced samples across the range.
    const spanSec = (endMs - startMs) / 1000;
    stepSec = spanSec / (MAX_SAMPLES - 1);
    frameCount = Math.floor((endMs - startMs) / (stepSec * 1000)) + 1;
  }

  const SAFE_NAME_RE = /^[A-Za-z0-9_-]+$/;
  const target = String(req.body.target);
  const obsRefFrame = String(req.body.obsRefFrame || "IAU_MOON");
  const obsBody = String(req.body.obsBody || "MOON");
  if (!SAFE_NAME_RE.test(target) || !SAFE_NAME_RE.test(obsRefFrame) || !SAFE_NAME_RE.test(obsBody)) {
    return res.status(400).json({
      error: true,
      message: "target, obsRefFrame, and obsBody must contain only alphanumeric, underscore, or hyphen characters",
    });
  }

  const pathResult = validateMissionsPath(req.body.dem);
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

  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const height = Number(req.body.height ?? 0);
  const planetRadius = Number(req.body.planetRadius ?? 0);
  const rawMaxRadius = Number(req.body.maxRadius ?? 500000);
  const minSkipRadius = Number(req.body.minSkipRadius ?? 0);
  const customAz = req.body.customAz != null ? Number(req.body.customAz) : 0;
  const customEl = req.body.customEl != null ? Number(req.body.customEl) : 0;

  if (
    [lat, lng, height, planetRadius, rawMaxRadius, minSkipRadius, customAz, customEl].some((v) => !isFinite(v)) ||
    rawMaxRadius <= 0 ||
    minSkipRadius < 0 ||
    planetRadius < 0
  ) {
    return res.status(400).json({ error: true, message: "All numeric parameters must be valid finite numbers" });
  }
  const maxRadius = Math.min(rawMaxRadius, 500000);

  const payloadObj = {
    dem: pathResult.resolved,
    mergeDems: mergeResult.resolved,
    lat: lat,
    lng: lng,
    height: height,
    target: target,
    obsRefFrame: obsRefFrame,
    obsBody: obsBody,
    planetRadius: planetRadius,
    maxRadius: maxRadius,
    minSkipRadius: minSkipRadius,
    isCustom: String(req.body.isCustom || "false"),
    customAz: customAz,
    customEl: customEl,
    startTime: String(req.body.startTime),
    endTime: String(req.body.endTime),
    stepSeconds: stepSec,
  };
  const payload = JSON.stringify(payloadObj);

  const timeoutMs = Math.max(120000, Math.min(frameCount * 200, 300000));

  const runSubprocess = () => runWithSlot(req, res, (release) => {
    const child = spawn("python", [path.join(scriptsDir, "visibility.py")], {
      cwd: rootDir,
      timeout: timeoutMs,
      env: computeEnv(),
    });

    // If the client aborts the request (e.g. a sweep is cancelled), kill the
    // Python process so it does not keep computing to completion (or up to the
    // spawn timeout) with its output discarded.
    const killChild = () => {
      if (!child.killed) {
        try {
          child.kill();
        } catch (_) {}
      }
    };
    res.on("close", () => {
      if (!res.writableEnded) killChild();
    });

    let stderr = "";
    child.stderr.on("data", (data) => {
      if (stderr.length < 1024 * 1024) stderr += data;
    });
    child.on("error", (err) => {
      release();
      logger("error", "visibility spawn failure:", "server", null, err);
      if (!res.headersSent) res.status(500).json({ error: true, message: "Failed to start Python process" });
    });
    child.stdin.on("error", (err) => {
      logger("error", "visibility stdin error:", "server", null, err);
    });
    child.stdin.write(payload);
    child.stdin.end();

    const MAX_STDOUT = 64 * 1024 * 1024;
    const chunks = [];
    let totalBytes = 0;
    let overflow = false;
    child.stdout.on("data", (data) => {
      if (overflow) return;
      if (totalBytes + data.length > MAX_STDOUT) {
        overflow = true;
        killChild();
        logger("error", "visibility output exceeded limit — killed process", "server");
        return;
      }
      chunks.push(data);
      totalBytes += data.length;
    });
    child.on("close", (code) => {
      release();
      if (overflow) {
        if (!res.headersSent) res.status(413).json({ error: true, message: "Visibility output too large" });
        return;
      }
      const outBuf = Buffer.concat(chunks, totalBytes);
      if (code !== 0) {
        const preview = outBuf.subarray(0, 4096).toString("utf8");
        logger("error", "visibility failure:", "server", null, stderr || preview);
        try {
          const parsed = JSON.parse(outBuf.toString("utf8"));
          if (parsed.error && !res.headersSent) {
            return res.status(400).json({ ...parsed, message: scrubServerPath(parsed.message) });
          }
        } catch (_) {}
        if (!res.headersSent) return res.status(400).json({ error: true, message: "visibility computation failed" });
        return;
      }
      if (outBuf.length < 65536) {
        try {
          const parsed = JSON.parse(outBuf.toString("utf8"));
          if (parsed.error) {
            logger("error", "visibility error:", "server", null, parsed.message);
            if (!res.headersSent) {
              return res.status(400).json({ ...parsed, message: scrubServerPath(parsed.message) });
            }
            return;
          }
        } catch (e) {
          logger("error", "visibility parse error:", "server", null, outBuf.subarray(0, 500).toString("utf8"));
          if (!res.headersSent) res.status(500).json({ error: true, message: "Failed to parse visibility result" });
          return;
        }
      }
      const acceptGzip = (req.headers["accept-encoding"] || "").includes("gzip");
      if (acceptGzip) {
        zlib.gzip(outBuf, (err, compressed) => {
          if (err || res.headersSent) {
            if (!res.headersSent) {
              res.setHeader("Content-Type", "application/json");
              res.send(outBuf);
            }
            return;
          }
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Content-Encoding", "gzip");
          res.send(compressed);
        });
      } else {
        if (!res.headersSent) {
          res.setHeader("Content-Type", "application/json");
          res.send(outBuf);
        }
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
    .call("core-sightline:visibility", payloadObj, {
      signal: ac.signal,
      timeoutMs,
      maxBytes: 64 * 1024 * 1024,
    })
    .then(({ body: outBuf, headers }) => {
      if (res.headersSent) return;
      if (headers && headers["x-compute-cache"]) {
        res.setHeader("X-Compute-Cache", headers["x-compute-cache"]);
      }
      if (outBuf.length < 65536) {
        try {
          const parsed = JSON.parse(outBuf.toString("utf8"));
          if (parsed.error) {
            return res.status(400).json({ ...parsed, message: scrubServerPath(parsed.message) });
          }
        } catch (_) {}
      }
      const acceptGzip = (req.headers["accept-encoding"] || "").includes("gzip");
      if (acceptGzip) {
        zlib.gzip(outBuf, (err, compressed) => {
          if (res.headersSent) return;
          res.setHeader("Content-Type", "application/json");
          if (err) return res.send(outBuf);
          res.setHeader("Content-Encoding", "gzip");
          res.send(compressed);
        });
      } else {
        res.setHeader("Content-Type", "application/json");
        res.send(outBuf);
      }
    })
    .catch((err) => {
      if (ac.signal.aborted || (err && err.code === "ABORTED")) return;
      if (computeClient.isFallbackError(err)) {
        logger("warn", "mmgis-compute unavailable for visibility, falling back to local python:", "server", null, err.message);
        return runSubprocess();
      }
      logger("error", "mmgis-compute visibility error:", "server", null, err);
      if (!res.headersSent) {
        const status = err.status === 503 ? 503 : err.status === 413 ? 413 : 400;
        if (status === 503) res.setHeader("Retry-After", "5");
        res.status(status).json({ error: true, message: scrubServerPath(err.message) || "visibility computation failed" });
      }
    });
});

module.exports = router;
