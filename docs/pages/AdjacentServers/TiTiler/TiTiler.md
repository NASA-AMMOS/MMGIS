---
title: TiTiler
slug: adjacent-servers/titiler
sidebar:
  order: 2
description: "Configure the TiTiler adjacent server at /titiler for dynamic Cloud-Optimized GeoTIFF (COG) tiling, SSRF URL allowlists, and band-math validation."
---

**TiTiler** ([developmentseed/titiler](https://github.com/developmentseed/titiler)) dynamically serves map tiles, previews, and statistics directly from Cloud-Optimized GeoTIFFs (COGs) without pre-generating static tile pyramids.

## Proxy & Configuration

| Setting | Value |
| --- | --- |
| **MMGIS Proxy Route** | `https://{mmgis-domain}/titiler` |
| **Enable Flag & Port** | `WITH_TITILER=true`, `TITILER_PORT=8883` |
| **Docker Service Host** | `titiler` (or `localhost` outside Docker) |
| **Local Env Template** | `/adjacent-servers/titiler/.env.example` → `.env` |
| **Access Control** | Reads pass through MMGIS's site-access gate (`site.view` when `SITE_ACCESS=required`); mutating methods require admin privileges; `/titiler/cog/stac` always requires admin authorization regardless of `SITE_ACCESS` |

## Security Hardening

:::danger[TiTiler SSRF Protection]
TiTiler accepts a `?url=` parameter specifying which geospatial file to fetch. Without an allowlist, attackers can probe internal services (`http://localhost:3306/`), read local files (`file:///etc/passwd`), or exfiltrate internal network resources.

Configure `TITILER_ALLOWED_URL_PATTERNS` in `.env` (see [ENVs](/MMGIS/setup/envs/#titiler_allowed_url_patterns)). Include `"^/Missions/(?!.*\\.\\.).*$"` alongside remote patterns if you serve local mission COGs:
```bash
TITILER_ALLOWED_URL_PATTERNS='["^/Missions/(?!.*\\.\\.).*$","^https://(?!.*\\.\\.)(?!.*\\x00).*$"]'
```
:::

### Band-Math Expression Allowlist

`/titiler` validates band-math `expression` parameters in **both** query strings and request bodies via `validateTitilerExpression`, restricting expressions to an allowlist of safe mathematical tokens and operators.
