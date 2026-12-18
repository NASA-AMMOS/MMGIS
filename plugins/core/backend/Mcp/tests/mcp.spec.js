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
    configs: {
      Alpha: { msv: { mission: "Alpha" }, layers: [] },
      Beta: { msv: { mission: "Beta" }, layers: [] },
    },
    upserts: [],
    created: [],
  };

  r.get("/missions", (_req, res) => {
    res.json({ status: "success", missions: state.missions.slice() });
  });
  r.get("/get", (req, res) => {
    const m = req.query.mission;
    if (!state.configs[m]) {
      return res.status(404).json({ status: "failure", message: "Mission not found" });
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
    state.upserts.push(req.body);
    state.configs[req.body.mission] = req.body.config;
    res.json({ status: "success", mission: req.body.mission, version: 2 });
  });
  r.post("/add", (req, res) => {
    state.created.push(req.body.mission);
    state.missions.push(req.body.mission);
    res.json({ status: "success", mission: req.body.mission });
  });

  return { router: r, state };
}

async function startMcpTestServer({ principal, reqDecorator, cfg, configRouter, validateConfig }) {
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

test.describe("MMGIS MCP policy & tool declarations", () => {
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

  test("all registered MCP tools declare valid MMGIS capabilities", async () => {
    const { z } = await import("zod");
    const tools = buildToolDefinitions(z);
    expect(tools.length).toBeGreaterThanOrEqual(10);
    expect(() => assertToolDeclarations(tools)).not.toThrow();
  });
});

test.describe("MMGIS /api/mcp Streamable HTTP endpoint", () => {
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
      expect(names).toContain("destroy_mission");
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
  });
});
