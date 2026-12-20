---
title: Auth Provider Plugins
slug: plugins/auth
sidebar:
  order: 7
description: "Pluggable MMGIS authentication providers (Local, Oidc, Proxy, Ldap) enabled through AUTH_PROVIDERS."
---

**Auth Provider plugins** (`plugins/<container>/auth/<ProviderName>/`) resolve incoming HTTP requests and interactive sign-in flows into a standard MMGIS principal, while MMGIS's core RBAC system continues to own roles, groups, and mission/layer permissions.

## Core Auth Providers

- **`Local`** — Built-in username/password accounts stored in PostgreSQL.
- **`Oidc`** — OpenID Connect browser SSO and per-request Bearer JWT validation (including `/api/mcp`).
- **`Proxy`** — Authenticating reverse-proxy identity headers (e.g. Cloud SSO).
- **`Ldap`** — OpenLDAP and Active Directory authentication with LDAPS/STARTTLS and group mapping.

See [Setup → Authentication](/MMGIS/setup/authentication/) for deployment configuration and [Contributing → Auth Providers](/MMGIS/contributing/auth-providers/) for building a custom login provider.
