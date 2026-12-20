---
title: Infrastructural
slug: database/infrastructural
sidebar:
  order: 2
description: "The session table enables the MMGIS server to persist authenticated user sessions in PostgreSQL rather than in memory, allowing multiple server..."
---

PostgreSQL schema reference for authentication, RBAC, and service connection tables (`users`, `auth_identities`, `auth_groups`, `access_bindings`, and tokens).

![MMGIS Infrastructural database tables entity-relationship diagram](/MMGIS/assets/images/database_schemas/infrastructural.png)

> **Note:** The diagram above predates the v5.5 RBAC, Service Connections, and General Options tables documented below.

## Core Infrastructure Tables

### session

The `session` table enables the MMGIS server to persist authenticated user sessions in PostgreSQL rather than in memory, allowing multiple server instances to share session state.

### spatial_ref_sys

The `spatial_ref_sys` table is managed by the PostGIS extension to maintain a catalog of spatial reference systems (EPSG, ESRI, and planetary codes).

### users

The `users` table stores local user accounts (usernames, emails, and password hashes) when `local` is included in `AUTH_PROVIDERS`. Effective permissions are stored in the RBAC tables below rather than the legacy `permission` column.

### generaloptions

Stores site-wide general configuration options managed from **Configure → General Options** (landing page theme/branding and STAC/TiTiler COG mosaicking limits).

### user_defaults

Stores default settings applied to newly created accounts (managed via `/api/accounts/defaults` and `/api/accounts/updateDefaults`).

## RBAC, Authentication & Connections Tables

### auth_identities

Maps external provider identities (`provider`, `subject`, `username`, `last_login_at`, `subject_setting`, `user_id`) to MMGIS user records for external providers (`ldap`, `proxy`, `oidc`). Local accounts live directly in `users` rather than `auth_identities`.

### auth_groups

Stores both manual MMGIS groups and external provider-mapped groups (e.g., LDAP, proxy, or OIDC group names) that can be granted roles.

### auth_group_members

Join table linking `users` (`user_id` FK to `users.id`) to manual `auth_groups` (`group_id`).

### role_bindings

Stores RBAC role assignments (`superadmin`, `data_admin`, `mission_admin`, `layer_editor`, `viewer`) bound to a user, group, or audience (`everyone` / `authenticated`) at global, mission, or layer-subtree scope.

### auth_missions

Tracks registered missions for authorization checks and mission-scoped role bindings.

### auth_meta

Stores internal authentication and RBAC migration metadata (such as whether the one-time legacy `AUTH` import has already completed and the `SITE_ACCESS` mode recorded at import).

### auth_connections

Stores encrypted per-user credentials/tokens and metadata for external Service Connection plugins (see [Connections](/MMGIS/contributing/connections)).
