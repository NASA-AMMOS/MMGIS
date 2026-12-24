require("dotenv").config();

const siteAccess = require("../API/permissions/siteAccess");
const providers = require("../API/permissions/providers");
const connections = require("../API/connections");
// Defines auth_connections before the table sync
require("../API/connections/models");
{
  const authConfigErrors = siteAccess.validate();
  if (authConfigErrors.length > 0) {
    console.error(
      "\nMMGIS cannot start because of its authentication settings:\n  - " +
        authConfigErrors.join("\n  - ") +
        "\nSee docs/pages/Setup/ENVs/ENVs.md.\n",
    );
    process.exit(1);
  }
}

const fs = require("fs");
const http = require("http");
const https = require("https");
const { Pool } = require("pg");
var path = require("path");
const packagejson = require("../package.json");
const configurePackageJson = require("../configure/package.json");
var bodyParser = require("body-parser");
const cookieParser = require("cookie-parser");
const express = require("express");
var swaggerUi = require("swagger-ui-express");
var swaggerDocumentMain = require("../docs/mmgis-openapi.json");

const createError = require("http-errors");
const cors = require("cors");
const logger = require("../API/logger");

// A rejected promise a route forgot to catch fails that request, not the server
process.on("unhandledRejection", (reason) => {
  logger(
    "error",
    "Unhandled promise rejection.",
    "server",
    null,
    reason instanceof Error ? reason : new Error(String(reason))
  );
});
// Plugins from outside core run in this process (API/pluginFaults.js says which errors they can
// cause without stopping MMGIS for everyone); anything else still stops it.
process.on("uncaughtException", (err) => {
  const pluginFaults = require("../API/pluginFaults");
  const survivable = pluginFaults.isPluginFault(err);
  const from = pluginFaults.pluginOf(err);
  logger(
    "error",
    survivable
      ? `Uncaught error from ${from ? `the ${from.family} plugin in ${from.dir}` : "a network socket"}; MMGIS keeps running.`
      : "Uncaught error; MMGIS is stopping.",
    "server",
    null,
    err instanceof Error ? err : new Error(String(err))
  );
  if (!survivable) process.exit(1);
});
const { apilimiter, authLimiter, computeLimiter, nginxAuthLimiter, rejectLongUsername } = require("./rateLimiters");
const compression = require("compression");

const session = require("express-session");

const testEnv = require("../API/testEnv");

const utils = require("../API/utils");

const { sequelize } = require("../API/connection");
const { getRequestHost, isOriginAllowed } = require("../API/origin");
const crypto = require("crypto");
const policy = require("../API/permissions/policy");
const { principalMiddleware } = require("../API/permissions/principal");
const {
  authorize,
  resolvers,
  can,
  missionNamesWith,
  ensurePrincipal,
  registerRouter,
  undeclaredRoutes,
  undeclaredPluginRoutes,
} = require("../API/permissions/authorize");

const setups = require("../API/setups");

const {
  updateTools,
  updateComponents,
  updateInteractions,
  updateLayerTypes,
  updateLayerAttachments,
} = require("../API/updateTools");

const { websocket } = require("../API/websocket");

const { setSPICEKernelDownloadSchedule } = require("../spice/getKernels");

const initAdjacentServersProxy = require("../adjacent-servers/adjacent-servers-proxy");
const adjacentServers = require("../adjacent-servers/adjacent-servers");

const WebSocket = require("isomorphic-ws");

const chalk = require("chalk");

const middleware = require("./middleware").middleware;
const {
  checkMissionFileViewingPermission,
} = require("../plugins/core/backend/Config/routes/configs");
const GeneralOptions = require("../plugins/core/backend/GeneralOptions/models/generaloptions");

// Landing page theme/logo from General Options; the loading page uses them before the bundle loads
async function getLandingPageInjection() {
  let lp = {};
  try {
    const row = await GeneralOptions.findOne({ where: { id: 1 } });
    lp = (row && row.options && row.options.landingPage) || {};
  } catch (err) {}
  const logoUrl = typeof lp.logoUrl === "string" ? lp.logoUrl.trim() : "";
  return {
    LANDING_THEME: lp.theme === "light" ? "light" : "dark",
    // JS-string-escaped (no surrounding quotes); Pug HTML-escapes it on top
    LANDING_LOGO_URL: JSON.stringify(logoUrl).slice(1, -1),
  };
}

const isDevEnv = process.env.NODE_ENV === "development";

//Username to use when not logged in
const guestUsername = "guest";

const ROOT_PATH = isDevEnv ? "" : process.env.ROOT_PATH || "";

if (!(process.env.PUBLIC_URL == null || process.env.PUBLIC_URL == ""))
  logger(
    "warn",
    `The 'PUBLIC_URL' env is deprecated. Please using 'ROOT_PATH' instead.`,
  );

const rootDir = `${__dirname}/..`;

///////////////////////////
const app = express();

const isDocker = utils.isDocker();
process.env.IS_DOCKER = isDocker ? "true" : "false";

// Load the permissions.json file, which maps LDAP groups to permission sets.
// This application has two permission sets: "users" and "admins".
let permissions = {};
permissions.users = process.env.PROXY_GROUPS
  ? JSON.parse(process.env.PROXY_GROUPS)
  : [];

// The port your application runs on must only be exposed locally. The
// authenticating proxy (AUTH_PROVIDERS proxy) will run on a different port, which will be exposed externally.
const port = parseInt(process.env.PORT || "8888", 10);

/** set the session for application */
const thirdPartyCookies = process.env.THIRD_PARTY_COOKIES === "true";
const sessionCookieSecure = process.env.SESSION_COOKIE_SECURE;
if (
  sessionCookieSecure &&
  sessionCookieSecure !== "true" &&
  sessionCookieSecure !== "false"
) {
  logger(
    "infrastructure_error",
    "FATAL: SESSION_COOKIE_SECURE must be true, false, or unset.",
    "server",
  );
  process.exit(1);
}
if (thirdPartyCookies && sessionCookieSecure === "false") {
  logger(
    "infrastructure_error",
    "FATAL: SESSION_COOKIE_SECURE=false is incompatible with THIRD_PARTY_COOKIES=true.",
    "server",
  );
  process.exit(1);
}
const cookieOptions = {
  maxAge: 86400000,
  sameSite: thirdPartyCookies ? "None" : "Lax",
  secure:
    sessionCookieSecure === "true"
      ? true
      : sessionCookieSecure === "false"
        ? false
        : process.env.HTTPS === "true" || thirdPartyCookies
          ? true
          : "auto",
};

