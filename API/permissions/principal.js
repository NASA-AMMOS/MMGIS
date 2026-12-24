// Resolves who is making a request (req.principal): anonymous, a session
// user, a user identified per request by a login provider (e.g. proxy), or a
// long-term token acting for its creator.
const crypto = require("crypto");
const { Op } = require("sequelize");
const logger = require("../logger");
const siteAccess = require("./siteAccess");
const { scopeKey } = require("./policy");

const CACHE_TTL = 10 * 1000;
const cache = new Map();
let generation = 0;

function models() {
  // Lazy to avoid require cycles with plugin models
  const permissionModels = require("./models");
  const { User } = require("../../plugins/core/backend/Users/models/user");
  const {
    LongTermTokens,
  } = require("../../plugins/core/backend/LongTermToken/models/longtermtokens");
  return { ...permissionModels, User, LongTermTokens };
}

const invalidateListeners = [];
const sessionInvalidateListeners = [];
// Lets other per-principal caches clear whenever access changes
function onInvalidate(fn) {
  invalidateListeners.push(fn);
}

function onSessionInvalidate(fn) {
  sessionInvalidateListeners.push(fn);
}

// Call after any change to bindings, groups, memberships or users
function invalidate() {
  generation++;
  cache.clear();
  invalidateListeners.forEach((fn) => fn());
}

// Scoped invalidation for a single logged-out session/user so other connected clients stay cached
function invalidateSession(sessionId, userId) {
  if (userId != null) {
    cache.delete(`user:${userId}`);
    cache.delete(`providerLinks:${userId}`);
  }
  sessionInvalidateListeners.forEach((fn) => fn({ sessionId, userId }));
}

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function toBinding(row) {
  return {
    id: row.id,
    role: row.role,
    scope: scopeKey(row.scope_type, row.mission_uuid, row.layer_uuid),
    subject_type: row.subject_type,
    subject_id: row.subject_id,
  };
}

async function bindingsFor(subjects) {
  const { RoleBinding } = models();
  if (subjects.length === 0) return [];
  const rows = await RoleBinding.findAll({
    where: {
      [Op.or]: subjects.map(([t, id]) => ({
        subject_type: t,
        subject_id: String(id),
      })),
    },
    raw: true,
  });
  // SuperAdmin only ever comes from a user's own binding
  return rows
    .filter((r) => r.role !== "superadmin" || r.subject_type === "user")
    .map(toBinding)
    .filter((b) => b.scope != null);
}

async function cached(key, build) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.value;
  const gen = generation;
  const value = await build();
  if (gen === generation) cache.set(key, { ts: Date.now(), value });
  return value;
}

async function userPrincipal(userId) {
  return cached(`user:${userId}`, async () => {
    const { User, AuthGroup, AuthGroupMember } = models();
    const user = await User.findOne({
      where: { id: userId },
      attributes: ["id", "username"],
      raw: true,
    });
    if (!user) return null;
    const memberships = await AuthGroupMember.findAll({
      where: { user_id: user.id },
      attributes: ["group_id"],
      raw: true,
    });
    // Groups whose members come from a provider that isn't in AUTH_PROVIDERS grant nothing until it's back
    const groupIds =
      memberships.length > 0
        ? (
            await AuthGroup.findAll({
              where: { id: memberships.map((m) => m.group_id) },
              attributes: ["id", "source"],
              raw: true,
            })
          )
            .filter((g) => g.source === "local" || siteAccess.hasProvider(g.source))
            .map((g) => g.id)
        : [];
    const subjects = [
      ["user", user.id],
      ["audience", "authenticated"],
      ["audience", "everyone"],
      ...groupIds.map((g) => ["group", g]),
    ];
    return {
      kind: "user",
      authenticated: true,
      userId: user.id,
      username: user.username,
      groupIds,
      bindings: await bindingsFor(subjects),
    };
  });
}

