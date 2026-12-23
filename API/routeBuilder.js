// Transport-agnostic MMGIS route builder.
// Co-locates an Express route's HTTP method, path, MMGIS permission capability,
// middleware, and handler alongside optional surface descriptors (e.g. `surfaces.mcp`).
// Routes that are not exposed on extra surfaces do not need to use this helper.
const { authorize } = require("./permissions/authorize");

const ALLOWED_METHODS = new Set(["get", "post", "put", "patch", "delete"]);

function resolveAuthMiddleware(spec) {
  if (spec.auth === "public") {
    return [authorize.public(spec.authReason || "Public route")];
  }
  if (spec.auth === "inHandler") {
    return [authorize.inHandler(spec.authReason || "Authorized in handler")];
  }
  if (Array.isArray(spec.auth)) {
    return spec.auth;
  }
  if (typeof spec.auth === "function") {
    return [spec.auth];
  }
  if (typeof spec.capability !== "string" || !spec.capability.trim()) {
    throw new Error(
      `defineRoute(${spec.method || "?"} ${spec.path || "?"}): 'capability' or 'auth' is required`
    );
  }
  return [
    spec.resolver
      ? authorize(spec.capability, spec.resolver)
      : authorize(spec.capability),
  ];
}

/**
 * Register an Express route with its MMGIS authorization middleware and attach
 * any optional surface descriptors (such as `surfaces.mcp`) to `router._routeMetadata`.
 *
 * @param {import("express").Router} router
 * @param {object} spec
 * @param {"get"|"post"|"put"|"patch"|"delete"} spec.method
 * @param {string} spec.path
 * @param {string} [spec.capability] - MMGIS capability from API/permissions/policy.js
 * @param {function} [spec.resolver] - Optional mission/scope resolver for authorize()
 * @param {"public"|"inHandler"|function|function[]} [spec.auth] - Override auth middleware
 * @param {string} [spec.authReason] - Audit reason for public/inHandler auth
 * @param {function[]} [spec.middleware] - Additional Express middleware after auth
 * @param {function} spec.handler - Express route handler (req, res, next)
 * @param {object} [spec.surfaces] - Optional transport surface descriptors (e.g. `{ mcp: { ... } }`)
 */
function defineRoute(router, spec) {
  if (!router || typeof router !== "function") {
    throw new Error("defineRoute: Express router is required");
  }
  if (!spec || typeof spec !== "object") {
    throw new Error("defineRoute: route spec object is required");
  }
  const method = String(spec.method || "").toLowerCase();
  if (!ALLOWED_METHODS.has(method)) {
    throw new Error(`defineRoute: unsupported HTTP method '${spec.method}'`);
  }
  if (typeof spec.path !== "string" || !spec.path.startsWith("/")) {
    throw new Error(`defineRoute: path must start with '/' (got '${spec.path}')`);
  }
  if (typeof spec.handler !== "function") {
    throw new Error(`defineRoute(${method.toUpperCase()} ${spec.path}): handler must be a function`);
  }

  const authMw = resolveAuthMiddleware(spec);
  const extraMw = Array.isArray(spec.middleware) ? spec.middleware : [];
  router[method](spec.path, ...authMw, ...extraMw, spec.handler);

  if (spec.surfaces && typeof spec.surfaces === "object") {
    if (!Array.isArray(router._routeMetadata)) {
      router._routeMetadata = [];
    }
    router._routeMetadata.push({
      method: method.toUpperCase(),
      path: spec.path,
      capability: spec.capability || null,
      surfaces: spec.surfaces,
    });
  }

  return router;
}

module.exports = { defineRoute };
