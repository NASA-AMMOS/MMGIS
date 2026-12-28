---
title: Webhooks
slug: backends/webhooks
description: "Backend plugin for configuring, testing, and firing outbound HTTP webhooks on MMGIS data and mission events."
---

The **Webhooks** backend plugin (`plugins/core/backend/Webhooks/`) stores outbound webhook definitions (`webhooks` table) and triggers HTTP callbacks whenever configured MMGIS actions occur (such as Draw file changes or remote layer updates).

- **Plugin ID:** `core-webhooks`
- **Mount Path:** `/api/webhooks`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/webhooks/entries` | Lists configured webhooks. |
| `POST /api/webhooks/save` / `config` | Creates or updates webhook configurations. |
| `GET /api/webhooks/test` | Fires a test request to verify a webhook target. |

## Related Documentation

- [Configure → WebHooks](/MMGIS/configure/pages/webhooks/)
- [Broadcast Backend](/MMGIS/backends/broadcast/)
