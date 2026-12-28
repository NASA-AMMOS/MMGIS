---
title: Custom Adjacent Servers
slug: adjacent-servers/custom
sidebar:
  order: 6
description: "Proxy arbitrary internal geospatial or mission microservices behind MMGIS authentication using ADJACENT_SERVER_CUSTOM_* environment variables."
---

In addition to the five packaged adjacent services, MMGIS can reverse-proxy any custom internal HTTP service behind MMGIS's authentication layer using `ADJACENT_SERVER_CUSTOM_*` environment variables.

## Configuration

Define one or more `ADJACENT_SERVER_CUSTOM_<X>` entries (where `<X>` is `0`, `1`, `2`, ...) in `.env` as a 4-element JSON array `["<name>", "<endpoint>", "<target_url>", "<proxy_type>"]` (see [ENVs](/MMGIS/setup/envs/#adjacent_server_custom_x)). Each custom server is mounted under `${ROOT_PATH}/<endpoint>` and gated through MMGIS's adjacent-server proxy middleware (site-access / `site.view` for reads, admin privileges for mutating methods).

```bash
ADJACENT_SERVER_CUSTOM_0='["MyService","myservice","http://localhost:9000","open"]'
```

:::caution[Keep Upstream Services Private]
Bind custom upstream services to localhost or your private Docker network only so callers cannot bypass MMGIS authentication and authorization checks.
:::
