---
title: Veloserver
slug: adjacent-servers/veloserver
sidebar:
  order: 5
description: "Configure the NASA-AMMOS Veloserver adjacent service at /veloserver for vector-field and velocity layer streaming."
---

**Veloserver** ([NASA-AMMOS/Veloserver](https://github.com/NASA-AMMOS/Veloserver)) is a NASA-AMMOS companion service for serving gridded velocity and vector-field datasets (such as wind, ocean currents, or atmospheric flows).

## Proxy & Configuration

| Setting | Value |
| --- | --- |
| **MMGIS Proxy Route** | `https://{mmgis-domain}/veloserver` |
| **Enable Flag** | `WITH_VELOSERVER=true` |
| **Docker Service Host** | `veloserver` (or `localhost` outside Docker) |
| **RBAC Capabilities** | Reads require `veloserver.read`; mutating methods require `veloserver.write` |

Use Veloserver endpoints to power animated [Velocity layers](/MMGIS/configure/layers/velocity/) in MMGIS.
