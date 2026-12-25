const { URL } = require("url");

function getAllowedOrigins(value = process.env.CORS_ORIGINS) {
  if (typeof value !== "string") return [];

  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function getFirstHeaderValue(value) {
  if (Array.isArray(value)) value = value[0];
  if (typeof value !== "string") return "";
  return value.split(",")[0].trim();
}

function isTrustProxyEnabled(value = process.env.TRUST_PROXY) {
  if (value == null || value === "") return true;
  const v = String(value).trim().toLowerCase();
  if (v === "false" || v === "0") return false;
  return true;
}

function getRequestHost(request) {
  if (typeof request === "string") return getFirstHeaderValue(request);

  const headers = request && request.headers;
  if (!headers) return "";

  const trustProxy =
    request.app && typeof request.app.get === "function"
      ? Boolean(request.app.get("trust proxy"))
      : isTrustProxyEnabled();

  return (
    (trustProxy && getFirstHeaderValue(headers["x-forwarded-host"])) ||
    getFirstHeaderValue(headers.host)
  );
}

function getRequestHostname(requestHost) {
  if (typeof requestHost !== "string") return "";

  try {
    return new URL(`http://${requestHost}`).hostname.toLowerCase();
  } catch (err) {
    return "";
  }
}

function isOriginAllowed(origin, requestHost, allowedOrigins = getAllowedOrigins()) {
  if (!origin) return true;

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch (err) {
    return false;
  }

  if (
    typeof requestHost === "string" &&
    parsedOrigin.host.toLowerCase() === requestHost.toLowerCase()
  ) {
    return true;
  }

  if (
    process.env.NODE_ENV === "development" &&
    parsedOrigin.hostname.toLowerCase() === getRequestHostname(requestHost)
  ) {
    return true;
  }

  return allowedOrigins.some((allowedOrigin) => {
    try {
      return parsedOrigin.origin === new URL(allowedOrigin).origin;
    } catch (err) {
      return parsedOrigin.origin === allowedOrigin;
    }
  });
}

module.exports = { getAllowedOrigins, getRequestHost, isOriginAllowed };
