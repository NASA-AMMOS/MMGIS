/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
const crypto = require("crypto");
const express = require("express");
const router = express.Router();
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
        "Create a shortened MMGIS URL token from a full MMGIS http(s) URL or relative path/query string (e.g. '?mission=MyMission&...'; URL-encoded length <= 2048). Returns a bare short code in body.url (not a full URL); open it in MMGIS via '/?s=<code>'.",
      mutating: true,
      inputSchema: (z) => ({
        url: z
          .string()
          .min(1)
          .max(2048)
          .describe("Full MMGIS http(s) URL or relative path/query string to shorten (encoded length <= 2048)."),
      }),
      toRequest: (args) => ({ body: { url: args.url } }),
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

    const encodedUrl = encodeURIComponent(req.body.url);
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
