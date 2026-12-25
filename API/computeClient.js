const http = require("http");
const https = require("https");

const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 64 });
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 64 });

function getComputeUrl() {
  const raw = (process.env.MMGIS_COMPUTE_URL || "").trim();
  return raw ? raw.replace(/\/+$/, "") : "";
}

function getComputeSecret() {
  return (process.env.MMGIS_COMPUTE_SECRET || "").trim();
}

function isEnabled() {
  return Boolean(getComputeUrl());
}

function fallbackAllowed() {
  return process.env.MMGIS_COMPUTE_FALLBACK !== "false";
}

function isFallbackError(err) {
  if (!fallbackAllowed() || !err) return false;
  if (err.status === 404) return true;
  const code = err.code || (err.cause && err.cause.code);
  return [
    "ECONNREFUSED",
    "ENOTFOUND",
    "EHOSTUNREACH",
    "ECONNRESET",
    "EPIPE",
  ].includes(code);
}

function requestRaw(method, pathSuffix, payload, options = {}) {
  const baseUrl = options.baseUrl || getComputeUrl();
  if (!baseUrl) {
    const err = new Error("MMGIS_COMPUTE_URL is not configured");
    err.code = "NOT_CONFIGURED";
    return Promise.reject(err);
  }
  const url = new URL(baseUrl + pathSuffix);
  const lib = url.protocol === "https:" ? https : http;
  const agent = url.protocol === "https:" ? httpsAgent : httpAgent;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const secret =
    options.secret !== undefined ? options.secret : getComputeSecret();
  const bodyBuf =
    payload !== undefined ? Buffer.from(JSON.stringify(payload), "utf8") : null;

  const headers = {
    ...(bodyBuf
      ? {
          "Content-Type": "application/json",
          "Content-Length": String(bodyBuf.length),
        }
      : {}),
    ...(options.timeoutMs
      ? { "X-Compute-Timeout-Ms": String(options.timeoutMs) }
      : {}),
    ...(options.noCache ? { "X-Compute-No-Cache": "1" } : {}),
    ...(secret ? { "X-Compute-Secret": secret } : {}),
  };

  return new Promise((resolve, reject) => {
    const req = lib.request(
      {
        protocol: url.protocol,
        hostname,
        port: url.port || (url.protocol === "https:" ? 443 : 80),
        path: url.pathname + url.search,
        method,
        headers,
        agent,
      },
      (res) => resolve(res)
    );

    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (options.signal && options.signal.aborted && (!err || err.code !== "ABORTED")) {
        const abortErr = new Error("Compute request aborted");
        abortErr.code = "ABORTED";
        reject(abortErr);
        return;
      }
      reject(err);
    };

    req.on("error", fail);

    if (options.timeoutMs) {
      req.setTimeout(options.timeoutMs + 5000, () => {
        const err = new Error("mmgis-compute request timed out");
        err.code = "ETIMEDOUT";
        req.destroy(err);
      });
    }

    if (options.signal) {
      if (options.signal.aborted) {
        const err = new Error("Compute request aborted");
        err.code = "ABORTED";
        req.destroy(err);
        return;
      }
      const onAbort = () => {
        const err = new Error("Compute request aborted");
        err.code = "ABORTED";
        req.destroy(err);
      };
      options.signal.addEventListener("abort", onAbort, { once: true });
      req.on("close", () => {
        options.signal.removeEventListener("abort", onAbort);
      });
    }

    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

async function call(operation, payload, options = {}) {
  const res = await requestRaw(
    "POST",
    `/run/${encodeURIComponent(operation)}`,
    payload,
    options
  );
  const chunks = [];
  let total = 0;
  const maxBytes = options.maxBytes || 256 * 1024 * 1024;
  return new Promise((resolve, reject) => {
    let settled = false;
    const rejectOnce = (err) => {
      if (settled) return;
      settled = true;
      if (options.signal && options.signal.aborted && (!err || err.code !== "ABORTED")) {
        const abortErr = new Error("Compute request aborted");
        abortErr.code = "ABORTED";
        reject(abortErr);
        return;
      }
      reject(err);
    };
    const resolveOnce = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    res.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        res.destroy();
        const err = new Error("mmgis-compute response exceeded size limit");
        err.status = 413;
        rejectOnce(err);
        return;
      }
      chunks.push(chunk);
    });
    res.on("error", rejectOnce);
    res.on("close", () => {
      if (!settled) {
        const err = new Error(
          options.signal && options.signal.aborted
            ? "Compute request aborted"
            : "mmgis-compute response closed prematurely"
        );
        err.code = options.signal && options.signal.aborted ? "ABORTED" : "ECONNRESET";
        rejectOnce(err);
      }
    });
    res.on("end", () => {
      const body = Buffer.concat(chunks, total);
      if (res.statusCode >= 400) {
        const err = new Error(
          `mmgis-compute ${operation} returned HTTP ${res.statusCode}`
        );
        err.status = res.statusCode;
        err.headers = res.headers;
        err.body = body;
        rejectOnce(err);
        return;
      }
      resolveOnce({ status: res.statusCode, headers: res.headers, body });
    });
  });
}

async function stream(operation, payload, options = {}) {
  const res = await requestRaw(
    "POST",
    `/stream/${encodeURIComponent(operation)}`,
    payload,
    options
  );
  if (res.statusCode >= 400) {
    const chunks = [];
    try {
      for await (const c of res) chunks.push(c);
    } catch (readErr) {
      if (options.signal && options.signal.aborted) {
        const abortErr = new Error("Compute request aborted");
        abortErr.code = "ABORTED";
        throw abortErr;
      }
      throw readErr;
    }
    const err = new Error(
      `mmgis-compute stream ${operation} returned HTTP ${res.statusCode}`
    );
    err.status = res.statusCode;
    err.headers = res.headers;
    err.body = Buffer.concat(chunks);
    throw err;
  }
  return res;
}

async function health(options = {}) {
  const res = await requestRaw("GET", "/health", undefined, options);
  const chunks = [];
  for await (const c of res) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

module.exports = {
  getComputeUrl,
  isEnabled,
  fallbackAllowed,
  isFallbackError,
  call,
  stream,
  health,
};
