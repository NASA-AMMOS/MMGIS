---
title: Custom Adjacent Servers
slug: adjacent-servers/custom
sidebar:
  order: 6
description: "Proxy arbitrary internal geospatial or mission microservices behind MMGIS authentication using ADJACENT_SERVER_CUSTOM_* environment variables."
---

In addition to the five packaged adjacent services, MMGIS can reverse-proxy any custom internal HTTP service behind MMGIS's authentication layer using `ADJACENT_SERVER_CUSTOM_*` environment variables.

## Configuration

Define one or more `ADJACENT_SERVER_CUSTOM_<NAME>` entries in `.env` (see [ENVs](/MMGIS/setup/envs/) for the exact JSON/key format). Each custom server is mounted under `${ROOT_PATH}/<route>` and gated through MMGIS's adjacent-server proxy middleware (`ensureUserForAdjacentServers("custom")`).

:::caution[Keep Upstream Services Private]
Bind custom upstream services to localhost or your private Docker network only so callers cannot bypass MMGIS authentication and authorization checks.
:::
