/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const crypto = require("crypto");
const express = require("express");
const router = express.Router();
const { sameOriginOnly } = require("../../../../../API/connections/routes");
router.use((req, res, next) =>
  req.method !== "GET" && req.method !== "HEAD" ? sameOriginOnly(req, res, next) : next(),
);
const { defineRoute } = require("../../../../../API/routeBuilder");
const { apilimiter } = require("../../../../../scripts/rateLimiters");

const logger = require("../../../../../API/logger");
const us = require("../models/url_shortener");
const UrlShortener = us.UrlShortener;

const MAX_ENCODED_URL_LEN = 2048;

function isSafeShortenUrl(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  // Allow relative MMGIS query/path links (reject protocol-relative '//' and backslashes)
  if (trimmed.startsWith("?")) return true;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.includes("\\");
  }
  // Allow only http:// or https:// absolute URLs (blocks javascript:, data:, vbscript:, etc.)
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch (_err) {
    return false;
  }
}

function normalizeMcpShortenUrl(raw) {
  if (typeof raw !== "string") {
    return { ok: false, message: "URL not defined in body." };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "URL not defined in body." };
  }
  // MMGIS expands shortened links via `window.location.href.split('?s=')[0] + storedUrl`,
  // so MCP-shortened deeplinks store a '?...' query string (not an absolute origin or leading path).
  if (trimmed.startsWith("?")) {
    if (trimmed.length < 2) {
      return { ok: false, message: "Invalid URL: query string cannot be empty." };
    }
    return { ok: true, url: trimmed, inferredBase: null };
  }
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.includes("\\")) {
      return {
        ok: false,
        message: "Invalid URL: must be an MMGIS '?...' query string or http(s) URL.",
      };
    }
    const qIdx = trimmed.indexOf("?");
    if (qIdx === -1 || qIdx === trimmed.length - 1) {
      return {
        ok: false,
        message:
          "Invalid URL: MMGIS shortened links require a '?...' query string (e.g. '?mission=MyMission&...').",
      };
    }
    return { ok: true, url: trimmed.slice(qIdx), inferredBase: null };
  }
  // Allow only http:// or https:// absolute URLs (blocks javascript:, data:, vbscript:, etc.)
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        ok: false,
        message: "Invalid URL: must be an MMGIS '?...' query string or http(s) URL.",
      };
    }
    if (process.env.EXTERNAL_URL) {
      try {
        const expectedOrigin = new URL(process.env.EXTERNAL_URL).origin;
        if (parsed.origin !== expectedOrigin) {
          return {
            ok: false,
            message: `Invalid URL: origin '${parsed.origin}' does not match this MMGIS instance (${expectedOrigin}). Pass a '?mission=...' query string or a URL for ${expectedOrigin}.`,
          };
        }
      } catch (_e) {
        // Ignore malformed EXTERNAL_URL
      }
    }
    const queryAndHash = `${parsed.search}${parsed.hash}`;
    if (!queryAndHash.startsWith("?") || queryAndHash.length < 2) {
      return {
        ok: false,
        message:
          "Invalid URL: MMGIS shortened links require a '?...' query string (e.g. '?mission=MyMission&...').",
      };
    }
    const inferredBase = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
    return { ok: true, url: queryAndHash, inferredBase };
  } catch (_err) {
    return {
      ok: false,
      message: "Invalid URL: must be an MMGIS '?...' query string or http(s) URL.",
    };
  }
}

/**
 * Creates and saves a shortened url and returns it
 * @param url
 * @param text *optional*
 */
