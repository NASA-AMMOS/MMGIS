---
title: Database
slug: database
sidebar:
  order: 7
description: "PostgreSQL and PostGIS schema reference for MMGIS configuration, authentication/RBAC, DrawTool, and ancillary tables."
---

MMGIS uses PostgreSQL with PostGIS managed via Sequelize ORM.

| Schema Group | Tables Covered |
| --- | --- |
| [Configuration](/MMGIS/database/configuration/) | Versioned mission `configs`, `general_options`, and mission metadata. |
| [Infrastructural](/MMGIS/database/infrastructural/) | `users`, `auth_identities`, `auth_groups`, `auth_group_members`, `access_bindings`, `long_term_tokens`, and `service_connections`. |
| [DrawTool](/MMGIS/database/drawtool/) | Collaborative `user_files`, `user_features`, `file_histories`, and published draw layers. |
| [Ancillary](/MMGIS/database/ancillary/) | `datasets`, `geodatasets`, `shortener`, `webhooks`, and supporting tables. |
