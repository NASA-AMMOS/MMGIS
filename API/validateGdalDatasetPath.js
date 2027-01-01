const fs = require("fs");
const path = require("path");
const validateMissionsPath = require("./validateMissionsPath");
const { fullyDecodePath, decodePathOnce } = validateMissionsPath;
const logger = require("./logger");

const MISSIONS_ROOT_DIR = path.resolve(__dirname, "..", "Missions");
const UNSAFE_GDAL_EXT_RE = /\.(vrt|xml|json|geojson)($|[?#])/i;
const UNSAFE_GDAL_XML_RE = /<vrtdataset\b|<gdal_wms\b|<gdal_wmts\b|<wcs_gdal\b/i;

/**
 * Checks whether a GDAL dataset path (remote or local) is an indirect XML/VRT
 * or JSON (STACIT/STACTA) descriptor that can reference arbitrary local files
 * via <SourceFilename>, <ServerUrl>, or STAC asset hrefs. Checks both extension
 * (.vrt/.xml/.json/.geojson) and, for existing local files, the first 1024 bytes
 * for XML/JSON magic headers (blocking renamed indirect descriptors).
 */
function isUnsafeGdalIndirectFile(pathOrUrl, localFsPath) {
  if (typeof pathOrUrl === "string") {
    let decoded = pathOrUrl;
    try {
      decoded = decodeURIComponent(pathOrUrl);
    } catch (_err) {
      return true;
    }
    if (UNSAFE_GDAL_EXT_RE.test(decoded)) {
      return true;
    }
  }
  if (typeof localFsPath === "string" && localFsPath) {
    const resolved = path.resolve(localFsPath);
    if (!resolved.startsWith(MISSIONS_ROOT_DIR + path.sep)) {
      return true;
    }
    let fd;
    try {
      fd = fs.openSync(resolved, "r");
      if (fs.fstatSync(fd).isFile()) {
        const buf = Buffer.alloc(1024);
        const bytesRead = fs.readSync(fd, buf, 0, 1024, 0);
        const head = buf.slice(0, bytesRead).toString("utf8").replace(/^\uFEFF/, "");
        const trimmedHead = head.trimStart();
        if (
          trimmedHead.startsWith("<") ||
          trimmedHead.startsWith("{") ||
          UNSAFE_GDAL_XML_RE.test(head)
        ) {
          return true;
        }
      }
    } catch (_err) {
      // Non-existent or unreadable file will fail downstream in GDAL/path checks
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd);
        } catch (_err) {
          // ignore close error
        }
      }
    }
  }
  return false;
}

// Network-backed GDAL dataset prefixes. Local /vsi* wrappers (/vsizip/, /vsitar/,
// /vsisubfile/, …) are deliberately absent: they read from disk, so they must
// never be reachable through the remote allowlist.
const REMOTE_PREFIXES = [
  "/vsicurl/",
  "/vsicurl_streaming/",
  "/vsis3/",
  "/vsis3_streaming/",
  "/vsigs/",
  "/vsigs_streaming/",
  "/vsiaz/",
  "/vsiaz_streaming/",
  "/vsiadls/",
  "/vsioss/",
  "/vsioss_streaming/",
  "/vsiswift/",
  "/vsiswift_streaming/",
  "/vsihdfs/",
  "/vsiwebhdfs/",
  "http://",
  "https://",
  "ftp://",
];

// Anything matching these anywhere in the dataset name can pull in local bytes
// or an inline dataset definition (VRT XML), even behind a remote prefix.
const FORBIDDEN_TOKENS = [
  "/vsizip",
  "/vsitar",
  "/vsigzip",
  "/vsi7z",
  "/vsirar",
  "/vsisubfile",
  "/vsimem",
  "/vsistdin",
  "/vsistdout",
  "/vsisparse",
  "/vsicrypt",
  "<",
  // A remote path has no legitimate need to walk out of its allowlisted scope.
  "..",
];

// Local Missions paths cannot start with a VSI prefix; mid-path matches are
// valid names. validateMissionsPath checks that ".." stays inside Missions.
const LOCAL_FORBIDDEN_TOKENS = ["<"];

function remotePrefixOf(datasetPath) {
  return REMOTE_PREFIXES.find((prefix) => datasetPath.startsWith(prefix));
}

function isRemote(datasetPath) {
  return remotePrefixOf(datasetPath) != null;
}

