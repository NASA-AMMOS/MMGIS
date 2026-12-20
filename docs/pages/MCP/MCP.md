---
title: MCP Overview
slug: mcp
sidebar:
  order: 0
  badge:
    text: New
    variant: note
description: "MMGIS native Model Context Protocol (MCP) server at /api/mcp — architecture, 3-layer security model, and safe read-only defaults."
---

MMGIS includes a native [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server inside the existing Express backend at `${ROOT_PATH}/api/mcp` (Streamable HTTP, stateless JSON-RPC). It allows site administrators and AI clients (such as Claude Code or Cursor) to inspect and administer MMGIS missions under the exact same RBAC permissions as the web UI.

:::caution[Safe Defaults & Write-Mode Guardrails]
`/api/mcp` ships with `MCP_ENABLED=false` and `MCP_READ_ONLY=true`. Before enabling writes (`MCP_READ_ONLY=false`), scope `MCP_ALLOWED_MISSIONS` and `MCP_ALLOWED_AUTH_PROVIDERS` and keep destructive SuperAdmin capabilities (`mission.create`, `mission.manage`, `options.manage`) out of `MCP_ALLOWED_CAPABILITIES` unless explicitly required.
:::

## Security Model

Every MCP tool call is authorized by the **intersection** of three independent layers:

1. **MMGIS principal & RBAC:** The caller's resolved MMGIS identity (`oidc`, `proxy`, `token`, `session`, etc.) and mission/site capabilities. Every tool dispatches through the underlying Express route handler, so MMGIS route-level `authorize(...)` checks remain authoritative.
2. **Server-side MCP ceilings:** Environment variables cap what `/api/mcp` is allowed to do even for a SuperAdmin (`MCP_READ_ONLY`, `MCP_ALLOWED_CAPABILITIES`, `MCP_ALLOWED_MISSIONS`, `MCP_ALLOWED_AUTH_PROVIDERS`).
3. **Optional external gateway (e.g. `agentgateway`):** Performs OAuth/OIDC login, token validation, and coarse per-role tool allowlisting before forwarding to `/api/mcp`.

Unauthorized tools are hidden from `tools/list` and fail closed if invoked directly.

## In This Section

| Guide | What It Covers |
| --- | --- |
| [Configuration & Ceilings](/MMGIS/mcp/configuration/) | Environment variables (`MCP_ENABLED`, `MCP_READ_ONLY`, capability/mission/auth ceilings, rate limits). |
| [Tool Catalog & Docs Reader](/MMGIS/mcp/tools/) | All built-in & plugin-discovered MCP tools, dynamic `docs/pages/` reader, and `mmgis://docs/*` resources. |
| [External Gateway](/MMGIS/mcp/gateway/) | Fronting `/api/mcp` with an OIDC-aware MCP gateway (`agentgateway`) for team deployments. |
| [Contributing Plugin MCP Tools](/MMGIS/mcp/plugin-tools/) | Exposing co-located 1-to-1 routes or composite MCP tools from external backend plugins. |
