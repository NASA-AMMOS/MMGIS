// OpenID Connect (OIDC) login provider:
// 1. Browser SSO via Authorization Code + PKCE (S256) at /api/auth/oidc/login and /callback.
// 2. Per-request Bearer JWT verification via JWKS in identify(req) for API and MCP clients.
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const ALLOWED_ASYMMETRIC_ALGS = new Set([
  "RS256",
  "RS384",
  "RS512",
  "ES256",
  "ES384",
  "ES512",
  "PS256",
  "PS384",
  "PS512",
  "EdDSA",
]);
const DEFAULT_ALGORITHMS = Array.from(ALLOWED_ASYMMETRIC_ALGS);
const MAX_CLOCK_TOLERANCE_SECONDS = 300;
const FORBIDDEN_JWT_HEADERS = new Set([
  "cookie",
  "host",
  "origin",
  "referer",
  "content-type",
  "content-length",
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
]);

function isMalformedJsonArray(raw) {
  if (raw == null || String(raw).trim() === "") return false;
  const s = String(raw).trim();
  if (!s.startsWith("[")) return false;
  try {
    const parsed = JSON.parse(s);
    return !Array.isArray(parsed) || parsed.some((v) => typeof v !== "string");
  } catch (_) {
    return true;
  }
}

const setting = (v, fallback = "") =>
  v != null && String(v).trim() !== "" ? String(v).trim() : fallback;

const boolSetting = (v, fallback = false) => {
  if (v == null || String(v).trim() === "") return fallback;
  return String(v).trim().toLowerCase() === "true";
};

function parseList(raw) {
  if (raw == null || String(raw).trim() === "") return [];
  const s = String(raw).trim();
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed))
        return parsed.map((v) => String(v).trim()).filter(Boolean);
    } catch (_) {
      return [];
    }
  }
  return s
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}

function config(env = process.env) {
  const clientId = setting(env.OIDC_CLIENT_ID);
  const audiences = parseList(env.OIDC_AUDIENCE);
  const algorithms = parseList(env.OIDC_JWT_ALGORITHMS);
  const clockTolerance = Number(setting(env.OIDC_CLOCK_TOLERANCE_SECONDS, "5"));
  return {
    issuerUrl: setting(env.OIDC_ISSUER_URL),
    clientId,
    clientSecret: setting(env.OIDC_CLIENT_SECRET),
    redirectUri: setting(env.OIDC_REDIRECT_URI),
    scopes: setting(env.OIDC_SCOPES, "openid profile email"),
    audiences: audiences.length > 0 ? audiences : clientId ? [clientId] : [],
    jwksUri: setting(env.OIDC_JWKS_URI),
    jwtEnabled: boolSetting(env.OIDC_JWT_ENABLED, true),
    jwtMcpOnly: boolSetting(env.OIDC_JWT_MCP_ONLY, false),
    jwtAllowedAzp: parseList(env.OIDC_JWT_ALLOWED_AZP),
    jwtHeader: setting(env.OIDC_JWT_HEADER, "Authorization"),
    jwtAlgorithms: algorithms.length > 0 ? algorithms : DEFAULT_ALGORITHMS,
    usernameClaim: setting(env.OIDC_USERNAME_CLAIM, "preferred_username"),
    emailClaim: setting(env.OIDC_EMAIL_CLAIM, "email"),
    groupsClaim: setting(env.OIDC_GROUPS_CLAIM, "groups"),
    displayName: setting(env.OIDC_DISPLAY_NAME, "OIDC"),
    logoutUrl: setting(env.OIDC_LOGOUT_URL),
    allowInsecureHttp: boolSetting(env.OIDC_ALLOW_INSECURE_HTTP, false),
    clockTolerance: Number.isFinite(clockTolerance) && clockTolerance >= 0 ? clockTolerance : 5,
  };
}

