/***********************************************************
 * JavaScript syntax format: ES5/ES6 - ECMAScript 2015
 * Loading all required dependencies, libraries and packages
 **********************************************************/
require("dotenv").config();
const express = require("express");
const router = express.Router();
const { sameOriginOnly } = require("../../../../../API/connections/routes");
router.use((req, res, next) =>
  req.method !== "GET" && req.method !== "HEAD" ? sameOriginOnly(req, res, next) : next(),
);

const logger = require("../../../../../API/logger");
const websocket = require("../../../../../API/websocket.js");
const { resolvers } = require("../../../../../API/permissions/authorize");
const { defineRoute } = require("../../../../../API/routeBuilder");
const {
  websocketsEnabled,
  validateLayerUpdateBody,
  buildRefreshLayerEnvelope,
} = require("./broadcastutils");

/**
 * POST /api/broadcast/layerUpdate
 * Notify-only: tells connected clients of `mission` to re-query `layerName`.
 * body: { mission: string, layerName: string | string[] }
 */
function validateBody(req, res, next) {
  const validationError = validateLayerUpdateBody(req.body);
  if (validationError) {
    res.send({ status: "failure", message: validationError });
    return;
  }
  next();
}

defineRoute(router, {
  method: "post",
  path: "/layerUpdate",
  capability: "mission.layer.edit",
  resolver: resolvers.mission("body.mission"),
  middleware: [validateBody],
  surfaces: {
    mcp: {
      name: "broadcast_layer_update",
      description:
        "Broadcast a WebSocket refreshLayer notification to connected MMGIS browser clients for a mission so they re-query one or more live layers (e.g. immediately after appending features to a geodataset). No-op if WebSockets are disabled.",
      mutating: true,
      missionArg: "mission",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: (z) => ({
        mission: z.string().min(1).describe("Mission name"),
        layerName: z
          .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
          .describe("Layer name (or array of layer names) to refresh on connected clients"),
      }),
      toRequest: (args) => ({
        body: { mission: args.mission, layerName: args.layerName },
      }),
    },
  },
  handler: function (req, res, next) {
    const { mission, layerName } = req.body;

    if (!websocketsEnabled()) {
      res.send({
        status: "success",
        message:
          "Websockets are disabled (ENABLE_MMGIS_WEBSOCKETS != 'true'). No clients notified.",
        broadcasted: false,
      });
      return;
    }

    try {
      const sent = websocket.websocket.broadcast(
        JSON.stringify(buildRefreshLayerEnvelope(mission, layerName)),
      );
      if (!sent) {
        res.send({
          status: "success",
          message: "Websocket server is not running. No clients notified.",
          broadcasted: false,
        });
        return;
      }
      logger(
        "info",
        `Broadcasted refreshLayer for mission '${mission}'.`,
        req.originalUrl,
        req,
      );
      res.send({
        status: "success",
        message: "Layer refresh broadcasted.",
        broadcasted: true,
      });
    } catch (err) {
      logger(
        "error",
        "Failed to broadcast layer refresh.",
        req.originalUrl,
        req,
        err,
      );
      res.send({
        status: "failure",
        message: "Failed to broadcast layer refresh.",
      });
    }
  },
});

module.exports = router;