const sessionPoolMax =
  process.env.DB_POOL_MAX != null
    ? parseInt(process.env.DB_POOL_MAX, 10) || 10
    : 10;
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASS,
  port: process.env.DB_PORT || "5432",
  max: sessionPoolMax,
  ssl:
    process.env.DB_SSL === "true"
      ? {
          require: true,
          rejectUnauthorized: true,
          ca:
            process.env.DB_SSL_CERT_BASE64 != null &&
            process.env.DB_SSL_CERT_BASE64 !== ""
              ? Buffer.from(process.env.DB_SSL_CERT_BASE64, "base64").toString(
                  "utf-8",
                )
              : process.env.DB_SSL_CERT != null &&
                  process.env.DB_SSL_CERT !== ""
                ? fs.readFileSync(process.env.DB_SSL_CERT)
                : false,
        }
      : false,
  // Fail instead of hanging when the database can't be reached
  connectionTimeoutMillis: 10000,
});
// An idle client losing its connection (Postgres restart, failover) emits "error" on the
// pool; without a listener Node treats it as uncaught and the whole server exits.
pool.on("error", (err) => {
  logger("error", `Session store database connection lost: ${err.message}`, "server");
});
const sessionSecret = process.env.SECRET;
if (!sessionSecret) {
  logger(
    "infrastructure_error",
    "FATAL: The SECRET environment variable is not set. Please set it to a strong random string for session security.",
    "server",
  );
  process.exit(1);
}
if (sessionSecret.length < 24) {
  logger(
    "infrastructure_error",
    "FATAL: The SECRET environment variable is too short (minimum 24 characters). Please set it to a strong random string for session security.",
    "server",
  );
  process.exit(1);
}
const helmet = require("helmet");
let helmetConfig = {
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'", "blob:", "'unsafe-inline'", "'unsafe-eval'"],
      scriptSrc: ["'self'", "blob:", "'unsafe-inline'", "'unsafe-eval'"],
      scriptSrcAttr: null,
      imgSrc: ["*", "data:", "blob:", "'unsafe-inline'"],
      styleSrc: ["*", "data:", "blob:", "'unsafe-inline'"],
      fontSrc: ["*", "data:", "blob:", "'unsafe-inline'"],
      connectSrc: ["*"],
      mediaSrc: ["*", "data:", "blob:"],
      frameAncestors: process.env.FRAME_ANCESTORS
        ? JSON.parse(process.env.FRAME_ANCESTORS)
        : "'none'",
      frameSrc: process.env.FRAME_SRC
        ? JSON.parse(process.env.FRAME_SRC)
        : "'none'",
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginResourcePolicy: false,
};
app.use(helmet(helmetConfig));

// Public static assets - served before session middleware to avoid unnecessary cookies
app.use(`${ROOT_PATH}/public`, express.static(path.join(rootDir, "/public")));
app.use(
  `${ROOT_PATH}/README.md`,
  express.static(path.join(rootDir, "/README.md")),
);
if (process.argv.includes("--with_examples"))
  app.use(
    `${ROOT_PATH}/examples`,
    express.static(path.join(rootDir, "/examples")),
  );

const pgSessionStore = new (require("connect-pg-simple")(session))({
  pool,
});
// Short-TTL read cache + touch throttle in front of connect-pg-simple so tile bursts
// don't hit Postgres on every request; mutations (set/destroy) immediately evict.
const SESSION_CACHE_TTL = 5 * 1000;
const SESSION_TOUCH_INTERVAL = 60 * 1000;
const SESSION_CACHE_MAX_ENTRIES = 10000;
const sessionReadCache = new Map();
const sessionLastTouch = new Map();
let sessionCacheGen = 0;
const origGet = pgSessionStore.get.bind(pgSessionStore);
const origSet = pgSessionStore.set.bind(pgSessionStore);
const origDestroy = pgSessionStore.destroy.bind(pgSessionStore);
const origTouch = pgSessionStore.touch
  ? pgSessionStore.touch.bind(pgSessionStore)
  : null;
pgSessionStore.get = (sid, cb) => {
  const hit = sessionReadCache.get(sid);
  if (hit && Date.now() - hit.ts < SESSION_CACHE_TTL) {
    if (hit.expiresAt && hit.expiresAt <= Date.now()) {
      sessionReadCache.delete(sid);
    } else {
      // Return a shallow clone so per-request mutations don't corrupt the cached copy
      return cb(null, hit.val ? JSON.parse(hit.val) : null);
    }
  }
  const gen = sessionCacheGen;
  return origGet(sid, (err, sess) => {
    if (!err && gen === sessionCacheGen) {
      if (sessionReadCache.size >= SESSION_CACHE_MAX_ENTRIES) {
        sessionReadCache.clear();
      }
      const exp =
        sess && sess.cookie && sess.cookie.expires
          ? new Date(sess.cookie.expires).getTime()
          : 0;
      sessionReadCache.set(sid, {
        ts: Date.now(),
        expiresAt: Number.isFinite(exp) ? exp : 0,
        val: sess ? JSON.stringify(sess) : null,
      });
    }
    cb(err, sess);
  });
};
pgSessionStore.set = (sid, sess, cb) => {
  sessionCacheGen++;
  sessionReadCache.delete(sid);
  return origSet(sid, sess, cb);
};
pgSessionStore.destroy = (sid, cb) => {
  sessionCacheGen++;
  sessionReadCache.delete(sid);
  sessionLastTouch.delete(sid);
  // Invalidate only this session's WebSocket viewer cache immediately so logged-out
  // sockets stop receiving restricted broadcasts with a 0 ms window without flushing other clients.
  require("../API/permissions/principal").invalidateSession(sid);
  return origDestroy(sid, cb);
};
require("../API/permissions/principal").onInvalidate(() => {
  sessionCacheGen++;
  sessionReadCache.clear();
  sessionLastTouch.clear();
});
require("../API/permissions/principal").onSessionInvalidate(({ sessionId } = {}) => {
  if (sessionId) {
    sessionReadCache.delete(sessionId);
    sessionLastTouch.delete(sessionId);
  }
});
if (origTouch) {
  pgSessionStore.touch = (sid, sess, cb) => {
    const now = Date.now();
    const last = sessionLastTouch.get(sid) || 0;
    if (now - last < SESSION_TOUCH_INTERVAL) {
      return cb && cb();
    }
    if (sessionLastTouch.size >= SESSION_CACHE_MAX_ENTRIES) {
      sessionLastTouch.clear();
    }
    sessionLastTouch.set(sid, now);
    return origTouch(sid, sess, cb);
  };
}

