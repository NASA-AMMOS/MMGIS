---
title: Proxy Auth
slug: auth-providers/proxy
sidebar:
  order: 3
description: "Header-based authentication behind an authenticating reverse proxy such as Cloud SSO, Apache, or Nginx."
---

The **`proxy`** auth provider (`plugins/core/auth/Proxy/`) trusts identity headers injected by an authenticating reverse proxy (such as NASA/JPL Cloud SSO, oauth2-proxy, Apache, or Nginx) on every request.

## Configuration

```bash
SITE_ACCESS=required
AUTH_PROVIDERS=["proxy","local"]
PROXY_TRUST=secret              # "secret" (default), "ips", or "network"
PROXY_SECRET=<shared-secret>    # Sent by proxy in X-MMGIS-Proxy-Secret
PROXY_GROUPS=["my-mission-group"]
PROXY_LEAD_GROUP=my-lead-group
```

:::caution[Verify Proxy Trust]
Never expose MMGIS directly to untrusted networks with `PROXY_TRUST=network`. Prefer `PROXY_TRUST=secret` (with `X-MMGIS-Proxy-Secret`) or `PROXY_TRUST=ips` (`PROXY_TRUSTED_IPS`) so spoofed `X-Sub` / `X-Groups` headers are rejected.
:::

## Group Mapping & Headers

By default, MMGIS reads `X-Sub`, `X-Groups`, and `X-Session` (customizable via `PROXY_USER_HEADER`, `PROXY_GROUPS_HEADER`, and `PROXY_SESSION_HEADER`), parsing groups according to `PROXY_GROUPS_FORMAT` (default `base64-json`). Optional proxy lifecycle endpoints (`PROXY_STATUS_URL`, `PROXY_LOGIN_URL`, `PROXY_LOGOUT_URL`, `PROXY_REFRESH_URL`) can also be configured in `.env`. Proxy groups can be assigned roles directly in **Configure → Users & Access**.
