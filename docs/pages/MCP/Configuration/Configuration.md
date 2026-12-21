---
title: Configuration & Ceilings
slug: mcp/configuration
sidebar:
  order: 1
description: "Configure MMGIS MCP server environment variables including read-only mode, capability ceilings, mission allowlists, and auth provider locks."
---

Configure the native `/api/mcp` server in `.env` (see [Environment Variables](/MMGIS/setup/envs/) for the complete variable reference):

```bash title=".env"
# Required to enable the endpoint (default: false)
MCP_ENABLED=true

# Default is true (hides all mutating tools even for SuperAdmins)
MCP_READ_ONLY=false

# Restrict which MMGIS capabilities may be exposed through MCP
MCP_ALLOWED_CAPABILITIES=["site.view","mission.view","mission.config.edit","mission.layer.edit","mission.create","mission.manage","data.geodatasets.read","data.datasets.read","data.stac.read","options.manage","groups.manage"]

# Optional: restrict MCP access to specific mission names
# MCP_ALLOWED_MISSIONS=["MarsDemo","EarthReference"]

# Recommended when fronting MMGIS with an OIDC/proxy gateway:
# Reject browser cookies and Long-Term Tokens on /api/mcp
MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]

# Optional per-principal rate limit (requests/min, default 120) and max body size (default 2mb)
MCP_RATE_LIMIT_MAX=120
MCP_MAX_BODY_SIZE=2mb
```

## OIDC Bearer Token Isolation

When using the core `oidc` auth provider for per-request Bearer JWTs on `/api/mcp`, set `OIDC_JWT_MCP_ONLY=true` if you want OIDC Bearer tokens accepted **only** on `/api/mcp` while keeping normal browser SSO sessions for the rest of MMGIS.

## Server Ceilings Summary

| Variable | Default | Effect |
| --- | --- | --- |
| `MCP_ENABLED` | `false` | Master switch for `${ROOT_PATH}/api/mcp`. |
| `MCP_READ_ONLY` | `true` | Hides and blocks all mutating tools even for SuperAdmins. |
| `MCP_ALLOWED_CAPABILITIES` | `site.view`, `mission.view` (when `MCP_READ_ONLY=true`); adds `mission.config.edit`, `mission.layer.edit` when `MCP_READ_ONLY=false` | Upper bound on capabilities callable through MCP (JSON array or comma-separated list). Explicitly add `data.geodatasets.read`, `data.datasets.read`, `data.stac.read`, `mission.create`, `mission.manage`, `options.manage`, etc. to enable those tool groups. |
| `MCP_ALLOWED_MISSIONS` | *(all permitted missions)* | Optional JSON array or comma-separated allowlist of mission names visible/editable via MCP. |
| `MCP_ALLOWED_AUTH_PROVIDERS` | *(all enabled providers)* | Locks `/api/mcp` to specific auth sources (JSON array or comma-separated, e.g. `["oidc"]` or `["proxy"]`). |
| `MCP_RATE_LIMIT_MAX` | `120` | Per-principal requests per minute on `/api/mcp` (hard cap `100000`, in-memory per process; enforce shared limits at your ingress/gateway for multi-replica deployments). |
| `MCP_MAX_BODY_SIZE` | `2mb` | Maximum JSON-RPC request body size (hard cap `10mb`). |

## OAuth 2.0 Protected Resource Metadata (RFC 9728)

When `MCP_ENABLED=true` and OIDC Bearer JWT validation is configured (`OIDC_ISSUER_URL` + `OIDC_AUDIENCE`/`OIDC_CLIENT_ID`, `OIDC_JWT_ENABLED!=false`, and `oidc` permitted by `MCP_ALLOWED_AUTH_PROVIDERS`), MMGIS automatically serves RFC 9728 metadata at `/.well-known/oauth-protected-resource` (and `/.well-known/oauth-protected-resource${ROOT_PATH}/api/mcp`) and includes `resource_metadata="..."` on HTTP `401 WWW-Authenticate: Bearer` responses so MCP clients can auto-discover your OIDC issuer.
