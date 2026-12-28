---
title: Shortener
slug: backends/shortener
description: "Backend plugin for creating and expanding compact deep-link URLs that capture MMGIS map view and layer state."
---

The **Shortener** backend plugin (`plugins/core/backend/Shortener/`) stores and resolves short aliases (`url_shorteners` table) for long MMGIS deep-link query strings.

- **Plugin ID:** `core-shortener`
- **Mount Path:** `/api/shortener`
- **MCP Support:** Yes (exposes URL shortening and expansion tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `POST /api/shortener/shorten` | Persists a full MMGIS deep-link query string and returns its short token. |
| `POST /api/shortener/expand` | Expands a short token back into its original deep-link URL. |

## Related Documentation

- [Deep Linking](/MMGIS/miscellaneous/deep-linking/)