const BLOCKED_METADATA_HOSTS = new Set([
  "169.254.169.254",
  "fd00:ec2::254",
  "[fd00:ec2::254]",
  "metadata.google.internal",
  "metadata.goog",
]);

const KNOWN_OIDC_ENV_KEYS = new Set([
  "OIDC_ISSUER_URL",
  "OIDC_CLIENT_ID",
  "OIDC_CLIENT_SECRET",
  "OIDC_REDIRECT_URI",
  "OIDC_SCOPES",
  "OIDC_JWKS_URI",
  "OIDC_AUDIENCE",
  "OIDC_JWT_ENABLED",
  "OIDC_JWT_MCP_ONLY",
  "OIDC_JWT_ALLOWED_AZP",
  "OIDC_JWT_HEADER",
  "OIDC_JWT_ALGORITHMS",
  "OIDC_USERNAME_CLAIM",
  "OIDC_EMAIL_CLAIM",
  "OIDC_GROUPS_CLAIM",
  "OIDC_DISPLAY_NAME",
  "OIDC_LOGOUT_URL",
  "OIDC_ALLOW_INSECURE_HTTP",
  "OIDC_CLOCK_TOLERANCE_SECONDS",
]);

function isValidUrl(raw, allowHttp) {
  try {
    const u = new URL(raw);
    const host = (u.hostname || "").toLowerCase();
    if (BLOCKED_METADATA_HOSTS.has(host)) return false;
    if (u.protocol === "https:") return true;
    return allowHttp && u.protocol === "http:";
  } catch (_) {
    return false;
  }
}

function isCompactJws(token) {
  return typeof token === "string" && COMPACT_JWS.test(token);
}

function extractClaim(claims, claimPath) {
  if (!claims || typeof claims !== "object" || !claimPath) return undefined;
  if (Object.prototype.hasOwnProperty.call(claims, claimPath))
    return claims[claimPath];
  return claimPath.split(".").reduce((acc, part) => {
    if (acc != null && typeof acc === "object" && Object.prototype.hasOwnProperty.call(acc, part))
      return acc[part];
    return undefined;
  }, claims);
}

function parseGroupsClaim(val) {
  if (Array.isArray(val))
    return Array.from(new Set(val.filter((g) => typeof g === "string" && g.trim() !== "").map((g) => g.trim())));
  if (typeof val === "string" && val.trim() !== "")
    return Array.from(new Set(val.split(",").map((g) => g.trim()).filter(Boolean)));
  return [];
}

function claimsToIdentity(claims, c, extra = {}) {
  if (!claims || typeof claims.sub !== "string" || claims.sub.trim() === "")
    return null;
  const rawSub = claims.sub.trim();
  const issuer = c && c.issuerUrl ? c.issuerUrl.replace(/\/+$/, "") : "";
  const subject = issuer ? `${issuer}|${rawSub}` : rawSub;
  const rawUser = extractClaim(claims, c.usernameClaim);
  const rawEmail = extractClaim(claims, c.emailClaim);
  const username =
    (typeof rawUser === "string" && rawUser.trim()) ||
    (typeof rawEmail === "string" && rawEmail.trim()) ||
    rawSub;
  const email = typeof rawEmail === "string" && rawEmail.trim() ? rawEmail.trim() : undefined;
  const groups = parseGroupsClaim(extractClaim(claims, c.groupsClaim));
  return {
    subject,
    username,
    ...(email ? { email } : {}),
    groups,
    ...extra,
  };
}

let josePromise = null;
const getJose = () => (josePromise || (josePromise = import("jose")));

let oidcClientPromise = null;
const getOidcClient = () =>
  (oidcClientPromise || (oidcClientPromise = import("openid-client")));

// Cached discovery metadata and remote JWKS keyed by config values
const jwksCache = new Map();
const discoveryCache = new Map();
const DISCOVERY_TTL_MS = 10 * 60 * 1000;

function resetCaches() {
  jwksCache.clear();
  discoveryCache.clear();
}

