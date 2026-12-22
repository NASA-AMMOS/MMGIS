const { test, expect } = require("@playwright/test");
const http = require("http");
const express = require("express");
const mcpPolicy = require("../policy");
const { buildToolDefinitions, assertToolDeclarations } = require("../tools");
const { createMcpRouter } = require("../routes/mcp");

function makeFakeConfigRouter() {
  const r = express.Router();
  const state = {
    missions: ["Alpha", "Beta"],
    versions: { Alpha: 3, Beta: 1 },
    configs: {
      Alpha: {
        msv: { mission: "Alpha" },
        look: { missionname: "Alpha Mission" },
        tools: [{ name: "Layers", on: true }],
        layers: [
          {
            name: "Imagery",
            uuid: "hdr-1",
            type: "header",
            visibility: true,
            sublayers: [
              { name: "HiRISE", uuid: "lyr-1", type: "tile", visibility: true, url: "tiles/hirise" },
            ],
          },
          { name: "Rover Path", uuid: "lyr-2", type: "vector", visibility: false, url: "vec/path.geojson" },
        ],
      },
      Beta: { msv: { mission: "Beta" }, layers: [] },
    },
    upserts: [],
    created: [],
    renames: [],
    clones: [],
    destroys: [],
    finishEvents: 0,
  };

  r.get("/missions", (_req, res) => {
    res.json({ status: "success", missions: state.missions.slice() });
  });
  r.get("/get", (req, res) => {
    const m = req.query.mission;
    if (!state.configs[m]) {
      return res.status(404).json({ status: "failure", message: "Mission not found" });
    }
    if (req.query.full === "true") {
      return res.json({
        status: "success",
        mission: m,
        version: state.versions[m] || 1,
        config: state.configs[m],
      });
    }
    res.json(state.configs[m]);
  });
  r.get("/versions", (req, res) => {
    res.json({ status: "success", versions: [{ version: 1, mission: req.query.mission }] });
  });
  r.post("/validate", (req, res) => {
    res.json({ status: "success", valid: Boolean(req.body && req.body.config) });
  });
  r.post("/upsert", (req, res) => {
    res.on("finish", () => {
      state.finishEvents += 1;
    });
    state.upserts.push(req.body);
    if (req.body.config) state.configs[req.body.mission] = req.body.config;
    state.versions[req.body.mission] = (state.versions[req.body.mission] || 1) + 1;
    res.json({ status: "success", mission: req.body.mission, version: state.versions[req.body.mission] });
  });
  r.post("/add", (req, res) => {
    state.created.push(req.body.mission);
    state.missions.push(req.body.mission);
    res.json({ status: "success", mission: req.body.mission });
  });
  r.post("/rename", (req, res) => {
    res.on("finish", () => {
      state.finishEvents += 1;
    });
    state.renames.push(req.body);
    res.json({ status: "success", mission: req.body.mission, newName: req.body.newName });
  });
  r.post("/clone", (req, res) => {
    state.clones.push(req.body);
    res.json({ status: "success", existingMission: req.body.existingMission, cloneMission: req.body.cloneMission });
  });
  r.post("/destroy", (req, res) => {
    res.on("finish", () => {
      state.finishEvents += 1;
    });
    state.destroys.push(req.body);
    res.json({ status: "success", mission: req.body.mission });
  });

  return { router: r, state };
}

