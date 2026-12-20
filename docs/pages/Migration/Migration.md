---
title: Migration
slug: migration
sidebar:
  order: 4
description: "Versioned upgrade and migration guides for MMGIS releases, ordered newest first."
---

Versioned upgrade guides for migrating existing MMGIS deployments to newer releases. Always back up your PostgreSQL database before applying a major or minor release upgrade.

| Target Release | Guide | Summary |
| --- | --- | --- |
| **v5.5** | [Migrating to v5.5 (Site Access & Roles)](/MMGIS/migration/auth-access/) | Replaces legacy `AUTH` and `users.permission` with `SITE_ACCESS`, pluggable `AUTH_PROVIDERS`, and capability-based RBAC. |
| **v4.0** | [Migrating to v4.0 (from v3)](/MMGIS/migration/v3-to-v4/) | Adds proxied adjacent geospatial servers (`stac`, `tipg`, `titiler`, `titiler-pgstac`) and covers upgrading PostgreSQL/PostGIS. |
