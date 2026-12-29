const { test, expect } = require("@playwright/test");
const {
  isBinaryTilePath,
} = require("../../adjacent-servers/adjacent-servers-proxy");
const {
  stripCredentials,
  stripRequestCredentials,
  forwardParsedBody,
} = require("../../adjacent-servers/proxyPath");

test.describe("Adjacent proxy streaming & credential stripping", () => {
  test("isBinaryTilePath matches coordinate tiles and excludes JSON/HTML metadata", () => {
    expect(isBinaryTilePath("/cog/tiles/WebMercatorQuad/0/0/0.png")).toBe(true);
    expect(isBinaryTilePath("/cog/tiles/0/0/0@2x.webp?url=https://a/b.tif")).toBe(true);
    expect(isBinaryTilePath("/collections/c/tiles/WebMercatorQuad/1/2/3.pbf")).toBe(true);
    expect(isBinaryTilePath("/cog/tiles/WebMercatorQuad/0/0/0")).toBe(true);

    // Metadata / rewrite endpoints must NOT bypass the interceptor
    expect(isBinaryTilePath("/cog/tiles/WebMercatorQuad/tilejson.json")).toBe(false);
    expect(isBinaryTilePath("/cog/tiles/WebMercatorQuad/tilejson.json?url=x")).toBe(false);
    expect(isBinaryTilePath("/tiles/")).toBe(false);
    expect(isBinaryTilePath("/api")).toBe(false);
    expect(isBinaryTilePath("/api.html")).toBe(false);
  });

  test("stripRequestCredentials strips MMGIS cookies and identity headers before proxy", () => {
    const req = {
      headers: {
        authorization: "Bearer secret",
        "x-mmgis-proxy-secret": "s",
        "x-sub": "alice",
        cookie: "MMGISSession=abc; theme=dark; MMGISUser=alice",
      },
    };
    stripRequestCredentials(req);
    expect(req.headers.authorization).toBeUndefined();
    expect(req.headers["x-mmgis-proxy-secret"]).toBeUndefined();
    expect(req.headers["x-sub"]).toBeUndefined();
    expect(req.headers.cookie).toBe("theme=dark");
  });

  test("stripCredentials and forwardParsedBody are no-ops when headersSent is true", () => {
    const proxyReq = {
      headersSent: true,
      removeHeader: () => {
        throw new Error("ERR_HTTP_HEADERS_SENT");
      },
      getHeader: () => {
        throw new Error("ERR_HTTP_HEADERS_SENT");
      },
    };
    expect(() => stripCredentials(proxyReq)).not.toThrow();
    expect(() => forwardParsedBody(proxyReq, { readableEnded: true, body: {} })).not.toThrow();
  });
});
