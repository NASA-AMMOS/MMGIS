---
title: Service Connection Plugins
slug: plugins/connections
sidebar:
  order: 8
description: "Outbound third-party service credential plugins (such as NASA Earthdata) declared by MMGIS tools and backend plugins."
---

**Service Connection plugins** (`plugins/<container>/connections/<ConnectionName>/`) manage outbound authentication and tokens for external data services (such as NASA Earthdata or mission-specific archives) without affecting how users sign into MMGIS itself.

## How Connections Work

- Connections are **never** MMGIS sign-in providers — they authenticate MMGIS (or a user's linked external session) against upstream data APIs.
- Tools and backend plugins declare required connections in their `plugin.json` under `"connections"`.
- Per-user connection credentials are persisted in PostgreSQL (`auth_connections`) and connected/disconnected by users via the account menu (`/api/connections/*`), while admins can inspect connection status in **Configure → Users & Access**.

See [Contributing → Service Connections](/MMGIS/contributing/connections/) for the full implementation guide and manifest contract.
