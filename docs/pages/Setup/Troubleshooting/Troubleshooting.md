---
title: Troubleshooting
slug: setup/troubleshooting
sidebar:
  order: 4
description: "Common MMGIS startup errors, Docker permissions, authentication migration issues, Configure version mismatches, and adjacent-server diagnostics."
---

Solutions to the most common startup, Docker, authentication, Configure, and adjacent-server issues in MMGIS.

## Server Refuses to Start

### Legacy `AUTH` or `CSSO_*` environment variable set

MMGIS v5.5+ removed `AUTH` and renamed `CSSO_*` variables to `PROXY_*`. The server exits at startup and prints the exact replacement. Replace `AUTH` with `SITE_ACCESS` and `AUTH_PROVIDERS` (see [Migrating to v5.5](/MMGIS/migration/auth-access/)).

### Missing or short `SECRET`

`SECRET` is required and must be at least 24 characters long. Generate one with:

```bash
openssl rand -hex 32
```

### `ECONNREFUSED` connecting to PostgreSQL

- Verify PostgreSQL with PostGIS is running and reachable at `DB_HOST:DB_PORT`.
- Inside Docker Compose, set `DB_HOST=db` (the Compose service name), not `localhost`.
- Confirm `DB_NAME`, `DB_USER`, and `DB_PASS` match the database container's `POSTGRES_*` values.

## Docker `EACCES` / Permission Denied on `/Missions`

The MMGIS container runs as unprivileged user `mmgis` (`uid=10001`, `gid=10001`). If creating missions or uploading files fails with `EACCES`:

```bash
# Option A: match container UID/GID on the host
sudo chown -R 10001:10001 ./Missions

# Option B: set user: "<uid>:<gid>" in docker-compose.yml using your host owner IDs
stat -c '%u:%g' ./Missions
```

## Lost SuperAdmin Access or Setup Code

- On a fresh database with no SuperAdmin, MMGIS logs a one-time setup code at startup (`docker logs <container>`), or you can pre-set `SETUP_CODE` in `.env`.
- If you removed `"local"` from `AUTH_PROVIDERS` before assigning SuperAdmin to an OIDC/LDAP/proxy user or group, temporarily restore `AUTH_PROVIDERS=["oidc","local"]` (or `["ldap","local"]`), restart, sign into `/configure`, and grant SuperAdmin to your SSO account or group.

## Configure Page "Version Mismatch" on Save

Configure uses optimistic concurrency (`expectedVersion`) to prevent two admins or an MCP agent from overwriting each other's changes. Reload the mission in `/configure` to pull the latest version, inspect **History / Versions** if needed, and re-apply your edit.

## TiTiler Returns HTTP 403 Forbidden

If `TITILER_ALLOWED_URL_PATTERNS` is set, every `?url=` parameter must match at least one regex in the array. When serving local COGs under `/Missions/`, include `"^/Missions/(?!.*\\.\\.).*$"` in `TITILER_ALLOWED_URL_PATTERNS` (see [TiTiler](/MMGIS/adjacent-servers/titiler/)).

## MCP Endpoint Returns 404 or Hides Write Tools

- **`404` on `/api/mcp`:** Confirm `MCP_ENABLED=true` in `.env` and restart MMGIS.
- **Write tools missing:** `MCP_READ_ONLY` defaults to `true`, which hides all mutating tools even for SuperAdmins. Set `MCP_READ_ONLY=false` and verify `MCP_ALLOWED_CAPABILITIES` includes the needed capabilities (see [MCP Configuration](/MMGIS/mcp/configuration/)).
- **`401` / `403` with Bearer JWT:** Check `MCP_ALLOWED_AUTH_PROVIDERS`, `OIDC_ISSUER_URL`, `OIDC_AUDIENCE`, and your user/group role bindings in **Configure → Users & Access**.