const sessionMiddleware = session({
  secret: sessionSecret,
  name: "MMGISSession",
  resave: false,
  cookie: cookieOptions,
  saveUninitialized: false,
  store: pgSessionStore,
});
app.use(sessionMiddleware);
app.use(connections.carryGuestConnections);

if (process.env.SPICE_SCHEDULED_KERNEL_DOWNLOAD === "true")
  setSPICEKernelDownloadSchedule(
    process.env.SPICE_SCHEDULED_KERNEL_DOWNLOAD_ON_START,
    process.env.SPICE_SCHEDULED_KERNEL_CRON_EXPR,
  );

///

///////////////////////////

// This is application-level middleware, written to run for all requests.
providers
  .providerWarnings()
  .forEach((warning) => logger("warn", warning, "server"));
connections
  .startupWarnings()
  .forEach((warning) => logger("warn", warning, "server"));

// Identifies the request through the enabled login providers (e.g. proxy)
const identityHandler = (req, res, next) => {
  // For this application, every HTTP request is a direct response to user
  // activity, so we can set the activity header to true on every response.
  res.set("X-Activity", "true");

  //Also hardcoded a few places on the front-end and maybe initial Lead file creation
  req.leadGroupName = "mmgis-group";

  providers
    .identify(req)
    .then((identity) => {
      if (identity) {
        req.identity = identity;
        req.groups = Object.fromEntries(identity.groups.map((g) => [g, true]));
        if (identity.provider === "proxy" && (identity.strictGroups || identity.groups).includes(process.env.PROXY_LEAD_GROUP))
          req.groups[req.leadGroupName] = true;
        req.user = identity.username;
        if (identity.provider === "proxy") {
          req.proxyAuthenticated = true;
          // Remembered for websocket upgrades that arrive without the proxy headers
          if (req.session) {
            const saved = {
              subject: identity.subject,
              username: identity.username,
              groups: identity.groups,
              session: identity.session,
            };
            if (JSON.stringify(req.session.proxyIdentity) !== JSON.stringify(saved)) req.session.proxyIdentity = saved;
          }
          if (identity.session) req.proxySessionID = identity.session;
        }
        next();
        return;
      }
      sessionIdentity(req);
      next();
    })
    .catch(next);
};

// Where the proxy reports its session status and signs people out (frontend polling and Sign out)
function proxyUrls() {
  const c = require("../plugins/core/auth/Proxy/plugin.js").config();
  return { status: c.statusUrl, logout: c.logoutUrl, login: c.loginUrl, refresh: c.refreshUrl };
}

function sessionIdentity(req) {
  req.user = req.session.user || guestUsername;
  let leads = process.env.LEADS ? JSON.parse(process.env.LEADS) : [];
  req.groups = {};
  if (leads.indexOf(req.user) != -1) req.groups[req.leadGroupName] = true;
}

function setContentType(req, res, next) {
  res.setHeader("Content-Type", "application/json");
  next();
}

function checkHeadersCodeInjection(req, res, next) {
  let injectionWords = ["<script>"];

  let code_injected = false;

  // Get the whole requested link from users
  let fullUrl = req.protocol + "://" + req.get("host") + "/apis" + req.url;
  let lowerURL = fullUrl.toLowerCase();

  for (let w in injectionWords) {
    if (lowerURL.includes(injectionWords[w])) {
      code_injected = true;
    }
  }

  if (code_injected) {
    res.send({
      Warning:
        "You are not allowed to inject bad code to the application. Your action will be reported!",
      "Your IP": req.headers["x-forwarded-for"] || req.socket.remoteAddress,
      "Requested URL": fullUrl,
    });
    res.end();
  } else {
    const origin = req.get("Origin");
    if (origin && isOriginAllowed(origin, getRequestHost(req))) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Methods", "GET, POST");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Origin, X-Requested-with, Content-Type, Methods",
      );
      res.setHeader("Vary", "Origin");
    }
    next();
  }
}

// Requires a signed-in principal (session user, proxy user or token)
function stopGuests(req, res, next) {
  ensurePrincipal(req)
    .then((principal) => {
      if (principal.authenticated) next();
      else res.send({ status: "failure", message: "User is not logged in." });
    })
    .catch(next);
}

/**
 * ensureGroup - Checks if user is in ANY of the allowed groups.
 * Only applies when the proxy login provider is enabled.
 *
 * @param {array} allowedGroups - An array of group names.
 * @return {function}
 */
function ensureGroup(allowedGroups) {
  return (req, res, next) => {
    if (!siteAccess.hasProvider("proxy") || !req.proxyAuthenticated) {
      next();
      return;
    }

    if (req.groups !== undefined) {
      for (const group of allowedGroups) {
        if (Object.keys(req.groups).indexOf(group) != -1 && req.groups[group]) {
          next();
          return;
        } else if (process.env.NODE_ENV === "development") {
          next();
          return;
        }
      }
    } else if (process.env.NODE_ENV === "development") {
      next();
      return;
    }

    res.render("unauthorized", { user: req.user, PROXY_LOGOUT_URL: proxyUrls().logout });
    return;
  };
}

const ADMIN_CAPABILITIES = policy.ADMIN_CAPABILITIES;
function isAdminPrincipal(principal) {
  const caps = policy.capabilitiesOf(principal);
  return ADMIN_CAPABILITIES.some((c) => caps.includes(c));
}