// identity: a normalized login-provider identity (see providers.js)
function safeExternalUsername(provider, subject, username) {
  const { reservedUsername, unsafeUsername } = require("./providers");
  const candidate = username != null ? String(username).trim() : "";
  if (candidate && !reservedUsername(candidate) && !unsafeUsername(candidate)) {
    return candidate;
  }
  const cleanSub = String(subject || "unknown")
    .replaceAll(/[\u0000-\u001f\u007f<>"`\\,\s]+/g, "_")
    .slice(0, 64);
  return `${String(provider || "ext").toLowerCase()}:${cleanSub || "unknown"}`;
}

async function externalPrincipal(identity) {
  const { provider, subject, groups: groupNames } = identity;
  const username = safeExternalUsername(provider, subject, identity.username);
  return cached(`external:${provider}:${subject}:${username}:${groupNames.join(",")}`, async () => {
    const { AuthGroup } = models();
    const matched =
      groupNames.length > 0
        ? await AuthGroup.findAll({
            where: { source: provider, external_name: groupNames },
            attributes: ["id"],
            raw: true,
          })
        : [];
    const groupIds = matched.map((g) => g.id);
    const subjects = [
      ["audience", "authenticated"],
      ["audience", "everyone"],
      ...groupIds.map((g) => ["group", g]),
    ];
    return {
      kind: "external",
      provider,
      authenticated: true,
      userId: null,
      subject,
      username,
      groupIds,
      bindings: await bindingsFor(subjects),
    };
  });
}

async function anonymousPrincipal() {
  return cached("anonymous", async () => ({
    kind: "anonymous",
    authenticated: false,
    guestsAllowed: siteAccess.guestsAllowed(),
    userId: null,
    username: null,
    groupIds: [],
    bindings: await bindingsFor([
      ["audience", "anonymous"],
      ["audience", "everyone"],
    ]),
  }));
}

function tokenExpired(row) {
  if (row.revoked_at) return true;
  if (row.expires_at) return new Date(row.expires_at).getTime() <= Date.now();
  if (row.period == null || row.period === "never") return false;
  const period = parseInt(row.period);
  if (isNaN(period)) return true;
  return Date.now() - new Date(row.createdAt).getTime() >= period;
}

// Value for the old plaintext `token` column of hashed rows. Older releases look
// tokens up by that column, so it must never be derivable from the real token.
function unusableLegacyToken() {
  return `unusable_${crypto.randomBytes(32).toString("hex")}`;
}

// Hashed rows written before unusableLegacyToken kept a token prefix there
async function scrubLegacyTokenColumn() {
  const { LongTermTokens } = models();
  const rows = await LongTermTokens.findAll({
    where: {
      token_hash: { [Op.ne]: null },
      token: { [Op.notLike]: "unusable\\_%" },
    },
    attributes: ["id"],
  });
  for (const r of rows)
    await LongTermTokens.update(
      { token: unusableLegacyToken() },
      { where: { id: r.id } }
    );
  return rows.length;
}

// Finds a token row by hash, upgrading a not-yet-hashed legacy row in place
async function findToken(raw) {
  const { LongTermTokens } = models();
  const hash = hashToken(raw);
  let row = await LongTermTokens.findOne({ where: { token_hash: hash } });
  if (row) return row;
  row = await LongTermTokens.findOne({
    where: { token: raw, token_hash: null },
  });
  if (!row) return null;
  await LongTermTokens.update(
    { token_hash: hash, token_prefix: raw.slice(0, 12), token: unusableLegacyToken() },
    { where: { id: row.id } }
  );
  return row;
}

// Local accounts, and their tokens, only work while the login rules still let that account log in
function localAccountAllowed(p) {
  if (!siteAccess.hasProvider("local")) return false;
  return !siteAccess.localAdminsOnly() || require("./policy").isAdministrator(p);
}

// Accounts linked to an enabled login provider follow that provider. An account whose links are all
// to providers removed from AUTH_PROVIDERS counts as a local account only for a local session (it
// got one with an MMGIS password, e.g. from a reset link); its tokens stay off until a provider is back
const providerLinks = (userId) =>
  cached(`providerLinks:${userId}`, () =>
    models().AuthIdentity.findAll({ where: { user_id: userId }, attributes: ["provider"], raw: true })
  );

async function accountAllowed(p, localSession = false) {
  const links = await providerLinks(p.userId);
  const enabled = links.filter((l) => siteAccess.hasProvider(l.provider));
  if (links.length === 0 || (enabled.length === 0 && localSession)) return localAccountAllowed(p);
  for (const l of enabled) if (await require("./providers").stillLinked(p.userId, l.provider)) return true;
  return false;
}

// The providers of an account that are all out of AUTH_PROVIDERS, so its tokens can't work for now; else []
async function tokensOffFor(userId) {
  const links = await providerLinks(userId);
  return links.some((l) => siteAccess.hasProvider(l.provider)) ? [] : [...new Set(links.map((l) => l.provider))];
}

async function tokenPrincipal(authorization) {
  const raw = String(authorization).replace(/^Bearer:?\s+/i, "").trim();
  if (!raw) return null;
  const row = await findToken(raw);
  if (!row || row.created_by_user_id == null || tokenExpired(row)) return null;
  const owner = await userPrincipal(row.created_by_user_id);
  if (!owner || !(await accountAllowed(owner))) return null;
  // Read again: the provider recheck in accountAllowed may have changed the owner's groups
  const creator = await userPrincipal(row.created_by_user_id);
  // Tokens only work while their owner may still create them (e.g. AUTH_TOKENS=admins)
  if (!creator || !require("./policy").can(creator, "tokens.create")) return null;
  const { LongTermTokens } = models();
  if (
    !row.last_used_at ||
    Date.now() - new Date(row.last_used_at).getTime() > 60 * 1000
  )
    LongTermTokens.update(
      { last_used_at: new Date() },
      { where: { id: row.id } }
    ).catch(() => {});
  return {
    ...creator,
    kind: "token",
    token: {
      id: row.id,
      name: row.name,
      scopes: Array.isArray(row.scopes) ? row.scopes : null,
      missions: Array.isArray(row.missions) ? row.missions : null,
      mcpOnly: Boolean(row.mcp_only),
    },
  };
}

// Resolves a verified per-request identity from an account-backed provider (e.g. OIDC JWT)
// to its linked MMGIS User principal when an AuthIdentity row exists for (provider, subject),
// replacing provider-sourced groups with the live groups in the token (keeping local/other
// provider groups and user bindings); falls back to externalPrincipal if unlinked.
async function linkedIdentityPrincipal(identity) {
  const { provider, subject, groups: groupNames } = identity;
  const cacheKey = `linked:${provider}:${subject}:${JSON.stringify(groupNames || [])}`;
  return cached(cacheKey, async () => {
    const { AuthIdentity, AuthGroup } = models();
    const link =
      typeof AuthIdentity.findOne === "function"
        ? await AuthIdentity.findOne({
            where: { provider, subject: String(subject) },
            attributes: ["user_id"],
            raw: true,
          })
        : null;
    if (!link || link.user_id == null) return externalPrincipal(identity);
    const user = await userPrincipal(link.user_id);
    if (!user) return externalPrincipal(identity);
    const existingGroupRows =
      user.groupIds.length > 0
        ? await AuthGroup.findAll({
            where: { id: user.groupIds },
            attributes: ["id", "source"],
            raw: true,
          })
        : [];
    // Keep non-provider groups (local or other enabled providers); replace this provider's
    // groups with the live set from the verified token so removals take effect immediately
    const keptGroupIds = existingGroupRows
      .filter((g) => g.source !== provider)
      .map((g) => g.id);
    const matched =
      Array.isArray(groupNames) && groupNames.length > 0
        ? await AuthGroup.findAll({
            where: { source: provider, external_name: groupNames },
            attributes: ["id"],
            raw: true,
          })
        : [];
    const liveGroupIds = matched.map((g) => g.id);
    const finalGroupIds = Array.from(new Set([...keptGroupIds, ...liveGroupIds]));
    const subjects = [
      ["user", user.userId],
      ["audience", "authenticated"],
      ["audience", "everyone"],
      ...finalGroupIds.map((g) => ["group", g]),
    ];
    return {
      ...user,
      provider,
      subject: String(subject),
      groupIds: finalGroupIds,
      bindings: await bindingsFor(subjects),
    };
  });
}

function normalizeRootPath(rootPath) {
  const trimmed = String(rootPath || "")
    .trim()
    .replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

function isMcpRequest(
  req,
  rootPath = process.env.NODE_ENV === "development"
    ? ""
    : process.env.ROOT_PATH || "",
) {
  if (
    req &&
    req.headers &&
    String(req.headers.upgrade || "").trim().toLowerCase() === "websocket"
  ) {
    return false;
  }
  const raw = (req && (req.originalUrl || req.url || req.path)) || "";
  const pathname = String(raw).split("?")[0].replace(/\/+$/, "") || "/";
  const prefix = normalizeRootPath(rootPath);
  const mcpPath = `${prefix}/api/mcp`;
  return pathname === mcpPath;
}

async function resolvePrincipal(req) {
  if (req.invalidJwtHeader) {
    return { kind: "invalid_token", authenticated: false, bindings: [], authSource: "invalid_token" };
  }
  // An explicit bearer token takes precedence over the session, so its limits always apply
  const authorization = req.headers && req.headers.authorization;
  if (authorization && /^Bearer/i.test(String(authorization))) {
    const session = req.session || {};
    // A per-request provider (e.g. OIDC) may have already verified a Bearer JWT
    if (req.identity && req.identity.fromBearer) {
      const p = req.identity.resolveLinkedUser
        ? await linkedIdentityPrincipal(req.identity)
        : await externalPrincipal(req.identity);
      if (session.uid != null && (p.userId == null || String(p.userId) !== String(session.uid)))
        return { kind: "invalid_token", authenticated: false, bindings: [], authSource: "invalid_token" };
      return { ...p, authSource: String(req.identity.provider || "oidc").toLowerCase() };
    }
    // Reject simultaneous custom-header JWT + Authorization: Bearer LTT (fail closed)
    if (req.identity && req.identity.resolveLinkedUser && !req.identity.fromBearer) {
      return { kind: "invalid_token", authenticated: false, bindings: [], authSource: "invalid_token" };
    }
    const p = await tokenPrincipal(authorization);
    // An invalid token, an MCP-only token used outside /api/mcp, or one used
    // inside another user's session, never falls back to the session or anonymous access
    if (!p || (session.uid != null && String(p.userId) !== String(session.uid)))
      return { kind: "invalid_token", authenticated: false, bindings: [], authSource: "invalid_token" };
    if (p.token && p.token.mcpOnly && !isMcpRequest(req)) {
      return {
        kind: "invalid_token",
        authenticated: false,
        bindings: [],
        authSource: "invalid_token",
        tokenStatus: 401,
        tokenError: "Token is restricted to /api/mcp.",
      };
    }
    return { ...p, authSource: "token" };
  }
  const session = req.session || {};
  // A custom-header per-request JWT (e.g. OIDC_JWT_HEADER) also takes precedence over cookies
  if (req.identity && req.identity.resolveLinkedUser) {
    const p = await linkedIdentityPrincipal(req.identity);
    if (session.uid != null && (p.userId == null || String(p.userId) !== String(session.uid)))
      return { kind: "invalid_token", authenticated: false, bindings: [], authSource: "invalid_token" };
    return { ...p, authSource: String(req.identity.provider || "oidc").toLowerCase() };
  }
  if (session.uid != null) {
    // Sessions started through a login provider follow that provider
    const linked =
      !session.provider ||
      (siteAccess.hasProvider(session.provider) &&
        (await require("./providers").stillLinked(session.uid, session.provider)));
    let p = linked ? await userPrincipal(session.uid) : null;
    // A local session of an account that has since been linked to an enabled provider (or whose
    // provider came back) follows that provider's rechecks, like the account's tokens
    const allowed = p && (session.provider ? true : await accountAllowed(p, true));
    // Read again: that recheck may have changed the account's groups
    if (allowed && !session.provider) p = (await userPrincipal(session.uid)) || p;
    if (allowed) {
      // Signed in locally while the proxy also identifies the request: like AUTH=csso, the
      // proxy user stays the identity and the local account's access is added on top
      if (req.identity && req.identity.provider === "proxy") {
        const ext = await externalPrincipal(req.identity);
        return {
          ...ext,
          authSource: "proxy+session",
          // The local account still owns what it creates (tokens), as with AUTH=csso
          userId: p.userId,
          localUserId: p.userId,
          localUsername: p.username,
          groupIds: Array.from(new Set([...ext.groupIds, ...p.groupIds])),
          bindings: [...ext.bindings, ...p.bindings],
        };
      }
      return { ...p, authSource: "session" };
    }
    req.staleSession = true;
  }
  if (req.identity) {
    const p = await externalPrincipal(req.identity);
    return { ...p, authSource: String(req.identity.provider || "external").toLowerCase() };
  }
  const anon = await anonymousPrincipal();
  return { ...anon, authSource: "anonymous" };
}

// Express middleware: attaches req.principal (never denies)
function principalMiddleware(req, res, next) {
  resolvePrincipal(req)
    .then((p) => {
      req.principal = p;
      const reqPathname = String(req.originalUrl || req.url || req.path || "").split("?")[0];
      const isPublicOAuthMetadata = reqPathname.startsWith("/.well-known/oauth-protected-resource");
      if (
        !isPublicOAuthMetadata &&
        p.kind === "invalid_token" &&
        p.tokenStatus === 401 &&
        p.tokenError
      ) {
        return res.status(401).json({ status: "failure", message: p.tokenError });
      }
      // The session's account was deleted or may no longer log in: sign it out
      if (req.staleSession && req.session) {
        req.session.uid = null;
        req.session.user = "guest";
        if (!req.identity) {
          req.user = "guest";
          req.groups = {};
        }
      }
      if (p.kind === "token") {
        req.isLongTermToken = true;
        req.user = p.username;
        req.groups = {};
        req.identity = undefined;
      } else if (p.kind === "invalid_token") {
        req.groups = {};
        req.identity = undefined;
      } else if (
        p.kind === "user" &&
        p.provider &&
        p.username &&
        (p.userId != null || p.provider === "proxy")
      ) {
        req.user = p.username;
      }
      next();
    })
    .catch((err) => {
      logger("error", "Failed to resolve request principal.", req.originalUrl, req, err);
      req.principal = { kind: "anonymous", authenticated: false, bindings: [] };
      next();
    });
}

module.exports = {
  principalMiddleware,
  resolvePrincipal,
  userPrincipal,
  externalPrincipal,
  invalidate,
  onInvalidate,
  invalidateSession,
  onSessionInvalidate,
  hashToken,
  isMcpRequest,
  tokenExpired,
  unusableLegacyToken,
  scrubLegacyTokenColumn,
  tokensOffFor,
  siteAccess,
};
