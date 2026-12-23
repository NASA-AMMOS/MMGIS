---
title: Real-Time Collaboration & WebSockets
slug: miscellaneous/websockets
sidebar:
  order: 8
description: "How MMGIS supports real-time multi-user collaboration via Draw files, live layer broadcasts, WebHooks, and WebSockets."
---

MMGIS supports multi-user operational collaboration through shared [Draw Tool](/MMGIS/tools/draw/) files (personal, public, and group-editable lead files published to `api:published:*` layers), outbound [WebHooks](/MMGIS/configure/managers/webhooks/), live [Broadcast](/MMGIS/backends/broadcast/) layer refresh notifications, and WebSockets (`ws`) attached to the Express HTTP server.

## Enabling WebSockets

Set the environment variable in `.env` (see [Environment Variables](/MMGIS/setup/envs/)):

```dotenv
ENABLE_MMGIS_WEBSOCKETS=true
```

When enabled, MMGIS accepts WebSocket upgrades on the same `PORT` as the main HTTP server (`${ROOT_PATH}`).

## What Uses WebSockets

- **Collaborative Draw Tool:** When one user adds, edits, merges, splits, or removes a feature in a shared Draw file, connected clients viewing that file receive the update immediately without refreshing.
- **Broadcast Layer Updates:** Backend workflows or external pipelines can call `POST /api/broadcast/layerUpdate` (see [Broadcast Backend](/MMGIS/backends/broadcast/)) to notify active clients that a layer's underlying data or GeoDataset has changed.

## Reverse Proxy Configuration

When deploying behind NGINX, Apache, or a load balancer, ensure HTTP `Upgrade` and `Connection` headers are forwarded and read timeouts are generous (at least `3600s` for long-lived sessions):

```nginx
location / {
    proxy_pass http://127.0.0.1:8888;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

See [Environment Variables](/MMGIS/setup/envs/) for `ENABLE_MMGIS_WEBSOCKETS`, `WEBSOCKET_ROOT_PATH`, and `TRUST_PROXY` options.