function renderAdminLogin(req, res, principal) {
  const signedIn =
    principal && principal.authenticated && principal.kind !== "token";
  res.render("adminlogin", {
    user: req.user,
    SIGNED_IN_AS: signedIn ? principal.username || req.user || "" : null,
    LOGIN_FORMS: providers.loginForms(undefined, { configure: true }),
    LOGIN_LINKS: providers.loginLinks(),
    RETURN_TO: providers.returnTo(req.originalUrl),
    VERSION: configurePackageJson.version,
    ROOT_PATH: isDevEnv
      ? ""
      : process.env.ROOT_PATH
        ? process.env.ROOT_PATH + "/"
        : "",
  });
}

/**
 * ensureAdmin - Requires an administrator (anyone holding an admin capability).
 * Route-level authorize() calls decide what that administrator may actually do.
 * Kept for plugins; core routes declare capabilities with s.authorize.
 */
function ensureAdmin(
  toLoginPage,
  denyLongTermTokens,
  allowGets,
  allowPosts,
  disallow,
) {
  return (req, res, next) => {
    const url = req.originalUrl.split("?")[0].toLowerCase();
    const notDisallowed =
      disallow == null || disallow.filter((p) => url.endsWith(p)).length == 0;
    if (
      notDisallowed &&
      ((allowGets === true && req.method === "GET") ||
        (allowPosts === true && req.method === "POST"))
    ) {
      ensureUser({ forbid: true })(req, res, next);
      return;
    }
    ensurePrincipal(req)
      .then((principal) => {
        const remoteAddress =
          req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        if (principal.kind === "invalid_token") {
          res.status(401).send({ status: "failure", message: "Unauthorized Token!" });
          logger(
            "warn",
            `Unauthorized token call made and rejected (from ${remoteAddress})`,
            req.originalUrl,
            req,
          );
          return;
        }
        // Pages are for browser sessions; tokens get the login page as before
        if (toLoginPage && principal.kind === "token") {
          renderAdminLogin(req, res);
          return;
        }
        if (denyLongTermTokens && principal.kind === "token") {
          res.send({ status: "failure", message: "Unauthorized!" });
          return;
        }
        if (isAdminPrincipal(principal)) {
          next();
          return;
        }
        if (toLoginPage) {
          renderAdminLogin(req, res, principal);
          return;
        }
        res.send({ status: "failure", message: "Unauthorized!" });
        logger(
          "warn",
          `Unauthorized call made and rejected (from ${remoteAddress})`,
          req.originalUrl,
          req,
        );
      })
      .catch(next);
  };
}

// 403 for file routes: styled page for browsers, plain status otherwise
function sendForbidden(req, res) {
  if (req.accepts(["json", "html"]) === "html")
    res.status(403).render("forbidden", { HOME: `${ROOT_PATH}/` });
  else if ((req.originalUrl || "").startsWith(`${ROOT_PATH}/api/`))
    res.status(403).send({ status: "failure", message: "Unauthorized" });
  else res.sendStatus(403);
}

// Lets the request through when the site allows guests or the caller is signed in.
// options.forbid: respond 403 instead of rendering the login page (for file routes)
function ensureUser(options = {}) {
  return (req, res, next) => {
    ensurePrincipal(req)
      .then((principal) => {
        if (principal.kind === "invalid_token") {
          res.status(401).send({ status: "failure", message: "Unauthorized Token!" });
          return;
        }
        if (principal.authenticated || siteAccess.guestsAllowed()) {
          next();
          return;
        }
        if (options.forbid) sendForbidden(req, res);
        // Sites with no login form or login links sign in through their authenticating proxy
        else if (providers.loginForms().length === 0 && providers.loginLinks().length === 0) {
          res.setHeader("Cache-Control", "private, no-store");
          res.render("unauthorized", { user: null, PROXY_LOGOUT_URL: proxyUrls().logout });
        } else {
          res.setHeader("Cache-Control", "private, no-store");
          res.render("login", {
            user: req.user,
            LOGIN_FORMS: providers.loginForms(),
            LOGIN_LINKS: providers.loginLinks(),
            RETURN_TO: providers.returnTo(req.originalUrl),
            CLEARANCE_NUMBER: process.env.CLEARANCE_NUMBER || "CL##-####",
            CONTACT_INFO: process.env.CONTACT_INFO || "None Provided",
            AUTH_LOCAL_ALLOW_SIGNUP: siteAccess.selfSignupAllowed(),
            ROOT_PATH: isDevEnv
              ? ""
              : process.env.ROOT_PATH
                ? process.env.ROOT_PATH + "/"
                : "",
          });
        }
      })
      .catch(next);
  };
}

// Site gate for adjacent server proxies. Reads follow the site gate; other methods
// need an admin + same-origin check (CSRF guard when THIRD_PARTY_COOKIES=true).
// Tokens also need the capability for that server and method.
const { sameOriginOnly: adjacentSameOriginOnly } = require("../API/connections/routes");
function ensureUserForAdjacentServers(server) {
  const gate = ensureUser({ forbid: true });
  const admin = ensureAdmin();
  const tokenAllowed = (req, res, next) =>
    ensurePrincipal(req)
      .then((p) =>
        policy.canUseAdjacentServer(p, req.method, server, req.path)
          ? next()
          : res.status(403).send({ status: "failure", message: "Unauthorized!" }),
      )
      .catch(next);
  return (req, res, next) => {
    const then = () => tokenAllowed(req, res, next);
    if (req.method === "GET" || req.method === "HEAD") return gate(req, res, then);
    return adjacentSameOriginOnly(req, res, () => admin(req, res, then));
  };
}

var swaggerOptions = {
  customCssUrl: ["/docs/swagger/swaggerCSS.css"],
  customJs: ["/docs/swagger/swaggerJS.js"],
};

const useSwaggerSchema =
  (schema) =>
  (...args) =>
    swaggerUi.setup(schema, swaggerOptions)(...args);

///
adjacentServers();
//

