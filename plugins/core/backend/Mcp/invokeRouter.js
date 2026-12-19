// Dispatches an in-process synthetic Express request against an existing
// MMGIS router (e.g. Config/routes/configs.js) while preserving the caller's
// resolved req.principal, session, identity, and headers.
const { EventEmitter } = require("events");

function invokeRouter(router, { method = "GET", path = "/", query = {}, body = undefined, sourceReq }) {
  return new Promise((resolve, reject) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(query || {})) {
      if (v !== undefined && v !== null) qs.set(k, String(v));
    }
    const queryStr = qs.toString();
    const url = queryStr ? `${path}?${queryStr}` : path;

    const reqHeaders = Object.assign({}, (sourceReq && sourceReq.headers) || {});
    if (body !== undefined) reqHeaders["content-type"] = "application/json";

    const synthReq = {
      method: method.toUpperCase(),
      url,
      originalUrl: `/api/configure${url}`,
      baseUrl: "/api/configure",
      path,
      query: Object.fromEntries(qs.entries()),
      params: {},
      body: body !== undefined ? body : {},
      headers: reqHeaders,
      principal: sourceReq ? sourceReq.principal : undefined,
      user: sourceReq ? sourceReq.user : undefined,
      groups: sourceReq ? sourceReq.groups : undefined,
      identity: sourceReq ? sourceReq.identity : undefined,
      session: sourceReq ? sourceReq.session : {},
      isLongTermToken: sourceReq ? sourceReq.isLongTermToken : false,
      ip: sourceReq ? sourceReq.ip : "127.0.0.1",
      socket: sourceReq ? sourceReq.socket : { remoteAddress: "127.0.0.1" },
      app: sourceReq ? sourceReq.app : undefined,
      get(name) {
        return reqHeaders[String(name).toLowerCase()];
      },
      header(name) {
        return reqHeaders[String(name).toLowerCase()];
      },
    };

    const resHeaders = {};
    let settled = false;
    let statusCode = 200;

    const synthRes = new EventEmitter();

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      synthRes.headersSent = true;
      synthRes.statusCode = statusCode;
      try {
        synthRes.emit("finish");
      } catch (_) {
        // Ignore post-response cache hook errors
      }
      let parsed = payload;
      if (typeof payload === "string") {
        try {
          parsed = JSON.parse(payload);
        } catch (_) {
          parsed = payload;
        }
      }
      resolve({ status: statusCode, body: parsed, headers: resHeaders });
    };

    Object.assign(synthRes, {
      headersSent: false,
      statusCode: 200,
      locals: {},
      status(code) {
        statusCode = code;
        synthRes.statusCode = code;
        return synthRes;
      },
      set(k, v) {
        resHeaders[String(k).toLowerCase()] = v;
        return synthRes;
      },
      setHeader(k, v) {
        resHeaders[String(k).toLowerCase()] = v;
        return synthRes;
      },
      getHeader(k) {
        return resHeaders[String(k).toLowerCase()];
      },
      type(t) {
        resHeaders["content-type"] = t;
        return synthRes;
      },
      send(payload) {
        finish(payload);
        return synthRes;
      },
      json(payload) {
        finish(payload);
        return synthRes;
      },
      sendStatus(code) {
        statusCode = code;
        finish({ status: code >= 400 ? "failure" : "success", code });
        return synthRes;
      },
      end(payload) {
        finish(payload);
        return synthRes;
      },
    });

    try {
      router.handle(synthReq, synthRes, (err) => {
        if (settled) return;
        if (err) {
          settled = true;
          reject(err);
        } else {
          statusCode = 404;
          finish({ status: "failure", message: "Route not found" });
        }
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        reject(err);
      }
    }
  });
}

module.exports = { invokeRouter };
