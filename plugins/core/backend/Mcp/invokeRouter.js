// Dispatches an in-process synthetic Express request against an existing
// MMGIS router (e.g. Config/routes/configs.js) while preserving the caller's
// resolved req.principal, session, identity, and headers.
const { EventEmitter } = require("node:events");
const mcpPolicy = require("./policy");
const missionsModel = require("../../../../API/permissions/missions");

async function buildMcpPrincipal(sourcePrincipal) {
  if (!sourcePrincipal) return sourcePrincipal;
  const cfg = mcpPolicy.config();
  if (!Array.isArray(cfg.allowedMissions)) return sourcePrincipal;
  const allMissions = await missionsModel.all();
  const allowedSet = new Set(cfg.allowedMissions.map(String));
  const allowedUUIDs = allMissions
    .filter((m) => allowedSet.has(m.name) || allowedSet.has(m.uuid))
    .map((m) => m.uuid);
  return { ...sourcePrincipal, mcpAllowedMissionUUIDs: allowedUUIDs };
}

function buildSynthReq({ method, path, baseUrl = "/api/configure", query, body, sourceReq }) {
  const qs = new URLSearchParams();
  const queryObj = {};
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      const items = v.filter((item) => item !== undefined && item !== null).map(String);
      if (items.length === 0) continue;
      for (const item of items) qs.append(k, item);
      queryObj[k] = items.length === 1 ? items[0] : items;
    } else {
      const s = String(v);
      qs.set(k, s);
      queryObj[k] = s;
    }
  }
  const queryStr = qs.toString();
  const url = queryStr ? `${path}?${queryStr}` : path;
  const reqHeaders = { ...(sourceReq?.headers || {}) };
  if (body !== undefined) reqHeaders["content-type"] = "application/json";

  return {
    method: method.toUpperCase(),
    url,
    originalUrl: `${baseUrl}${url}`,
    baseUrl,
    path,
    query: queryObj,
    params: {},
    body: body !== undefined ? body : {},
    headers: reqHeaders,
    principal: sourceReq?.principal,
    user: sourceReq?.user,
    groups: sourceReq?.groups,
    identity: sourceReq?.identity,
    session: sourceReq?.session || {},
    isLongTermToken: Boolean(sourceReq?.isLongTermToken),
    ip: sourceReq?.ip || "127.0.0.1",
    socket: sourceReq?.socket || { remoteAddress: "127.0.0.1" },
    app: sourceReq?.app,
    get(name) {
      return reqHeaders[String(name).toLowerCase()];
    },
    header(name) {
      return reqHeaders[String(name).toLowerCase()];
    },
  };
}

function parsePayload(payload) {
  if (typeof payload !== "string") return payload;
  try {
    return JSON.parse(payload);
  } catch (_) {
    return payload;
  }
}

function invokeRouter(router, { method = "GET", path = "/", baseUrl = "/api/configure", query = {}, body = undefined, sourceReq }) {
  return new Promise((resolve, reject) => {
    const synthReq = buildSynthReq({ method, path, baseUrl, query, body, sourceReq });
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
      resolve({ status: statusCode, body: parsePayload(payload), headers: resHeaders });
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
      vary(field) {
        if (!field) return synthRes;
        const incoming = Array.isArray(field) ? field.join(", ") : String(field);
        const existing = resHeaders["vary"];
        resHeaders["vary"] = existing ? `${existing}, ${incoming}` : incoming;
        return synthRes;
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

    buildMcpPrincipal(synthReq.principal)
      .then((scopedPrincipal) => {
        synthReq.principal = scopedPrincipal;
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
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          reject(err);
        }
      });
  });
}

module.exports = { invokeRouter };