let s = {
  app: app,
  identityHandler,
  setContentType,
  checkHeadersCodeInjection,
  stopGuests,
  ensureGroup,
  ensureAdmin,
  ensureUser,
  ensurePrincipal,
  ensureUserForAdjacentServers,
  authorize,
  resolvers,
  can,
  missionNamesWith,
  registerRouter,
  siteAccess,
  policy,
  swaggerUi,
  useSwaggerSchema,
  permissions,
  ROOT_PATH,
  // For backend plugins: connections.token(req, id), connections.rejected(req, id, token),
  // connections.unavailable(id, message?), connections.connectionRequired(res, err)
  connections: {
    token: connections.token,
    rejected: connections.rejected,
    unavailable: connections.unavailable,
    connectionRequired: connections.connectionRequired,
    ConnectionRequiredError: connections.ConnectionRequiredError,
  },
};

// Which proxies' X-Forwarded-For to trust for the client IP (rate limits, logs). Defaults to the first one.
function trustProxySetting(v) {
  if (v == null || v === "") return 1;
  if (v === "false") return false;
  if (v === "true") return true;
  if (/^\d+$/.test(v)) return parseInt(v, 10);
  return v;
}
app.set("trust proxy", trustProxySetting(process.env.TRUST_PROXY));

app.use(`${ROOT_PATH}/api/`, apilimiter);

// gzip!!
app.use(compression({ filter: shouldCompress }));
function shouldCompress(req, res) {
  // Disable compression of images since they're already compressed
  if (
    req.headers["content-type"] &&
    req.headers["content-type"].indexOf("image") != -1
  ) {
    return false;
  }

  // fallback to standard filter function
  return compression.filter(req, res);
}

/***********************************************************
 * This part is for setting up the express framework and its
 * configuration for having more security
 **********************************************************/
app.set("etag", false);
app.disable("x-powered-by");
app.disable("Origin");

app.use(
  `${ROOT_PATH}/api/docs`,
  ensureUser({ forbid: true }),
  swaggerUi.serve,
  useSwaggerSchema(swaggerDocumentMain),
);

// Pug is used to render pages.
app.set("view engine", "pug");

// Skip global CORS and global 10mb body parsing on /api/mcp: the MCP router
// enforces its own strict Origin check (without trusting X-Forwarded-Host) and
// parses JSON after rate-limiting under MCP_MAX_BODY_SIZE.
const mcpEndpointPath = `${ROOT_PATH}/api/mcp`;
const isMcpEndpointRequest = (req) => {
  const p = String(req.path || req.originalUrl || "").split("?")[0].replace(/\/+$/, "");
  return p === mcpEndpointPath;
};

app.use((req, res, next) => {
  if (isMcpEndpointRequest(req)) return next();
  cors({
    credentials: true,
    origin: (origin, callback) => {
      callback(null, isOriginAllowed(origin, getRequestHost(req)));
    },
  })(req, res, next);
});

// Ensure the identity handler runs on every request.
app.use(identityHandler);
app.use(principalMiddleware);

// Mount adjacent server proxies after identity/principal middleware so proxy-auth
// and session principals are populated before ensureUserForAdjacentServers runs.
initAdjacentServersProxy(
  app,
  isDocker,
  ensureAdmin,
  ensureUserForAdjacentServers,
);

//app.use(logger('dev'));
//app.use(express.json());

const largeBodyLimit = "500mb";
for (const route of [
  `${ROOT_PATH}/api/configure`,
  `${ROOT_PATH}/api/datasets`,
  `${ROOT_PATH}/api/files`,
  `${ROOT_PATH}/api/geodatasets`,
]) {
  app.use(route, bodyParser.json({ limit: largeBodyLimit }));
  app.use(
    route,
    bodyParser.urlencoded({ limit: largeBodyLimit, extended: true }),
  );
}
const mediumBodyLimit = "50mb";
for (const route of [`${ROOT_PATH}/api/draw`, `${ROOT_PATH}/api/utils`]) {
  app.use(route, bodyParser.json({ limit: mediumBodyLimit }));
  app.use(
    route,
    bodyParser.urlencoded({ limit: mediumBodyLimit, extended: true }),
  );
}
const defaultJsonParser = bodyParser.json({ limit: "10mb" });
const defaultUrlencodedParser = bodyParser.urlencoded({
  limit: "10mb",
  extended: true,
});
app.use((req, res, next) => {
  if (isMcpEndpointRequest(req)) return next();
  return defaultJsonParser(req, res, next);
});
app.use((req, res, next) => {
  if (isMcpEndpointRequest(req)) return next();
  return defaultUrlencodedParser(req, res, next);
});

// Express 5 no longer initializes req.body to {} — it is undefined when no
// body-parser middleware has matched the Content-Type.  Many route handlers
// (files, draw, datasets, etc.) access req.body.* without null-checking, so
// we restore Express 4 behaviour here to avoid 500s on empty-body POSTs.
app.use((req, res, next) => {
  if (!isMcpEndpointRequest(req) && req.body === undefined) req.body = {};
  next();
});

app.use(cookieParser());
// app.set('Origin', false);
// After CORS, so allowed cross-origin pages can read the refusal
app.use(rejectLongUsername);

