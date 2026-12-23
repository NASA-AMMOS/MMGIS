---
title: LongTermToken
slug: backends/long-term-token
description: "Backend plugin for generating, listing, and revoking long-lived API bearer tokens for programmatic access."
---

The **LongTermToken** backend plugin (`plugins/core/backend/LongTermToken/`) manages long-lived API tokens (`long_term_tokens` table) used for automated scripts, CI pipelines, and headless API integrations.

- **Plugin ID:** `core-longtermtoken`
- **Mount Path:** `/api/longtermtoken`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/longtermtoken/get` | Lists issued long-term tokens (metadata and expiration, never raw secret hashes). |
| `POST /api/longtermtoken/generate` | Generates a new long-term API token with a configured period and scope. |
| `POST /api/longtermtoken/clear` | Revokes/deletes an existing long-term token. |

## Related Documentation

- [Configure → API Tokens](/MMGIS/configure/pages/api-tokens/)
- [Permissions & RBAC](/MMGIS/contributing/permissions/)
