---
title: External Gateway
slug: mcp/gateway
sidebar:
  order: 3
description: "Deploy an OIDC-aware external MCP gateway such as agentgateway in front of MMGIS /api/mcp for team AI administration."
---

For multi-user and production deployments, place an OIDC-aware MCP gateway (such as `agentgateway`) in front of MMGIS so desktop AI clients never hold static Long-Term Tokens.

## Recommended Topology

```text
AI Client (Claude Code / Cursor)
  ── OAuth/OIDC PKCE + Bearer JWT ──▶ External MCP Gateway (e.g. agentgateway)
                                        • AuthN & coarse tool/role filtering
                                        • App isolation & audit logging
  ── Bearer JWT pass-through ────────▶ MMGIS (${ROOT_PATH}/api/mcp)
                                        • Independent principal resolution
                                        • Authoritative MMGIS RBAC & ceilings
```

## Setup Steps

1. Point the gateway's MCP backend target at `http://<mmgis-host>:8888/api/mcp` with Bearer JWT pass-through enabled.
2. Enable the `oidc` auth provider in MMGIS (`AUTH_PROVIDERS=local,oidc`) and configure `OIDC_ISSUER_URL` / `OIDC_AUDIENCE`.
3. Lock `/api/mcp` to gateway-issued identities by setting:
   ```bash
   MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]
   ```
   (or `["proxy"]` if using a trusted authenticating reverse proxy).
4. Point Claude Code or another Streamable HTTP MCP client at your gateway URL (e.g. `https://mcp.example.org/mcp/mmgis`).
5. Call `whoami` first to verify the resolved MMGIS identity, effective capabilities, and active server ceilings.