/*Require all dynamic backend setup scripts
and return functions that bulk run their functions
*/
console.log(chalk.cyan("\nPlugging in Backends..."));
setups.getBackendSetups(function (setups) {
  //Sync all tables
  sequelize
    .sync()
    .then(() => {
      logger(
        "success",
        "All needed tables exist or have been successfully created!",
        "server",
      );

      //////Setups SYNC//////
      setups.synced(s);

      return null;
    })
    .catch((error) =>
      logger(
        "infrastructure_error",
        "Database tables might not be synced properly! " + error,
        "server",
      ),
    );

  // Authenticated static routes - must remain after session middleware
  const staticCacheHeaders = (maxAgeSec) => ({
    etag: true,
    setHeaders: (res) => {
      const visibility = siteAccess.guestsAllowed() ? "public" : "private";
      res.setHeader("Cache-Control", `${visibility}, max-age=${maxAgeSec}`);
    },
  });

  app.use(
    `${ROOT_PATH}/build`,
    ensureUser({ forbid: true }),
    express.static(path.join(rootDir, "/build"), staticCacheHeaders(3600)),
  );
  app.use(
    `${ROOT_PATH}/docs`,
    ensureUser({ forbid: true }),
    express.static(path.join(rootDir, "/docs"), staticCacheHeaders(3600)),
  );
  app.use(
    `${ROOT_PATH}/configure/build`,
    ensureUser({ forbid: true }),
    express.static(
      path.join(rootDir, "/configure/build"),
      staticCacheHeaders(3600),
    ),
  );
  app.use(
    `${ROOT_PATH}/configure/public`,
    ensureUser({ forbid: true }),
    express.static(
      path.join(rootDir, "/configure/public"),
      staticCacheHeaders(3600),
    ),
  );

  const missionCacheHeaders = (maxAgeSec) => ({
    etag: true,
    setHeaders: (res) => {
      // Only allow shared public caching when the request itself was served anonymously;
      // authenticated responses (which may be for restricted missions even under SITE_ACCESS=public)
      // stay private for external CDNs while Nginx auth_request can still cache them safely.
      const isAnon =
        siteAccess.guestsAllowed() &&
        !(res.req && res.req.principal && res.req.principal.authenticated);
      const visibility = isAnon ? "public" : "private";
      res.setHeader("Cache-Control", `${visibility}, max-age=${maxAgeSec}`);
    },
  });

  app.use(
    `${ROOT_PATH}/Missions`,
    ensureUser({ forbid: true }),
    checkMissionFileViewingPermission(sendForbidden),
    middleware.missions(ROOT_PATH),
    express.static(path.join(rootDir, "/Missions"), missionCacheHeaders(300)),
  );

  // Lightweight internal auth subrequest endpoint for Nginx auth_request.
  // Runs MMGIS's exact site, mission-file, and adjacent-server RBAC checks so Nginx can
  // safely serve shared cached tiles while enforcing full per-user/per-mission roles.
  const missionPermissionCheck = checkMissionFileViewingPermission(
    (_req, _res) => _res.sendStatus(403),
  );
  function normalizeNginxAuthPath(rawUri) {
    let p = String(rawUri || "").split("?")[0];
    if (!p || p.includes("\0")) return null;
    for (let i = 0; i < 5; i++) {
      let decoded;
      try {
        decoded = decodeURIComponent(p);
      } catch {
        return null;
      }
      if (decoded === p) break;
      p = decoded;
    }
    if (/%[0-9a-f]{2}/i.test(p) || p.includes("\0")) return null;
    const normalized = path.posix.normalize(p.replace(/\\/g, "/"));
    return { decoded: normalized, lower: normalized.toLowerCase() };
  }
  app.get(
    `${ROOT_PATH}/_internal/nginx-auth`,
    nginxAuthLimiter,
    authorize.public("internal Nginx auth_request; enforces RBAC in handler"),
    (req, res, next) => {
      res.setHeader("Cache-Control", "private, no-store");
      const expectedSecret = process.env.NGINX_AUTH_SECRET;
      if (expectedSecret) {
        const provided = String(req.get("X-MMGIS-Internal-Auth") || "");
        const a = Buffer.from(provided, "utf8");
        const b = Buffer.from(expectedSecret, "utf8");
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          return res.sendStatus(404);
        }
      }
      const rawUri = String(req.get("X-Original-URI") || "");
      const method = String(req.get("X-Original-Method") || "GET").toUpperCase();
      const norm = normalizeNginxAuthPath(rawUri);
      if (!rawUri || !norm) {
        return res.sendStatus(403);
      }
      const rootPrefix = (ROOT_PATH || "").toLowerCase();
      let decodedPath = norm.decoded;
      let stripped = norm.lower;
      if (rootPrefix) {
        if (!stripped.startsWith(rootPrefix + "/")) {
          return res.sendStatus(403);
        }
        decodedPath = decodedPath.slice(rootPrefix.length);
        stripped = stripped.slice(rootPrefix.length);
      }

      ensurePrincipal(req)
        .then((principal) => {
          if (principal.kind === "invalid_token") return res.sendStatus(401);
          if (!principal.authenticated && !siteAccess.guestsAllowed()) {
            return res.sendStatus(403);
          }

          if (stripped === "/missions" || stripped.startsWith("/missions/")) {
            const subPath = decodedPath.slice("/missions".length) || "/";
            const folder = subPath.split("/").filter(Boolean)[0];
            if (!folder) return res.sendStatus(403);
            const subReq = Object.create(req, {
              path: { value: subPath, configurable: true },
            });
            return missionPermissionCheck(subReq, res, () => res.sendStatus(204));
          }

          if (
            stripped.startsWith("/titiler/") ||
            stripped.startsWith("/titilerpgstac/")
          ) {
            const isPgstac = stripped.startsWith("/titilerpgstac/");
            const serverName = isPgstac ? "titiler-pgstac" : "titiler";
            const subPath = stripped.slice(
              isPgstac ? "/titilerpgstac".length : "/titiler".length,
            );
            if (!isPgstac && stripped.includes("/cog/stac")) {
              if (!isAdminPrincipal(principal)) return res.sendStatus(403);
            }
            if (method !== "GET" && method !== "HEAD") {
              if (!isAdminPrincipal(principal)) return res.sendStatus(403);
            }
            if (!policy.canUseAdjacentServer(principal, method, serverName, subPath)) {
              return res.sendStatus(403);
            }
            if (!isPgstac) {
              const qIdx = rawUri.indexOf("?");
              const rawUrls =
                qIdx >= 0
                  ? new URLSearchParams(rawUri.slice(qIdx + 1)).getAll("url")
                  : [];
              if (rawUrls.length > 1) return res.sendStatus(403);
              if (rawUrls.length === 1) {
                const {
                  extractMissionSubPathFromTitilerUrl,
                } = require("../adjacent-servers/validateTitilerUrl");
                const missionSub = extractMissionSubPathFromTitilerUrl(rawUrls[0]);
                if (missionSub === "__invalid__") return res.sendStatus(403);
                if (missionSub) {
                  const subReq = Object.create(req, {
                    path: { value: missionSub, configurable: true },
                  });
                  return missionPermissionCheck(subReq, res, () =>
                    res.sendStatus(204),
                  );
                }
              }
            }
            return res.sendStatus(204);
          }

          if (
            stripped.startsWith("/build/") ||
            stripped.startsWith("/configure/build/") ||
            stripped.startsWith("/configure/public/") ||
            stripped.startsWith("/docs/")
          ) {
            return res.sendStatus(204);
          }

          return res.sendStatus(403);
        })
        .catch(next);
    },
  );
  app.get(s.ROOT_PATH + "/resetPassword", (req, res) => {
    const user = req.proxyAuthenticated ? req.user : req.user || "";
    res.render("../views/resetpassword.pug", {
      user: user,
      SITE_ACCESS: siteAccess.getSiteAccess(),
      AUTH_PROVIDERS: siteAccess.getProviders().join(","),
      NODE_ENV: process.env.NODE_ENV,
      ROOT_PATH:
        process.env.NODE_ENV === "development"
          ? ""
          : (process.env.ROOT_PATH ? process.env.ROOT_PATH + "/" : ""),
      CLEARANCE_NUMBER: process.env.CLEARANCE_NUMBER || "CL##-####",
      CONTACT_INFO: process.env.CONTACT_INFO || "None Provided",
    });
  });

  if (isDevEnv) {
    app.use(
      `${ROOT_PATH}/css`,
      ensureUser(),
      express.static(path.join(rootDir, "/css")),
    );
    app.use(
      `${ROOT_PATH}/src`,
      ensureUser(),
      express.static(path.join(rootDir, "/src")),
    );
  }

  // Disable for now
  //app.use("/API/apis", apiRouter);

  // PAGES

  // Validate envs
  if (process.env.NODE_ENV === "development") {
    console.log(chalk.cyan("\nValidating Environment Variables..."));
  }
  testEnv.test(setups.envs, port);

  // Attach any tool plugins to the application
  // We're only doing this for dev because we're assuming
  // build will also call this.
  if (process.env.NODE_ENV === "development") {
    console.log(chalk.cyan("\nPlugging in Tools..."));
    updateTools();

    console.log(chalk.cyan("\nPlugging in Components..."));
    updateComponents();

    console.log(chalk.cyan("\nPlugging in Interactions..."));
    updateInteractions();

    console.log(chalk.cyan("\nPlugging in Layer Types..."));
    updateLayerTypes();

    console.log(chalk.cyan("\nPlugging in Layer Attachments..."));
    updateLayerAttachments();
  }

  //////Setups Init//////
  setups.init(s);
  providers.mountProviderRoutes(app, { registerRouter, authorize, rootPath: ROOT_PATH });
  connections.mountConnectionRoutes(app, { registerRouter, authorize, rootPath: ROOT_PATH });

  // Every registered API route must declare its permission
  const undeclared = undeclaredRoutes();
  if (undeclared.length > 0) {
    logger(
      "infrastructure_error",
      "Routes without a declared permission (use s.authorize, or ctx.authorize in auth providers): " +
        undeclared.map((r) => `${r.methods} ${r.path}`).join(", "),
      "server",
    );
    process.exit(1);
  }
  undeclaredPluginRoutes().forEach(({ plugin, routes }) =>
    logger(
      "warn",
      `Backend plugin '${plugin}' has routes without a declared permission; only the site login gate applies to them (use s.authorize): ${routes.join(", ")}`,
      "server",
    ),
  );

  let httpServer;
  if (process.env.HTTPS == "true") {
    httpServer = https.createServer(
      {
        key: fs.readFileSync(process.env.HTTPS_KEY),
        cert: fs.readFileSync(process.env.HTTPS_CERT),
      },
      app,
    );
  } else httpServer = http.createServer(app);

  // Start listening for requests.
  httpServer.listen(port, (err) => {
    if (process.env.NODE_ENV === "development") {
      setTimeout(setupDevServer, 2000);
      app.get("/", ensureUser(), (req, res) => {
        res.redirect(`http://localhost:${port + 1}`);
      });
    } else {
      // Each calls the ensureGroup middleware,
      // passing to it an array of LDAP group names (which were loaded
      // from the permissions.json file at the top of the file).

      if (ROOT_PATH) {
        app.get(ROOT_PATH, (req, res, next) => {
          if (!req.path.endsWith('/')) {
            res.redirect(301, `${ROOT_PATH}/`);
          } else {
            next();
          }
        });
      }

      app.get(
        `${ROOT_PATH}/`,
        ensureUser(),
        ensureGroup(permissions.users),
        async (req, res) => {
          let user = guestUsername;
          if (req.principal && req.principal.authenticated)
            user = req.principal.username;
          else if (req.user != null) user = req.user;

          const role =
            req.principal && req.principal.authenticated
              ? policy.accountRole(req.principal.bindings || [])
              : "guest";

          const groups = req.groups ? Object.keys(req.groups) : [];
          // Which provider signed this browser in, so the client signs out the right way
          const p = req.principal || {};
          let loginProvider = "";
          if (p.authenticated && p.kind === "external") loginProvider = p.provider || "";
          else if (p.authenticated && p.kind === "user")
            loginProvider = (req.session && req.session.provider) || "local";
          res.render("../build/index.pug", {
            user: user,
            LOGIN_PROVIDER: loginProvider,
            LOGIN_PER_REQUEST: String(p.kind === "external"),
            LOGOUT_URL: providers.logoutUrl(loginProvider) || "",
            PROXY_STATUS_URL: proxyUrls().status,
            PROXY_LOGOUT_URL: proxyUrls().logout,
            PROXY_LOGIN_URL: proxyUrls().login,
            PROXY_REFRESH_URL: proxyUrls().refresh,
            role: role,
            groups: JSON.stringify(groups),
            SITE_ACCESS: siteAccess.getSiteAccess(),
            SELF_SIGNUP: String(siteAccess.selfSignupAllowed()),
            AUTH_PROVIDERS: siteAccess.getProviders().join(","),
            NODE_ENV: process.env.NODE_ENV,
            VERSION: packagejson.version,
            FORCE_CONFIG_PATH: process.env.FORCE_CONFIG_PATH,
            CLEARANCE_NUMBER: process.env.CLEARANCE_NUMBER,
            LINK_PREVIEW_TITLE: process.env.LINK_PREVIEW_TITLE || "MMGIS",
            LINK_PREVIEW_DESCRIPTION:
              process.env.LINK_PREVIEW_DESCRIPTION ||
              "A web-based mapping and localization solution for science operation on planetary missions.",
            ENABLE_MMGIS_WEBSOCKETS: process.env.ENABLE_MMGIS_WEBSOCKETS,
            MAIN_MISSION: process.env.MAIN_MISSION,
            IS_DOCKER: process.env.IS_DOCKER,
            SKIP_CLIENT_INITIAL_LOGIN: process.env.SKIP_CLIENT_INITIAL_LOGIN,
            THIRD_PARTY_COOKIES: process.env.THIRD_PARTY_COOKIES,
            PORT: process.env.PORT,
            ROOT_PATH: ROOT_PATH,
            WEBSOCKET_ROOT_PATH: process.env.WEBSOCKET_ROOT_PATH,
            HOSTS: JSON.stringify({
              scienceIntent: process.env.SCIENCE_INTENT_HOST,
            }),
            ...(await getLandingPageInjection()),
          });
        },
      );
    }
    if (err) {
      logger("infrastructure_error", "MMGIS did not start!", "server");
      return err;
    }

    //////Setups Started//////
    setups.started(s);

    // 404 handler
    app.all("/{*splat}", (req, res, next) => {
      res.status(404).render("error");
    });

    // Global error handler — catches errors forwarded by next(err) or thrown
    // in async route handlers. Prevents unhandled errors from crashing the
    // process; returns a 500 response instead.
    app.use((err, req, res, next) => {
      logger(
        "error",
        "Unhandled route error.",
        req.originalUrl,
        req,
        err,
      );
      if (res.headersSent) {
        return next(err);
      }
      const status = err.statusCode || err.status;
      res.status(status >= 400 && status < 500 ? status : 500).send({
        status: "error",
        message: "Internal server error.",
      });
    });

    logger(
      "success",
      "MMGIS successfully started! It's listening on port: " + port,
      "server",
    );

    if (process.env.ENABLE_MMGIS_WEBSOCKETS) {
      console.log(chalk.cyan("\nStarting websocket..."));
      websocket.init(httpServer, sessionMiddleware);
    }
  });
});

