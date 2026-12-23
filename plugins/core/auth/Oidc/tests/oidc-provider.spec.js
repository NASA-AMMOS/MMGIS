/**
 * Unit tests for the OIDC / JWT auth provider plugin.
 * Spins up an ephemeral local JWKS/discovery HTTP server with a real RS256 keypair.
 */
const { test, expect } = require("@playwright/test");
const http = require("http");
const path = require("path");

const oidc = require(path.resolve(__dirname, "../plugin.js"));

test.describe("OIDC auth provider", { tag: "@unit" }, () => {
  let server;
  let baseUrl;
  let privateKey;
  let otherPrivateKey;
  let jose;
  const savedEnv = {};

  test.beforeAll(async () => {
    jose = await import("jose");
    const kp1 = await jose.generateKeyPair("RS256");
    privateKey = kp1.privateKey;
    const jwk1 = await jose.exportJWK(kp1.publicKey);
    jwk1.kid = "test-key-1";
    jwk1.alg = "RS256";
    jwk1.use = "sig";

    const kp2 = await jose.generateKeyPair("RS256");
    otherPrivateKey = kp2.privateKey;

    server = http.createServer((req, res) => {
      if (req.url === "/.well-known/openid-configuration") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            issuer: baseUrl,
            jwks_uri: `${baseUrl}/jwks.json`,
            authorization_endpoint: `${baseUrl}/authorize`,
            token_endpoint: `${baseUrl}/token`,
          })
        );
        return;
      }
      if (req.url === "/jwks.json") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ keys: [jwk1] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;

    for (const k of Object.keys(process.env)) {
      if (k.startsWith("OIDC_")) savedEnv[k] = process.env[k];
    }
  });

  test.afterAll(async () => {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith("OIDC_")) delete process.env[k];
    }
    for (const [k, v] of Object.entries(savedEnv)) process.env[k] = v;
    oidc.resetCaches();
    if (server) await new Promise((resolve) => server.close(resolve));
  });

  test.beforeEach(() => {
    for (const k of Object.keys(process.env)) {
      if (k.startsWith("OIDC_")) delete process.env[k];
    }
    oidc.resetCaches();
  });

  async function signJwt(claims, { key = privateKey, kid = "test-key-1", exp = "5m", iss = baseUrl, aud = "mmgis-api" } = {}) {
    const jwt = new jose.SignJWT(claims).setProtectedHeader({ alg: "RS256", kid }).setIssuedAt();
    if (iss) jwt.setIssuer(iss);
    if (aud) jwt.setAudience(aud);
    if (exp) jwt.setExpirationTime(exp);
    return jwt.sign(key);
  }

  test("validate rejects insecure, incomplete, or symmetric-alg configs", () => {
    expect(oidc.validate({})).toContain(
      "OIDC_ISSUER_URL must be set when AUTH_PROVIDERS includes oidc."
    );
    expect(
      oidc.validate({ OIDC_ISSUER_URL: "http://idp.local", OIDC_AUDIENCE: "mmgis" })
    ).toEqual(
      expect.arrayContaining([expect.stringContaining("must be an https:// URL")])
    );
    expect(
      oidc.validate({
        OIDC_ISSUER_URL: "https://idp.example.org",
        OIDC_AUDIENCE: "mmgis",
        OIDC_JWT_ALGORITHMS: "RS256,HS256,none",
      })
    ).toEqual(
      expect.arrayContaining([expect.stringContaining("disallowed algorithm(s): HS256, none")])
    );
    expect(
      oidc.validate({
        OIDC_ISSUER_URL: "https://idp.example.org",
        OIDC_CLIENT_ID: "mmgis-web",
      })
    ).toEqual(
      expect.arrayContaining([expect.stringContaining("OIDC_REDIRECT_URI must be set")])
    );
    expect(
      oidc.validate({
        OIDC_ISSUER_URL: "https://idp.example.org",
        OIDC_AUDIENCE: "mmgis",
      })
    ).toEqual([]);
  });

  test("identify verifies a valid RS256 Bearer JWT and extracts nested groups", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";
    process.env.OIDC_GROUPS_CLAIM = "realm_access.roles";

    const token = await signJwt({
      sub: "user-abc-123",
      preferred_username: "alice",
      email: "alice@example.org",
      realm_access: { roles: ["mmgis-mission-admins", "science"] },
    });

    const id = await oidc.identify({ headers: { authorization: `Bearer ${token}` } });
    expect(id).toEqual({
      subject: `${baseUrl}|user-abc-123`,
      username: "alice",
      email: "alice@example.org",
      groups: ["mmgis-mission-admins", "science"],
      fromBearer: true,
      resolveLinkedUser: true,
    });
  });

  test("identify rejects wrong audience, wrong issuer, expired token, and wrong signing key", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";

    const wrongAud = await signJwt({ sub: "u1" }, { aud: "some-other-app" });
    const wrongIss = await signJwt({ sub: "u1" }, { iss: "https://evil.example.org" });
    const expired = await signJwt({ sub: "u1" }, { exp: Math.floor(Date.now() / 1000) - 60 });
    const wrongKey = await signJwt({ sub: "u1" }, { key: otherPrivateKey });

    for (const bad of [wrongAud, wrongIss, expired, wrongKey]) {
      const id = await oidc.identify({ headers: { authorization: `Bearer ${bad}` } });
      expect(id).toBeNull();
    }
  });

  test("identify ignores opaque non-JWT Bearer tokens so Long-Term Tokens still work", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";

    const id = await oidc.identify({
      headers: { authorization: "Bearer mmgis_opaque_long_term_token_12345" },
    });
    expect(id).toBeNull();
  });

  test("identify supports a custom OIDC_JWT_HEADER without marking fromBearer", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";
    process.env.OIDC_JWT_HEADER = "X-OIDC-JWT";

    const token = await signJwt({ sub: "u-custom", preferred_username: "bob", groups: ["ops"] });
    const id = await oidc.identify({ headers: { "x-oidc-jwt": token } });
    expect(id).toEqual({
      subject: `${baseUrl}|u-custom`,
      username: "bob",
      groups: ["ops"],
      fromBearer: false,
      resolveLinkedUser: true,
    });

    const badReq = { headers: { "x-oidc-jwt": "not-a-jwt" } };
    expect(await oidc.identify(badReq)).toBeNull();
    expect(badReq.invalidJwtHeader).toBe(true);
  });

  test("OIDC_JWT_MCP_ONLY=true accepts Bearer JWT on /api/mcp and rejects on non-MCP routes", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";
    process.env.OIDC_JWT_MCP_ONLY = "true";

    const token = await signJwt({ sub: "mcp-user", preferred_username: "alice" });
    const onMcp = await oidc.identify({
      originalUrl: "/api/mcp",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(onMcp && onMcp.subject).toBe(`${baseUrl}|mcp-user`);

    const onConfigure = await oidc.identify({
      originalUrl: "/api/configure/upsert",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(onConfigure).toBeNull();

    const prevRoot = process.env.ROOT_PATH;
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.ROOT_PATH = "/mmgis";
    process.env.NODE_ENV = "production";
    try {
      const onPrefixedMcp = await oidc.identify({
        originalUrl: "/mmgis/api/mcp?foo=1",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(onPrefixedMcp && onPrefixedMcp.subject).toBe(`${baseUrl}|mcp-user`);
    } finally {
      if (prevRoot === undefined) delete process.env.ROOT_PATH;
      else process.env.ROOT_PATH = prevRoot;
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
    }
  });

  test("OIDC_JWT_ALLOWED_AZP pins per-request JWTs to specific gateway client IDs", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";
    process.env.OIDC_JWT_ALLOWED_AZP = '["mcp-gateway-client"]';

    const okAzp = await signJwt({ sub: "u-ok", azp: "mcp-gateway-client" });
    const okClientId = await signJwt({ sub: "u-ok2", client_id: "mcp-gateway-client" });
    const wrongAzp = await signJwt({ sub: "u-bad", azp: "some-other-client" });
    const missingAzp = await signJwt({ sub: "u-none" });

    expect((await oidc.identify({ headers: { authorization: `Bearer ${okAzp}` } }))?.subject).toBe(`${baseUrl}|u-ok`);
    expect((await oidc.identify({ headers: { authorization: `Bearer ${okClientId}` } }))?.subject).toBe(`${baseUrl}|u-ok2`);
    expect(await oidc.identify({ headers: { authorization: `Bearer ${wrongAzp}` } })).toBeNull();
    expect(await oidc.identify({ headers: { authorization: `Bearer ${missingAzp}` } })).toBeNull();
  });

  test("identify rejects OIDC ID tokens replayed as Bearer access tokens (nonce / at_hash / typ=ID) and missing exp", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";

    const withNonce = await signJwt({ sub: "u1", nonce: "abc123" });
    const withAtHash = await signJwt({ sub: "u1", at_hash: "xyz789" });
    const withTypId = await signJwt({ sub: "u1", typ: "ID" });
    const withoutExp = await new jose.SignJWT({ sub: "u1" })
      .setProtectedHeader({ alg: "RS256", kid: "test-key-1" })
      .setIssuer(baseUrl)
      .setAudience("mmgis-api")
      .setIssuedAt()
      .sign(privateKey);

    expect(await oidc.identify({ headers: { authorization: `Bearer ${withNonce}` } })).toBeNull();
    expect(await oidc.identify({ headers: { authorization: `Bearer ${withAtHash}` } })).toBeNull();
    expect(await oidc.identify({ headers: { authorization: `Bearer ${withTypId}` } })).toBeNull();
    expect(await oidc.identify({ headers: { authorization: `Bearer ${withoutExp}` } })).toBeNull();
  });

  test("OIDC_JWT_MCP_ONLY=true marks custom OIDC_JWT_HEADER invalid on non-MCP routes", async () => {
    process.env.OIDC_ISSUER_URL = baseUrl;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";
    process.env.OIDC_JWT_MCP_ONLY = "true";
    process.env.OIDC_JWT_HEADER = "x-oidc-jwt";

    const tok = await signJwt({ sub: "u1" });
    const nonMcpReq = { originalUrl: "/api/configure/missions", headers: { "x-oidc-jwt": tok } };
    expect(await oidc.identify(nonMcpReq)).toBeNull();
    expect(nonMcpReq.invalidJwtHeader).toBe(true);
  });

  test("browserLoginEnabled hides login button in JWT-only mode and logoutUrl honors OIDC_LOGOUT_URL", () => {
    expect(oidc.browserLoginEnabled({ OIDC_ISSUER_URL: "https://idp.example.org", OIDC_AUDIENCE: "mmgis" })).toBe(false);
    expect(
      oidc.browserLoginEnabled({
        OIDC_ISSUER_URL: "https://idp.example.org",
        OIDC_CLIENT_ID: "mmgis-web",
        OIDC_REDIRECT_URI: "https://mmgis.example.org/api/auth/oidc/callback",
      })
    ).toBe(true);
    expect(oidc.logoutUrl({ OIDC_LOGOUT_URL: "https://idp.example.org/logout" })).toBe(
      "https://idp.example.org/logout"
    );
    expect(oidc.logoutUrl({})).toBeNull();
  });

  test("validate rejects insecure OIDC env setups (prod HTTP, huge clock tolerance, malformed JSON arrays, reserved JWT headers)", () => {
    const base = { OIDC_ISSUER_URL: "https://idp.example.org", OIDC_AUDIENCE: "mmgis-mcp" };
    expect(oidc.validate(base)).toEqual([]);

    expect(
      oidc.validate({ ...base, NODE_ENV: "production", OIDC_ALLOW_INSECURE_HTTP: "true" })
        .some((e) => /NODE_ENV=production/.test(e))
    ).toBe(true);

    expect(
      oidc.validate({ ...base, OIDC_CLOCK_TOLERANCE_SECONDS: "86400" })
        .some((e) => /OIDC_CLOCK_TOLERANCE_SECONDS/.test(e))
    ).toBe(true);
    expect(
      oidc.validate({ ...base, OIDC_CLOCK_TOLERANCE_SECONDS: "abc" })
        .some((e) => /OIDC_CLOCK_TOLERANCE_SECONDS/.test(e))
    ).toBe(true);

    expect(
      oidc.validate({ ...base, OIDC_JWT_ALLOWED_AZP: "[my-client]" })
        .some((e) => /OIDC_JWT_ALLOWED_AZP/.test(e))
    ).toBe(true);

    expect(
      oidc.validate({ ...base, OIDC_JWT_HEADER: "Cookie" })
        .some((e) => /reserved transport header/.test(e))
    ).toBe(true);
  });

  test("P2 hardening: rejects c_hash/s_hash ID tokens, normalizes trailing-slash issuer, filters non-asymmetric algs in verifyJwt, and warns on OIDC_AUDIENCE fallback", async () => {
    process.env.OIDC_ISSUER_URL = `${baseUrl}/`;
    process.env.OIDC_AUDIENCE = "mmgis-api";
    process.env.OIDC_ALLOW_INSECURE_HTTP = "true";

    const okTok = await signJwt({ sub: "u-slash" });
    const cHashTok = await signJwt({ sub: "u-chash", c_hash: "abc" });
    const sHashTok = await signJwt({ sub: "u-shash", s_hash: "def" });

    expect((await oidc.identify({ headers: { authorization: `Bearer ${okTok}` } }))?.subject).toBe(
      `${baseUrl}|u-slash`
    );
    expect(await oidc.identify({ headers: { authorization: `Bearer ${cHashTok}` } })).toBeNull();
    expect(await oidc.identify({ headers: { authorization: `Bearer ${sHashTok}` } })).toBeNull();

    await expect(
      oidc.verifyJwt(okTok, { ...oidc.config(), jwtAlgorithms: ["HS256"] })
    ).rejects.toThrow(/asymmetric/i);

    const warns = oidc.warnings({
      OIDC_ISSUER_URL: "https://idp.example.org",
      OIDC_CLIENT_ID: "mmgis-web",
      OIDC_JWT_ENABLED: "true",
    });
    expect(warns.some((w) => /OIDC_AUDIENCE/.test(w))).toBe(true);
  });

  test("audit hardening: rejects unset-NODE_ENV HTTP, metadata hosts, prod audience fallback, proxy header collision, and warns on typos/MCP_ONLY", () => {
    const base = { OIDC_ISSUER_URL: "https://idp.example.org", OIDC_AUDIENCE: "mmgis-mcp" };
    expect(
      oidc.validate({ ...base, OIDC_ALLOW_INSECURE_HTTP: "true" })
        .some((e) => /OIDC_ALLOW_INSECURE_HTTP/.test(e))
    ).toBe(true);
    expect(
      oidc.validate({ ...base, NODE_ENV: "development", OIDC_ALLOW_INSECURE_HTTP: "true" })
    ).toEqual([]);
    expect(
      oidc.validate({
        NODE_ENV: "development",
        OIDC_ALLOW_INSECURE_HTTP: "true",
        OIDC_ISSUER_URL: "http://169.254.169.254/latest",
        OIDC_AUDIENCE: "mmgis-mcp",
      }).some((e) => /OIDC_ISSUER_URL/.test(e))
    ).toBe(true);
    expect(
      oidc.validate({
        NODE_ENV: "production",
        OIDC_ISSUER_URL: "https://idp.example.org",
        OIDC_CLIENT_ID: "mmgis-web",
        OIDC_REDIRECT_URI: "https://mmgis.example.org/api/auth/oidc/callback",
        OIDC_JWT_ENABLED: "true",
      }).some((e) => /OIDC_AUDIENCE/.test(e))
    ).toBe(true);
    expect(
      oidc.validate({
        ...base,
        AUTH_PROVIDERS: "oidc,proxy",
        OIDC_JWT_HEADER: "X-Sub",
      }).some((e) => /collides with an active Proxy/.test(e))
    ).toBe(true);

    const warns = oidc.warnings({
      ...base,
      OIDC_JWT_ENABLED: "true",
      MCP_ENABLED: "true",
      OIDC_ALLOWED_ALGS: "RS256",
    });
    expect(warns.some((w) => /OIDC_JWT_MCP_ONLY/.test(w))).toBe(true);
    expect(warns.some((w) => /OIDC_ALLOWED_ALGS/.test(w))).toBe(true);

    const policy = require("../../../../../API/permissions/policy");
    const unlinkedExternal = {
      kind: "external",
      authenticated: true,
      userId: null,
      bindings: [],
    };
    expect(policy.can(unlinkedExternal, "tokens.create")).toBe(false);
  });

  test("Wave 2A: conflicting custom-header JWT + Bearer fails closed and isMcpRequest enforces strict parity", async () => {
    const {
      resolvePrincipal,
      principalMiddleware,
      isMcpRequest,
    } = require("../../../../../API/permissions/principal");

    // Simultaneous custom-header JWT + Authorization: Bearer LTT must fail closed
    const conflictReq = {
      headers: { authorization: "Bearer mmgis_fake_ltt_token" },
      identity: {
        provider: "oidc",
        subject: "alice-sub",
        username: "alice",
        groups: ["mmgis-group"],
        fromBearer: false,
        resolveLinkedUser: true,
      },
      groups: { "mmgis-group": true },
    };
    const resolved = await resolvePrincipal(conflictReq);
    expect(resolved.kind).toBe("invalid_token");
    expect(resolved.authenticated).toBe(false);

    // principalMiddleware must scrub stale req.groups and req.identity on invalid_token
    await new Promise((resolve) =>
      principalMiddleware(conflictReq, {}, () => resolve()),
    );
    expect(conflictReq.principal.kind).toBe("invalid_token");
    expect(conflictReq.groups).toEqual({});
    expect(conflictReq.identity).toBeUndefined();

    // Strict isMcpRequest matching + ROOT_PATH normalization + dev parity
    expect(isMcpRequest({ originalUrl: "/api/mcp" }, "")).toBe(true);
    expect(isMcpRequest({ originalUrl: "/api/mcp/" }, "")).toBe(true);
    expect(isMcpRequest({ originalUrl: "/api/mcp?foo=1" }, "")).toBe(true);
    expect(isMcpRequest({ originalUrl: "/api/mcp/extra" }, "")).toBe(false);
    expect(isMcpRequest({ originalUrl: "/api/mcp/../configure/missions" }, "")).toBe(false);
    expect(isMcpRequest({ originalUrl: "/mmgis/api/mcp" }, "mmgis")).toBe(true);
    expect(isMcpRequest({ originalUrl: "/mmgis/api/mcp" }, "/mmgis/")).toBe(true);
    expect(
      isMcpRequest({ originalUrl: "/api/mcp", headers: { upgrade: "websocket" } }, ""),
    ).toBe(false);
  });
});