async function resolveJwksUri(c) {
  if (c.jwksUri) return c.jwksUri;
  const cacheKey = `jwks:${c.issuerUrl}`;
  const hit = discoveryCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < DISCOVERY_TTL_MS) return hit.value;
  const wellKnown = `${c.issuerUrl.replace(/\/+$/, "")}/.well-known/openid-configuration`;
  const res = await fetch(wellKnown, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status}) at ${wellKnown}`);
  const meta = await res.json();
  const expectedIssuer = c.issuerUrl.replace(/\/+$/, "");
  if (
    !meta ||
    typeof meta.issuer !== "string" ||
    meta.issuer.replace(/\/+$/, "") !== expectedIssuer
  ) {
    throw new Error("OIDC discovery document issuer does not match OIDC_ISSUER_URL.");
  }
  if (typeof meta.jwks_uri !== "string" || !isValidUrl(meta.jwks_uri, c.allowInsecureHttp))
    throw new Error("OIDC discovery document did not return a valid jwks_uri.");
  discoveryCache.set(cacheKey, { ts: Date.now(), value: meta.jwks_uri });
  return meta.jwks_uri;
}

async function getRemoteJwks(c) {
  const uri = await resolveJwksUri(c);
  if (!jwksCache.has(uri)) {
    const jose = await getJose();
    jwksCache.set(uri, jose.createRemoteJWKSet(new URL(uri)));
  }
  return jwksCache.get(uri);
}

function deepMergeClaims(base, override) {
  const out = { ...(base && typeof base === "object" ? base : {}) };
  if (!override || typeof override !== "object") return out;
  for (const [k, v] of Object.entries(override)) {
    if (v === undefined || v === "") continue;
    const prev = out[k];
    if (
      prev &&
      typeof prev === "object" &&
      !Array.isArray(prev) &&
      v &&
      typeof v === "object" &&
      !Array.isArray(v)
    ) {
      out[k] = deepMergeClaims(prev, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function getOidcConfig(c) {
  const cacheKey = `client:${c.issuerUrl}:${c.clientId}:${Boolean(c.clientSecret)}:${c.allowInsecureHttp}`;
  const hit = discoveryCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < DISCOVERY_TTL_MS) return hit.value;
  const client = await getOidcClient();
  const options = c.allowInsecureHttp ? { execute: [client.allowInsecureRequests] } : undefined;
  const cfg = await client.discovery(
    new URL(c.issuerUrl),
    c.clientId,
    c.clientSecret || undefined,
    c.clientSecret ? undefined : client.None(),
    options
  );
  discoveryCache.set(cacheKey, { ts: Date.now(), value: cfg });
  return cfg;
}

function extractJwtFromRequest(req, c) {
  const headerName = c.jwtHeader.toLowerCase();
  const raw = req && req.headers ? req.headers[headerName] : undefined;
  if (!raw || typeof raw !== "string" || !raw.trim())
    return { token: null, fromBearer: false, present: false };
  const isAuthHeader = headerName === "authorization";
  if (isAuthHeader) {
    if (!/^Bearer\s+/i.test(raw)) return { token: null, fromBearer: false, present: false };
    const token = raw.replace(/^Bearer\s+/i, "").trim();
    return { token: isCompactJws(token) ? token : null, fromBearer: true, present: true };
  }
  const token = raw.replace(/^Bearer\s+/i, "").trim();
  return { token: isCompactJws(token) ? token : null, fromBearer: false, present: true };
}

function isMcpRequest(req, rootPath = process.env.ROOT_PATH || "") {
  const raw = (req && (req.originalUrl || req.url || req.path)) || "";
  const pathname = String(raw).split("?")[0].replace(/\/+$/, "") || "/";
  const prefix = String(rootPath || "").replace(/\/+$/, "");
  const mcpPath = `${prefix}/api/mcp`;
  return pathname === mcpPath || pathname.startsWith(`${mcpPath}/`);
}

async function verifyJwt(token, c) {
  const allowedAlgs = (c.jwtAlgorithms || []).filter((a) => ALLOWED_ASYMMETRIC_ALGS.has(a));
  if (allowedAlgs.length === 0) {
    throw new Error("No allowed asymmetric JWT algorithms configured");
  }
  const jose = await getJose();
  const jwks = await getRemoteJwks(c);
  const trimmedIssuer = String(c.issuerUrl || "").replace(/\/+$/, "");
  const expectedIssuer =
    trimmedIssuer && trimmedIssuer !== c.issuerUrl ? [c.issuerUrl, trimmedIssuer] : c.issuerUrl;
  const { payload, protectedHeader } = await jose.jwtVerify(token, jwks, {
    issuer: expectedIssuer,
    audience: c.audiences.length === 1 ? c.audiences[0] : c.audiences,
    algorithms: allowedAlgs,
    clockTolerance: c.clockTolerance,
    requiredClaims: ["exp", "sub"],
  });
  // Reject OIDC ID tokens replayed as Bearer access tokens
  const payloadTyp = String(payload.typ || "").trim().toUpperCase();
  const headerTyp = String((protectedHeader && protectedHeader.typ) || "")
    .trim()
    .toLowerCase();
  if (
    payload.nonce !== undefined ||
    payload.at_hash !== undefined ||
    payload.c_hash !== undefined ||
    payload.s_hash !== undefined ||
    payloadTyp === "ID" ||
    headerTyp === "id+jwt"
  ) {
    throw new Error("ID tokens cannot be used as Bearer access tokens");
  }
  if (c.jwtAllowedAzp && c.jwtAllowedAzp.length > 0) {
    const azp =
      typeof payload.azp === "string" && payload.azp.trim()
        ? payload.azp.trim()
        : typeof payload.client_id === "string" && payload.client_id.trim()
          ? payload.client_id.trim()
          : "";
    if (!azp || !c.jwtAllowedAzp.includes(azp)) {
      throw new Error("JWT azp/client_id is not in OIDC_JWT_ALLOWED_AZP");
    }
  }
  return payload;
}

module.exports = {
  config,
  extractClaim,
  parseGroupsClaim,
  claimsToIdentity,
  isCompactJws,
  isMcpRequest,
  extractJwtFromRequest,
  verifyJwt,
  resetCaches,

  async identify(req) {
    const c = config();
    if (!c.jwtEnabled || !c.issuerUrl || c.audiences.length === 0) return null;
    const { token, fromBearer, present } = extractJwtFromRequest(req, c);
    if (c.jwtMcpOnly && !isMcpRequest(req)) {
      // Fail closed if a custom JWT header is sent to a non-MCP route when OIDC_JWT_MCP_ONLY=true.
      if (present && !fromBearer && req) req.invalidJwtHeader = true;
      return null;
    }
    if (!token) {
      if (present && !fromBearer && req) req.invalidJwtHeader = true;
      return null;
    }
    // Fail closed up front: if verification times out or throws on a custom JWT header,
    // req.invalidJwtHeader is already set so providers.identify() cannot fall back to cookies/proxy.
    if (present && !fromBearer && req) req.invalidJwtHeader = true;
    try {
      const payload = await verifyJwt(token, c);
      if (present && !fromBearer && req) req.invalidJwtHeader = false;
      return claimsToIdentity(payload, c, {
        fromBearer,
        resolveLinkedUser: true,
      });
    } catch (_) {
      return null;
    }
  },

  routes(router, ctx) {
    router.get("/login", ctx.authorize.public("OIDC login redirect"), async (req, res) => {
      const c = config();
      if (!c.clientId || !c.redirectUri) {
        return res.status(503).send({
          status: "failure",
          message: "OIDC browser login is not configured (set OIDC_CLIENT_ID and OIDC_REDIRECT_URI).",
        });
      }
      try {
        const client = await getOidcClient();
        const cfg = await getOidcConfig(c);
        const codeVerifier = client.randomPKCECodeVerifier();
        const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
        const state = client.randomState();
        const nonce = client.randomNonce();
        const returnTo = ctx.returnTo(req.query && req.query.returnTo);

        req.session.oidc = {
          state,
          nonce,
          codeVerifier,
          returnTo,
          createdAt: Date.now(),
        };
        await new Promise((resolve, reject) =>
          req.session.save((err) => (err ? reject(err) : resolve()))
        );

        const redirectUrl = client.buildAuthorizationUrl(cfg, {
          redirect_uri: c.redirectUri,
          scope: c.scopes,
          code_challenge: codeChallenge,
          code_challenge_method: "S256",
          state,
          nonce,
        });
        res.redirect(redirectUrl.href);
      } catch (err) {
        ctx.logger("error", "OIDC login redirect failed.", "Oidc", req, err);
        res.status(503).send({ status: "failure", message: "OIDC identity provider is unavailable." });
      }
    });

    router.get("/callback", ctx.authorize.public("OIDC login callback"), async (req, res) => {
      const c = config();
      const pending = req.session && req.session.oidc;
      if (req.session) delete req.session.oidc;

      if (!pending || !pending.state || !pending.codeVerifier) {
        return res.status(400).send({ status: "failure", message: "Missing or expired OIDC login state." });
      }
      if (Date.now() - Number(pending.createdAt || 0) > 10 * 60 * 1000) {
        return res.status(400).send({ status: "failure", message: "OIDC login state expired. Please try again." });
      }
      if (req.query && req.query.error) {
        ctx.logger("warn", `OIDC callback error: ${String(req.query.error)}`, "Oidc", req);
        return res.status(401).send({ status: "failure", message: "OIDC sign-in was cancelled or refused." });
      }

      try {
        const client = await getOidcClient();
        const cfg = await getOidcConfig(c);
        const callbackUrl = new URL(c.redirectUri);
        callbackUrl.search = new URL(req.originalUrl, "http://localhost").search;

        const tokens = await client.authorizationCodeGrant(cfg, callbackUrl, {
          pkceCodeVerifier: pending.codeVerifier,
          expectedState: pending.state,
          expectedNonce: pending.nonce,
          idTokenExpected: true,
        });

        let claims = tokens.claims() || {};
        // Merge userinfo claims if groups or username are missing from the ID token
        if (
          tokens.access_token &&
          (extractClaim(claims, c.groupsClaim) === undefined ||
            extractClaim(claims, c.usernameClaim) === undefined)
        ) {
          try {
            const userinfo = await client.fetchUserInfo(cfg, tokens.access_token, claims.sub);
            claims = deepMergeClaims(userinfo, claims);
          } catch (uiErr) {
            ctx.logger("warn", "OIDC userinfo lookup failed; proceeding with ID token claims.", "Oidc", req, uiErr);
          }
        }

        const identity = claimsToIdentity(claims, c);
        if (!identity) {
          return res.status(401).send({ status: "failure", message: "OIDC provider did not return a valid subject." });
        }

        await ctx.completeLogin(req, identity);
        res.redirect(ctx.returnTo(pending.returnTo));
      } catch (err) {
        if (err instanceof ctx.LinkError) {
          return res.status(409).send({ status: "failure", message: err.userMessage });
        }
        ctx.logger("error", "OIDC callback failed.", "Oidc", req, err);
        res.status(401).send({ status: "failure", message: "OIDC authentication failed." });
      }
    });
  },

  validate(env = process.env) {
    const c = config(env);
    const errors = [];
    if (!c.issuerUrl) {
      errors.push("OIDC_ISSUER_URL must be set when AUTH_PROVIDERS includes oidc.");
    } else if (!isValidUrl(c.issuerUrl, c.allowInsecureHttp)) {
      errors.push(
        c.allowInsecureHttp
          ? "OIDC_ISSUER_URL must be a valid http(s) URL."
          : "OIDC_ISSUER_URL must be an https:// URL (set OIDC_ALLOW_INSECURE_HTTP=true only for local testing)."
      );
    }
    if (c.jwksUri && !isValidUrl(c.jwksUri, c.allowInsecureHttp)) {
      errors.push(
        c.allowInsecureHttp
          ? "OIDC_JWKS_URI must be a valid http(s) URL."
          : "OIDC_JWKS_URI must be an https:// URL (set OIDC_ALLOW_INSECURE_HTTP=true only for local testing)."
      );
    }
    if (c.clientId && !c.redirectUri) {
      errors.push("OIDC_REDIRECT_URI must be set when OIDC_CLIENT_ID is configured.");
    }
    if (c.redirectUri && !isValidUrl(c.redirectUri, c.allowInsecureHttp)) {
      errors.push(
        c.allowInsecureHttp
          ? "OIDC_REDIRECT_URI must be a valid http(s) URL."
          : "OIDC_REDIRECT_URI must be an https:// URL (set OIDC_ALLOW_INSECURE_HTTP=true only for local testing)."
      );
    }
    if (c.logoutUrl && !isValidUrl(c.logoutUrl, c.allowInsecureHttp)) {
      errors.push(
        c.allowInsecureHttp
          ? "OIDC_LOGOUT_URL must be a valid http(s) URL."
          : "OIDC_LOGOUT_URL must be an https:// URL (set OIDC_ALLOW_INSECURE_HTTP=true only for local testing)."
      );
    }
    if (!c.clientId && !c.jwtEnabled) {
      errors.push("OIDC must enable browser login (OIDC_CLIENT_ID) or JWT auth (OIDC_JWT_ENABLED=true).");
    }
    if (c.jwtEnabled && c.audiences.length === 0) {
      errors.push("OIDC_AUDIENCE (or OIDC_CLIENT_ID) must be set when OIDC_JWT_ENABLED=true so JWT audience is verified.");
    }
    const nodeEnv = String(env.NODE_ENV || "").trim().toLowerCase();
    if (c.allowInsecureHttp && nodeEnv !== "development" && nodeEnv !== "test") {
      errors.push(
        "OIDC_ALLOW_INSECURE_HTTP=true is forbidden when NODE_ENV=production or unset (only permitted in NODE_ENV=development or NODE_ENV=test; use https:// OIDC endpoints)."
      );
    }
    if (
      nodeEnv === "production" &&
      c.jwtEnabled &&
      c.clientId &&
      !String(env.OIDC_AUDIENCE || "").trim() &&
      c.jwtAllowedAzp.length === 0
    ) {
      errors.push(
        "OIDC_AUDIENCE (or OIDC_JWT_ALLOWED_AZP) must be set when OIDC_JWT_ENABLED=true and OIDC_CLIENT_ID is configured in NODE_ENV=production."
      );
    }
    for (const [key, raw] of [
      ["OIDC_AUDIENCE", env.OIDC_AUDIENCE],
      ["OIDC_JWT_ALGORITHMS", env.OIDC_JWT_ALGORITHMS],
      ["OIDC_JWT_ALLOWED_AZP", env.OIDC_JWT_ALLOWED_AZP],
    ]) {
      if (isMalformedJsonArray(raw)) {
        errors.push(
          `${key} starts with '[' but is not a valid JSON array of strings (use comma-separated values or valid JSON like ["value"]).`
        );
      }
    }
    if (env.OIDC_CLOCK_TOLERANCE_SECONDS != null && String(env.OIDC_CLOCK_TOLERANCE_SECONDS).trim() !== "") {
      const tol = Number(String(env.OIDC_CLOCK_TOLERANCE_SECONDS).trim());
      if (!Number.isFinite(tol) || tol < 0 || tol > MAX_CLOCK_TOLERANCE_SECONDS) {
        errors.push(
          `OIDC_CLOCK_TOLERANCE_SECONDS must be a number between 0 and ${MAX_CLOCK_TOLERANCE_SECONDS}.`
        );
      }
    }
    if (!HEADER_NAME.test(c.jwtHeader)) {
      errors.push("OIDC_JWT_HEADER must be a valid HTTP header name.");
    } else if (FORBIDDEN_JWT_HEADERS.has(c.jwtHeader.toLowerCase())) {
      errors.push(
        `OIDC_JWT_HEADER cannot be set to reserved transport header '${c.jwtHeader}'.`
      );
    } else if (c.jwtEnabled && c.jwtHeader.toLowerCase() !== "authorization") {
      const authProviders = String(env.AUTH_PROVIDERS || "").toLowerCase();
      if (authProviders.includes("proxy")) {
        const proxyHeaders = new Set(
          [
            env.PROXY_USER_HEADER || "x-sub",
            env.PROXY_GROUPS_HEADER || "x-groups",
            env.PROXY_SESSION_HEADER || "x-session",
            env.PROXY_SECRET_HEADER || "x-mmgis-proxy-secret",
          ].map((h) => String(h).trim().toLowerCase())
        );
        if (proxyHeaders.has(c.jwtHeader.toLowerCase())) {
          errors.push(
            `OIDC_JWT_HEADER '${c.jwtHeader}' collides with an active Proxy identity header.`
          );
        }
      }
    }
    const badAlgs = c.jwtAlgorithms.filter((a) => !ALLOWED_ASYMMETRIC_ALGS.has(a));
    if (badAlgs.length > 0) {
      errors.push(
        `OIDC_JWT_ALGORITHMS contains disallowed algorithm(s): ${badAlgs.join(", ")}. Only asymmetric algorithms (${DEFAULT_ALGORITHMS.join(", ")}) are permitted.`
      );
    }
    return errors;
  },

  warnings(env = process.env) {
    const c = config(env);
    const out = [];
    if (c.allowInsecureHttp) {
      out.push("OIDC_ALLOW_INSECURE_HTTP=true: plain HTTP OIDC endpoints are allowed. Do not enable this in production.");
    }
    if (c.clientId && !c.clientSecret) {
      out.push("OIDC_CLIENT_SECRET is empty: OIDC browser login will use public PKCE client mode.");
    }
    if (!c.clientId && c.jwtEnabled) {
      out.push("OIDC_CLIENT_ID is not set: OIDC is running in per-request JWT mode only (no browser login redirect).");
    }
    if (c.jwtEnabled && c.clientId && !String(env.OIDC_AUDIENCE || "").trim()) {
      out.push(
        "OIDC_AUDIENCE is not set and falls back to OIDC_CLIENT_ID: configure a dedicated API OIDC_AUDIENCE (or OIDC_JWT_ALLOWED_AZP) to prevent browser ID tokens from matching API Bearer validation."
      );
    }
    if (
      c.jwtEnabled &&
      !c.jwtMcpOnly &&
      String(env.MCP_ENABLED || "").trim().toLowerCase() === "true"
    ) {
      out.push(
        "OIDC_JWT_ENABLED=true with OIDC_JWT_MCP_ONLY=false allows Bearer JWTs on all REST routes; set OIDC_JWT_MCP_ONLY=true if JWTs are only intended for /api/mcp."
      );
    }
    for (const key of Object.keys(env || {})) {
      if (key.startsWith("OIDC_") && !KNOWN_OIDC_ENV_KEYS.has(key) && String(env[key] || "").trim() !== "") {
        out.push(`Unrecognized OIDC environment variable '${key}' will be ignored (check for typos).`);
      }
    }
    return out;
  },

  displayName() {
    return config().displayName;
  },

  browserLoginEnabled(env = process.env) {
    const c = config(env);
    return Boolean(c.clientId && c.redirectUri);
  },

  logoutUrl(env = process.env) {
    return config(env).logoutUrl || null;
  },
};