function setupDevServer() {
  // Load dev-only dependencies inside this function (not needed in production)
  const paths = require("../configuration/paths");
  const webpack = require("webpack");
  const WebpackDevServer = require("webpack-dev-server");
  const { formatWebpackMessages } = require("../configuration/build-utils");
  const configFactory = require("../configuration/webpack.config");
  const createDevServerConfig = require("../configuration/webpackDevServer.config");

  const HOST = "localhost";
  const config = configFactory("development");
  const protocol = process.env.HTTPS === "true" ? "https" : "http";
  const { URL } = require("url");
  const lanUrl = new URL(`${protocol}://${HOST}:${port}${paths.publicUrlOrPath.slice(0, -1)}`);
  const urls = {
    lanUrlForConfig: HOST,
    lanUrlForTerminal: lanUrl.href,
    localUrlForTerminal: `${protocol}://localhost:${port}${paths.publicUrlOrPath.slice(0, -1)}`,
    localUrlForBrowser: `${protocol}://localhost:${port}${paths.publicUrlOrPath.slice(0, -1)}`,
  };
  // Create a webpack compiler
  const compiler = webpack(config);
  compiler.hooks.done.tap("done", (stats) => {
    const statsData = stats.toJson({ all: false, warnings: true, errors: true });
    const messages = formatWebpackMessages(statsData);
    if (messages.errors.length) {
      console.log(chalk.red("Failed to compile.\n"));
      console.log(messages.errors.join("\n\n"));
    }
    if (messages.warnings.length) {
      console.log(chalk.yellow("Compiled with warnings.\n"));
      console.log(messages.warnings.join("\n\n"));
    }
  });
  // Load proxy config — forward all non-webpack requests to the Express server.
  // The original prepareProxy from react-dev-utils acted as a catch-all proxy.
  const proxySetting = `http://localhost:${port}`;
  const proxyConfig = [
    {
      context: (pathname, req) => {
        // Don't proxy webpack-dev-server internal paths or HMR websocket
        if (
          pathname.startsWith("/ws") ||
          pathname.startsWith("/sockjs-node")
        ) {
          return false;
        }
        // Don't proxy requests for webpack-compiled assets (served by dev server)
        if (
          pathname.startsWith("/static/") ||
          pathname.endsWith(".hot-update.json") ||
          pathname.endsWith(".hot-update.js")
        ) {
          return false;
        }
        // Don't proxy browser page loads (Accept: text/html) — let
        // historyApiFallback handle them so the React SPA index.html is served.
        if (
          req.method === "GET" &&
          req.headers.accept &&
          req.headers.accept.indexOf("text/html") !== -1
        ) {
          return false;
        }
        // Proxy everything else to the Express server
        return true;
      },
      target: proxySetting,
      changeOrigin: true,
      ws: false,
      xfwd: true,
    },
  ];

  // Serve webpack assets generated by the compiler over a web server.
  const serverConfig = createDevServerConfig(proxyConfig, urls.lanUrlForConfig);
  const devServer = new WebpackDevServer(serverConfig, compiler);

  // Launch WebpackDevServer.
  //devServer.listen(port + 1, HOST, (err) => {
  devServer.startCallback((err) => {
    if (err) {
      return console.log(err);
    }
    // We used to support resolving modules according to `NODE_PATH`.
    // This now has been deprecated in favor of jsconfig/tsconfig.json
    // This lets you use absolute paths in imports inside large monorepos:
    if (process.env.NODE_PATH) {
      console.log(
        chalk.yellow(
          "Setting NODE_PATH to resolve modules absolutely has been deprecated in favor of setting baseUrl in jsconfig.json (or tsconfig.json if you are using TypeScript) and will be removed in a future major release of create-react-app.",
        ),
      );
      console.log();
    }
    console.log(chalk.cyan("\nStarting the development server..."));
  });

  ["SIGINT", "SIGTERM"].forEach(function (sig) {
    process.on(sig, function () {
      devServer.stop();
      process.exit();
    });
  });
}
