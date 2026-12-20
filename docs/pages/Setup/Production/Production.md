---
title: Production Deployment
slug: setup/production
sidebar:
  order: 3
description: "Hardening, HTTPS, reverse proxy configuration, Docker UID permissions, WebSockets, and subpath deployment for production MMGIS servers."
---

Production checklist for deploying MMGIS behind a reverse proxy with HTTPS, persistent storage, WebSocket collaboration, and secure authentication.

## Reverse Proxy & HTTPS

In production, run MMGIS behind an HTTPS-terminating reverse proxy (Nginx, Apache, Envoy, or a cloud load balancer) rather than exposing Node's HTTP port directly.

### Essential Environment Variables

```bash title=".env"
NODE_ENV=production
PORT=8888
SECRET=<64-char-random-hex>
SITE_ACCESS=required
AUTH_PROVIDERS=["oidc","local"]   # or ["proxy","local"] / ["ldap","local"] / ["local"]

# Trust the reverse proxy hop so Express reads X-Forwarded-For / X-Forwarded-Proto
TRUST_PROXY=1

# Ensure session cookies carry the Secure flag behind TLS termination
SESSION_COOKIE_SECURE=true

# Restrict CORS to known browser origins (empty = same-origin only)
CORS_ORIGINS=https://maps.example.org
```

### Nginx Reverse Proxy Example

Forward `Host`, `X-Forwarded-For`, `X-Forwarded-Proto`, WebSocket upgrades (for real-time DrawTool collaboration), and streaming responses (for `/api/mcp` SSE):

```nginx title="mmgis.conf"
server {
    listen 443 ssl http2;
    server_name maps.example.org;

    client_max_body_size 500m;

    location / {
        proxy_pass http://127.0.0.1:8888;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        # WebSocket support (DrawTool / Broadcast)
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";

        # Disable buffering for SSE / streaming endpoints (/api/mcp)
        proxy_buffering off;
        proxy_read_timeout 300s;
    }
}
```

### Subpath Deployment

To serve MMGIS under a subpath such as `https://example.org/mmgis`:

- Set `ROOT_PATH=/mmgis` if MMGIS itself should mount routes under `/mmgis`.
- Set `EXTERNAL_ROOT_PATH=/mmgis` if your reverse proxy strips `/mmgis` before forwarding to MMGIS.
- Set `WEBSOCKET_ROOT_PATH` only if WebSocket upgrades terminate at a different path prefix.

## Docker Storage & UID Permissions

The official container image (`ghcr.io/nasa-ammos/mmgis`) runs as the unprivileged `mmgis` user (`uid=10001`, `gid=10001`).

- Ensure bind-mounted `./Missions` and `./ssl` directories on the host are readable and writable by `10001:10001`, or set `user: "<host-uid>:<host-gid>"` on the `mmgis` service in `docker-compose.yml`.
- If running with a custom numeric UID that also writes inside the container (e.g., saving blueprints or scheduled SPICE kernel downloads), add `group_add: ["0"]`.
- Never publish PostgreSQL (`5432`) or [Adjacent Server](/MMGIS/adjacent-servers/) ports (`8881`–`8884`, `8104`) on public network interfaces — keep them on the internal Docker network only.

## PostgreSQL & Backups

- Run PostgreSQL 16+ (18+ recommended) with PostGIS 3+ and enable `DB_SSL=true` when the database is on a separate host.
- Tune `DB_POOL_MAX`, `DB_POOL_TIMEOUT`, and `DB_POOL_IDLE` in `.env` (see [Environment Variables](/MMGIS/setup/envs/#database--connection-pool)).
- Back up **both** PostgreSQL (`pg_dump -F c`) and the `./Missions` filesystem directory together before upgrades or schema migrations.

## Health Checks

MMGIS exposes an unauthenticated liveness endpoint at `${ROOT_PATH}/api/utils/healthcheck` suitable for Docker `HEALTHCHECK`, Kubernetes probes, and load balancer target checks.
