const WebSocket = require("isomorphic-ws");
const logger = require("./logger");
const siteAccess = require("./permissions/siteAccess");

// A proxy that leaves its identity headers off websocket upgrades: use the proxy
// identity this session's last proxied request carried (as AUTH=csso did)
function savedProxyIdentity(s) {
  const saved = s && s.proxyIdentity;
  if (!saved || typeof saved.username !== "string" || saved.username === "") return null;
  if (!siteAccess.hasProvider("proxy")) return null;
  return {
    provider: "proxy",
    subject: String(saved.subject || saved.username),
    username: saved.username,
    email: null,
    groups: Array.isArray(saved.groups) ? saved.groups.filter((g) => typeof g === "string") : [],
    session: saved.session != null ? String(saved.session) : null,
  };
}

const websocket = {
  wss: null,
  broadcast: function (data, isBinary) {
    if (!websocket.wss || typeof websocket.wss.broadcast !== "function") {
      return false;
    }

    websocket.wss.broadcast(data, isBinary);
    return true;
  },
  init: function (server, sessionMiddleware) {
    logger("info", "Trying to init websocket...", "websocket", null, "");

    if (!server) {
      logger(
        "websocket_error",
        "server parameter not defined.",
        "error",
        null,
        ""
      );
      return null;
    }

    logger(
      "info",
      "Server is valid so still trying to init websocket...",
      "websocket",
      null,
      ""
    );

    const wss = new WebSocket.Server({ noServer: true, maxPayload: 64 * 1024 });
    websocket.wss = wss;
    const { getRequestHost, isOriginAllowed } = require("./origin");
    const principalModule = require("./permissions/principal");
    let viewerGen = 0;
    principalModule.onInvalidate(() => {
      viewerGen++;
    });
    if (typeof principalModule.onSessionInvalidate === "function") {
      principalModule.onSessionInvalidate(({ sessionId, userId } = {}) => {
        if (!sessionId && userId == null) {
          viewerGen++;
          return;
        }
        for (const client of wss.clients) {
          if (
            (sessionId && client.mmgisSessionId === sessionId) ||
            (!sessionId && userId != null && client.mmgisUserId && client.mmgisUserId() === userId)
          ) {
            if (client.mmgisRevoke) client.mmgisRevoke();
            else if (client.mmgisInvalidateViewer) client.mmgisInvalidateViewer();
          }
        }
      });
    }

    // Sends each mission's updates only to clients that can view that mission
    wss.broadcast = function broadcast(data, isBinary) {
      if (data === undefined) return;
      let mission = null;
      try {
        const parsed = JSON.parse(data);
        mission = parsed && parsed.body ? parsed.body.mission : null;
      } catch (err) {}
      if (typeof mission !== "string" || mission === "") return;
      const policy = require("./permissions/policy");
      require("./permissions/missions")
        .uuidForName(mission)
        .then((uuid) => {
          if (!uuid) return;
          wss.clients.forEach((client) => {
            if (client.readyState !== WebSocket.OPEN || !client.mmgisViewer) return;
            client
              .mmgisViewer()
              .then((p) => {
                if (
                  client.readyState === WebSocket.OPEN &&
                  policy.can(p, "mission.view", { mission: uuid })
                )
                  client.send(data, { binary: isBinary });
              })
              .catch(() => {});
          });
        })
        .catch((err) =>
          logger("error", "Failed to broadcast websocket update.", "websocket", null, err)
        );
    };

    wss.on("connection", (ws, request) => {
      ws.on("error", (err) => {
        logger(
          "warn",
          `WebSocket client error (from ${
            request.headers["x-forwarded-for"] || request.socket.remoteAddress
          })`,
          "websocket",
          request,
          err,
        );
        try {
          ws.terminate();
        } catch (_) {}
      });
      ws.on("message", (message) => {
        logger(
          "warn",
          `Rejected websocket client message (from ${
            request.headers["x-forwarded-for"] || request.socket.remoteAddress
          })`,
          "websocket",
          request,
        );
        ws.close(1008, "Client messages are not accepted");
      });
    });

    server.on("upgrade", function upgrade(request, socket, head) {
      const pathname = request.url;
      const remoteAddress =
        request.headers["x-forwarded-for"] || request.socket.remoteAddress;
      const reject = (reason) => {
        logger(
          "warn",
          `Rejected websocket upgrade (reason: ${reason}, from ${remoteAddress})`,
          "websocket",
          request,
        );
        socket.destroy();
      };

      try {
        if (
          pathname !==
          (process.env.WEBSOCKET_ROOT_PATH || process.env.ROOT_PATH || "") + "/"
        ) {
          reject("invalid path");
          return;
        }

        const origin = request.headers.origin;
        if (!origin) {
          reject("missing origin");
          return;
        }
        if (!isOriginAllowed(origin, getRequestHost(request))) {
          reject("origin not allowed");
          return;
        }

        // Header-based login providers (e.g. proxy, OIDC custom JWT header) identify the upgrade request itself.
        // Keep a persistent request-like object so markers like invalidJwtHeader survive into resolvePrincipal().
        const wsReq = {
          headers: request.headers,
          socket: request.socket,
          url: request.url,
          originalUrl: request.url,
          get: (name) => request.headers[String(name).toLowerCase()],
        };
        const providerIdentity = () =>
          require("./permissions/providers")
            .identify(wsReq)
            .catch(() => null);

        const completeUpgrade = async () => {
          const identity = await providerIdentity();
          // The session as stored now, so logouts and ended sessions apply to open sockets
          const currentSession = () =>
            new Promise((resolve) => {
              const store = request.sessionStore;
              if (!request.session || !store || !request.sessionID) {
                resolve(request.session || {});
                return;
              }
              store.get(request.sessionID, (err, s) => resolve(err || !s ? {} : s));
            });
          // Resolved again after a short TTL or on permission invalidation, so removed access and deleted accounts apply promptly
          const VIEWER_CACHE_TTL = 5 * 1000;
          let cachedViewer = null;
          let cachedViewerTs = 0;
          let cachedViewerGen = -1;
          let socketViewerGen = 0;
          let cachedSocketGen = -1;
          let revoked = false;
          const viewer = async () => {
            if (revoked) {
              return { authenticated: false, kind: "guest", roles: [], scopes: [] };
            }
            const now = Date.now();
            if (
              cachedViewer &&
              cachedViewerGen === viewerGen &&
              cachedSocketGen === socketViewerGen &&
              now - cachedViewerTs < VIEWER_CACHE_TTL
            ) {
              return cachedViewer;
            }
            const gen = viewerGen;
            const sockGen = socketViewerGen;
            const session = await currentSession();
            const resolved = await principalModule.resolvePrincipal({
              headers: request.headers,
              url: request.url,
              originalUrl: request.url,
              session,
              identity: identity || savedProxyIdentity(session) || undefined,
              invalidJwtHeader: Boolean(wsReq.invalidJwtHeader),
            });
            if (gen === viewerGen && sockGen === socketViewerGen) {
              cachedViewer = resolved;
              cachedViewerTs = Date.now();
              cachedViewerGen = gen;
              cachedSocketGen = sockGen;
            }
            return resolved;
          };
          const p = await viewer();

          // Guests are allowed unless SITE_ACCESS=required; a deleted account's session is a guest
          if (p.kind === "invalid_token" || !(p.authenticated || siteAccess.guestsAllowed())) {
            reject("unauthenticated session");
            return;
          }

          wss.handleUpgrade(request, socket, head, function done(ws) {
            ws.mmgisViewer = viewer;
            ws.mmgisSessionId = request.sessionID || null;
            ws.mmgisUserId = () =>
              cachedViewer && cachedViewer.userId != null
                ? cachedViewer.userId
                : null;
            ws.mmgisInvalidateViewer = () => {
              socketViewerGen++;
              cachedViewer = null;
              cachedViewerTs = 0;
            };
            ws.mmgisRevoke = () => {
              revoked = true;
              socketViewerGen++;
              cachedViewer = null;
              cachedViewerTs = 0;
              try {
                ws.close(1008, "Session logged out");
              } catch (_) {}
            };
            wss.emit("connection", ws, request);
          });
        };

        if (typeof sessionMiddleware === "function") {
          sessionMiddleware(request, {}, (err) => {
            if (err) {
              reject("session middleware error");
              return;
            }
            completeUpgrade().catch(() => reject("upgrade error"));
          });
        } else {
          completeUpgrade().catch(() => reject("upgrade error"));
        }
      } catch (err) {
        reject("upgrade error");
      }
    });

    wss.on("close", () => {
      logger("info", "Websocket disconnected...", "websocket", null, "");
      websocket.wss = null;
    });
  },
};

module.exports = { websocket, savedProxyIdentity };