async function startMcpTestServer({ principal, reqDecorator, cfg, configRouter, routers, validateConfig }) {
  const app = express();
  app.use((req, _res, next) => {
    req.principal = typeof principal === "function" ? principal(req) : principal;
    if (reqDecorator) reqDecorator(req);
    next();
  });
  app.use(
    "/api/mcp",
    createMcpRouter({
      config: cfg,
      configRouter,
      routers,
      validateConfig,
      disableRateLimit: true,
    })
  );
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function mcpPost(baseUrl, rpcBody, headers = {}) {
  const res = await fetch(`${baseUrl}/api/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(rpcBody),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    json = text;
  }
  return { status: res.status, headers: res.headers, body: json };
}

const SUPERADMIN_PRINCIPAL = {
  kind: "user",
  authenticated: true,
  userId: 1,
  username: "admin",
  bindings: [{ role: "superadmin", scope: "global" }],
};

const MISSION_ADMIN_PRINCIPAL = {
  kind: "external",
  authenticated: true,
  userId: null,
  provider: "proxy",
  subject: "alice",
  bindings: [{ role: "mission_admin", scope: "mission:Alpha" }],
};

test.describe("MMGIS MCP policy & tool declarations", { tag: "@unit" }, () => {
  test("defaults are disabled and read-only", () => {
    const cfg = mcpPolicy.config({});
    expect(cfg.enabled).toBe(false);
    expect(cfg.readOnly).toBe(true);
    expect(cfg.allowedCapabilities).toEqual(["site.view", "mission.view"]);
    expect(cfg.allowedMissions).toBeNull();
  });

  test("validate rejects unknown capabilities when enabled", () => {
    const errs = mcpPolicy.validate({
      MCP_ENABLED: "true",
      MCP_ALLOWED_CAPABILITIES: '["mission.view","not.a.capability"]',
    });
    expect(errs.length).toBe(1);
    expect(errs[0]).toMatch(/not\.a\.capability/);
  });

  test("validate rejects insecure MCP env configs (anonymous/unknown providers, malformed JSON arrays, huge body/rate limits)", () => {
    expect(
      mcpPolicy.validate({
        MCP_ENABLED: "true",
        MCP_ALLOWED_AUTH_PROVIDERS: "oidc",
        MCP_MAX_BODY_SIZE: "2mb",
        MCP_RATE_LIMIT_MAX: "120",
      })
    ).toEqual([]);

    expect(
      mcpPolicy
        .validate({ MCP_ENABLED: "true", MCP_ALLOWED_AUTH_PROVIDERS: "anonymous" })
        .some((e) => /anonymous/.test(e))
    ).toBe(true);
    expect(
      mcpPolicy
        .validate({ MCP_ENABLED: "true", MCP_ALLOWED_AUTH_PROVIDERS: "oidc_typo" })
        .some((e) => /oidc_typo/.test(e))
    ).toBe(true);
    expect(
      mcpPolicy
        .validate({ MCP_ENABLED: "true", MCP_ALLOWED_MISSIONS: "[MarsDemo]" })
        .some((e) => /MCP_ALLOWED_MISSIONS/.test(e))
    ).toBe(true);
    expect(
      mcpPolicy
        .validate({ MCP_ENABLED: "true", MCP_MAX_BODY_SIZE: "100gb" })
        .some((e) => /10mb/.test(e))
    ).toBe(true);
    expect(
      mcpPolicy
        .validate({ MCP_ENABLED: "true", MCP_RATE_LIMIT_MAX: "abc" })
        .some((e) => /MCP_RATE_LIMIT_MAX/.test(e))
    ).toBe(true);
    expect(mcpPolicy.warnings({ MCP_ENABLED: "true", TRUST_PROXY: "false" }).length).toBe(1);
    expect(
      mcpPolicy.warnings({
        MCP_ENABLED: "true",
        MCP_ALLOWED_AUTH_PROVIDERS: "oidc",
        TRUST_PROXY: "false",
      })
    ).toEqual([]);
  });

  test("all registered MCP tools declare valid MMGIS capabilities", async () => {
    const { z } = await import("zod");
    const tools = buildToolDefinitions(z);
    expect(tools.length).toBeGreaterThanOrEqual(10);
    expect(() => assertToolDeclarations(tools)).not.toThrow();
  });
});

test.describe("MMGIS /api/mcp Streamable HTTP endpoint", { tag: "@unit" }, () => {
  const prevSiteAccess = process.env.SITE_ACCESS;
  test.beforeEach(() => {
    process.env.SITE_ACCESS = "required";
  });
  test.afterEach(() => {
    if (prevSiteAccess === undefined) delete process.env.SITE_ACCESS;
    else process.env.SITE_ACCESS = prevSiteAccess;
  });

  test("returns 401 JSON with WWW-Authenticate for unauthenticated or invalid_token callers", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: { kind: "invalid_token", authenticated: false, bindings: [] },
      cfg: mcpPolicy.config({ MCP_ENABLED: "true" }),
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/Bearer/);
      expect(res.body.error.code).toBe(-32001);
    } finally {
      await srv.close();
    }
  });

  test("rejects disallowed cross-origin Origin headers with 403", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({ MCP_ENABLED: "true" }),
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(
        srv.baseUrl,
        { jsonrpc: "2.0", id: 1, method: "tools/list" },
        { Origin: "https://evil.example.org" }
      );
      expect(res.status).toBe(403);
    } finally {
      await srv.close();
    }
  });

  test("returns 405 on GET and DELETE (stateless Streamable HTTP)", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({ MCP_ENABLED: "true" }),
      configRouter: fake.router,
    });
    try {
      const getRes = await fetch(`${srv.baseUrl}/api/mcp`);
      const delRes = await fetch(`${srv.baseUrl}/api/mcp`, { method: "DELETE" });
      expect(getRes.status).toBe(405);
      expect(delRes.status).toBe(405);
    } finally {
      await srv.close();
    }
  });

  test("MCP_READ_ONLY=true hides all mutating tools even for a SuperAdmin", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "true" }),
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      expect(res.status).toBe(200);
      const names = res.body.result.tools.map((t) => t.name);
      expect(names).toContain("list_missions");
      expect(names).toContain("get_mission_config");
      expect(names).toContain("validate_mission_config");
      expect(names).not.toContain("upsert_mission_config");
      expect(names).not.toContain("add_layer");
      expect(names).not.toContain("create_mission");
      expect(names).not.toContain("destroy_mission");
    } finally {
      await srv.close();
    }
  });

  test("MCP_ALLOWED_MISSIONS filters list_missions and blocks reads on unlisted missions", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "true",
        MCP_ALLOWED_MISSIONS: '["Alpha"]',
      }),
      configRouter: fake.router,
    });
    try {
      const listRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_missions", arguments: {} },
      });
      expect(listRes.status).toBe(200);
      const listPayload = JSON.parse(listRes.body.result.content[0].text);
      expect(listPayload.missions).toEqual(["Alpha"]);

      const deniedRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "get_mission_config", arguments: { mission: "Beta" } },
      });
      expect(deniedRes.body.result.isError).toBe(true);
      const deniedPayload = JSON.parse(deniedRes.body.result.content[0].text);
      expect(deniedPayload.code).toBe("mcp_mission_denied");

      const okRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_mission_config", arguments: { mission: "Alpha" } },
      });
      expect(okRes.body.result.isError).toBe(false);
      const okPayload = JSON.parse(okRes.body.result.content[0].text);
      expect(okPayload.msv.mission).toBe("Alpha");
    } finally {
      await srv.close();
    }
  });

  test("upsert_mission_config validates config before calling /upsert and blocks invalid configs", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: MISSION_ADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "false" }),
      configRouter: fake.router,
      validateConfig: (c) =>
        c && c.msv ? { valid: true, errors: [] } : { valid: false, errors: ["missing msv"] },
    });
    try {
      const bad = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: { mission: "Alpha", config: { layers: [] } },
        },
      });
      expect(bad.body.result.isError).toBe(true);
      expect(fake.state.upserts.length).toBe(0);

      const good = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Alpha",
            config: { msv: { mission: "Alpha" }, layers: [] },
          },
        },
      });
      expect(good.body.result.isError).toBe(false);
      expect(fake.state.upserts.length).toBe(1);
    } finally {
      await srv.close();
    }
  });

  test("SuperAdmin lifecycle tools only appear when explicitly allowed AND caller is SuperAdmin", async () => {
    const fake = makeFakeConfigRouter();
    const cfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "false",
      MCP_ALLOWED_CAPABILITIES:
        '["site.view","mission.view","mission.config.edit","mission.create","mission.manage"]',
    });

    const srvProxy = await startMcpTestServer({
      principal: MISSION_ADMIN_PRINCIPAL,
      cfg,
      configRouter: fake.router,
    });
    try {
      const proxyTools = await mcpPost(srvProxy.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      const names = proxyTools.body.result.tools.map((t) => t.name);
      expect(names).toContain("upsert_mission_config");
      expect(names).not.toContain("create_mission");
      expect(names).not.toContain("destroy_mission");
    } finally {
      await srvProxy.close();
    }

    const srvSuper = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg,
      configRouter: fake.router,
    });
    try {
      const superTools = await mcpPost(srvSuper.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      });
      const names = superTools.body.result.tools.map((t) => t.name);
      expect(names).toContain("create_mission");
      expect(names).toContain("rename_mission");
      expect(names).not.toContain("destroy_mission");
    } finally {
      await srvSuper.close();
    }
  });

  test("MCP_ALLOWED_AUTH_PROVIDERS locks /api/mcp to listed auth sources and rejects cookies/LTTs/others with 401", async () => {
    const fake = makeFakeConfigRouter();
    const oidcOnlyCfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "true",
      MCP_ALLOWED_AUTH_PROVIDERS: '["oidc"]',
    });

    // Browser session cookie (kind: "user", no req.identity) must be rejected with 401
    const srvSession = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: oidcOnlyCfg,
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srvSession.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      });
      expect(res.status).toBe(401);
      expect(res.body.error.message).toMatch(/MCP_ALLOWED_AUTH_PROVIDERS/);
    } finally {
      await srvSession.close();
    }

    // Long-Term Token must be rejected with 401
    const srvLtt = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      reqDecorator: (req) => {
        req.isLongTermToken = true;
      },
      cfg: oidcOnlyCfg,
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srvLtt.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      });
      expect(res.status).toBe(401);
    } finally {
      await srvLtt.close();
    }

    // Proxy header auth must be rejected with 401 when only oidc is allowed
    const srvProxy = await startMcpTestServer({
      principal: MISSION_ADMIN_PRINCIPAL,
      reqDecorator: (req) => {
        req.identity = { provider: "proxy", subject: "alice" };
      },
      cfg: oidcOnlyCfg,
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srvProxy.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/list",
      });
      expect(res.status).toBe(401);
    } finally {
      await srvProxy.close();
    }

    // OIDC Bearer JWT (req.identity.provider === "oidc") must succeed
    const srvOidc = await startMcpTestServer({
      principal: { ...SUPERADMIN_PRINCIPAL, provider: "oidc", subject: "sam-1" },
      reqDecorator: (req) => {
        req.identity = { provider: "oidc", subject: "sam-1", fromBearer: true };
      },
      cfg: oidcOnlyCfg,
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srvOidc.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list",
      });
      expect(res.status).toBe(200);
      expect(res.body.result.tools.map((t) => t.name)).toContain("list_missions");
    } finally {
      await srvOidc.close();
    }

    // Combined proxy+session principal must be rejected when only ["proxy"] is allowed
    const proxyOnlyCfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "true",
      MCP_ALLOWED_AUTH_PROVIDERS: '["proxy"]',
    });
    const srvCombined = await startMcpTestServer({
      principal: { ...SUPERADMIN_PRINCIPAL, authSource: "proxy+session" },
      reqDecorator: (req) => {
        req.identity = { provider: "proxy", subject: "alice" };
      },
      cfg: proxyOnlyCfg,
      configRouter: fake.router,
    });
    try {
      const res = await mcpPost(srvCombined.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/list",
      });
      expect(res.status).toBe(401);
    } finally {
      await srvCombined.close();
    }
  });

  test("AI ergonomics tools: whoami, get_mission_summary, list_layers, get_layer, and annotations", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: { ...MISSION_ADMIN_PRINCIPAL, authSource: "oidc", provider: "oidc" },
      cfg: mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "true" }),
      configRouter: fake.router,
    });
    try {
      const listRes = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list" });
      const byName = Object.fromEntries(listRes.body.result.tools.map((t) => [t.name, t]));
      expect(byName.whoami.annotations.readOnlyHint).toBe(true);
      expect(byName.list_layers.annotations.readOnlyHint).toBe(true);

      const whoamiRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      });
      const whoami = JSON.parse(whoamiRes.body.result.content[0].text);
      expect(whoami.identity.authSource).toBe("oidc");
      expect(whoami.mcpCeiling.readOnly).toBe(true);

      const summaryRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_mission_summary", arguments: { mission: "Alpha" } },
      });
      const summary = JSON.parse(summaryRes.body.result.content[0].text);
      expect(summary.version).toBe(3);
      expect(summary.totalLayers).toBe(3);
      expect(summary.layerCountsByType.tile).toBe(1);

      const layersRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "list_layers", arguments: { mission: "Alpha", type: "tile" } },
      });
      const layers = JSON.parse(layersRes.body.result.content[0].text);
      expect(layers.count).toBe(1);
      expect(layers.layers[0]).toMatchObject({ uuid: "lyr-1", path: "Imagery" });

      const layerRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "get_layer", arguments: { mission: "Alpha", layerUUID: "lyr-1" } },
      });
      const layer = JSON.parse(layerRes.body.result.content[0].text);
      expect(layer.layer.name).toBe("HiRISE");
      expect(layer.path).toBe("Imagery");
    } finally {
      await srv.close();
    }
  });

  test("P0/P1 safety: res.on('finish'), rename newName, clone hasPaths string, destination mission ceiling, expectedVersion 409, destroy confirmMission, and body limit", async () => {
    const fake = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          '["site.view","mission.view","mission.config.edit","mission.layer.edit","mission.create","mission.manage"]',
        MCP_ALLOWED_MISSIONS: '["Alpha"]',
        MCP_MAX_BODY_SIZE: "4kb",
      }),
      configRouter: fake.router,
      validateConfig: () => ({ valid: true, errors: [] }),
    });
    try {
      // expectedVersion conflict -> 409
      const conflictRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Alpha",
            config: { msv: { mission: "Alpha" }, layers: [] },
            expectedVersion: 99,
          },
        },
      });
      expect(conflictRes.body.result.isError).toBe(true);
      expect(JSON.parse(conflictRes.body.result.content[0].text).code).toBe("version_conflict");

      // msv.missionFolderName outside MCP_ALLOWED_MISSIONS -> 403
      const folderRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Alpha",
            config: { msv: { mission: "Alpha", missionFolderName: "Beta" }, layers: [] },
          },
        },
      });
      expect(folderRes.body.result.isError).toBe(true);
      expect(JSON.parse(folderRes.body.result.content[0].text).code).toBe("mcp_mission_denied");

      // upsert dryRun does not mutate state
      const dryRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Alpha",
            config: { msv: { mission: "Alpha" }, layers: [] },
            expectedVersion: 3,
            dryRun: true,
          },
        },
      });
      expect(dryRes.body.result.isError).toBe(false);
      expect(JSON.parse(dryRes.body.result.content[0].text).dryRun).toBe(true);
      expect(fake.state.upserts.length).toBe(0);

      // real upsert fires res.on('finish') without crashing
      const upsertRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Alpha",
            config: { msv: { mission: "Alpha" }, layers: [] },
            expectedVersion: 3,
          },
        },
      });
      expect(upsertRes.body.result.isError).toBe(false);
      expect(fake.state.finishEvents).toBeGreaterThanOrEqual(1);

      // clone_mission must NOT be exposed in MCP
      const listed = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/list",
        params: {},
      });
      const listedNames = listed.body.result.tools.map((t) => t.name);
      expect(listedNames).not.toContain("clone_mission");

      // rename_mission destination blocked by MCP_ALLOWED_MISSIONS
      const renameDenied = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "rename_mission",
          arguments: { mission: "Alpha", newMission: "Secret" },
        },
      });
      expect(renameDenied.body.result.isError).toBe(true);
      expect(JSON.parse(renameDenied.body.result.content[0].text).code).toBe("mcp_mission_denied");

      // rename_mission sends newName (not newMission)
      const renameOk = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "rename_mission",
          arguments: { mission: "Alpha", newMission: "Alpha" },
        },
      });
      expect(renameOk.body.result.isError).toBe(false);
      expect(fake.state.renames[0].newName).toBe("Alpha");

      // update_initial_view supports dryRun + expectedVersion + returns structured version
      const viewDry = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 71,
        method: "tools/call",
        params: {
          name: "update_initial_view",
          arguments: {
            mission: "Alpha",
            latitude: 18.38,
            longitude: 77.58,
            zoom: 12,
            expectedVersion: 4,
            dryRun: true,
          },
        },
      });
      expect(viewDry.body.result.isError).toBe(false);
      const viewDryBody = JSON.parse(viewDry.body.result.content[0].text);
      expect(viewDryBody.dryRun).toBe(true);
      expect(viewDryBody.after).toEqual(["18.38", "77.58", "12"]);

      // get_layer accepts uuid alias (returns 404 cleanly after layers cleared)
      const layerByUuid = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 72,
        method: "tools/call",
        params: {
          name: "get_layer",
          arguments: { mission: "Alpha", uuid: "u-dem" },
        },
      });
      expect(layerByUuid.body.result.isError).toBe(true);
      expect(JSON.parse(layerByUuid.body.result.content[0].text).message).toContain("u-dem");

      // destroy_mission is intentionally excluded from MCP even for SuperAdmin
      const destroyBad = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "destroy_mission",
          arguments: { mission: "Alpha" },
        },
      });
      expect(destroyBad.body.error || destroyBad.body.result?.isError).toBeTruthy();
      expect(fake.state.destroys.length).toBe(0);

      // Oversized payload rejected with 413
      const bigRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "validate_mission_config",
          arguments: { config: { pad: "x".repeat(6000) } },
        },
      });
      expect(bigRes.status).toBe(413);
    } finally {
      await srv.close();
    }
  });

  test("Pattern A plugin discovery exposes Geodatasets and Access read-only tools", async () => {
    const fakeConfig = makeFakeConfigRouter();
    const fakeGeodatasets = express.Router();
    fakeGeodatasets.post("/entries", (_req, res) => {
      res.json({
        status: "success",
        body: {
          entries: [
            { name: "mars_waypoints", filename: "wp.geojson", num_features: 42, occurrences: { Alpha: [] } },
            { name: "lunar_craters", filename: "craters.geojson", num_features: 100, occurrences: {} },
          ],
        },
      });
    });

    const fakeAccess = express.Router();
    fakeAccess.get("/roles", (_req, res) => {
      res.json({ status: "success", body: { roles: ["superadmin", "mission_admin", "viewer"] } });
    });
    fakeAccess.get("/bindings", (_req, res) => {
      res.json({
        status: "success",
        body: [
          { id: 1, role: "mission_admin", scope_type: "mission", scope_value: "Alpha", subject_type: "group", subject_id: "g1" },
          { id: 2, role: "mission_admin", scope_type: "mission", scope_value: "Beta", subject_type: "group", subject_id: "g2" },
          { id: 3, role: "superadmin", scope_type: "global", scope_value: null, subject_type: "user", subject_id: "1" },
        ],
      });
    });

    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "true",
        MCP_ALLOWED_CAPABILITIES: '["site.view","mission.view","data.geodatasets.read","groups.manage"]',
      }),
      configRouter: fakeConfig.router,
      routers: { geodatasets: fakeGeodatasets, access: fakeAccess },
    });
    try {
      const listRes = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list" });
      const names = listRes.body.result.tools.map((t) => t.name);
      expect(names).toContain("list_geodatasets");
      expect(names).toContain("list_access_roles");
      expect(names).toContain("list_access_groups");
      expect(names).toContain("list_access_bindings");

      const gdRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_geodatasets", arguments: { query: "mars" } },
      });
      const gd = JSON.parse(gdRes.body.result.content[0].text);
      expect(gd.count).toBe(1);
      expect(gd.entries[0]).toMatchObject({ name: "mars_waypoints", url: "geodatasets:mars_waypoints" });

      const bindRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_access_bindings", arguments: { mission: "Alpha" } },
      });
      const bindings = JSON.parse(bindRes.body.result.content[0].text);
      expect(bindings.count).toBe(2);
      expect(bindings.bindings.map((b) => b.id)).toEqual([1, 3]);
    } finally {
      await srv.close();
    }
  });

  test("normalizes empty geodatasets, hides list_mission_versions from viewers, and errors on missing missions", async () => {
    const fakeConfig = express.Router();
    fakeConfig.get("/get", (req, res) => {
      res.json({ status: "failure", message: `Mission '${req.query.mission}' not found.` });
    });
    const fakeGeodatasets = express.Router();
    fakeGeodatasets.post("/entries", (_req, res) => {
      // Legacy MMGIS empty-table response
      res.json({ status: "failure" });
    });

    const viewer = {
      authenticated: true,
      authSource: "oidc",
      userId: 5,
      username: "bob-viewer",
      isSuperAdmin: false,
      groups: ["mmgis-viewers"],
      grants: [
        { role: "viewer", scope: "global", capabilities: ["site.view", "mission.view", "data.geodatasets.read"] },
      ],
    };
    const srv = await startMcpTestServer({
      principal: viewer,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "true",
        MCP_ALLOWED_CAPABILITIES: '["site.view","mission.view","data.geodatasets.read"]',
      }),
      configRouter: fakeConfig,
      routers: { config: fakeConfig, geodatasets: fakeGeodatasets },
    });
    try {
      const listRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      const names = listRes.body.result.tools.map((t) => t.name);
      expect(names).not.toContain("list_mission_versions");
      expect(names).not.toContain("clone_mission");

      const gdRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_geodatasets", arguments: {} },
      });
      expect(gdRes.body.result.isError).toBe(false);
      expect(JSON.parse(gdRes.body.result.content[0].text)).toEqual({
        status: "success",
        count: 0,
        entries: [],
      });

      const sumRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_mission_summary", arguments: { mission: "DoesNotExist" } },
      });
      expect(sumRes.body.result.isError).toBe(true);

      const layersRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "list_layers", arguments: { mission: "DoesNotExist" } },
      });
      expect(layersRes.body.result.isError).toBe(true);

      // describe_config_options: index mode, mission tab, plugin metaconfig, query, and 404
      const idxRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "describe_config_options", arguments: {} },
      });
      expect(idxRes.body.result.isError).toBe(false);
      const idx = JSON.parse(idxRes.body.result.content[0].text);
      const secNames = idx.sections.map((s) => s.section);
      expect(secNames).toContain("home");
      expect(secNames).toContain("ui");
      expect(secNames).toContain("tool:Layers");
      expect(secNames).toContain("attachment:Labels");
      expect(secNames).toContain("layertypes");

      const homeRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "describe_config_options", arguments: { section: "home" } },
      });
      const home = JSON.parse(homeRes.body.result.content[0].text);
      expect(home.compact).toBe(true);
      expect(typeof home.hint).toBe("string");
      expect(home.options.some((o) => o.field === "look.card.status")).toBe(true);
      expect(home.options.every((o) => o.description === undefined)).toBe(true);

      // Compact vs. full mode on large layertype:vector section
      const vecCompactRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 61,
        method: "tools/call",
        params: { name: "describe_config_options", arguments: { section: "layertype:vector" } },
      });
      const vecCompactText = vecCompactRes.body.result.content[0].text;
      const vecCompact = JSON.parse(vecCompactText);
      expect(vecCompact.compact).toBe(true);
      expect(vecCompact.options.every((o) => o.description === undefined)).toBe(true);
      expect(
        vecCompact.options
          .flatMap((o) => o.itemFields || [])
          .every((f) => f.description === undefined)
      ).toBe(true);

      const vecFullRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 62,
        method: "tools/call",
        params: {
          name: "describe_config_options",
          arguments: { section: "layertype:vector", compact: false },
        },
      });
      const vecFullText = vecFullRes.body.result.content[0].text;
      const vecFull = JSON.parse(vecFullText);
      expect(vecFull.compact).toBe(false);
      expect(vecFull.hint).toBeUndefined();
      expect(vecFull.options.some((o) => typeof o.description === "string" && o.description.length > 0)).toBe(true);
      expect(vecCompactText.length).toBeLessThan(vecFullText.length);

      // Query defaults to full details, unless compact: true is explicitly passed
      const qRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "describe_config_options", arguments: { query: "expanded" } },
      });
      const qBody = JSON.parse(qRes.body.result.content[0].text);
      expect(qBody.compact).toBe(false);
      expect(qBody.options.some((o) => o.section === "tool:Layers")).toBe(true);
      expect(qBody.options.some((o) => typeof o.description === "string" && o.description.length > 0)).toBe(true);

      const qCompactRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 71,
        method: "tools/call",
        params: {
          name: "describe_config_options",
          arguments: { query: "expanded", compact: true },
        },
      });
      const qCompact = JSON.parse(qCompactRes.body.result.content[0].text);
      expect(qCompact.compact).toBe(true);
      expect(qCompact.options.some((o) => o.section === "tool:Layers")).toBe(true);
      expect(qCompact.options.every((o) => o.description === undefined)).toBe(true);

      const badSec = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "describe_config_options", arguments: { section: "nonexistent" } },
      });
      expect(badSec.body.result.isError).toBe(true);

      // Per-layertype section + appliesTo metadata
      const ltSection = idx.sections.find((s) => s.section.startsWith("layertype:"));
      if (ltSection) {
        expect(ltSection.appliesTo).toBe("layer");
      }
      const homeMeta = idx.sections.find((s) => s.section === "home");
      expect(homeMeta.appliesTo).toBe("mission");
    } finally {
      await srv.close();
    }
  });

  test("Pattern A plugin discovery exposes Datasets, Stac, Geodatasets inspect, GeneralOptions, and Utils tools @unit", async () => {
    const fakeDatasets = express.Router();
    fakeDatasets.post("/entries", (_req, res) =>
      res.json({ status: "success", body: { entries: [{ name: "chemcam_pts", updated: "2026-01-01" }] } })
    );
    fakeDatasets.post("/get", (req, res) =>
      res.json({ status: "success", body: [{ queries: JSON.parse(req.body.queries), results: [{ id: 1, sol: "100" }] }] })
    );

    const fakeStac = express.Router();
    fakeStac.get("/collections", (_req, res) =>
      res.json({ status: "success", body: { collections: [{ id: "hirise-mosaic", title: "HiRISE Mosaic" }] } })
    );

    const fakeGeodatasets = express.Router();
    fakeGeodatasets.get("/schema", (req, res) =>
      res.json({
        status: "success",
        schema: { sol: { type: "number" } },
        field_stats: { [req.query.layers]: { sol: { min: 1, max: 500 } } },
      })
    );
    fakeGeodatasets.get("/get", (_req, res) =>
      res.json({ type: "FeatureCollection", features: [{ type: "Feature", properties: { sol: 42 } }] })
    );

    const fakeConfig = express.Router();
    let storedOpts = { siteTitle: "Mars Ops" };
    fakeConfig.get("/getGeneralOptions", (_req, res) =>
      res.json({ status: "success", options: storedOpts })
    );
    fakeConfig.post("/updateGeneralOptions", (req, res) => {
      storedOpts = req.body.options;
      res.json({ status: "success" });
    });

    const fakeUtils = express.Router();
    fakeUtils.get("/healthcheck", (_req, res) => res.send("Alive and Well!"));
    fakeUtils.get("/proj42wkt", (req, res) => res.send(`WKT(${req.query.proj4})`));

    const prevStac = process.env.WITH_STAC;
    process.env.WITH_STAC = "true";

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          "site.view,mission.view,data.datasets.read,data.stac.read,data.geodatasets.read,options.manage",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter: fakeConfig,
      routers: {
        datasets: fakeDatasets,
        stac: fakeStac,
        geodatasets: fakeGeodatasets,
        utils: fakeUtils,
      },
    });

    try {
      const listRes = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const names = listRes.body.result.tools.map((t) => t.name);
      for (const expected of [
        "list_datasets",
        "search_dataset",
        "list_stac_collections",
        "inspect_geodataset",
        "get_general_options",
        "update_general_options",
        "healthcheck",
        "query_tileset_times",
        "get_elevation_profile",
        "get_raster_bands",
        "get_raster_minmax",
        "spice_ll2aerll",
        "spice_ll2aerll_bulk",
        "spice_chronice",
        "proj4_to_wkt",
      ]) {
        expect(names).toContain(expected);
      }

      const dsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_datasets", arguments: {} },
      });
      expect(JSON.parse(dsRes.body.result.content[0].text).count).toBe(1);

      const stacRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_stac_collections", arguments: {} },
      });
      expect(JSON.parse(stacRes.body.result.content[0].text).collections[0].id).toBe("hirise-mosaic");

      const geoRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "inspect_geodataset", arguments: { name: "rovers", sampleLimit: 2 } },
      });
      const geo = JSON.parse(geoRes.body.result.content[0].text);
      expect(geo.schema.sol.type).toBe("number");
      expect(geo.sampleCount).toBe(1);

      const optDry = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "update_general_options", arguments: { options: { siteTitle: "Moon Ops" }, dryRun: true } },
      });
      expect(JSON.parse(optDry.body.result.content[0].text).dryRun).toBe(true);
      expect(storedOpts.siteTitle).toBe("Mars Ops");

      await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "update_general_options", arguments: { options: { siteTitle: "Moon Ops" } } },
      });
      const optGet = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "get_general_options", arguments: {} },
      });
      expect(JSON.parse(optGet.body.result.content[0].text).options.siteTitle).toBe("Moon Ops");

      const hcRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "healthcheck", arguments: {} },
      });
      expect(hcRes.body.result.content[0].text).toContain("Alive and Well!");

      const projRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "proj4_to_wkt", arguments: { proj4: "+proj=longlat" } },
      });
      expect(projRes.body.result.content[0].text).toContain("WKT(+proj=longlat)");
    } finally {
      if (prevStac === undefined) delete process.env.WITH_STAC;
      else process.env.WITH_STAC = prevStac;
      await srv.close();
    }
  });

  test("pen-test hardening: rejects JSON-RPC batches, deep nesting, DNS-rebound Origin, PUT/PATCH, SPICE traversal, and ceiling leaks", async () => {
    const datasetsRouter = express.Router();
    datasetsRouter.post("/entries", (_req, res) =>
      res.json({
        status: "success",
        body: {
          entries: [
            { name: "samples", occurrences: { Alpha: [], SecretMission: [{ name: "L1" }] } },
          ],
        },
      })
    );
    const accessRouter = express.Router();
    accessRouter.get("/bindings", (_req, res) =>
      res.json({
        status: "success",
        body: [
          { id: 1, scope_type: "global", role: "viewer", subject_type: "group", subject_id: "1" },
          { id: 2, scope_type: "mission", mission: "Alpha", role: "viewer", subject_type: "group", subject_id: "2" },
          { id: 3, scope_type: "mission", mission: "SecretMission", role: "viewer", subject_type: "group", subject_id: "3" },
        ],
      })
    );
    accessRouter.get("/groups", (_req, res) => res.json({ status: "success", body: [] }));
    const utilsRouter = express.Router();
    utilsRouter.get("/queryTilesetTimes", (_req, res) => res.json({ status: "success", body: { times: [] } }));

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          "site.view,mission.view,mission.config.edit,data.datasets.read,groups.manage",
        MCP_ALLOWED_MISSIONS: "Alpha",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      routers: { datasets: datasetsRouter, access: accessRouter, utils: utilsRouter },
    });
    try {
      // 1. JSON-RPC batch arrays rejected with 400 -32600
      const batchRes = await mcpPost(srv.baseUrl, [
        { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "whoami", arguments: {} } },
        { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "whoami", arguments: {} } },
      ]);
      expect(batchRes.status).toBe(400);
      expect(batchRes.body.error.code).toBe(-32600);

      // 2. Deep JSON nesting (>64) rejected with 400 -32600
      let deep = { leaf: 1 };
      for (let i = 0; i < 70; i++) deep = { a: deep };
      const deepRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "whoami", arguments: deep },
      });
      expect(deepRes.status).toBe(400);
      expect(deepRes.body.error.code).toBe(-32600);

      // 3. DNS rebinding / X-Forwarded-Host Origin bypass rejected with 403
      const rebindRes = await fetch(`${srv.baseUrl}/api/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          origin: "http://evil.example:8888",
          "x-forwarded-host": "evil.example:8888",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/list", params: {} }),
      });
      expect(rebindRes.status).toBe(403);

      // 4. PUT / PATCH return 405 JSON-RPC
      const putRes = await fetch(`${srv.baseUrl}/api/mcp`, { method: "PUT" });
      expect(putRes.status).toBe(405);
      const patchRes = await fetch(`${srv.baseUrl}/api/mcp`, { method: "PATCH" });
      expect(patchRes.status).toBe(405);

      // 5. Utils path tools enforce MCP_ALLOWED_MISSIONS
      const utilDenied = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "query_tileset_times",
          arguments: { path: "/Missions/SecretMission/Layers/_time_/{z}/{x}/{y}.png" },
        },
      });
      expect(utilDenied.body.result.isError).toBe(true);
      expect(JSON.parse(utilDenied.body.result.content[0].text).code).toBe("mcp_mission_denied");

      // 6. SPICE path traversal rejected by Zod schema
      const spiceRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "spice_ll2aerll",
          arguments: { lng: 0, lat: 0, height: 0, target: "../../etc", time: "2025-01-01T00:00:00Z" },
        },
      });
      expect(spiceRes.body.error || spiceRes.body.result?.isError).toBeTruthy();

      // 7. list_datasets filters occurrences by MCP_ALLOWED_MISSIONS
      const dsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "list_datasets", arguments: {} },
      });
      const dsPayload = JSON.parse(dsRes.body.result.content[0].text);
      expect(Object.keys(dsPayload.entries[0].occurrences)).toEqual(["Alpha"]);

      // 8. list_access_bindings filters out SecretMission under MCP_ALLOWED_MISSIONS
      const bindRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "list_access_bindings", arguments: {} },
      });
      const bindPayload = JSON.parse(bindRes.body.result.content[0].text);
      expect(bindPayload.bindings.map((b) => b.id)).toEqual([1, 2]);

      // 9. upsert_mission_config rejects mismatched config.msv.mission
      const mismatchRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: { mission: "Alpha", config: { msv: { mission: "SecretMission" } } },
        },
      });
      expect(mismatchRes.body.result.isError).toBe(true);
      expect(JSON.parse(mismatchRes.body.result.content[0].text).code).toBe("mission_mismatch");
    } finally {
      await srv.close();
    }
  });

  test("Shortener, Geodatasets spatial/QA, and new Utils compute tools work and enforce ceilings", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const utilsRouter = require("../../Utils/routes/utils");

    const fakeShortener = express.Router();
    fakeShortener.post("/shorten", (req, res) =>
      res.json({ status: "success", body: { url: "abc12" } })
    );
    fakeShortener.post("/expand", (req, res) =>
      res.json({ status: "success", body: { url: "https://mmgis.example/?mission=Alpha" } })
    );

    const fakeGeodatasets = express.Router();
    fakeGeodatasets.get("/validate/:name", (req, res) =>
      res.json({
        status: "success",
        body: { name: req.params.name, valid: true, totalFeatures: 12, warnings: [] },
      })
    );

    const tmpMission = "__mcp_test_tiles__";
    const tmpOtherMission = "__mcp_test_other__";
    const tmpDir = path.resolve(__dirname, "../../../../../Missions", tmpMission, "Layers", "tiles");
    const tmpOtherDir = path.resolve(__dirname, "../../../../../Missions", tmpOtherMission, "Layers", "secret_tiles");
    fs.mkdirSync(path.join(tmpDir, "2", "1"), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, "5", "10"), { recursive: true });
    fs.mkdirSync(tmpOtherDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "2", "1", "0.png"), "");
    fs.writeFileSync(path.join(tmpDir, "5", "10", "12.png"), "");
    fs.writeFileSync(path.join(tmpDir, "tilemapresource.xml"), "<TileMap/>");
    const crossLink = path.resolve(__dirname, "../../../../../Missions", tmpMission, "Layers", "cross_link");
    try { fs.unlinkSync(crossLink); } catch (_) { /* ignore */ }
    fs.symlinkSync(tmpOtherDir, crossLink);

    const missionsCache = require("../../../../../API/permissions/missions");
    const { AuthMission } = require("../../../../../API/permissions/models");
    const origFindAll = AuthMission.findAll;
    missionsCache.clear();
    AuthMission.findAll = async () => [
      { name: "Alpha", uuid: "00000000-0000-4000-8000-00000000000a" },
      { name: tmpMission, uuid: "00000000-0000-4000-8000-00000000000b" },
    ];

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_MISSIONS: `Alpha,${tmpMission}`,
        MCP_ALLOWED_CAPABILITIES: "site.view,mission.view,data.geodatasets.read",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      routers: {
        shortener: fakeShortener,
        geodatasets: fakeGeodatasets,
        utils: utilsRouter,
      },
    });
    try {
      const listed = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const names = listed.body.result.tools.map((t) => t.name);
      for (const expected of [
        "shorten_url",
        "expand_url",
        "intersect_geodataset",
        "aggregate_geodataset",
        "search_geodataset",
        "validate_geodataset",
        "transform_coordinates",
        "inspect_raster_metadata",
        "sample_raster_points",
        "inspect_tile_pyramid",
      ]) {
        expect(names).toContain(expected);
      }

      // 1. Live proj4 coordinate transform
      const txRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "transform_coordinates",
          arguments: {
            fromProj: "EPSG:4326",
            toProj: "EPSG:3857",
            points: [[0, 0]],
          },
        },
      });
      expect(txRes.body.result.isError).toBe(false);
      const txBody = JSON.parse(txRes.body.result.content[0].text);
      expect(txBody.body.points[0][0]).toBeCloseTo(0, 4);
      expect(txBody.body.points[0][1]).toBeCloseTo(0, 4);

      // 2. Live inspect_tile_pyramid on temp pyramid
      const tileRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "inspect_tile_pyramid",
          arguments: { path: `/Missions/${tmpMission}/Layers/tiles` },
        },
      });
      expect(tileRes.body.result.isError).toBe(false);
      const tileBody = JSON.parse(tileRes.body.result.content[0].text).body;
      expect(tileBody.zoomLevels).toEqual([2, 5]);
      expect(tileBody.minZoom).toBe(2);
      expect(tileBody.maxNativeZoom).toBe(5);
      expect(tileBody.extensions).toEqual([".png"]);
      expect(tileBody.tmsHint).toBe(true);

      // 2b. Cross-mission symlink is rejected by realpath containment
      const symlinkRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: {
          name: "inspect_tile_pyramid",
          arguments: { path: `/Missions/${tmpMission}/Layers/cross_link` },
        },
      });
      expect(symlinkRes.body.result.isError).toBe(true);
      expect(symlinkRes.body.result.content[0].text).toContain("cross mission boundaries");

      // 2c. Root /Missions path fails closed under MCP_ALLOWED_MISSIONS
      const rootRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 32,
        method: "tools/call",
        params: {
          name: "inspect_tile_pyramid",
          arguments: { path: "/Missions" },
        },
      });
      expect(rootRes.body.result.isError).toBe(true);
      expect(JSON.parse(rootRes.body.result.content[0].text).code).toBe("mcp_mission_denied");

      // 3. MCP_ALLOWED_MISSIONS blocks SecretMission on new raster/tile tools
      for (const [id, toolName] of [
        [4, "inspect_raster_metadata"],
        [5, "inspect_tile_pyramid"],
      ]) {
        const denied = await mcpPost(srv.baseUrl, {
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: toolName, arguments: { path: "/Missions/SecretMission/Layers/dem.tif" } },
        });
        expect(denied.body.result.isError).toBe(true);
        expect(JSON.parse(denied.body.result.content[0].text).code).toBe("mcp_mission_denied");
      }

      // 4. Shortener & validate_geodataset round-trip
      const shortRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "shorten_url", arguments: { url: "https://mmgis.example/?mission=Alpha" } },
      });
      expect(shortRes.body.result.isError).toBe(false);
      expect(JSON.parse(shortRes.body.result.content[0].text).body.url).toBe("abc12");

      const valRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "validate_geodataset", arguments: { name: "rover_waypoints" } },
      });
      expect(valRes.body.result.isError).toBe(false);
      expect(JSON.parse(valRes.body.result.content[0].text).body.valid).toBe(true);
    } finally {
      AuthMission.findAll = origFindAll;
      missionsCache.clear();
      await srv.close();
      fs.rmSync(path.resolve(__dirname, "../../../../../Missions", tmpMission), {
        recursive: true,
        force: true,
      });
      fs.rmSync(path.resolve(__dirname, "../../../../../Missions", tmpOtherMission), {
        recursive: true,
        force: true,
      });
    }
  });

  test("GDAL/SPICE diagnostic tools are restricted to SuperAdmin and Data Admin only, reject .vrt, and enforce mission ceilings @unit", async () => {
    const utilsRouter = require("../../Utils/routes/utils");
    const diagnosticTools = [
      "spice_kernel_coverage",
      "spice_sun_angles",
      "spice_visibility_windows",
      "inspect_raster_stats",
      "sample_slope_aspect",
    ];
    const cfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "true",
      MCP_ALLOWED_MISSIONS: "Alpha",
      MCP_ALLOWED_CAPABILITIES: "site.view,mission.view,mission.config.edit,data.datasets.write",
    });

    const DATA_ADMIN_PRINCIPAL = {
      kind: "user",
      authenticated: true,
      userId: 42,
      username: "dana-data-admin",
      authSource: "oidc",
      bindings: [{ role: "data_admin", scope: "global", mission: null, layer: null }],
    };
    const GLOBAL_MISSION_ADMIN_PRINCIPAL = {
      kind: "user",
      authenticated: true,
      userId: 43,
      username: "maya-mission-admin",
      authSource: "oidc",
      bindings: [{ role: "mission_admin", scope: "global", mission: null, layer: null }],
    };

    // 1. Data Admin sees all 5 diagnostic tools even under MCP_READ_ONLY=true
    const dataAdminSrv = await startMcpTestServer({
      cfg,
      principal: DATA_ADMIN_PRINCIPAL,
      routers: { utils: utilsRouter },
    });
    try {
      const listed = await mcpPost(dataAdminSrv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const names = listed.body.result.tools.map((t) => t.name);
      for (const tool of diagnosticTools) {
        expect(names).toContain(tool);
      }

      // Reject .vrt paths on inspect_raster_stats
      const vrtRes = await mcpPost(dataAdminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "inspect_raster_stats", arguments: { path: "/Missions/Alpha/Layers/evil.vrt" } },
      });
      expect(vrtRes.body.result.isError).toBe(true);
      expect(vrtRes.body.result.content[0].text).toContain("VRT");

      // Enforce mission ceiling on SecretMission
      const ceilingRes = await mcpPost(dataAdminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "sample_slope_aspect",
          arguments: { path: "/Missions/SecretMission/Layers/dem.tif", points: [[0, 0]] },
        },
      });
      expect(ceilingRes.body.result.isError).toBe(true);
      expect(JSON.parse(ceilingRes.body.result.content[0].text).code).toBe("mcp_mission_denied");
    } finally {
      await dataAdminSrv.close();
    }

    // 2. Mission Admin does NOT see any of the 5 diagnostic tools
    const missionAdminSrv = await startMcpTestServer({
      cfg,
      principal: GLOBAL_MISSION_ADMIN_PRINCIPAL,
      routers: { utils: utilsRouter },
    });
    try {
      const listed = await mcpPost(missionAdminSrv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const names = listed.body.result.tools.map((t) => t.name);
      for (const tool of diagnosticTools) {
        expect(names).not.toContain(tool);
      }
    } finally {
      await missionAdminSrv.close();
    }

    // 3. SuperAdmin sees all 5 diagnostic tools
    const superAdminSrv = await startMcpTestServer({
      cfg,
      principal: SUPERADMIN_PRINCIPAL,
      routers: { utils: utilsRouter },
    });
    try {
      const listed = await mcpPost(superAdminSrv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const names = listed.body.result.tools.map((t) => t.name);
      for (const tool of diagnosticTools) {
        expect(names).toContain(tool);
      }
    } finally {
      await superAdminSrv.close();
    }
  });

  test("add_layer dryRun validates placement.path, UUIDs, config, and returns currentVersion @unit", async () => {
    const validUuid = "11111111-1111-4111-8111-111111111111";
    const configRouter = express.Router();
    configRouter.get("/get", (_req, res) =>
      res.json({
        status: "success",
        version: 4,
        config: {
          msv: { mission: "Alpha" },
          layers: [
            { name: "Science", type: "header", uuid: validUuid, sublayers: [] },
          ],
        },
      })
    );

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES: "site.view,mission.view,mission.config.edit,mission.layer.edit",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter,
      validateConfig: (c) => {
        const layers = c?.layers?.[0]?.sublayers || [];
        if (layers.some((l) => l.name === "InvalidLayer")) {
          return { valid: false, errors: [{ message: "missing url" }] };
        }
        return { valid: true, errors: [] };
      },
    });
    try {
      // 1. Valid dryRun returns currentVersion and resolved placement
      const okRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Alpha",
            placement: { path: "Science" },
            layer: { name: "Sites", type: "vector", url: "geodatasets:sites" },
            expectedVersion: 4,
            dryRun: true,
          },
        },
      });
      expect(okRes.body.result.isError).toBe(false);
      const okBody = JSON.parse(okRes.body.result.content[0].text);
      expect(okBody.currentVersion).toBe(4);
      expect(okBody.valid).toBe(true);
      expect(okBody.placement).toEqual({ path: "Science", index: 0 });

      // 2. Bad placement.path fails fast
      const badPath = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Alpha",
            placement: { path: "DoesNotExist" },
            layer: { name: "Sites", type: "vector", url: "geodatasets:sites" },
            dryRun: true,
          },
        },
      });
      expect(badPath.body.result.isError).toBe(true);
      expect(JSON.parse(badPath.body.result.content[0].text).code).toBe("placement_not_found");

      // 3. Bad UUID fails fast
      const badUuid = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Alpha",
            placement: { path: "Science" },
            layer: { name: "Sites", type: "vector", url: "geodatasets:sites", uuid: "not-a-uuid" },
            dryRun: true,
          },
        },
      });
      expect(badUuid.body.result.isError).toBe(true);
      expect(JSON.parse(badUuid.body.result.content[0].text).code).toBe("bad_uuids");

      // 4. Config validation failure fails fast
      const invalidRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Alpha",
            placement: { path: "Science" },
            layer: { name: "InvalidLayer", type: "vector" },
            dryRun: true,
          },
        },
      });
      expect(invalidRes.body.result.isError).toBe(true);
      expect(JSON.parse(invalidRes.body.result.content[0].text).code).toBe("validation_failed");
    } finally {
      await srv.close();
    }
  });

  test("STAC item tools, TiTiler env gating, and MCP resources & prompts @unit", async () => {
    const prevStac = process.env.WITH_STAC;
    const prevTitiler = process.env.WITH_TITILER;
    const prevTitilerPgstac = process.env.WITH_TITILER_PGSTAC;
    delete process.env.WITH_STAC;
    delete process.env.WITH_TITILER;
    delete process.env.WITH_TITILER_PGSTAC;

    const fakeStac = express.Router();
    fakeStac.get("/collections/:collection/items", (req, res) =>
      res.json({
        status: "success",
        collection: req.params.collection,
        count: 1,
        items: [{ id: "item-1" }],
      })
    );
    fakeStac.get("/collections/:collection/items/:itemId", (req, res) =>
      res.json({
        status: "success",
        item: { id: req.params.itemId, collection: req.params.collection },
      })
    );

    const cfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "false",
      MCP_ALLOWED_CAPABILITIES:
        "site.view,mission.view,mission.config.edit,data.geodatasets.read,data.stac.read",
    });

    const srv = await startMcpTestServer({
      cfg,
      principal: SUPERADMIN_PRINCIPAL,
      routers: { stac: fakeStac },
    });

    try {
      // 1. STAC & TiTiler tools hidden when WITH_STAC / WITH_TITILER / WITH_TITILER_PGSTAC unset
      const listOff = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
      const namesOff = listOff.body.result.tools.map((t) => t.name);
      expect(namesOff).not.toContain("list_stac_collections");
      expect(namesOff).not.toContain("search_stac_items");
      expect(namesOff).not.toContain("get_stac_item");
      expect(namesOff).not.toContain("titiler_cog_info");
      expect(namesOff).not.toContain("titiler_pgstac_item_info");

      // 1b. Enable WITH_STAC and verify STAC tools appear
      process.env.WITH_STAC = "true";
      const listStacOn = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 11, method: "tools/list", params: {} });
      const namesStacOn = listStacOn.body.result.tools.map((t) => t.name);
      expect(namesStacOn).toContain("list_stac_collections");
      expect(namesStacOn).toContain("search_stac_items");
      expect(namesStacOn).toContain("get_stac_item");

      // 2. Call search_stac_items & get_stac_item
      const itemsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "search_stac_items", arguments: { collection: "hirise", limit: 5 } },
      });
      expect(itemsRes.body.result.isError).toBe(false);
      expect(JSON.parse(itemsRes.body.result.content[0].text).items[0].id).toBe("item-1");

      const itemRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "get_stac_item", arguments: { collection: "hirise", itemId: "item-1" } },
      });
      expect(itemRes.body.result.isError).toBe(false);
      expect(JSON.parse(itemRes.body.result.content[0].text).item.id).toBe("item-1");

      // 3. TiTiler COG tools stay hidden without TITILER_ALLOWED_URL_PATTERNS (fail-closed)
      //    and appear once WITH_TITILER=true + TITILER_ALLOWED_URL_PATTERNS are both set
      const savedTitilerPatterns = process.env.TITILER_ALLOWED_URL_PATTERNS;
      process.env.WITH_TITILER = "true";
      process.env.WITH_TITILER_PGSTAC = "true";
      delete process.env.TITILER_ALLOWED_URL_PATTERNS;
      const listNoPatterns = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 31, method: "tools/list", params: {} });
      const namesNoPatterns = listNoPatterns.body.result.tools.map((t) => t.name);
      expect(namesNoPatterns).not.toContain("titiler_cog_info");
      expect(namesNoPatterns).toContain("titiler_pgstac_collection_tilejson");

      process.env.TITILER_ALLOWED_URL_PATTERNS = '["^https://data\\\\.example\\\\.org/"]';
      try {
        const listOn = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 4, method: "tools/list", params: {} });
        const namesOn = listOn.body.result.tools.map((t) => t.name);
        expect(namesOn).toContain("titiler_cog_info");
        expect(namesOn).toContain("titiler_cog_statistics");
        expect(namesOn).toContain("titiler_cog_point");
        expect(namesOn).toContain("titiler_cog_tilejson");
        expect(namesOn).toContain("titiler_pgstac_collection_tilejson");
        expect(namesOn).toContain("titiler_pgstac_item_info");
        expect(namesOn).toContain("titiler_pgstac_item_statistics");
        expect(namesOn).toContain("titiler_pgstac_item_point");
      } finally {
        if (savedTitilerPatterns === undefined) delete process.env.TITILER_ALLOWED_URL_PATTERNS;
        else process.env.TITILER_ALLOWED_URL_PATTERNS = savedTitilerPatterns;
      }

      // 4. MCP resources/list + resources/read
      const resList = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 5, method: "resources/list", params: {} });
      const uris = resList.body.result.resources.map((r) => r.uri);
      expect(uris).toContain("mmgis://reference/url-conventions");
      expect(uris).toContain("mmgis://reference/layer-examples");

      const resRead = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "resources/read",
        params: { uri: "mmgis://reference/url-conventions" },
      });
      expect(resRead.body.result.contents[0].text).toContain("geodatasets:<name>");

      // 5. MCP prompts/list + prompts/get
      const promptList = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 7, method: "prompts/list", params: {} });
      const promptNames = promptList.body.result.prompts.map((p) => p.name);
      expect(promptNames).toContain("add_layer_workflow");
      expect(promptNames).toContain("spatial_qa_geodataset");
      expect(promptNames).toContain("inspect_raster_or_tiles");

      const promptGet = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "prompts/get",
        params: { name: "spatial_qa_geodataset", arguments: { geodataset: "landing_sites" } },
      });
      expect(promptGet.body.result.messages[0].content.text).toContain("landing_sites");
    } finally {
      if (prevStac === undefined) delete process.env.WITH_STAC;
      else process.env.WITH_STAC = prevStac;
      if (prevTitiler === undefined) delete process.env.WITH_TITILER;
      else process.env.WITH_TITILER = prevTitiler;
      if (prevTitilerPgstac === undefined) delete process.env.WITH_TITILER_PGSTAC;
      else process.env.WITH_TITILER_PGSTAC = prevTitilerPgstac;
      await srv.close();
    }
  });

  test("Dynamic docs/pages/ MCP tools (list_docs, search_docs, read_doc) and mmgis://docs/* resources @unit", async () => {
    const cfg = mcpPolicy.config({
      MCP_ENABLED: "true",
      MCP_READ_ONLY: "true",
      MCP_ALLOWED_CAPABILITIES: "site.view",
    });
    const srv = await startMcpTestServer({
      cfg,
      principal: SUPERADMIN_PRINCIPAL,
    });
    try {
      // 1. list_docs compact top-level tree + progressive drill-down + includeAll
      const listTree = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_docs", arguments: {} },
      });
      expect(listTree.body.result.isError).toBe(false);
      const listTreeBody = JSON.parse(listTree.body.result.content[0].text);
      expect(listTreeBody.mode).toBe("tree");
      expect(listTreeBody.totalDocs).toBeGreaterThan(80);
      expect(listTreeBody.docs).toBeUndefined();
      expect(Array.isArray(listTreeBody.tree)).toBe(true);
      expect(listTreeBody.tree.some((c) => c.category === "Getting Started")).toBe(true);
      expect(listTreeBody.folders).toContain("Setup");
      expect(listTreeBody.folders).toContain("LayerTypes");

      const listSetup = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_docs", arguments: { folder: "Setup" } },
      });
      const listSetupBody = JSON.parse(listSetup.body.result.content[0].text);
      expect(listSetupBody.mode).toBe("folder");
      expect(listSetupBody.docs.some((d) => d.slug === "setup/envs")).toBe(true);
      expect(listSetupBody.docs.every((d) => d.folder.startsWith("Setup"))).toBe(true);

      const listCoreKebab = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: { name: "list_docs", arguments: { folder: "core-concepts" } },
      });
      const listCoreBody = JSON.parse(listCoreKebab.body.result.content[0].text);
      expect(listCoreBody.totalDocs).toBeGreaterThanOrEqual(9);

      const listAll = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 22,
        method: "tools/call",
        params: { name: "list_docs", arguments: { includeAll: true } },
      });
      const listAllBody = JSON.parse(listAll.body.result.content[0].text);
      expect(listAllBody.mode).toBe("all");
      expect(listAllBody.docs.length).toBe(listTreeBody.totalDocs);

      // 2. search_docs (exact env var + natural-language BM25 ranking)
      const searchRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "search_docs", arguments: { query: "TITILER_ALLOWED_URL_PATTERNS", limit: 5 } },
      });
      expect(searchRes.body.result.isError).toBe(false);
      const searchBody = JSON.parse(searchRes.body.result.content[0].text);
      expect(searchBody.totalMatches).toBeGreaterThan(0);
      expect(searchBody.results.some((r) => r.slug === "setup/envs")).toBe(true);

      const searchNatural = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 31,
        method: "tools/call",
        params: { name: "search_docs", arguments: { query: "Docker setup code", limit: 3 } },
      });
      const searchNaturalBody = JSON.parse(searchNatural.body.result.content[0].text);
      expect(searchNaturalBody.results[0].slug).toBe("setup/quick-start");

      const searchRamps = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 32,
        method: "tools/call",
        params: {
          name: "search_docs",
          arguments: { query: "dynamic style color ramp names viridis inferno", limit: 3 },
        },
      });
      const searchRampsBody = JSON.parse(searchRamps.body.result.content[0].text);
      expect(searchRampsBody.results[0].slug).toBe("configure/layers/vector");

      // 3. read_doc by slug with heading slice
      const readRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "read_doc", arguments: { path: "adjacent-servers/titiler", heading: "Band-Math" } },
      });
      expect(readRes.body.result.isError).toBe(false);
      const readBody = JSON.parse(readRes.body.result.content[0].text);
      expect(readBody.path).toBe("AdjacentServers/TiTiler/TiTiler.md");
      expect(readBody.content).toContain("validateTitilerExpression");
      expect(readBody.content).not.toContain("---\ntitle:");

      // 4. Path traversal rejected
      const traversal = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "read_doc", arguments: { path: "../../.env" } },
      });
      expect(traversal.body.result.isError).toBe(true);

      // 5. Compact resources/list + mmgis://docs/{+slug} ResourceTemplate & read
      const resList = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 6, method: "resources/list", params: {} });
      expect(resList.body.result.resources.length).toBeLessThanOrEqual(5);

      const tplList = await mcpPost(srv.baseUrl, { jsonrpc: "2.0", id: 61, method: "resources/templates/list", params: {} });
      const tplUris = tplList.body.result.resourceTemplates.map((t) => t.uriTemplate);
      expect(tplUris).toContain("mmgis://docs/{+slug}");

      const resRead = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "resources/read",
        params: { uri: "mmgis://docs/configure/layers/3dtiles" },
      });
      const resText = resRead.body.result.contents[0].text;
      expect(resText.startsWith("# ")).toBe(true);
      expect(resText).toContain("3D Tiles");

      // 6. read_doc resolves #anchor fragments directly to their heading section
      const anchorRead = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "read_doc", arguments: { path: "/MMGIS/mcp#security-model" } },
      });
      const anchorPayload = JSON.parse(anchorRead.body.result.content[0].text);
      expect(anchorPayload.found).toBe(true);
      expect(anchorPayload.section).toBe("Security Model");

      // 7. Dynamic plugin docs discovery from plugins/<container>/<type>/<Name>/
      const attachList = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "list_docs", arguments: { folder: "LayerAttachments" } },
      });
      const attachPayload = JSON.parse(attachList.body.result.content[0].text);
      expect(attachPayload.docs.some((d) => d.slug === "layer-attachments/labels" && d.plugin?.type === "layerattachments")).toBe(true);

      const backendRead = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "read_doc", arguments: { path: "backends/config" } },
      });
      const backendPayload = JSON.parse(backendRead.body.result.content[0].text);
      expect(backendPayload.found).toBe(true);
      expect(backendPayload.path).toBe("plugins/core/backend/Config/README.md");
      expect(backendPayload.plugin).toEqual({ container: "core", type: "backend", name: "Config" });

      // OperationsClock has a plain README.md with no YAML frontmatter
      const compRead = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: { name: "read_doc", arguments: { path: "plugins/components/operations-clock" } },
      });
      const compPayload = JSON.parse(compRead.body.result.content[0].text);
      expect(compPayload.found).toBe(true);
      expect(compPayload.path).toBe("plugins/core/components/OperationsClock/README.md");
    } finally {
      await srv.close();
    }
  });

  test("serves RFC 9728 OAuth Protected Resource Metadata and advertises resource_metadata on 401 when OIDC JWT is enabled", async () => {
    const {
      createOAuthProtectedResourceRouter,
      buildWwwAuthenticate,
    } = require("../oauthMetadata");

    const saved = {
      MCP_ENABLED: process.env.MCP_ENABLED,
      AUTH_PROVIDERS: process.env.AUTH_PROVIDERS,
      EXTERNAL_URL: process.env.EXTERNAL_URL,
      EXTERNAL_HOST: process.env.EXTERNAL_HOST,
      OIDC_ISSUER_URL: process.env.OIDC_ISSUER_URL,
      OIDC_AUDIENCE: process.env.OIDC_AUDIENCE,
      OIDC_JWT_ENABLED: process.env.OIDC_JWT_ENABLED,
      OIDC_SCOPES: process.env.OIDC_SCOPES,
      MCP_ALLOWED_AUTH_PROVIDERS: process.env.MCP_ALLOWED_AUTH_PROVIDERS,
    };

    const app = express();
    app.use("/.well-known/oauth-protected-resource", createOAuthProtectedResourceRouter(""));
    const httpSrv = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = httpSrv.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      process.env.MCP_ENABLED = "true";
      process.env.AUTH_PROVIDERS = "oidc";
      delete process.env.EXTERNAL_URL;
      delete process.env.EXTERNAL_HOST;
      process.env.OIDC_ISSUER_URL = "https://idp.example.org/realms/mmgis/";
      process.env.OIDC_AUDIENCE = "mmgis-mcp";
      process.env.OIDC_JWT_ENABLED = "true";
      process.env.OIDC_SCOPES = "openid profile email groups";
      delete process.env.MCP_ALLOWED_AUTH_PROVIDERS;

      const metaRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
      expect(metaRes.status).toBe(200);
      expect(metaRes.headers.get("cache-control")).toBe("private, no-store");
      const doc = await metaRes.json();
      expect(doc).toEqual({
        resource: `${baseUrl}/api/mcp`,
        authorization_servers: ["https://idp.example.org/realms/mmgis"],
        bearer_methods_supported: ["header"],
        scopes_supported: ["openid", "profile", "email", "groups"],
      });

      // Pinned EXTERNAL_URL uses public cache and ignores Host header
      process.env.EXTERNAL_URL = "https://mmgis.example.org";
      const pinnedRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
      expect(pinnedRes.status).toBe(200);
      expect(pinnedRes.headers.get("cache-control")).toBe("public, max-age=300");
      expect((await pinnedRes.json()).resource).toBe("https://mmgis.example.org/api/mcp");
      delete process.env.EXTERNAL_URL;

      // Excluded when AUTH_PROVIDERS does not include oidc
      process.env.AUTH_PROVIDERS = "local";
      const noOidcRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
      expect(noOidcRes.status).toBe(404);
      process.env.AUTH_PROVIDERS = "oidc";

      const fakeReq = { protocol: "http", get: (h) => (h.toLowerCase() === "host" ? `127.0.0.1:${port}` : "") };
      const hdr = buildWwwAuthenticate(fakeReq, {
        error: "invalid_token",
        description: "Authentication required for MMGIS MCP.",
      });
      expect(hdr).toContain(
        `resource_metadata="${baseUrl}/.well-known/oauth-protected-resource/api/mcp"`
      );

      // Excluded when MCP_ALLOWED_AUTH_PROVIDERS omits oidc
      process.env.MCP_ALLOWED_AUTH_PROVIDERS = '["proxy"]';
      const excludedRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
      expect(excludedRes.status).toBe(404);
      expect(
        buildWwwAuthenticate(fakeReq, { error: "unauthorized", description: "Auth required" })
      ).not.toContain("resource_metadata");

      // Disabled when OIDC_JWT_ENABLED=false
      delete process.env.MCP_ALLOWED_AUTH_PROVIDERS;
      process.env.OIDC_JWT_ENABLED = "false";
      const offRes = await fetch(`${baseUrl}/.well-known/oauth-protected-resource/api/mcp`);
      expect(offRes.status).toBe(404);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await new Promise((r) => httpSrv.close(r));
    }
  });

  test("audit hardening: anonymous POST /api/mcp returns 401 under SITE_ACCESS=public, EXTERNAL_HOST enforces HTTPS in prod, and policy rejects local/warns on typos", async () => {
    const saved = {
      SITE_ACCESS: process.env.SITE_ACCESS,
      EXTERNAL_HOST: process.env.EXTERNAL_HOST,
      HTTPS: process.env.HTTPS,
    };
    const srv = await startMcpTestServer({
      principal: { kind: "anonymous", authenticated: false, bindings: [], authSource: "anonymous" },
      cfg: {
        enabled: true,
        readOnly: true,
        allowedCapabilities: ["site.view", "mission.view"],
        allowedMissions: null,
        allowedAuthProviders: null,
        rateLimitMax: 1000,
      },
    });
    try {
      process.env.SITE_ACCESS = "public";
      const anonRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {},
      });
      expect(anonRes.status).toBe(401);

      // EXTERNAL_HOST rejects http:// when HTTPS=true
      process.env.EXTERNAL_HOST = "mmgis.example.org";
      process.env.HTTPS = "true";
      const httpOriginRes = await fetch(`${srv.baseUrl}/api/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          origin: "http://mmgis.example.org",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
      });
      expect(httpOriginRes.status).toBe(403);

      // Policy rejects 'local' in MCP_ALLOWED_AUTH_PROVIDERS and warns on unrecognized MCP_* keys
      const errs = mcpPolicy.validate({
        MCP_ENABLED: "true",
        MCP_ALLOWED_AUTH_PROVIDERS: "local",
      });
      expect(errs.some((e) => /session/.test(e))).toBe(true);
      const warns = mcpPolicy.warnings({
        MCP_ENABLED: "true",
        MCP_ALLOWED_ORIGINS: "https://example.org",
      });
      expect(warns.some((w) => /MCP_ALLOWED_ORIGINS/.test(w))).toBe(true);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await srv.close();
    }
  });

  test("MCP-only Long-Term Tokens: fail closed with 401 on external non-MCP routes, succeed on /api/mcp + invokeRouter, surface mcpOnly in whoami, and enforce 1h-30d expiry", async () => {
    const principalMod = require("../../../../../API/permissions/principal");
    const { authorize } = require("../../../../../API/permissions/authorize");

    // 1. Path matching semantics
    expect(principalMod.isMcpRequest({ originalUrl: "/api/mcp" }, "")).toBe(true);
    expect(principalMod.isMcpRequest({ originalUrl: "/api/mcp/" }, "")).toBe(true);
    expect(principalMod.isMcpRequest({ originalUrl: "/api/mcp/sub?a=1" }, "")).toBe(false);
    expect(principalMod.isMcpRequest({ originalUrl: "/mmgis/api/mcp" }, "/mmgis")).toBe(true);
    expect(principalMod.isMcpRequest({ originalUrl: "/api/mcp-evil" }, "")).toBe(false);
    expect(principalMod.isMcpRequest({ originalUrl: "/api/configure/missions" }, "")).toBe(false);
    expect(principalMod.isMcpRequest({ originalUrl: "/api/geodatasets/list" }, "")).toBe(false);

    // 2. End-to-end: MCP-only LTT succeeds on POST /api/mcp (whoami + invokeRouter -> configRouter)
    const mcpOnlyPrincipal = {
      kind: "token",
      authenticated: true,
      userId: 7,
      username: "mcp-admin",
      authSource: "token",
      token: { id: 42, name: "mcp-bot", scopes: null, missions: null, mcpOnly: true },
      bindings: [{ role: "superadmin", scope: "global" }],
    };
    const { router: fakeConfig } = makeFakeConfigRouter();
    const srv = await startMcpTestServer({
      principal: mcpOnlyPrincipal,
      configRouter: fakeConfig,
      cfg: {
        enabled: true,
        readOnly: true,
        allowedCapabilities: ["site.view", "mission.view"],
        allowedMissions: null,
        allowedAuthProviders: ["token"],
        rateLimitMax: 1000,
      },
    });
    try {
      const whoRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      });
      expect(whoRes.status).toBe(200);
      const whoPayload = JSON.parse(whoRes.body.result.content[0].text);
      expect(whoPayload.identity.mcpOnly).toBe(true);
      expect(whoPayload.identity.authSource).toBe("token");

      const missionsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_missions", arguments: {} },
      });
      expect(missionsRes.status).toBe(200);
      expect(missionsRes.body.result.isError).toBe(false);
      expect(JSON.parse(missionsRes.body.result.content[0].text).missions).toEqual(["Alpha", "Beta"]);
    } finally {
      await srv.close();
    }

    // 3. External non-MCP route rejects MCP-only token fail-closed with HTTP 401
    const extApp = express();
    extApp.use((req, _res, next) => {
      // Simulate principalMiddleware after resolvePrincipal rejects an MCP-only LTT on a non-MCP route
      req.principal = {
        kind: "invalid_token",
        authenticated: false,
        bindings: [],
        authSource: "invalid_token",
        tokenStatus: 401,
        tokenError: "Token is restricted to /api/mcp.",
      };
      next();
    });
    extApp.get("/api/configure/missions", authorize("site.view"), (_req, res) =>
      res.json({ status: "success", missions: ["Alpha"] })
    );
    const extSrv = await new Promise((resolve) => {
      const s = extApp.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const port = extSrv.address().port;
      const blocked = await fetch(`http://127.0.0.1:${port}/api/configure/missions`, {
        headers: { authorization: "Bearer mmgis_mcp_only_tok" },
      });
      expect(blocked.status).toBe(401);
      const body = await blocked.json();
      expect(body.message).toBe("Token is restricted to /api/mcp.");
    } finally {
      await new Promise((r) => extSrv.close(r));
    }

    // 4. LongTermToken /generate enforces 1h min / 30d max and disallows 'never' for mcp_only
    const lttRouter = require("../../LongTermToken/routes/longtermtokens");
    const lttApp = express();
    lttApp.use(express.json());
    lttApp.use((req, _res, next) => {
      req.principal = {
        kind: "user",
        authenticated: true,
        userId: 1,
        username: "admin",
        authSource: "session",
        bindings: [{ role: "superadmin", scope: "global" }],
      };
      next();
    });
    lttApp.use("/api/longtermtoken", lttRouter);
    const lttSrv = await new Promise((resolve) => {
      const s = lttApp.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const port = lttSrv.address().port;
      const postGen = (payload) =>
        fetch(`http://127.0.0.1:${port}/api/longtermtoken/generate`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        }).then(async (r) => ({ status: r.status, body: await r.json() }));

      const badType = await postGen({ mcp_only: "yes", period: "86400000" });
      expect(badType.body.status).toBe("failure");
      expect(badType.body.message).toMatch(/mcp_only must be a boolean/i);

      const neverRes = await postGen({ mcp_only: true, period: "never" });
      expect(neverRes.body.status).toBe("failure");
      expect(neverRes.body.message).toMatch(/1 hour and 30 days/i);

      const tooShort = await postGen({ mcp_only: true, period: String(30 * 60 * 1000) });
      expect(tooShort.body.status).toBe("failure");
      expect(tooShort.body.message).toMatch(/1 hour and 30 days/i);

      const tooLong = await postGen({ mcp_only: true, period: String(31 * 24 * 60 * 60 * 1000) });
      expect(tooLong.body.status).toBe("failure");
      expect(tooLong.body.message).toMatch(/1 hour and 30 days/i);
    } finally {
      await new Promise((r) => lttSrv.close(r));
    }
  });

  test("Wave 2B hardening: malformed Content-Encoding, OPTIONS X-Forwarded-Host, RFC 9728 pinned cache, and TRUST_PROXY warning", async () => {
    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({ MCP_ENABLED: "true", MCP_READ_ONLY: "true" }),
      principal: SUPERADMIN_PRINCIPAL,
    });
    try {
      // 1. Malformed gzip Content-Encoding returns JSON-RPC -32700 (400), not HTML stack trace
      const badGzip = await fetch(`${srv.baseUrl}/api/mcp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "content-encoding": "gzip",
          accept: "application/json, text/event-stream",
        },
        body: "not-valid-gzip-bytes",
      });
      expect(badGzip.status).toBe(400);
      const badGzipBody = await badGzip.json();
      expect(badGzipBody.error && badGzipBody.error.code).toBe(-32700);

      // 2. OPTIONS preflight with spoofed X-Forwarded-Host + evil Origin returns 403
      const badPreflight = await fetch(`${srv.baseUrl}/api/mcp`, {
        method: "OPTIONS",
        headers: {
          origin: "https://evil.example.com",
          "x-forwarded-host": "evil.example.com",
        },
      });
      expect(badPreflight.status).toBe(403);
      expect(badPreflight.headers.get("access-control-allow-origin")).toBeNull();
    } finally {
      await srv.close();
    }

    // 3. RFC 9728 invalid EXTERNAL_URL does not emit public Cache-Control; malformed Host falls back to localhost
    const {
      createOAuthProtectedResourceRouter,
      buildProtectedResourceMetadata,
    } = require("../oauthMetadata");
    const prevEnv = {
      MCP_ENABLED: process.env.MCP_ENABLED,
      AUTH_PROVIDERS: process.env.AUTH_PROVIDERS,
      OIDC_ISSUER_URL: process.env.OIDC_ISSUER_URL,
      OIDC_AUDIENCE: process.env.OIDC_AUDIENCE,
      EXTERNAL_URL: process.env.EXTERNAL_URL,
      EXTERNAL_HOST: process.env.EXTERNAL_HOST,
    };
    process.env.MCP_ENABLED = "true";
    process.env.AUTH_PROVIDERS = "oidc";
    process.env.OIDC_ISSUER_URL = "https://idp.example.org";
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.EXTERNAL_URL = "not-a-valid-url";
    delete process.env.EXTERNAL_HOST;
    const metaApp = express();
    metaApp.use("/.well-known/oauth-protected-resource", createOAuthProtectedResourceRouter(""));
    const metaSrv = await new Promise((resolve) => {
      const s = metaApp.listen(0, "127.0.0.1", () => resolve(s));
    });
    try {
      const r = await fetch(
        `http://127.0.0.1:${metaSrv.address().port}/.well-known/oauth-protected-resource/api/mcp`
      );
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("private, no-store");

      const doc = buildProtectedResourceMetadata(
        { protocol: "https", get: () => "evil.test/fake#" },
        "",
        process.env
      );
      expect(doc.resource).toBe("https://localhost/api/mcp");
    } finally {
      await new Promise((r) => metaSrv.close(r));
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // 4. TRUST_PROXY unset warning when MCP_ENABLED=true
    const warns = mcpPolicy.warnings({ MCP_ENABLED: "true", MCP_ALLOWED_AUTH_PROVIDERS: "oidc" });
    expect(warns.some((w) => /TRUST_PROXY/.test(w))).toBe(true);
    const noTrustWarn = mcpPolicy.warnings({
      MCP_ENABLED: "true",
      MCP_ALLOWED_AUTH_PROVIDERS: "oidc",
      TRUST_PROXY: "false",
    });
    expect(noTrustWarn.some((w) => /TRUST_PROXY/.test(w))).toBe(false);
  });

  test("SITE_NAME and EXTERNAL_URL surface instance identity in initialize and whoami @unit", async () => {
    const prevSiteName = process.env.SITE_NAME;
    const prevExternalUrl = process.env.EXTERNAL_URL;
    const srv = await startMcpTestServer({
      principal: {
        authenticated: true,
        kind: "external",
        provider: "oidc",
        subject: "alice",
        username: "alice",
        role: "viewer",
        missionRoles: {},
      },
      cfg: {
        enabled: true,
        readOnly: true,
        allowedCapabilities: ["site.view", "mission.view"],
        allowedMissions: null,
        allowedAuthProviders: null,
        rateLimitMax: 120,
        maxBodySize: "2mb",
      },
    });
    try {
      delete process.env.SITE_NAME;
      delete process.env.EXTERNAL_URL;
      const defaultInit = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0" },
        },
      });
      expect(defaultInit.body.result.serverInfo.name).toBe("mmgis-mcp");
      expect(defaultInit.body.result.serverInfo.title).toBeUndefined();

      process.env.SITE_NAME = "Mars Ops Staging";
      process.env.EXTERNAL_URL = "https://mars-staging.example.org";
      const namedInit = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0" },
        },
      });
      expect(namedInit.body.result.serverInfo.name).toBe("mmgis-mcp-mars-ops-staging");
      expect(namedInit.body.result.serverInfo.title).toBe("MMGIS (Mars Ops Staging)");
      expect(namedInit.body.result.instructions).toContain(
        "MMGIS Instance: Mars Ops Staging (https://mars-staging.example.org)"
      );

      const whoamiRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "whoami", arguments: {} },
      });
      const whoami = JSON.parse(whoamiRes.body.result.content[0].text);
      expect(whoami.instance).toEqual({
        siteName: "Mars Ops Staging",
        serverName: "mmgis-mcp-mars-ops-staging",
        externalUrl: "https://mars-staging.example.org",
      });
    } finally {
      await srv.close();
      if (prevSiteName === undefined) delete process.env.SITE_NAME;
      else process.env.SITE_NAME = prevSiteName;
      if (prevExternalUrl === undefined) delete process.env.EXTERNAL_URL;
      else process.env.EXTERNAL_URL = prevExternalUrl;
    }
  });

  test("get_mission_config fields projection and list_layers fields/missingField/limit @unit", async () => {
    const fake = makeFakeConfigRouter();
    // Seed Alpha with mixed descriptions (one present, one blank, one missing)
    fake.state.configs.Alpha.layers = [
      {
        name: "Imagery",
        uuid: "hdr-1",
        type: "header",
        visibility: true,
        sublayers: [
          {
            name: "HiRISE",
            uuid: "lyr-1",
            type: "tile",
            url: "Missions/Alpha/Layers/HiRISE/{z}/{x}/{y}.png",
            legend: "https://example.org/legend.png",
            description: "High-res Mars imagery",
            visibility: true,
          },
          {
            name: "CTX",
            uuid: "lyr-2",
            type: "tile",
            url: "Missions/Alpha/Layers/CTX/{z}/{x}/{y}.png",
            description: "   ",
            visibility: false,
          },
        ],
      },
      {
        name: "Rovers",
        uuid: "lyr-3",
        type: "vector",
        url: "Missions/Alpha/Layers/rovers.geojson",
        visibility: true,
      },
    ];
    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "true",
      }),
      configRouter: fake.router,
      validateConfig: () => ({ valid: true, errors: [] }),
    });
    try {
      // 1. get_mission_config with fields (_source-style projection)
      const projRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "get_mission_config",
          arguments: {
            mission: "Alpha",
            fields: ["msv", "layers.name", "layers.description"],
          },
        },
      });
      const proj = JSON.parse(projRes.body.result.content[0].text);
      expect(proj.msv).toBeDefined();
      expect(proj.tools).toBeUndefined();
      expect(proj.look).toBeUndefined();
      expect(proj.layers).toEqual([
        {
          name: "Imagery",
          sublayers: [
            { name: "HiRISE", description: "High-res Mars imagery" },
            { name: "CTX", description: "   " },
          ],
        },
        { name: "Rovers" },
      ]);

      // 2. get_mission_config with full: true + fields keeps wrapper metadata
      const projFullRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "get_mission_config",
          arguments: {
            mission: "Alpha",
            full: true,
            fields: ["layers.name"],
          },
        },
      });
      const projFull = JSON.parse(projFullRes.body.result.content[0].text);
      expect(projFull.version).toBe(3);
      expect(projFull.config.msv).toBeUndefined();
      expect(projFull.config.layers[0].sublayers[0]).toEqual({ name: "HiRISE" });

      // 2b. Explicit sublayers selection retains parent layer fields and omits non-object nested paths
      const projSubRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: {
          name: "get_mission_config",
          arguments: {
            mission: "Alpha",
            fields: ["layers.name", "layers.sublayers.description", "layers.legend.title"],
          },
        },
      });
      const projSub = JSON.parse(projSubRes.body.result.content[0].text);
      expect(projSub.layers[0].sublayers[0]).toEqual({
        name: "HiRISE",
        description: "High-res Mars imagery",
      });
      expect(projSub.layers[0].sublayers[0].legend).toBeUndefined();

      // 3. list_layers with fields + missingField + limit
      const missingRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "list_layers",
          arguments: {
            mission: "Alpha",
            missingField: "description",
            fields: ["description", "url"],
            limit: 2,
          },
        },
      });
      const missing = JSON.parse(missingRes.body.result.content[0].text);
      // Imagery (no desc), CTX (whitespace desc), Rovers (no desc) -> 3 matching, capped to 2
      expect(missing.totalMatching).toBe(3);
      expect(missing.truncated).toBe(true);
      expect(missing.count).toBe(2);
      expect(missing.layers.map((l) => l.name)).toEqual(["Imagery", "CTX"]);
      expect(missing.layers[1].fields).toEqual({
        description: "   ",
        url: "Missions/Alpha/Layers/CTX/{z}/{x}/{y}.png",
      });
    } finally {
      await srv.close();
    }
  });

  test("search_layers cross-mission, get_layer fields/includeSublayers, list_mission_versions limit, and search_geodataset limit/fields/includeGeometry @unit", async () => {
    const fake = makeFakeConfigRouter();
    fake.state.configs.Alpha.layers = [
      {
        name: "Imagery",
        uuid: "hdr-1",
        type: "header",
        visibility: true,
        description: "Top imagery group",
        sublayers: [
          { name: "HiRISE", uuid: "lyr-1", type: "tile", visibility: true, description: "Has desc" },
          { name: "CTX", uuid: "lyr-2", type: "tile", visibility: false },
        ],
      },
    ];
    fake.state.configs.Beta.layers = [
      { name: "BetaVector", uuid: "beta-1", type: "vector", visibility: true },
      { name: "BetaTile", uuid: "beta-2", type: "tile", visibility: true },
    ];

    const fakeConfigWithVersions = express.Router();
    fakeConfigWithVersions.get("/versions", (req, res) => {
      res.json({
        status: "success",
        versions: [
          { mission: req.query.mission, version: 0 },
          { mission: req.query.mission, version: 1 },
          { mission: req.query.mission, version: 2 },
          { mission: req.query.mission, version: 3 },
        ],
      });
    });
    fakeConfigWithVersions.use(fake.router);

    const fakeGeodatasets = express.Router();
    fakeGeodatasets.post("/search", (_req, res) => {
      res.json({
        status: "success",
        body: [
          {
            type: "Feature",
            properties: { sol: 100, target: "Jezero", extra: "drop-me" },
            geometry: { type: "Point", coordinates: [77.45, 18.38] },
          },
          {
            type: "Feature",
            properties: { sol: 101, target: "Delta", extra: "drop-me-2" },
            geometry: { type: "Point", coordinates: [77.46, 18.39] },
          },
        ],
      });
    });

    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          '["site.view","mission.view","mission.config.edit","data.geodatasets.read"]',
      }),
      configRouter: fakeConfigWithVersions,
      routers: { config: fakeConfigWithVersions, geodatasets: fakeGeodatasets },
      validateConfig: () => ({ valid: true, errors: [] }),
    });
    try {
      // 1. Cross-mission search_layers with missingField + limit
      const crossRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "search_layers",
          arguments: { missingField: "description", limit: 2 },
        },
      });
      const cross = JSON.parse(crossRes.body.result.content[0].text);
      expect(cross.count).toBe(2);
      expect(cross.truncated).toBe(true);
      expect(cross.missionsTotal).toBe(2);
      expect(cross.layers.map((l) => `${l.mission}:${l.name}`)).toEqual([
        "Alpha:CTX",
        "Beta:BetaVector",
      ]);

      // 1b. Empty missions filter returns 0 layers instead of searching all missions
      const emptyCrossRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "search_layers",
          arguments: { missions: [] },
        },
      });
      const emptyCross = JSON.parse(emptyCrossRes.body.result.content[0].text);
      expect(emptyCross.count).toBe(0);
      expect(emptyCross.missionsSearched).toBe(0);
      expect(emptyCross.layers).toEqual([]);

      // 2. get_layer with includeSublayers: false + fields
      const glRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "get_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "hdr-1",
            includeSublayers: false,
            fields: ["name", "type"],
          },
        },
      });
      const gl = JSON.parse(glRes.body.result.content[0].text);
      expect(gl.sublayerCount).toBe(2);
      expect(gl.layer).toEqual({ name: "Imagery", type: "header" });

      // 3. list_mission_versions with limit: 2 returns latest 2 versions
      const verRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "list_mission_versions",
          arguments: { mission: "Alpha", limit: 2 },
        },
      });
      const ver = JSON.parse(verRes.body.result.content[0].text);
      expect(ver.totalVersions).toBe(4);
      expect(ver.truncated).toBe(true);
      expect(ver.versions.map((v) => v.version)).toEqual([2, 3]);

      // 4. search_geodataset with limit + fields + includeGeometry: false
      const gdRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "search_geodataset",
          arguments: {
            layer: "mars_waypoints",
            limit: 1,
            fields: ["sol", "target"],
            includeGeometry: false,
          },
        },
      });
      const gd = JSON.parse(gdRes.body.result.content[0].text);
      expect(gd.totalMatching).toBe(2);
      expect(gd.truncated).toBe(true);
      expect(gd.count).toBe(1);
      expect(gd.body).toEqual([
        { type: "Feature", properties: { sol: 100, target: "Jezero" } },
      ]);
    } finally {
      await srv.close();
    }
  });

  test("shorten_url normalization, update_layer arrayStrategy, describe_config_options itemFields/collapse, dryRun warnings, and 409 diff @unit", async () => {
    const {
      deepMergePreview,
      validateLayerValues,
    } = require("../../Config/mcp/helpers");
    const shortenerRouter = require("../../Shortener/routes/shortener");
    const { UrlShortener } = require("../../Shortener/models/url_shortener");

    // 1. shorten_url normalizes full http(s) URLs to '?...' and rejects mismatched origin / missing query
    const origExt = process.env.EXTERNAL_URL;
    const origCreate = UrlShortener.create;
    const createdRows = [];
    process.env.EXTERNAL_URL = "https://miplmmgis.jpl.nasa.gov/";
    UrlShortener.create = async (row) => {
      createdRows.push(row);
      return row;
    };

    const fake = makeFakeConfigRouter();
    // Seed a layer with existing dynamicStyle rules and a historical version for 409 diff
    fake.state.configs.Alpha.layers.push({
      name: "Quakes",
      uuid: "u-quakes",
      type: "vector",
      url: "https://example.com/quakes.geojson",
      variables: {
        dynamicStyle: {
          enabled: true,
          rules: [
            { propertyType: "properties", property: "mag", attribute: "fillColor", ramp: "viridis" },
            { propertyType: "properties", property: "mag", attribute: "radius" },
          ],
        },
      },
    });
    const v1Snapshot = JSON.parse(JSON.stringify(fake.state.configs.Alpha));
    fake.state.versions.Alpha = 2;
    fake.state.configs.Alpha.layers[0].description = "Updated by UI";
    // Support historical version query in fake router
    const origLayer = fake.router.stack.find((l) => l.route && l.route.path === "/get");
    const origGetHandler = origLayer.route.stack[0].handle;
    origLayer.route.stack[0].handle = (req, res, next) => {
      if (String(req.query.version) === "1" && req.query.mission === "Alpha") {
        return res.json({
          status: "success",
          version: 1,
          config: v1Snapshot,
        });
      }
      return origGetHandler(req, res, next);
    };

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter: fake.router,
      routers: { config: fake.router, shortener: shortenerRouter },
      validateConfig: () => ({ valid: true, errors: [] }),
    });

    try {
      // 1a. Full matching URL strips origin to '?mission=...' and returns shortUrl + storedQuery
      const okShort = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "shorten_url",
          arguments: { url: "https://miplmmgis.jpl.nasa.gov/?mission=Alpha&on=Quakes" },
        },
      });
      expect(okShort.body.result.isError).toBe(false);
      const okBody = JSON.parse(okShort.body.result.content[0].text).body;
      expect(okBody.storedQuery).toBe("?mission=Alpha&on=Quakes");
      expect(okBody.shortUrl).toBe(`https://miplmmgis.jpl.nasa.gov/?s=${okBody.url}`);
      expect(decodeURIComponent(createdRows[0].full)).toBe("?mission=Alpha&on=Quakes");

      // 1b. Mismatched origin rejected with 400
      const badOrigin = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "shorten_url",
          arguments: { url: "https://evil.example/?mission=Alpha" },
        },
      });
      expect(badOrigin.body.result.isError).toBe(true);
      expect(badOrigin.body.result.content[0].text).toMatch(/does not match this MMGIS instance/i);

      // 1c. Missing query string rejected
      const noQuery = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "shorten_url",
          arguments: { url: "https://miplmmgis.jpl.nasa.gov/" },
        },
      });
      expect(noQuery.body.result.isError).toBe(true);
      expect(noQuery.body.result.content[0].text).toMatch(/query string/i);

      // 2. update_layer arrayStrategy: default 'replace' vs explicit 'concat'
      const newRules = [
        { propertyType: "properties", property: "mag", attribute: "fillColor", ramp: "inferno" },
      ];
      const replaceRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "u-quakes",
            layer: { variables: { dynamicStyle: { rules: newRules } } },
            dryRun: true,
          },
        },
      });
      const replaceBody = JSON.parse(replaceRes.body.result.content[0].text);
      expect(replaceBody.arrayStrategy).toBe("replace");
      expect(replaceBody.after.variables.dynamicStyle.rules).toHaveLength(1);
      expect(replaceBody.after.variables.dynamicStyle.rules[0].ramp).toBe("inferno");

      const concatRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "u-quakes",
            layer: { variables: { dynamicStyle: { rules: newRules } } },
            arrayStrategy: "concat",
            dryRun: true,
          },
        },
      });
      const concatBody = JSON.parse(concatRes.body.result.content[0].text);
      expect(concatBody.after.variables.dynamicStyle.rules).toHaveLength(3);
      expect(deepMergePreview({ a: [1, 2] }, { a: [3] }, { arrayStrategy: "replace" })).toEqual({ a: [3] });

      // 3. describe_config_options preserves itemFields.options and collapses .0..11 arrays
      const metaRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "describe_config_options",
          arguments: { section: "layertype:vector", compact: true },
        },
      });
      const meta = JSON.parse(metaRes.body.result.content[0].text);
      const rulesOpt = meta.options.find((o) => o.field === "variables.dynamicStyle.rules");
      expect(rulesOpt).toBeTruthy();
      const propTypeField = rulesOpt.itemFields.find((f) => f.field === "propertyType");
      const rampField = rulesOpt.itemFields.find((f) => f.field === "ramp");
      const domainSourceField = rulesOpt.itemFields.find((f) => f.field === "domain.source");
      expect(propTypeField.options).toEqual(["properties", "stats"]);
      expect(rampField.options).toContain("viridis");
      expect(rampField.options).toContain("inferno");
      expect(domainSourceField.options).toContain("literal");

      const useKeyOpt = meta.options.find((o) => o.field === "variables.useKeyAsName");
      expect(useKeyOpt).toBeTruthy();
      expect(useKeyOpt.type).toBe("text[]");
      expect(useKeyOpt.maxItems).toBe(12);
      expect(meta.options.some((o) => o.field === "variables.useKeyAsName.0")).toBe(false);

      // 4. dryRun surfaces metaconfig enum + dynamicStyle rule warnings
      const warnRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "u-quakes",
            layer: {
              variables: {
                dynamicStyle: {
                  enabled: true,
                  rules: [
                    { propertyType: "property", ramp: "not-a-ramp", attribute: "fillColor" },
                  ],
                },
              },
            },
            dryRun: true,
          },
        },
      });
      const warnBody = JSON.parse(warnRes.body.result.content[0].text);
      expect(Array.isArray(warnBody.warnings)).toBe(true);
      expect(warnBody.warnings.some((w) => w.includes("propertyType") && w.includes("properties"))).toBe(true);
      expect(warnBody.warnings.some((w) => w.includes("ramp") && w.includes("not-a-ramp"))).toBe(true);
      expect(warnBody.warnings.some((w) => w.includes("missing a non-empty 'property'"))).toBe(true);
      expect(validateLayerValues({ type: "vector", variables: { dynamicStyle: { enabled: true, rules: [] } } })).toHaveLength(1);

      // 5. 409 expectedVersion conflict includes layer-level diff
      const conflictRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "u-quakes",
            layer: { description: "Stale edit" },
            expectedVersion: 1,
          },
        },
      });
      expect(conflictRes.body.result.isError).toBe(true);
      const conflictBody = JSON.parse(conflictRes.body.result.content[0].text);
      expect(conflictBody.code).toBe("version_conflict");
      expect(conflictBody.diff).toBeTruthy();
      expect(conflictBody.diff.fromVersion).toBe(1);
      expect(conflictBody.diff.toVersion).toBe(2);
      expect(conflictBody.diff.modifiedLayers.length).toBeGreaterThanOrEqual(1);
      expect(conflictBody.diff.modifiedLayers[0].changedFields).toContain("description");
    } finally {
      if (origExt === undefined) delete process.env.EXTERNAL_URL;
      else process.env.EXTERNAL_URL = origExt;
      UrlShortener.create = origCreate;
      await srv.close();
    }
  });

  test("Geodatasets/Datasets write tools, move_layer, batch_layer_edits, and broadcast_layer_update @unit", async () => {
    const configRouter = express.Router();
    let currentConfig = {
      msv: { mission: "Alpha", view: ["0", "0", "4"], radius: { major: "6378137", minor: "6378137" } },
      layers: [
        {
          name: "Science",
          uuid: "u-hdr",
          type: "header",
          sublayers: [
            { name: "Quakes", uuid: "u-quakes", type: "vector", visibility: true, description: "Old" },
          ],
        },
        { name: "Basemap", uuid: "u-base", type: "tile", visibility: true },
      ],
      tools: [],
    };
    let currentVersion = 1;
    let lastUpdateLayerBody = null;
    let lastUpsertBody = null;

    configRouter.get("/get", (_req, res) => {
      res.json({ status: "success", version: currentVersion, config: currentConfig });
    });
    configRouter.post("/updateLayer", (req, res) => {
      lastUpdateLayerBody = req.body;
      currentVersion++;
      res.json({
        status: "success",
        message: `Updated layer '${req.body.layerUUID}' in the ${req.body.mission} mission. Configuration versioned ${currentVersion}.`,
      });
    });
    configRouter.post("/upsert", (req, res) => {
      lastUpsertBody = req.body;
      currentConfig = req.body.config;
      currentVersion++;
      res.json({
        status: "success",
        version: currentVersion,
        message: `Saved mission ${req.body.mission} versioned ${currentVersion}.`,
      });
    });

    const gdCalls = [];
    const gdRouter = express.Router();
    gdRouter.post("/recreate", (req, res) => {
      gdCalls.push({ route: "recreate", body: req.body });
      res.json({ status: "success", name: req.body.name, features: req.body.geojson.features.length });
    });
    gdRouter.post("/append/:name", (req, res) => {
      gdCalls.push({ route: "append", name: req.params.name, query: req.query, body: req.body });
      res.json({ status: "success", name: req.params.name });
    });
    gdRouter.post("/recompute_stats/:name", (req, res) => {
      gdCalls.push({ route: "recompute_stats", name: req.params.name });
      res.json({ status: "success", field_stats: { mag: { min: 1, max: 5 } } });
    });
    gdRouter.post("/convert_properties/:name", (req, res) => {
      gdCalls.push({ route: "convert_properties", name: req.params.name });
      res.json({ status: "success", properties_type: "jsonb" });
    });
    gdRouter.delete("/remove/:name", (req, res) => {
      if (req.body && req.body._mcpConfirmName !== req.params.name) {
        return res.status(400).json({ status: "failure", message: "confirmName mismatch" });
      }
      gdCalls.push({ route: "remove", name: req.params.name });
      res.json({ status: "success", message: `Deleted ${req.params.name}` });
    });

    const dsCalls = [];
    const dsRouter = express.Router();
    dsRouter.post("/recreate", (req, res) => {
      dsCalls.push(req.body);
      res.json({ status: "success", body: {} });
    });

    const bcCalls = [];
    const bcRouter = express.Router();
    bcRouter.post("/layerUpdate", (req, res) => {
      bcCalls.push(req.body);
      res.json({ status: "success", broadcasted: true });
    });

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          "site.view,mission.view,mission.config.edit,mission.layer.edit,data.geodatasets.write,data.datasets.write",
        MCP_ALLOWED_MISSIONS: "Alpha",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter,
      routers: {
        config: configRouter,
        geodatasets: gdRouter,
        datasets: dsRouter,
        broadcast: bcRouter,
      },
      validateConfig: () => ({ valid: true, errors: [] }),
    });

    try {
      // 1. Geodatasets write tools
      const createGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_geodataset",
          arguments: {
            name: "landing_sites",
            geojson: {
              type: "Feature",
              geometry: { type: "Point", coordinates: [0, 0] },
              properties: { mag: 3.2 },
            },
          },
        },
      });
      expect(createGd.body.result.isError).not.toBe(true);
      expect(gdCalls[0].route).toBe("recreate");
      expect(gdCalls[0].body.geojson.type).toBe("FeatureCollection");
      expect(gdCalls[0].body.geojson.features).toHaveLength(1);

      const appendGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "append_geodataset",
          arguments: {
            name: "landing_sites",
            geojson: { type: "FeatureCollection", features: [] },
            startProp: "t0",
          },
        },
      });
      expect(appendGd.body.result.isError).not.toBe(true);
      expect(gdCalls[1]).toMatchObject({ route: "append", name: "landing_sites", query: { start_prop: "t0" } });

      const statsGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "recompute_geodataset_stats", arguments: { name: "landing_sites" } },
      });
      expect(statsGd.body.result.isError).not.toBe(true);

      const convGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "convert_geodataset_properties", arguments: { name: "landing_sites" } },
      });
      expect(convGd.body.result.isError).not.toBe(true);

      const badDelGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "delete_geodataset", arguments: { name: "landing_sites", confirmName: "wrong" } },
      });
      expect(badDelGd.body.result.isError).toBe(true);

      const okDelGd = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "delete_geodataset", arguments: { name: "landing_sites", confirmName: "landing_sites" } },
      });
      expect(okDelGd.body.result.isError).not.toBe(true);

      // 2. Datasets recreate_dataset (infers columns from rows[0])
      const dsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: {
          name: "recreate_dataset",
          arguments: {
            name: "chem_samples",
            rows: [{ sol: 100, sio2: 45.2 }],
            mode: "append",
          },
        },
      });
      expect(dsRes.body.result.isError).not.toBe(true);
      expect(dsCalls[0]).toEqual({
        name: "chem_samples",
        header: ["sol", "sio2"],
        mode: "append",
        csv: JSON.stringify([{ sol: 100, sio2: 45.2 }]),
      });

      // 3. Broadcast broadcast_layer_update (enforces MCP_ALLOWED_MISSIONS)
      const bcBlocked = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "broadcast_layer_update", arguments: { mission: "Secret", layerName: "Quakes" } },
      });
      expect(bcBlocked.body.result.isError).toBe(true);

      const bcOk = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: { name: "broadcast_layer_update", arguments: { mission: "Alpha", layerName: ["Quakes"] } },
      });
      expect(bcOk.body.result.isError).not.toBe(true);
      expect(bcCalls[0]).toEqual({ mission: "Alpha", layerName: ["Quakes"] });

      // 4. move_layer (rejects self-nesting header, previews dryRun, executes /updateLayer)
      const badMove = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "move_layer",
          arguments: { mission: "Alpha", layerUUID: "u-hdr", placement: { path: "Science" } },
        },
      });
      expect(badMove.body.result.isError).toBe(true);

      // Geometryless feature rejected before hitting /recreate (prevents TRUNCATE data loss)
      const beforeGdCount = gdCalls.length;
      const nullGeom = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: {
          name: "create_geodataset",
          arguments: {
            name: "landing_sites",
            geojson: {
              type: "FeatureCollection",
              features: [{ type: "Feature", properties: { a: 1 }, geometry: null }],
            },
          },
        },
      });
      expect(nullGeom.body.result.isError).toBe(true);
      expect(gdCalls.length).toBe(beforeGdCount);

      const moveRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "move_layer",
          arguments: { mission: "Alpha", layerUUID: "u-quakes", placement: { path: "", index: 0 } },
        },
      });
      expect(moveRes.body.result.isError).not.toBe(true);
      expect(lastUpsertBody).toBeTruthy();
      expect(lastUpsertBody.mission).toBe("Alpha");
      expect(lastUpsertBody.config.layers[0].uuid).toBe("u-quakes");
      lastUpsertBody = null;

      // 5. batch_layer_edits (dryRun + atomic /upsert, including UUID change + placement move)
      const batchDry = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "batch_layer_edits",
          arguments: {
            mission: "Alpha",
            dryRun: true,
            operations: [
              { op: "update", layerUUID: "u-quakes", layer: { description: "Updated" } },
              { op: "add", layer: { name: "Sites", type: "vector", visibility: true }, placement: { path: "Science" } },
            ],
          },
        },
      });
      expect(batchDry.body.result.isError).not.toBe(true);
      const batchDryBody = JSON.parse(batchDry.body.result.content[0].text);
      expect(batchDryBody.dryRun).toBe(true);
      expect(batchDryBody.appliedCount).toBe(2);
      expect(batchDryBody.diff.addedLayers).toHaveLength(1);
      expect(lastUpsertBody).toBeNull();

      const batchSave = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "batch_layer_edits",
          arguments: {
            mission: "Alpha",
            operations: [
              {
                op: "update",
                layerUUID: "u-quakes",
                layer: { uuid: "u-quakes-v2", description: "Updated" },
                placement: { path: "", index: 0 },
              },
              { op: "add", layer: { name: "Sites", type: "vector", visibility: true }, placement: { path: "Science" } },
              { op: "remove", layerUUID: "u-base" },
            ],
          },
        },
      });
      expect(batchSave.body.result.isError).not.toBe(true);
      expect(lastUpsertBody).toBeTruthy();
      expect(lastUpsertBody.config.layers).toHaveLength(2);
      expect(lastUpsertBody.config.layers[0].uuid).toBe("u-quakes-v2");
      expect(lastUpsertBody.config.layers[1].sublayers).toHaveLength(1);
    } finally {
      await srv.close();
    }

    // 6. MCP ceiling excludes mission.config.edit -> move_layer hidden and update_layer with placement denied
    const layerOnlySrv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES: "site.view,mission.view,mission.layer.edit",
        MCP_ALLOWED_MISSIONS: "Alpha",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter,
      routers: { config: configRouter },
      validateConfig: () => ({ valid: true, errors: [] }),
    });
    try {
      const listRes = await mcpPost(layerOnlySrv.baseUrl, {
        jsonrpc: "2.0",
        id: 14,
        method: "tools/list",
        params: {},
      });
      const names = (listRes.body.result.tools || []).map((t) => t.name);
      expect(names).not.toContain("move_layer");

      const updMoveDenied = await mcpPost(layerOnlySrv.baseUrl, {
        jsonrpc: "2.0",
        id: 15,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Alpha",
            layerUUID: "u-quakes",
            layer: {},
            placement: { path: "", index: 0 },
          },
        },
      });
      expect(updMoveDenied.body.result.isError).toBe(true);
      expect(JSON.parse(updMoveDenied.body.result.content[0].text).code).toBe("mcp_ceiling_denied");
    } finally {
      await layerOnlySrv.close();
    }
  });

  test("Wave 1 P1/P2 ergonomics: clean batch_layer_edits diff + movedLayers, includeHeaders + skippedMissions, write summaries, and dataset sampling", async () => {
    const configRouter = express.Router();
    const alphaCfg = {
      msv: { mission: "Alpha", view: ["0", "0", "3"] },
      time: { enabled: true, format: "%Y-%m-%dT%H:%M:%SZ" },
      layers: [
        { name: "Science", uuid: "u-sci", type: "header", sublayers: [
          { name: "Quakes", uuid: "u-quakes", type: "vector", url: "geodatasets:quakes" },
        ] },
        { name: "Base", uuid: "u-base", type: "tile", url: "https://example.com/{z}/{x}/{y}.png" },
      ],
    };
    const betaCfg = {
      msv: { mission: "Beta", view: ["0", "0", "2"] },
      layers: [{ name: "MarsBase", uuid: "u-mbase", type: "tile" }],
    };
    configRouter.get("/missions", (_req, res) =>
      res.json({ status: "success", missions: ["Alpha", "Beta"] })
    );
    configRouter.get("/get", (req, res) => {
      const cfg = req.query.mission === "Beta" ? betaCfg : alphaCfg;
      res.json({ status: "success", mission: req.query.mission, version: 1, config: cfg });
    });

    const geodatasetsRouter = express.Router();
    geodatasetsRouter.post("/recreate", (_req, res) =>
      res.json({ status: "success", message: "", body: {} })
    );
    geodatasetsRouter.post("/append/:name", (_req, res) =>
      res.json({ status: "success", message: "", body: {} })
    );

    const datasetsRouter = express.Router();
    let lastDatasetQuery = null;
    datasetsRouter.post("/recreate", (_req, res) =>
      res.json({ status: "success", message: "", body: {} })
    );
    datasetsRouter.post("/get", (req, res) => {
      lastDatasetQuery = JSON.parse(req.body.queries);
      res.json({ status: "success", body: [{ ...lastDatasetQuery[0], results: [{ site: "A" }] }] });
    });

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          "site.view,mission.view,mission.config.edit,mission.layer.edit,data.geodatasets.write,data.datasets.read,data.datasets.write",
        MCP_ALLOWED_MISSIONS: "Alpha,Beta",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter,
      routers: {
        config: configRouter,
        geodatasets: geodatasetsRouter,
        datasets: datasetsRouter,
      },
      // Simulate real validate() backfilling defaults on untouched layers
      validateConfig: (cfg) => {
        for (const l of cfg.layers || []) {
          if (l.uuid === "u-base") l.initialOpacity = 1;
        }
        return { valid: true, errors: [] };
      },
    });

    try {
      // 1. batch_layer_edits diff excludes validate() backfill on untouched u-base and tracks movedLayers
      const batchDry = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "batch_layer_edits",
          arguments: {
            mission: "Alpha",
            dryRun: true,
            operations: [
              { op: "move", layerUUID: "u-quakes", placement: { path: "", index: 0 } },
            ],
          },
        },
      });
      const dryPayload = JSON.parse(batchDry.body.result.content[0].text);
      expect(dryPayload.diff.modifiedLayers).toEqual([]);
      expect(dryPayload.diff.movedLayers).toEqual([
        { name: "Quakes", uuid: "u-quakes", type: "vector", fromPath: "Science", toPath: null },
      ]);

      // 2. list_layers / search_layers includeHeaders: false & searchedMissions/skippedMissions
      const noHeaders = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_layers", arguments: { mission: "Alpha", includeHeaders: false } },
      });
      const noHeadersPayload = JSON.parse(noHeaders.body.result.content[0].text);
      expect(noHeadersPayload.layers.map((l) => l.type)).not.toContain("header");

      const truncSearch = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "search_layers", arguments: { includeHeaders: false, limit: 1 } },
      });
      const truncPayload = JSON.parse(truncSearch.body.result.content[0].text);
      expect(truncPayload.truncated).toBe(true);
      expect(truncPayload.searchedMissions).toEqual(["Alpha"]);
      expect(truncPayload.skippedMissions).toEqual(["Beta"]);

      // 3. get_mission_summary includes time config
      const summary = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: { name: "get_mission_summary", arguments: { mission: "Alpha" } },
      });
      expect(JSON.parse(summary.body.result.content[0].text).time).toEqual(alphaCfg.time);

      // 4. create_geodataset, append_geodataset, recreate_dataset return non-empty summaries
      const geoCreate = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "create_geodataset",
          arguments: {
            name: "sites",
            geojson: {
              type: "Feature",
              geometry: { type: "Point", coordinates: [0, 0] },
              properties: { a: 1 },
            },
          },
        },
      });
      expect(JSON.parse(geoCreate.body.result.content[0].text).body).toMatchObject({
        name: "sites",
        url: "geodatasets:sites",
        action: "recreate",
        featuresSubmitted: 1,
      });

      const dsCreate = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: {
          name: "recreate_dataset",
          arguments: { name: "metrics", mode: "append", rows: [{ site: "A", slope: 4 }] },
        },
      });
      const dsBody = JSON.parse(dsCreate.body.result.content[0].text).body;
      expect(dsBody).toMatchObject({
        name: "metrics",
        mode: "append",
        rowsSubmitted: 1,
        columns: ["site", "slope"],
      });
      expect(dsBody.url).toBeUndefined();

      // 5. search_dataset allows browsing without column/search and rejects partial filter
      const sampleRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "search_dataset", arguments: { dataset: "metrics", limit: 5 } },
      });
      expect(sampleRes.body.result.isError).not.toBe(true);
      expect(lastDatasetQuery).toEqual([{ dataset: "metrics", limit: 5 }]);

      const badFilter = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: { name: "search_dataset", arguments: { dataset: "metrics", column: "site" } },
      });
      expect(badFilter.body.result.isError).toBe(true);
    } finally {
      await srv.close();
    }
  });

  test("Wave 2 regressions: update_layer dryRun validates full config, validation_failed includes warnings, and read-only tokens hide mutating tools & write prompts @unit", async () => {
    const policy = require("../../../../../API/permissions/policy");
    const mockMissionCfg = {
      msv: { mission: "Earth", view: [0, 0, 2] },
      layers: [
        {
          name: "Points",
          uuid: "11111111-1111-4111-8111-111111111111",
          type: "vector",
          url: "geodatasets:points",
          visibility: true,
        },
      ],
    };
    const fakeConfigRouter = express.Router();
    fakeConfigRouter.get("/get", (_req, res) =>
      res.json({ status: "success", mission: "Earth", version: 1, config: mockMissionCfg })
    );
    const validateConfig = (cfg) => {
      const errors = [];
      for (const l of cfg.layers || []) {
        if (l.type === "vector" && (!l.url || !String(l.url).trim())) {
          errors.push(`Layer '${l.name}' has missing URL`);
        }
      }
      return { valid: errors.length === 0, errors };
    };

    const adminSrv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: {
        enabled: true,
        readOnly: false,
        allowedCapabilities: Object.keys(policy.CAPABILITIES),
        allowedMissions: null,
        allowedAuthProviders: null,
        rateLimitMax: 200,
        maxBodySize: "2mb",
      },
      configRouter: fakeConfigRouter,
      validateConfig,
    });

    try {
      // 1. update_layer(dryRun: true) rejects empty url with errors + warnings together
      const badUpdate = await mcpPost(adminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Earth",
            layerUUID: "11111111-1111-4111-8111-111111111111",
            layer: {
              url: "",
              variables: { dynamicStyle: { enabled: true, rules: [{ colorRamp: "not_a_ramp" }] } },
            },
            dryRun: true,
          },
        },
      });
      expect(badUpdate.body.result.isError).toBe(true);
      const badUpdatePayload = JSON.parse(badUpdate.body.result.content[0].text);
      expect(badUpdatePayload.code).toBe("validation_failed");
      expect(badUpdatePayload.errors.length).toBeGreaterThan(0);
      expect(badUpdatePayload.warnings.length).toBeGreaterThan(0);

      // 1b. update_layer(dryRun: true) rejects missing placement header and malformed replacement UUID
      const badPlace = await mcpPost(adminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Earth",
            layerUUID: "11111111-1111-4111-8111-111111111111",
            layer: { description: "valid" },
            placement: { path: "NonexistentHeader" },
            dryRun: true,
          },
        },
      });
      expect(badPlace.body.result.isError).toBe(true);
      expect(JSON.parse(badPlace.body.result.content[0].text).code).toBe("placement_not_found");

      const badUuid = await mcpPost(adminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: {
          name: "update_layer",
          arguments: {
            mission: "Earth",
            layerUUID: "11111111-1111-4111-8111-111111111111",
            layer: { uuid: "not-a-valid-uuid" },
            dryRun: true,
          },
        },
      });
      expect(badUuid.body.result.isError).toBe(true);
      expect(JSON.parse(badUuid.body.result.content[0].text).code).toBe("bad_uuids");

      // 2. add_layer(dryRun: true) returns both errors and warnings on validation_failed
      const badAdd = await mcpPost(adminSrv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Earth",
            layer: {
              name: "Broken",
              type: "vector",
              variables: { dynamicStyle: { enabled: true, rules: [{ colorRamp: "not_a_ramp" }] } },
            },
            dryRun: true,
          },
        },
      });
      expect(badAdd.body.result.isError).toBe(true);
      const badAddPayload = JSON.parse(badAdd.body.result.content[0].text);
      expect(badAddPayload.code).toBe("validation_failed");
      expect(badAddPayload.errors.length).toBeGreaterThan(0);
      expect(badAddPayload.warnings.length).toBeGreaterThan(0);
    } finally {
      await adminSrv.close();
    }

    // 3. Read-only token hides mutating shorten_url, add_layer_workflow prompt, and layer-examples resource
    const roSrv = await startMcpTestServer({
      principal: {
        ...SUPERADMIN_PRINCIPAL,
        kind: "token",
        authSource: "token",
        username: "reader",
        token: { scopes: [...policy.READ_CAPABILITIES], missions: null, mcpOnly: true },
      },
      cfg: {
        enabled: true,
        readOnly: false,
        allowedCapabilities: Object.keys(policy.CAPABILITIES),
        allowedMissions: null,
        allowedAuthProviders: null,
        rateLimitMax: 200,
        maxBodySize: "2mb",
      },
      configRouter: fakeConfigRouter,
      validateConfig,
    });

    try {
      const toolsRes = await mcpPost(roSrv.baseUrl, { jsonrpc: "2.0", id: 3, method: "tools/list" });
      const toolNames = (toolsRes.body.result.tools || []).map((t) => t.name);
      expect(toolNames).not.toContain("shorten_url");
      expect(toolNames).not.toContain("add_layer");

      const promptsRes = await mcpPost(roSrv.baseUrl, { jsonrpc: "2.0", id: 4, method: "prompts/list" });
      const promptNames = (promptsRes.body.result.prompts || []).map((p) => p.name);
      expect(promptNames).not.toContain("add_layer_workflow");

      const resourcesRes = await mcpPost(roSrv.baseUrl, { jsonrpc: "2.0", id: 5, method: "resources/list" });
      const resourceUris = (resourcesRes.body.result.resources || []).map((r) => r.uri);
      expect(resourceUris).toContain("mmgis://reference/url-conventions");
      expect(resourceUris).not.toContain("mmgis://reference/layer-examples");
    } finally {
      await roSrv.close();
    }
  });

  test("Wave 4/P3 polish: addedLayerUUID, update_initial_view view echo, metaconfig exact-match ranking, layer-examples datasetLinks, and create_geodataset createOnly", async () => {
    const express = require("express");
    const policy = require("../../../../../API/permissions/policy");
    const fakeConfigRouter = express.Router();
    fakeConfigRouter.get("/get", (req, res) => {
      res.json({
        status: "success",
        mission: "Mars",
        version: 1,
        config: { msv: { mission: "Mars", view: ["0", "0", "4"] }, layers: [] },
      });
    });
    fakeConfigRouter.post("/addLayer", (req, res) => {
      res.json({
        status: "success",
        newlyAddedUUIDs: [
          { name: "Backfilled Header", uuid: "00000000-0000-4000-8000-000000000001" },
          { name: req.body.layer.name, uuid: "00000000-0000-4000-8000-000000000002" },
        ],
      });
    });
    fakeConfigRouter.post("/updateInitialView", (req, res) => {
      res.json({ status: "success", message: "Updated initial view." });
    });

    const srv = await startMcpTestServer({
      principal: SUPERADMIN_PRINCIPAL,
      cfg: {
        enabled: true,
        readOnly: false,
        allowedCapabilities: Object.keys(policy.CAPABILITIES),
        allowedMissions: null,
        allowedAuthProviders: null,
        rateLimitMax: 200,
        maxBodySize: "2mb",
      },
      configRouter: fakeConfigRouter,
    });

    try {
      // 1. add_layer surfaces addedLayerUUID matching the requested layer name
      const addRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "add_layer",
          arguments: {
            mission: "Mars",
            layer: { name: "Rover Path", type: "vector", url: "geodatasets:rover" },
          },
        },
      });
      expect(addRes.body.result.isError).toBeFalsy();
      const addPayload = JSON.parse(addRes.body.result.content[0].text);
      expect(addPayload.addedLayerUUID).toBe("00000000-0000-4000-8000-000000000002");

      // 2. update_initial_view echoes the persisted string view array
      const viewRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "update_initial_view",
          arguments: { mission: "Mars", latitude: 18.4, longitude: 77.45, zoom: 8 },
        },
      });
      expect(viewRes.body.result.isError).toBeFalsy();
      const viewPayload = JSON.parse(viewRes.body.result.content[0].text);
      expect(viewPayload.view).toEqual(["18.4", "77.45", "8"]);

      // 3. describe_config_options ranks exact/prefix field matches before description-only hits
      const optRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "describe_config_options",
          arguments: { query: "tag" },
        },
      });
      expect(optRes.body.result.isError).toBeFalsy();
      const optPayload = JSON.parse(optRes.body.result.content[0].text);
      expect(optPayload.options.length).toBeGreaterThan(0);
      expect(optPayload.options[0].field.toLowerCase()).toContain("tag");

      // 4. mmgis://reference/layer-examples includes a datasetLinks example
      const exRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 4,
        method: "resources/read",
        params: { uri: "mmgis://reference/layer-examples" },
      });
      const exText = exRes.body.result.contents[0].text;
      expect(exText).toContain("datasetLinks");
      expect(exText).toContain('"dataset": "rover_telemetry"');

      // 5. create_geodataset schema advertises createOnly boolean flag
      const toolsRes = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/list",
      });
      const createGd = (toolsRes.body.result.tools || []).find(
        (t) => t.name === "create_geodataset"
      );
      expect(createGd).toBeTruthy();
      expect(createGd.inputSchema.properties.createOnly).toBeTruthy();
      expect(createGd.inputSchema.properties.createOnly.type).toBe("boolean");
    } finally {
      await srv.close();
    }
  });

  test("Config upsert atomically enforces expectedVersion under pg_advisory_xact_lock", async () => {
    const { sequelize } = require("../../../../../API/connection");
    const Config = require("../../Config/models/config");
    const configRouter = require("../../Config/routes/configs");
    const { invokeRouter } = require("../invokeRouter");

    const origTransaction = sequelize.transaction;
    const origQuery = sequelize.query;
    const origMax = Config.max;
    const origCreate = Config.create;

    const queries = [];
    const createdRows = [];
    let currentDbVersion = 3;

    const fakeTx = { id: "fake-tx" };
    sequelize.transaction = async (fn) => fn(fakeTx);
    sequelize.query = async (sql, opts) => {
      queries.push({ sql, opts });
      return [[], {}];
    };
    Config.max = async (col, opts) => {
      expect(col).toBe("version");
      expect(opts.transaction).toBe(fakeTx);
      return currentDbVersion;
    };
    Config.create = async (row, opts) => {
      expect(opts.transaction).toBe(fakeTx);
      createdRows.push(row);
      return row;
    };

    const minimalValidConfig = {
      msv: {
        mission: "Mars",
        missionFolderName: "Mars",
        site: "",
        masterdb: false,
        view: ["0", "0", "0"],
        radius: { major: "3396190", minor: "3396190" },
        mapscale: "",
      },
      projection: {
        custom: false,
        epsg: "",
        proj: "",
        globeproj: "webmercator",
        xmlpath: "",
        bounds: ["", "", "", ""],
        origin: ["", ""],
        reszoomlevel: "",
        resunitsperpixel: "",
      },
      look: { pagename: "MMGIS", minimalist: false },
      panels: ["viewer", "map", "globe"],
      tools: [],
      layers: [],
    };

    const adminReq = {
      user: "admin",
      session: { user: "admin", permission: "111", uid: 1 },
      principal: SUPERADMIN_PRINCIPAL,
      headers: {},
    };

    const invokeUpsert = (body) =>
      new Promise((resolve) => {
        let statusCode = 200;
        const fakeRes = {
          status(code) {
            statusCode = code;
            return fakeRes;
          },
          send(payload) {
            resolve({ status: statusCode, body: payload });
          },
        };
        configRouter.upsert(
          { ...adminReq, body, originalUrl: "/api/configure/upsert" },
          fakeRes,
          () => {}
        );
      });

    try {
      // 1. Stale expectedVersion inside lock -> 409 version_conflict, no Config.create
      const conflictRes = await invokeUpsert({
        mission: "Mars",
        config: minimalValidConfig,
        expectedVersion: 2,
      });

      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.code).toBe("version_conflict");
      expect(conflictRes.body.expectedVersion).toBe(2);
      expect(conflictRes.body.currentVersion).toBe(3);
      expect(createdRows.length).toBe(0);
      expect(
        queries.some(
          (q) =>
            String(q.sql).includes("pg_advisory_xact_lock") &&
            Array.isArray(q.opts?.bind) &&
            q.opts.bind.length === 2 &&
            q.opts.transaction === fakeTx
        )
      ).toBe(true);

      // 2. Matching expectedVersion inside lock -> creates version 4 inside tx
      const okRes = await invokeUpsert({
        mission: "Mars",
        config: minimalValidConfig,
        expectedVersion: 3,
      });

      expect(okRes.status).toBe(200);
      expect(okRes.body.status).toBe("success");
      expect(okRes.body.version).toBe(4);
      expect(createdRows.length).toBe(1);
      expect(createdRows[0].version).toBe(4);
    } finally {
      sequelize.transaction = origTransaction;
      sequelize.query = origQuery;
      Config.max = origMax;
      Config.create = origCreate;
    }
  });

  test("MCP write tools forward expectedVersion and attach diff on mid-flight 409", async () => {
    const configRouter = express.Router();
    let getCount = 0;
    const upsertBodies = [];

    const v2Config = {
      msv: { mission: "Mars", view: ["0", "0", "0"] },
      layers: [{ name: "Base", type: "tile", uuid: "u-base" }],
    };
    const v3Config = {
      msv: { mission: "Mars", view: ["0", "0", "0"] },
      layers: [
        { name: "Base", type: "tile", uuid: "u-base" },
        { name: "ConcurrentLayer", type: "vector", uuid: "u-race" },
      ],
    };

    configRouter.get("/get", (req, res) => {
      if (String(req.query.version) === "2") {
        return res.json({ status: "success", version: 2, config: v2Config });
      }
      getCount += 1;
      // First GET (preflight) sees v2; after concurrent write, GET sees v3
      if (getCount === 1) {
        return res.json({ status: "success", version: 2, config: v2Config });
      }
      return res.json({ status: "success", version: 3, config: v3Config });
    });

    configRouter.post("/upsert", (req, res) => {
      upsertBodies.push(req.body);
      return res.status(409).json({
        status: "failure",
        code: "version_conflict",
        message: "Expected mission 'Mars' to be at version 2, but current version is 3.",
        expectedVersion: 2,
        currentVersion: 3,
      });
    });

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES:
          "mission.view,mission.config.edit,mission.layer.edit",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      configRouter,
      routers: { config: configRouter },
      validateConfig: () => ({ valid: true, errors: [] }),
    });

    try {
      const res = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "upsert_mission_config",
          arguments: {
            mission: "Mars",
            config: v2Config,
            expectedVersion: 2,
          },
        },
      });

      expect(upsertBodies.length).toBe(1);
      expect(upsertBodies[0].expectedVersion).toBe(2);
      expect(res.body.result.isError).toBe(true);
      const payload = JSON.parse(res.body.result.content[0].text);
      expect(payload.code).toBe("version_conflict");
      expect(payload.expectedVersion).toBe(2);
      expect(payload.currentVersion).toBe(3);
      expect(payload.diff).toBeTruthy();
      expect(payload.diff.addedLayers.map((l) => l.name)).toContain(
        "ConcurrentLayer"
      );
    } finally {
      await srv.close();
    }
  });

  test("Geodatasets makeNewGeodatasetTable createOnly is atomic via unique constraint", async () => {
    const { sequelize } = require("../../../../../API/connection");
    const gdModel = require("../../Geodatasets/models/geodatasets");
    const { Geodatasets, makeNewGeodatasetTable } = gdModel;

    const origFindOne = Geodatasets.findOne;
    const origUpdate = Geodatasets.update;
    const origCreate = Geodatasets.create;
    const origQuery = sequelize.query;

    let findOneCalled = false;
    let updateCalled = false;

    Geodatasets.findOne = async () => {
      findOneCalled = true;
      return { dataValues: { table: "g1_geodatasets" } };
    };
    Geodatasets.update = async () => {
      updateCalled = true;
      return [1];
    };
    sequelize.query = async () => [[{ max: "4" }], {}];
    Geodatasets.create = async () => {
      const err = new Error("duplicate key value violates unique constraint");
      err.name = "SequelizeUniqueConstraintError";
      err.fields = { name: "race_ds" };
      err.parent = { code: "23505" };
      throw err;
    };

    try {
      const result = await new Promise((resolve) => {
        makeNewGeodatasetTable(
          "race_ds",
          null,
          1,
          null,
          null,
          null,
          null,
          "createOnly",
          (ok) => resolve({ ok }),
          (fail) => resolve({ fail })
        );
      });

      expect(findOneCalled).toBe(false);
      expect(updateCalled).toBe(false);
      expect(result.fail).toBeTruthy();
      expect(result.fail.status).toBe("failure");
      expect(result.fail.code).toBe("already_exists");
      expect(result.fail.httpStatus).toBe(409);
    } finally {
      Geodatasets.findOne = origFindOne;
      Geodatasets.update = origUpdate;
      Geodatasets.create = origCreate;
      sequelize.query = origQuery;
    }

    // Also verify create_geodataset MCP tool forwards action='createOnly' & createOnly=true
    const gdRouter = express.Router();
    const recreateBodies = [];
    gdRouter.post("/recreate", (req, res) => {
      recreateBodies.push(req.body);
      return res.status(409).json({
        status: "failure",
        code: "already_exists",
        message: "Geodataset 'race_ds' already exists (createOnly=true).",
      });
    });

    const srv = await startMcpTestServer({
      cfg: mcpPolicy.config({
        MCP_ENABLED: "true",
        MCP_READ_ONLY: "false",
        MCP_ALLOWED_CAPABILITIES: "data.geodatasets.write",
      }),
      principal: SUPERADMIN_PRINCIPAL,
      routers: { geodatasets: gdRouter },
    });

    try {
      const res = await mcpPost(srv.baseUrl, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "create_geodataset",
          arguments: {
            name: "race_ds",
            createOnly: true,
            geojson: {
              type: "FeatureCollection",
              features: [
                {
                  type: "Feature",
                  properties: { label: "a" },
                  geometry: { type: "Point", coordinates: [0, 0] },
                },
              ],
            },
          },
        },
      });

      expect(recreateBodies.length).toBe(1);
      expect(recreateBodies[0].action).toBe("createOnly");
      expect(recreateBodies[0].createOnly).toBe(true);
      expect(res.body.result.isError).toBe(true);
      const payload = JSON.parse(res.body.result.content[0].text);
      expect(payload.code).toBe("already_exists");
    } finally {
      await srv.close();
    }
  });
});
