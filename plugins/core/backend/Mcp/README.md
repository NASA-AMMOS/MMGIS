---
title: Mcp
slug: backends/mcp
description: "Core backend plugin exposing MMGIS's native Streamable HTTP Model Context Protocol (MCP) server at /api/mcp."
---

The **Mcp** backend plugin (`plugins/core/backend/Mcp/`) mounts a stateless Streamable HTTP [Model Context Protocol (MCP)](/MMGIS/mcp/) server directly inside the MMGIS Express process at `${ROOT_PATH}/api/mcp`.

- **Plugin ID:** `core-mcp` (`required: false`, disabled by default via `MCP_ENABLED=false`)
- **Mount Path:** `/api/mcp`
- **Key Modules:** `routes/mcp.js` (JSON-RPC transport), `policy.js` (auth-provider, capability, mission, and read-only ceilings), `tools.js` (tool registry), `docsIndex.js` (dynamic Starlight + plugin Markdown docs reader), `promptsAndResources.js` (built-in resources and prompts)

## Related Documentation

- [MCP Server Overview](/MMGIS/mcp/)
- [MCP Configuration & Security](/MMGIS/mcp/configuration/)
- [MCP Tools, Resources & Prompts](/MMGIS/mcp/tools/)
- [Plugin MCP Tools](/MMGIS/mcp/plugin-tools/)
