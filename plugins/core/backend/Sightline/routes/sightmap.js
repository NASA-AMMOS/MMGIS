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

const rootDir = `${__dirname}/../../../../..`;
const resolvedRootDir = path.resolve(rootDir);
const scriptsDir = path.join(__dirname, "..", "scripts");

function scrubServerPath(msg) {
  if (typeof msg !== "string") return msg;
  return msg.split(resolvedRootDir).join("");
}

router.post(
  "/sightmap",
  authorize.inHandler("site.view", "mission.view on DEM path"),
  computeLimiter,
  async function (req, res) {
  const isBatch = req.body.startTime != null && req.body.endTime != null && req.body.stepSeconds != null;
  if (req.body.dem == null || req.body.lat == null || req.body.lng == null || req.body.target == null) {
    return res.status(400).json({ error: true, message: "dem, lat, lng, and target are required" });
  }
  if (!isBatch && req.body.time == null) {
    return res.status(400).json({ error: true, message: "time (or startTime/endTime/stepSeconds) is required" });
  }
  // Frame limit scales inversely with resolution: fewer cells/frame → more frames allowed
  const maxDim = Number(req.body.maxOutputDim ?? 400);
  if (!isFinite(maxDim) || maxDim <= 0) {
    return res.status(400).json({ error: true, message: "maxOutputDim must be a positive finite number" });
  }
  if (
    (req.body.customAz != null && !isFinite(Number(req.body.customAz))) ||
    (req.body.customEl != null && !isFinite(Number(req.body.customEl)))
  ) {
    return res.status(400).json({ error: true, message: "customAz and customEl must be finite numbers" });
  }
  const MAX_TIMES = maxDim >= 800 ? 256 : maxDim >= 400 ? 512 : maxDim >= 200 ? 1024 : 4096;
  if (isBatch) {
    const stepSec = Number(req.body.stepSeconds);
    if (!isFinite(stepSec) || stepSec <= 0) {
      return res.status(400).json({ error: true, message: "stepSeconds must be a positive number" });
    }
    const startMs = new Date(String(req.body.startTime)).getTime();
    const endMs = new Date(String(req.body.endTime)).getTime();
    if (isNaN(startMs) || isNaN(endMs) || startMs > endMs) {
      return res.status(400).json({ error: true, message: "Invalid startTime/endTime range" });
    }
    const frameCount = Math.floor((endMs - startMs) / (stepSec * 1000)) + 1;
    if (frameCount > MAX_TIMES) {
      return res.status(400).json({ error: true, message: "Computed " + frameCount + " frames exceeds maximum of " + MAX_TIMES + " at this resolution" });
    }
  }

  // Validate string fields used in filesystem path construction in Python.
  const SAFE_NAME_RE = /^[A-Za-z0-9_-]+$/;
  const target = String(req.body.target);
  const obsRefFrame = String(req.body.obsRefFrame || 'IAU_MOON');
  const obsBody = String(req.body.obsBody || 'MOON');
  if (!SAFE_NAME_RE.test(target) || !SAFE_NAME_RE.test(obsRefFrame) || !SAFE_NAME_RE.test(obsBody)) {
    return res.status(400).json({ error: true, message: "target, obsRefFrame, and obsBody must contain only alphanumeric, underscore, or hyphen characters" });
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
  const rawMaxOutputDim = Number(req.body.maxOutputDim ?? 400);

  if (
    [lat, lng, height, planetRadius, rawMaxOutputDim].some((v) => !isFinite(v)) ||
    rawMaxOutputDim <= 0 ||
    planetRadius < 0
  ) {
    return res.status(400).json({ error: true, message: "All numeric parameters must be finite numbers" });
  }
  const maxOutputDim = Math.min(rawMaxOutputDim, 4096);

  const shadowReach = Math.max(0, Number(req.body.shadowReach ?? 0));
  if (!isFinite(shadowReach)) {
    return res.status(400).json({ error: true, message: "shadowReach must be a finite number" });
  }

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
    maxOutputDim: maxOutputDim,
    isCustom: String(req.body.isCustom || 'false'),
    customAz: Number(req.body.customAz || 0),
    customEl: Number(req.body.customEl || 0),
    shadowReach: shadowReach,
  };
  if (isBatch) {
    payloadObj.startTime = String(req.body.startTime);
    payloadObj.endTime = String(req.body.endTime);
    payloadObj.stepSeconds = Number(req.body.stepSeconds);
  } else {
    payloadObj.time = String(req.body.time);
  }
  if (req.body.viewportBounds) {
    payloadObj.viewportBounds = String(req.body.viewportBounds);
  }
  if (req.body.viewportGeoBounds) {
    payloadObj.viewportGeoBounds = String(req.body.viewportGeoBounds);
  }
  const payload = JSON.stringify(payloadObj);

  // 3-minute timeout for single-frame; batch scales with frame count (up to 5 min).
  // Python has no internal timeout — Node is the sole timeout authority.
  let timeoutMs = 180000;
  if (isBatch) {
    const stepSec = Number(req.body.stepSeconds);
    const startMs = new Date(String(req.body.startTime)).getTime();
    const endMs = new Date(String(req.body.endTime)).getTime();
    const frameCount = Math.floor((endMs - startMs) / (stepSec * 1000)) + 1;
    timeoutMs = Math.max(180000, Math.min(frameCount * 30000, 300000));
  }

  const runSubprocess = () => runWithSlot(req, res, (release) => {
    const child = spawn("python", [path.join(scriptsDir, "sightmap.py")], {
      cwd: rootDir,
      timeout: timeoutMs,
      env: computeEnv(),
    });
    const killChild = () => {
      if (!child.killed) {
        try {
          child.kill();
        } catch (_) {}
      }
    };

    let stderr = '';
    child.stderr.on('data', (data) => {
      if (stderr.length < 1024 * 1024) stderr += data;
    });
    child.on('error', (err) => {
      release();
      logger("error", "sightmap spawn failure:", "server", null, err);
      if (!res.headersSent) res.status(500).json({ error: true, message: "Failed to start Python process" });
    });
    child.stdin.on('error', (err) => {
      logger("error", "sightmap stdin error:", "server", null, err);
    });
    child.stdin.write(payload);
    child.stdin.end();

    if (isBatch) {
      // Batch: stream NDJSON lines with optional gzip
      const acceptGzip = (req.headers['accept-encoding'] || '').includes('gzip');
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('Cache-Control', 'no-cache');

      let gzStream = null;
      if (acceptGzip) {
        res.setHeader('Content-Encoding', 'gzip');
        gzStream = zlib.createGzip({ flush: zlib.constants.Z_SYNC_FLUSH });
        gzStream.pipe(res);
      }
      const writer = gzStream || res;

      let errored = false;
      child.stdout.on('data', (chunk) => {
        if (errored) return;
        try { writer.write(chunk); } catch (_) { /* client disconnected */ }
      });
      child.on('close', (code) => {
        release();
        if (code !== 0 && !res.headersSent) {
          logger("error", "sightmap batch failure:", "server", null, stderr);
          res.status(400).json({ error: true, message: "sightmap batch computation failed" });
          return;
        }
        if (code !== 0 && res.headersSent) {
          // Error mid-stream — try to write an error line
          try { writer.write(JSON.stringify({ error: true, message: scrubServerPath(stderr.substring(0, 500)) }) + "\n"); } catch (_) { }
        }
        try { if (gzStream) gzStream.end(); else res.end(); } catch (_) { }
      });
      res.on('close', () => { errored = true; killChild(); });
    } else {
      // Single-frame: buffer stdout chunks, send as JSON with optional gzip (no JSON parse/stringify round-trip on large payloads)
      const MAX_STDOUT = 256 * 1024 * 1024;
      const chunks = [];
      let totalBytes = 0;
      let stdoutOverflow = false;
      res.on('close', () => {
        if (!res.writableEnded) killChild();
      });
      child.stdout.on('data', (data) => {
        if (stdoutOverflow) return;
        if (totalBytes + data.length > MAX_STDOUT) {
          stdoutOverflow = true;
          killChild();
          logger("error", "sightmap output exceeded 256 MB limit — killed process", "server");
          return;
        }
        chunks.push(data);
        totalBytes += data.length;
      });
      child.on('close', (code) => {
        release();
        if (stdoutOverflow) {
          if (!res.headersSent) res.status(413).json({ error: true, message: "Sightmap output too large — reduce resolution or area" });
          return;
        }
        const outBuf = Buffer.concat(chunks, totalBytes);
        if (code !== 0) {
          const preview = outBuf.subarray(0, 4096).toString('utf8');
          logger("error", "sightmap failure:", "server", null, stderr || preview);
          try {
            const parsed = JSON.parse(outBuf.toString('utf8'));
            if (parsed.error) {
              if (typeof parsed.message === "string") parsed.message = scrubServerPath(parsed.message);
              if (!res.headersSent) return res.status(400).json(parsed);
              return;
            }
          } catch (_) { }
          if (!res.headersSent) return res.status(400).json({ error: true, message: "sightmap computation failed" });
          return;
        }
        if (outBuf.length < 65536) {
          try {
            const parsed = JSON.parse(outBuf.toString('utf8'));
            if (parsed.error) {
              logger("error", "sightmap error:", "server", null, parsed.message);
              if (typeof parsed.message === "string") parsed.message = scrubServerPath(parsed.message);
              if (!res.headersSent) return res.status(400).json(parsed);
              return;
            }
          } catch (e) {
            logger("error", "sightmap parse error:", "server", null, outBuf.subarray(0, 500).toString('utf8'));
            if (!res.headersSent) res.status(500).json({ error: true, message: "Failed to parse sightmap result" });
            return;
          }
        }
        const acceptGzip = (req.headers['accept-encoding'] || '').includes('gzip');
        if (acceptGzip) {
          zlib.gzip(outBuf, (err, compressed) => {
            if (err || res.headersSent) {
              if (!res.headersSent) {
                res.setHeader('Content-Type', 'application/json');
                res.send(outBuf);
              }
              return;
            }
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Content-Encoding', 'gzip');
            res.send(compressed);
          });
        } else {
          if (!res.headersSent) {
            res.setHeader('Content-Type', 'application/json');
            res.send(outBuf);
          }
        }
      });
    }
  });

  if (!computeClient.isEnabled()) {
    return runSubprocess();
  }

  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) ac.abort();
  });

  if (isBatch) {
    computeClient
      .stream("core-sightline:sightmap_batch", payloadObj, {
        signal: ac.signal,
        timeoutMs,
      })
      .then((upstream) => {
        if (res.headersSent) {
          upstream.destroy();
          return;
        }
        const acceptGzip = (req.headers["accept-encoding"] || "").includes("gzip");
        res.setHeader("Content-Type", "application/x-ndjson");
        res.setHeader("X-Accel-Buffering", "no");
        res.setHeader("Transfer-Encoding", "chunked");
        res.setHeader("Cache-Control", "no-cache");
        let gz = null;
        if (acceptGzip) {
          res.setHeader("Content-Encoding", "gzip");
          gz = zlib.createGzip({ flush: zlib.constants.Z_SYNC_FLUSH });
          upstream.pipe(gz).pipe(res);
        } else {
          upstream.pipe(res);
        }
        upstream.on("error", () => {
          if (gz && !gz.destroyed) gz.destroy();
          if (!res.destroyed) res.destroy();
        });
      })
      .catch((err) => {
        if (ac.signal.aborted || (err && err.code === "ABORTED")) return;
        if (computeClient.isFallbackError(err)) {
          logger("warn", "mmgis-compute unavailable for sightmap_batch, falling back to local python:", "server", null, err.message);
          return runSubprocess();
        }
        logger("error", "mmgis-compute sightmap_batch error:", "server", null, err);
        if (!res.headersSent) {
          const status = err.status === 503 ? 503 : 400;
          if (status === 503) res.setHeader("Retry-After", "5");
          res.status(status).json({ error: true, message: scrubServerPath(err.message) || "sightmap batch computation failed" });
        }
      });
  } else {
    computeClient
      .call("core-sightline:sightmap", payloadObj, {
        signal: ac.signal,
        timeoutMs,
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
              if (typeof parsed.message === "string") parsed.message = scrubServerPath(parsed.message);
              return res.status(400).json(parsed);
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
          logger("warn", "mmgis-compute unavailable for sightmap, falling back to local python:", "server", null, err.message);
          return runSubprocess();
        }
        logger("error", "mmgis-compute sightmap error:", "server", null, err);
        if (!res.headersSent) {
          const status = err.status === 503 ? 503 : err.status === 413 ? 413 : 400;
          if (status === 503) res.setHeader("Retry-After", "5");
          res.status(status).json({ error: true, message: scrubServerPath(err.message) || "sightmap computation failed" });
        }
      });
  }
});

module.exports = router;
