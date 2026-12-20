---
title: Authentication
slug: setup/authentication
sidebar:
  order: 3
description: "Configure MMGIS authentication using SITE_ACCESS and pluggable AUTH_PROVIDERS (local, oidc, proxy, ldap) plus Long-Term API Tokens."
---

MMGIS separates **site visibility** (`SITE_ACCESS`) from **how users prove their identity** (`AUTH_PROVIDERS`). Multiple authentication providers can be enabled simultaneously, and all of them share the same [Users & Access](/MMGIS/configure/managers/users-access/) roles, groups, and mission/layer permissions.

## Core Authentication Providers

Set `AUTH_PROVIDERS` in `.env` as a comma-separated list (e.g. `AUTH_PROVIDERS=local,oidc`):

| Provider | How It Works | Key Configuration |
| --- | --- | --- |
| **`local`** | Built-in MMGIS username & password accounts stored in PostgreSQL. | `AUTH_LOCAL_ALLOW_SIGNUP` |
| **`oidc`** | OpenID Connect / OAuth 2.0 browser SSO (Keycloak, Okta, Auth0, etc.) and per-request Bearer JWT validation (including `/api/mcp`). | `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_CALLBACK_URL` |
| **`proxy`** | Trusts identity headers injected by an authenticating reverse proxy (e.g. NASA/JPL Cloud SSO or Apache/Nginx auth). | `PROXY_AUTH_USER_HEADER`, `PROXY_AUTH_TRUSTED_CIDRS` / shared secret |
| **`ldap`** | Authenticates username/password against an OpenLDAP or Active Directory server with optional LDAPS/STARTTLS and group mapping. | See [LDAP Login](/MMGIS/setup/ldap/) |

:::note[API & Automation Tokens]
In addition to interactive login providers, admins can issue scoped **Long-Term Tokens** in [Configure → API Tokens](/MMGIS/configure/managers/keys/) for scripts and automated pipelines. For AI clients using `/api/mcp`, restrict accepted auth sources via `MCP_ALLOWED_AUTH_PROVIDERS` (see [MCP Server](/MMGIS/mcp/)).
:::

## Site Visibility (`SITE_ACCESS`)

- **`public`** — Anyone can view the map; only admins log in at `/configure`.
- **`optional`** — Anyone can view the map; users can optionally log in to save Draw files or access restricted missions.
- **`required`** — Visitors must authenticate before viewing any mission or API.

:::caution[Upgrading from Legacy `AUTH`?]
The legacy `AUTH` variable was removed in v5.5. See [Migrating to v5.5 (Site Access & Roles)](/MMGIS/migration/auth-access/) and the full [ENVs Reference](/MMGIS/setup/envs/) for all authentication variables.
:::

## Extending Authentication

To build a custom organization login provider under `plugins/core/auth/`, see the [Auth Providers Contributor Guide](/MMGIS/contributing/auth-providers/).
