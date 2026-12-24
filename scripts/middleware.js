const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const logger = require("../API/logger");

const rootDir = `${__dirname}/..`;
const rootDirMissions = `${rootDir}/Missions`;

const dirStore = Object.create(null);
const DIR_STORE_MAX_AGE =
  process.env.COMPOSITE_TILE_DIR_STORE_MAX_AGE_MS == null ||
  isNaN(parseInt(process.env.COMPOSITE_TILE_DIR_STORE_MAX_AGE_MS))
    ? 3600000 / 2
    : parseInt(process.env.COMPOSITE_TILE_DIR_STORE_MAX_AGE_MS); // defaults to 1hours / 2

async function compositeImageUrls(urls) {
  try {
    const output = await sharp({
      create: {
        width: 256,
        height: 256,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(
        urls.map((url) => {
          return { input: `${rootDirMissions}${url}` };
        }),
      )
      .png()
      .toBuffer();
    return output;
  } catch (err) {
    return false;
  }
}

async function onlyExistingFilepaths(paths) {
  const filePromises = [];
  paths.forEach((filePath) => {
    filePromises.push(
      new Promise(async (resolve, reject) => {
        try {
          const fullPath = path.resolve(`${rootDirMissions}${filePath}`);
          if (!fullPath.replace(/\\/g, '/').startsWith(path.resolve(rootDirMissions).replace(/\\/g, '/') + '/')) {
            resolve(false);
            return;
          }
          await fs.promises.access(fullPath);
          resolve(filePath);
        } catch (err) {
          resolve(false);
        }
      }),
    );
  });
  const filesExist = await Promise.all(filePromises).catch((err) => {});

  return paths.filter((p) => filesExist.includes(p));
}

function getTimePath(prepath, suffixPath, time, starttime, returnUrls) {
  let dirs = dirStore[prepath];
  if (dirs) {
    dirs = dirs.dirs;
    time = time.replace(/:/g, "_").replace("Z", "");

    if (starttime != null) {
      starttime = starttime.replace(/:/g, "_").replace("Z", "");
    }

    let closestTimeWithoutGoingOver = dirs.filter(function (v) {
      const s = v.split("--")[0].replace(/Z/g, "");
      if (s.indexOf("-to-") > -1) {
        const t = s.split("-to-");

        if (starttime != null) return !(time < t[0] || starttime > t[1]);
        else return t[1] <= time;
      } else {
        if (starttime != null) return s >= starttime && s <= time;
        else return s <= time;
      }
    });
    if (returnUrls) {
      closestTimeWithoutGoingOver = closestTimeWithoutGoingOver.map((v) => {
        return `${prepath}${v}${suffixPath}`;
      });
      return closestTimeWithoutGoingOver;
    }

    if (closestTimeWithoutGoingOver.length > 0)
      closestTimeWithoutGoingOver =
        closestTimeWithoutGoingOver[closestTimeWithoutGoingOver.length - 1];
    else return false;

    if (closestTimeWithoutGoingOver)
      return `${prepath}${closestTimeWithoutGoingOver}${suffixPath}`;

    return false;
  }
  return false;
}

async function sendImage(req, res, next, relUrlSplit) {
  const { canReadMissionPath } = require("../plugins/core/backend/Config/routes/configs");
  const toMissionPath = (rel) => "/Missions" + (rel.startsWith("/") ? rel : "/" + rel);

  if (req.query.composite === "true") {
    let compositeUrls = getTimePath(
      relUrlSplit[0],
      relUrlSplit[1],
      req.query.time,
      req.query.starttime,
      true,
    );

    compositeUrls = await onlyExistingFilepaths(compositeUrls);
    // Never composite more than 100 images
    compositeUrls = compositeUrls.slice(-100);

    // Re-check resolved realpath permissions on every concrete timestamped path
    for (const u of compositeUrls) {
      if (!(await canReadMissionPath(req, toMissionPath(u)))) {
        return res.sendStatus(403);
      }
    }

    if (compositeUrls.length > 1) {
      const outputImage = await compositeImageUrls(compositeUrls);
      if (outputImage === false) res.sendStatus(404);
      else {
        res.contentType("image/webp");
        res.send(Buffer.from(outputImage, "binary"));
      }
    } else if (compositeUrls.length === 1 && compositeUrls[0] != null) {
      req.url = compositeUrls[0];
      next();
    } else {
      res.sendStatus(404);
    }
  } else {
    const newUrl = getTimePath(
      relUrlSplit[0],
      relUrlSplit[1],
      req.query.time,
      req.query.starttime,
    );
    if (!newUrl) res.sendStatus(404);
    else {
      if (!(await canReadMissionPath(req, toMissionPath(newUrl)))) {
        return res.sendStatus(403);
      }
      req.url = newUrl;
      next();
    }
  }
}

function isPathInsideRoot(logicalRootDirName, targetPath, rootPath = "") {
  // Security: Validate path is inside the actual intended root directory
  // Previous implementation was vulnerable to attacks using fake "Missions" directories

  // Construct the actual allowed base directory
  const allowedBase = path.resolve(rootDir, logicalRootDirName);

  // Strip ROOT_PATH prefix if present (for subpath deployments)
  let processedPath = targetPath;
  if (rootPath && targetPath.startsWith(rootPath)) {
    processedPath = targetPath.substring(rootPath.length);
  }

  // Strip leading slash to treat as relative path (URL paths start with /)
  const relativePath = processedPath.startsWith("/")
    ? processedPath.substring(1)
    : processedPath;

  // Resolve the target path relative to rootDir
  const resolvedTarget = path.resolve(rootDir, relativePath);

  // Normalize paths for cross-platform comparison (handle Windows/Unix differences)
  const normalizedTarget = resolvedTarget.replace(/\\/g, "/");
  const normalizedBase = allowedBase.replace(/\\/g, "/");

  // Ensure the resolved path is actually inside the allowed directory
  // Check both with trailing slash (for subdirectories) and exact match (for the directory itself)
  return (
    normalizedTarget.startsWith(normalizedBase + "/") ||
    normalizedTarget === normalizedBase
  );
}

const middleware = {
  missions: function (ROOT_PATH) {
    return (req, res, next) => {
      const originalUrl = req.originalUrl.split("?")[0];
      const relUrl = req.url.split("?")[0];

      // Validate URL starts with /Missions to prevent path traversal
      if (!originalUrl.startsWith(`${ROOT_PATH}/Missions`)) {
        logger(
          "warn",
          `Missions middleware blocked request: URL does not start with expected prefix (ROOT_PATH: "${ROOT_PATH}", URL: "${originalUrl}")`,
          "middleware.missions",
        );
        return res.sendStatus(404);
      }
      // Additional validation: ensure no path traversal sequences
      if (!isPathInsideRoot("Missions", originalUrl, ROOT_PATH)) {
        logger(
          "warn",
          `Missions middleware blocked request: Path traversal check failed (ROOT_PATH: "${ROOT_PATH}", URL: "${originalUrl}")`,
          "middleware.missions",
        );
        return res.sendStatus(404);
      }

      // Reject encoded path separators or traversal segments before any _time_ rewrite
      let decodedOriginal;
      try {
        decodedOriginal = decodeURIComponent(originalUrl);
      } catch (_err) {
        return res.sendStatus(400);
      }
      if (
        /%2f|%5c/i.test(originalUrl) ||
        decodedOriginal.includes("\\") ||
        decodedOriginal.split("/").includes("..")
      ) {
        return res.sendStatus(404);
      }

      if (req.query.time != null && originalUrl.indexOf("_time_") > -1) {
        if (
          typeof req.query.time !== "string" ||
          (req.query.starttime != null &&
            typeof req.query.starttime !== "string")
        )
          return res.sendStatus(400);
        const urlSplit = originalUrl.split("_time_");
        const relUrlSplit = relUrl.split("_time_");
        if (urlSplit.length !== 2 || relUrlSplit.length !== 2) {
          return res.sendStatus(404);
        }
        if (!isPathInsideRoot("Missions", urlSplit[0], ROOT_PATH)) {
          return res.sendStatus(404);
        }

        if (dirStore[relUrlSplit[0]] == null) {
          dirStore[relUrlSplit[0]] = {
            lastUpdated: 0,
            dirs: [],
          };
        }

        if (
          Date.now() - dirStore[relUrlSplit[0]].lastUpdated >
          DIR_STORE_MAX_AGE
        ) {
          const resolvedMissionsRoot = path.resolve(rootDirMissions);
          const resolvedDir = path.resolve(
            resolvedMissionsRoot,
            relUrlSplit[0].replace(/^\/+/, "")
          );
          if (
            resolvedDir !== resolvedMissionsRoot &&
            !resolvedDir.startsWith(resolvedMissionsRoot + path.sep)
          ) {
            return res.sendStatus(404);
          }
          fs.readdir(
            resolvedDir,
            { withFileTypes: true },
            (error, files) => {
              if (!error) {
                const dirs = files
                  .filter((item) => item.isDirectory())
                  .map((item) => item.name);

                dirStore[relUrlSplit[0]].lastUpdated = Date.now();
                dirStore[relUrlSplit[0]].dirs = dirs.sort();

                sendImage(req, res, next, relUrlSplit);
              } else {
                res.sendStatus(404);
              }
            },
          );
        } else {
          sendImage(req, res, next, relUrlSplit);
        }
      } else next();
    };
  },
};

module.exports = { middleware };
