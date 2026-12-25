const path = require("path");
const { fixRequestBody } = require("http-proxy-middleware");

// The request path as an upstream server routes it: percent-decoded, backslashes
// and dot segments resolved, lowercased. null if it can't be decoded.
function routedPath(originalUrl) {
  let p = String(originalUrl).split("?")[0];
  for (let i = 0; i < 5 && /%[0-9a-f]{2}/i.test(p); i++) {
    try {
      p = decodeURIComponent(p);
    } catch (err) {
      return null;
    }
  }
  if (/%[0-9a-f]{2}/i.test(p)) return null;
  return path.posix.normalize(p.replace(/\\/g, "/")).toLowerCase();
}

// Upstream servers never receive the caller's MMGIS token, session cookies or proxy identity headers
const MMGIS_COOKIES = /^(MMGISSession|MMGISUser)\s*=/;
const DEFAULT_IDENTITY_HEADERS = [
  "authorization",
  "proxy-authorization",
  "x-mmgis-proxy-secret",
  "x-mmgis-internal-auth",
  "x-mmgis-token",
  "x-sub",
  "x-groups",
  "x-session",
];
const identityHeaders = () =>
  new Set([...DEFAULT_IDENTITY_HEADERS, ...require("../plugins/core/auth/Proxy/plugin.js").identityHeaders()]);
function stripCredentials(proxyReq) {
  if (proxyReq.headersSent) return;
  for (const h of identityHeaders()) proxyReq.removeHeader(h);
  const cookie = proxyReq.getHeader("cookie");
  if (cookie == null) return;
  const kept = String(cookie)
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && !MMGIS_COOKIES.test(c));
  if (kept.length > 0) proxyReq.setHeader("cookie", kept.join("; "));
  else proxyReq.removeHeader("cookie");
}

// Strips credentials from the incoming Express request before http-proxy builds proxyReq,
// avoiding ERR_HTTP_HEADERS_SENT if the keep-alive agent queues requests under high concurrency.
function stripRequestCredentials(req) {
  if (!req || !req.headers) return;
  for (const h of identityHeaders()) delete req.headers[h];
  const cookie = req.headers.cookie;
  if (cookie == null) return;
  const kept = String(cookie)
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c && !MMGIS_COOKIES.test(c));
  if (kept.length > 0) req.headers.cookie = kept.join("; ");
  else delete req.headers.cookie;
}

// Re-sends a body that bodyParser already read. fixRequestBody sets Content-Length,
// so a chunked Transfer-Encoding from the caller must go or upstream rejects the request.
function forwardParsedBody(proxyReq, req) {
  if (proxyReq.headersSent) return;
  const type = String(proxyReq.getHeader("content-type") || "");
  if (req.readableEnded && req.body && /json|x-www-form-urlencoded|multipart\/form-data/.test(type))
    proxyReq.removeHeader("transfer-encoding");
  fixRequestBody(proxyReq, req);
}

module.exports = {
  routedPath,
  stripCredentials,
  stripRequestCredentials,
  forwardParsedBody,
};
