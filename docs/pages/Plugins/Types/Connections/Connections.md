---
title: Service Connection Plugins
slug: plugins/types/connections
sidebar:
  order: 8
description: "Outbound third-party credential and API connection plugins (such as NASA Earthdata) declared by tools and backends."
---

**Service Connection plugins** (`plugins/<container>/connections/<ConnectionName>/`) manage outbound authentication and session credentials for external third-party data services (such as NASA Earthdata or mission-specific APIs). They are **never** used for MMGIS user sign-in — user login is handled by [Auth Provider Plugins](/MMGIS/plugins/auth/).

See [Service Connections](/MMGIS/plugins/connections/) for deployment overview and [Contributing → Service Connections](/MMGIS/contributing/connections/) for worked authoring examples.

## Structure & Integration

- **`plugin.json`** — Declares `type: "connection"`, environment variable requirements, and connection ID.
- **Tool / Backend dependency** — Tools and backend plugins declare `"connections": [{ "plugin": "<container>/connections/<Name>", "required": true }]` (or `{ "id": "<connectionId>" }`) in their own `plugin.json` so MMGIS validates and exposes the outbound credential/proxy flow automatically.