defineRoute(router, {
  method: "post",
  path: "/shorten",
  capability: "site.view",
  middleware: [apilimiter],
  surfaces: {
    mcp: {
      name: "shorten_url",
      description:
        "Shorten an MMGIS deeplink '?mission=...' query (or full URL; origin is stripped). Example: '?mission=Earth&on=Basemap$1,Quakes$1&mapLon=-122&mapLat=37&mapZoom=10&startTime=2024-01-01T00:00:00Z&endTime=2024-01-10T00:00:00Z'. Note: 'on=' turns OFF all unlisted layers, so include the basemap. Returns body.url (code), body.shortUrl, and body.storedQuery.",
      mutating: true,
      inputSchema: (z) => ({
        url: z
          .string()
          .min(1)
          .max(2048)
          .describe(
            "MMGIS '?mission=...' query string (or full http(s) URL for this MMGIS instance; origin/path is stripped before storing so expansion does not double the host)."
          ),
      }),
      toRequest: (args) => ({ body: { url: args.url, _mcpNormalize: true } }),
      formatResult: (res, args) => {
        const payload = res && res.body;
        if (!payload || payload.status !== "success" || !payload.body || !payload.body.url) {
          return res;
        }
        const code = payload.body.url;
        const norm = normalizeMcpShortenUrl(args.url);
        const storedQuery = norm.ok ? norm.url : undefined;
        const ext = (process.env.EXTERNAL_URL || "").trim().replace(/\/+$/, "");
        const rootPath = (process.env.ROOT_PATH || "").trim().replace(/\/+$/, "");
        const shortUrl = ext
          ? `${ext}${rootPath && !ext.endsWith(rootPath) ? rootPath : ""}/?s=${code}`
          : norm.ok && norm.inferredBase
          ? `${norm.inferredBase}/?s=${code}`
          : `${rootPath}/?s=${code}`;
        return {
          ...res,
          body: {
            ...payload,
            body: {
              ...payload.body,
              shortUrl,
              ...(storedQuery ? { storedQuery } : {}),
            },
          },
        };
      },
    },
  },
  handler: function (req, res) {
    if (process.env.DISABLE_LINK_SHORTENER == "true") {
      res.send({
        status: "failure",
        message: "Won't shorten.",
        body: {},
      });
      return;
    }

    let urlToStore;
    if (req.body && req.body._mcpNormalize === true) {
      const normalized = normalizeMcpShortenUrl(req.body.url);
      if (!normalized.ok) {
        res.status(400).send({
          status: "failure",
          message: normalized.message,
          body: {},
        });
        return;
      }
      urlToStore = normalized.url;
    } else {
      if (typeof req.body.url !== "string" || !req.body.url.trim()) {
        res.status(400).send({
          status: "failure",
          message: "URL not defined in body.",
          body: {},
        });
        return;
      }
      if (!isSafeShortenUrl(req.body.url)) {
        res.status(400).send({
          status: "failure",
          message: "Invalid URL: must be a relative MMGIS path/query or an http(s) URL.",
          body: {},
        });
        return;
      }
      urlToStore = req.body.url;
    }

    const encodedUrl = encodeURIComponent(urlToStore);
    if (encodedUrl.length > MAX_ENCODED_URL_LEN) {
      res.status(400).send({
        status: "failure",
        message: `URL is too long after encoding (${encodedUrl.length} chars; maximum is ${MAX_ENCODED_URL_LEN}).`,
        body: {},
      });
      return;
    }

    var loop = 0;
    var maxLoop = 10;

    shorten();
    function shorten() {
      var short = crypto
        .randomBytes(6 + Math.min(loop, 4))
        .toString("base64url")
        .slice(0, 8 + Math.min(loop, 4));

      let newUrlShortened = {
        full: encodedUrl,
        short: short,
        creator: req.user,
      };

      UrlShortener.create(newUrlShortened)
        .then(() => {
          res.send({
            status: "success",
            message: "Successfully shortened URL.",
            body: { url: short },
          });
        })
        .catch((err) => {
          const isShortUniqueCollision =
            err &&
            err.name === "SequelizeUniqueConstraintError" &&
            Array.isArray(err.errors) &&
            err.errors.some((e) => e && e.path === "short");
          if (loop < maxLoop && isShortUniqueCollision) {
            loop++;
            shorten();
          } else {
            logger("error", "Failed to shorten URL.", req.originalUrl, req, err);
            res.status(500).send({
              status: "failure",
              message: "Failed to shorten URL.",
              body: {},
            });
          }
        });
    }
  },
});

defineRoute(router, {
  method: "post",
  path: "/expand",
  capability: "site.view",
  middleware: [apilimiter],
  surfaces: {
    mcp: {
      name: "expand_url",
      description: "Expand a shortened MMGIS URL token (the code after '?s=') back to its full URL.",
      mutating: false,
      inputSchema: (z) => ({
        short: z
          .string()
          .min(1)
          .max(256)
          .describe("Bare shortened MMGIS URL code to expand (the value after '?s=', as returned in shorten_url's body.url)."),
      }),
      toRequest: (args) => ({ body: { short: args.short } }),
    },
  },
  handler: function (req, res) {
    if (typeof req.body.short !== "string" || !req.body.short.trim()) {
      res.status(400).send({
        status: "failure",
        message: "Short URL not defined in body.",
        body: {},
      });
      return;
    }
    UrlShortener.findOne({
      where: {
        short: req.body.short,
      },
    })
      .then((url) => {
        if (!url) {
          logger("error", "Failed to find short URL.", req.originalUrl, req);
          res.send({
            status: "failure",
            message: "Failure to find URL.",
            body: {},
          });
        } else {
          res.send({
            status: "success",
            message: "Successfully expanded URL.",
            body: { url: decodeURIComponent(url.full) },
          });
        }
      })
      .catch((err) => {
        res.send({
          status: "failure",
          message: "Failed to expand URL.",
          body: {},
        });
      });
  },
});

module.exports = router;
