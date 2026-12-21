---
title: Managers
slug: configure/managers
sidebar:
  order: 4
description: "The Configure sidebar exposes site-wide management and reference pages alongside per-mission configuration tabs (located in configure/src/pages/):"
---

The Configure sidebar exposes site-wide management and reference pages alongside per-mission configuration tabs (located in `configure/src/pages/`):

| Page | Purpose |
|---|---|
| **[Users & Access](/MMGIS/configure/managers/users-access)** | Manage People, Groups, Audiences (`everyone`, `authenticated`), Role bindings (`superadmin`, `data_admin`, `mission_admin`, `layer_editor`, `viewer`), effective-access audits, LDAP relinking, and Service Connections status. |
| **[API Tokens (Keys)](/MMGIS/configure/managers/keys)** | Create, scope, inspect, and revoke long-term API tokens for programmatic access. |
| **[Datasets](/MMGIS/configure/managers/datasets)** | Upload and manage tabular CSV datasets (linked onto layers via `variables.datasetLinks`) stored in PostgreSQL. |
| **[GeoDatasets](/MMGIS/configure/managers/geodatasets)** | Upload, inspect, and manage PostGIS vector feature tables (`geodatasets:<name>`). |
| **[STAC](/MMGIS/configure/managers/stac)** | Manage STAC collections and items when `WITH_STAC=true`. |
| **[WebHooks](/MMGIS/configure/managers/webhooks)** | Configure outbound Draw webhooks (`DrawFileAdd`, `DrawFileChange`, `DrawFileDelete`) with custom headers and payload templates. |
| **[General Options](/MMGIS/configure/managers/general-options)** | Configure site-wide landing page settings (`landingPage.*`) and STAC/TiTiler COG mosaicking limits (`stac.*`). |
| **Access Help** | In-app reference explaining MMGIS roles, capabilities, audiences, and permission scoping. |
| **Data Formats** (*Help* under *Data*) | In-app reference of supported raster, vector, 3D, and tile formats discovered from installed layer-type plugins. |
| **APIs** | Quick links to the MMGIS OpenAPI / Swagger UI (`/api/docs`) and adjacent-server API explorers. |
