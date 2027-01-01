const { test, expect } = require("@playwright/test");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  evaluateNginxAuthRequest,
  normalizeNginxAuthPath,
} = require("../../API/permissions/nginxAuth");

function makeReq(headers = {}) {
  const lower = {};
  for (const [k, v] of Object.entries(headers)) {
    lower[k.toLowerCase()] = v;
  }
  return {
    get(name) {
      return lower[String(name).toLowerCase()];
    },
  };
}

function makeDeps(overrides = {}) {
  const allowedMissions = overrides.allowedMissions || new Set(["Public"]);
  const principal = overrides.principal || {
    authenticated: true,
    kind: "user",
    superadmin: false,
    user: "alice",
  };
  return {
    rootPath: "",
    expectedSecret: "",
    ensurePrincipal: async () => principal,
    siteAccess: { guestsAllowed: () => true },
    policy: { canUseAdjacentServer: () => true },
    isAdminPrincipal: (p) => Boolean(p && p.superadmin),
    canReadMissionPath: async (_req, missionPath) => {
      const m = String(missionPath).match(/^\/Missions\/([^/]+)/i);
      return Boolean(m && allowedMissions.has(m[1]));
    },
    ...overrides,
  };
}

test.describe("Nginx internal auth_request (/Missions & TiTiler mission scoping)", () => {
  test("enforces NGINX_AUTH_SECRET with 404 on mismatch", async () => {
    const deps = makeDeps({ expectedSecret: "top-secret-token" });
    const badReq = makeReq({
      "X-Original-URI": "/Missions/Public/tile.png",
      "X-MMGIS-Internal-Auth": "wrong",
    });
    expect(await evaluateNginxAuthRequest(badReq, deps)).toBe(404);

    const goodReq = makeReq({
      "X-Original-URI": "/Missions/Public/tile.png",
      "X-MMGIS-Internal-Auth": "top-secret-token",
    });
    expect(await evaluateNginxAuthRequest(goodReq, deps)).toBe(204);
  });

  test("rejects invalid tokens (401) and anonymous users when guests disallowed (403)", async () => {
    const req = makeReq({ "X-Original-URI": "/Missions/Public/tile.png" });
    expect(
      await evaluateNginxAuthRequest(
        req,
        makeDeps({ principal: { authenticated: false, kind: "invalid_token" } })
      )
    ).toBe(401);

    expect(
      await evaluateNginxAuthRequest(
        req,
        makeDeps({
          principal: { authenticated: false, kind: "anonymous" },
          siteAccess: { guestsAllowed: () => false },
        })
      )
    ).toBe(403);
  });

  test("enforces per-mission access on /Missions/* on every request (simulating cache hit)", async () => {
    const uri = "/Missions/Private/Layers/secret.png";
    // Authorized user (populates cache) -> 204
    const allowDeps = makeDeps({ allowedMissions: new Set(["Public", "Private"]) });
    expect(
      await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": uri }), allowDeps)
    ).toBe(204);

    // Unauthorized user requesting the same cached URI -> 403
    const denyDeps = makeDeps({ allowedMissions: new Set(["Public"]) });
    expect(
      await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": uri }), denyDeps)
    ).toBe(403);

    // Bare /Missions/ without folder -> 403
    expect(
      await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": "/Missions/" }), allowDeps)
    ).toBe(403);
  });

  test("enforces ROOT_PATH prefix and rejects malformed/encoded traversal URIs", async () => {
    const deps = makeDeps({ rootPath: "/mmgis" });
    expect(
      await evaluateNginxAuthRequest(
        makeReq({ "X-Original-URI": "/mmgis/Missions/Public/a.png" }),
        deps
      )
    ).toBe(204);
    expect(
      await evaluateNginxAuthRequest(
        makeReq({ "X-Original-URI": "/Missions/Public/a.png" }),
        deps
      )
    ).toBe(403);
    expect(normalizeNginxAuthPath("/Missions/Public/%00evil.png")).toBeNull();
    expect(
      await evaluateNginxAuthRequest(
        makeReq({ "X-Original-URI": "/mmgis/Missions/Public/../Private/a.png" }),
        deps
      )
    ).toBe(403);
  });

  test("enforces mission scoping, >1000-param parsing, and indirect-GDAL rejection on /titiler/*", async () => {
    const deps = makeDeps({ allowedMissions: new Set(["Public"]) });

    // Allowed public mission COG
    expect(
      await evaluateNginxAuthRequest(
        makeReq({
          "X-Original-URI": "/titiler/cog/tiles/1/2/3.png?url=/Missions/Public/dem.tif",
        }),
        deps
      )
    ).toBe(204);

    // Private mission COG (absolute, relative, and >1000-& padded) -> 403
    for (const uri of [
      "/titiler/cog/tiles/1/2/3.png?url=/Missions/Private/dem.tif",
      "/titiler/cog/tiles/1/2/3.png?url=../../Missions/Private/dem.tif",
      `/titiler/cog/tiles/1/2/3.png?${"&".repeat(1200)}url=/Missions/Private/dem.tif`,
      "/titiler/cog/tiles/1/2/3.png?url=/Missions/Public/a.tif&url=/Missions/Private/b.tif",
      "/titiler/cog/tiles/1/2/3.png?url=file:///etc/passwd",
      "/titiler/cog/tiles/1/2/3.png?url=/vsicurl_streaming/file:///Missions/Private/a.tif",
      "/titiler/cog/tiles/1/2/3.png?url=/Missions/Public/evil.vrt",
      "/titiler/cog/tiles/1/2/3.png?url=/Missions/Public/evil.xml",
      "/titiler/cog/tiles/1/2/3.png?url=/Missions/Public/stac.json",
    ]) {
      expect(
        await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": uri }), deps)
      ).toBe(403);
    }

    // Renamed VRT file on disk (magic-byte sniffing) -> 403
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mmgis-nginx-auth-"));
    try {
      const pubDir = path.join(tmpDir, "Public");
      fs.mkdirSync(pubDir, { recursive: true });
      fs.writeFileSync(
        path.join(pubDir, "fake.tif"),
        "<VRTDataset><SourceFilename>/Missions/Private/x.tif</SourceFilename></VRTDataset>"
      );
      expect(
        await evaluateNginxAuthRequest(
          makeReq({
            "X-Original-URI": "/titiler/cog/info?url=/Missions/Public/fake.tif",
          }),
          makeDeps({ allowedMissions: new Set(["Public"]), missionsRootDir: tmpDir })
        )
      ).toBe(403);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("restricts /titiler/cog/stac, /titiler/stac, and /titiler/mosaicjson to superadmins", async () => {
    const nonSuperDeps = makeDeps({
      principal: { authenticated: true, kind: "user", superadmin: false },
    });
    const superDeps = makeDeps({
      principal: { authenticated: true, kind: "user", superadmin: true },
    });

    for (const uri of [
      "/titiler/cog/stac/info",
      "/titiler/stac",
      "/titiler/stac/info",
      "/titiler/mosaicjson",
      "/titiler/mosaicjson/tiles/1/2/3.png",
    ]) {
      expect(
        await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": uri }), nonSuperDeps)
      ).toBe(403);
      expect(
        await evaluateNginxAuthRequest(makeReq({ "X-Original-URI": uri }), superDeps)
      ).toBe(204);
    }
  });

  test("Nginx templates gate /Missions and TiTiler with auth_request and bypass cache on _time_", () => {
    const defaultTpl = fs.readFileSync(
      path.join(__dirname, "../../nginx/default.conf.template"),
      "utf8"
    );
    const httpsTpl = fs.readFileSync(
      path.join(__dirname, "../../nginx/https.conf.template"),
      "utf8"
    );

    expect(defaultTpl).toContain("map $request_uri $mmgis_no_cache");
    expect(defaultTpl).toContain("~*_time_ 1;");

    for (const tpl of [defaultTpl, httpsTpl]) {
      expect(tpl).toContain("location ~* /_internal/");
      expect(tpl).toContain("auth_request /_mmgis_auth;");
      expect(tpl).toContain("proxy_cache_bypass $mmgis_no_cache;");
      expect(tpl).toContain("proxy_no_cache $mmgis_no_cache;");
    }
  });
});