// An entry has to name a host or bucket: "/vsicurl/" or "https://" alone would
// let a caller reach anything the server can.
function namesAHost(prefix) {
  let rest = prefix.slice(remotePrefixOf(prefix).length);
  const nestedScheme = REMOTE_PREFIXES.find(
    (candidate) => candidate.includes("://") && rest.startsWith(candidate)
  );
  if (nestedScheme) rest = rest.slice(nestedScheme.length);
  return rest.split("/")[0].length > 0;
}

// Match on a path boundary so "https://cdn.example.gov" cannot also allow
// "https://cdn.example.gov.evil.com/".
function matchesPrefix(datasetPath, prefix) {
  if (!datasetPath.startsWith(prefix)) return false;
  const rest = datasetPath.slice(prefix.length);
  return prefix.endsWith("/") || rest.length === 0 || rest.startsWith("/");
}

// Prefixes an operator opted into via GDAL_ALLOWED_REMOTE_PREFIXES.
function allowedRemotePrefixes() {
  return String(process.env.GDAL_ALLOWED_REMOTE_PREFIXES || "")
    .split(",")
    .map((prefix) => prefix.trim())
    .filter((prefix) => {
      if (prefix.length === 0) return false;
      if (!isRemote(prefix)) {
        logger(
          "warn",
          `Ignoring GDAL_ALLOWED_REMOTE_PREFIXES entry "${prefix}": not a remote GDAL prefix (expected one of ${REMOTE_PREFIXES.join(
            ", "
          )}).`
        );
        return false;
      }
      if (!namesAHost(prefix)) {
        logger(
          "warn",
          `Ignoring GDAL_ALLOWED_REMOTE_PREFIXES entry "${prefix}": it allows any host. Include the host or bucket, e.g. "/vsis3/my-bucket/".`
        );
        return false;
      }
      return true;
    });
}

/**
 * Validate a client-supplied GDAL dataset name.
 *
 * Local paths must resolve under /Missions (see validateMissionsPath). Remote
 * datasets (/vsicurl/, /vsis3/, plain http(s) urls, …) are refused unless an
 * operator allowlisted their prefix in GDAL_ALLOWED_REMOTE_PREFIXES, since the
 * server fetches them itself and returns their bytes as pixel values.
 *
 * Remote datasets reach GDAL exactly as written (decoding would change which
 * object they address), so raw and decoded forms must both pass the checks.
 *
 * @param {string} rawPath - The raw path string from the request.
 * @returns {{ error: string }|{ decoded: string, resolved: string }}
 */
function validateGdalDatasetPath(rawPath) {
  const raw = String(rawPath);
  const decodeResult = decodePathOnce(raw);
  if (decodeResult.error) return decodeResult;
  const decoded = decodeResult.decoded;

  const remote = isRemote(decoded) || isRemote(raw);
  const forbiddenTokens = remote ? FORBIDDEN_TOKENS : LOCAL_FORBIDDEN_TOKENS;
  const forms = [raw, decoded, fullyDecodePath(raw).decoded];
  const forbidden = (value) => {
    const lowered = value.toLowerCase();
    return forbiddenTokens.some((token) => lowered.includes(token));
  };
  if (forms.some(forbidden)) {
    return { error: "Invalid path: access denied." };
  }

  if (!remote) {
    const localResult = validateMissionsPath(rawPath);
    if (localResult.error) return localResult;
    if (isUnsafeGdalIndirectFile(localResult.decoded, localResult.resolved)) {
      return { error: "Invalid path: VRT and XML GDAL descriptors are not permitted." };
    }
    return localResult;
  }

  if (isUnsafeGdalIndirectFile(decoded, null) || isUnsafeGdalIndirectFile(raw, null)) {
    return { error: "Invalid path: VRT and XML GDAL descriptors are not permitted." };
  }

  const allowed = allowedRemotePrefixes();
  const permitted = (value) =>
    allowed.some((prefix) => matchesPrefix(value, prefix));
  if (!forms.every(permitted)) {
    return {
      error:
        "Remote dataset paths are not allowed. Ask a site administrator to allowlist the prefix via GDAL_ALLOWED_REMOTE_PREFIXES.",
    };
  }
  return { decoded, resolved: raw, isRemote: true, remote: true };
}

validateGdalDatasetPath.isUnsafeGdalIndirectFile = isUnsafeGdalIndirectFile;
module.exports = validateGdalDatasetPath;
