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
      subject: "user-abc-123",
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
      subject: "u-custom",
      username: "bob",
      groups: ["ops"],
      fromBearer: false,
      resolveLinkedUser: true,
    });
  });
});
