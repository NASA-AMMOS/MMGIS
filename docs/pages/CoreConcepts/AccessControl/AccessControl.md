---
title: Access Control & Authentication
slug: core-concepts/access-control
sidebar:
  order: 6
description: "MMGIS's three-axis security model: SITE_ACCESS visibility, AUTH_PROVIDERS login plugins, capability-based RBAC across global/mission/layer scopes, and Service Connections."
---

MMGIS controls who can view maps, edit layers, administer missions, and call APIs through three orthogonal axes: **Site Visibility**, **Identity Providers**, and **Capability-Based RBAC**.

## 1. Site Visibility (`SITE_ACCESS`)

Set `SITE_ACCESS` in `.env` to define the default entry gate for the map application:

| Mode | Map & Viewer (`/`) | Configure Admin UI (`/configure`) |
| --- | --- | --- |
| **`public`** | Open to anonymous visitors; signing in unlocks elevated roles. | **Always requires an authenticated admin session.** |
| **`optional`** | Open to anonymous visitors with a prominent Sign In option. | **Always requires an authenticated admin session.** |
| **`required`** | All visitors must sign in before viewing any mission or API data. | **Always requires an authenticated admin session.** |

:::note[Admin Auth Always Required]
`/configure` and `/api/configure/*` **never** allow unauthenticated access, even when `SITE_ACCESS=public`.
:::

## 2. Authentication Providers vs. Service Connections

MMGIS separates **signing into MMGIS** from **authenticating outbound to third-party data hosts**:

- **Authentication Providers (`AUTH_PROVIDERS`):** Login plugins (`local`, `oidc`, `proxy`, `ldap`) that establish an MMGIS user identity and session. Multiple providers can run simultaneously, alongside scoped [Long-Term API Tokens](/MMGIS/configure/managers/keys/) for scripts and automation. See [Auth Providers](/MMGIS/auth-providers/).
- **Service Connections (`plugins/*/connections/`):** Outbound credential plugins (for example, NASA Earthdata) used by tools or layers to fetch protected external datasets. Service Connections **never** sign users into MMGIS. See [Service Connections](/MMGIS/plugins/connections/).

## 3. Hierarchical Capability-Based RBAC

Permissions are evaluated uniformly across Express routes, `/configure`, WebSockets, adjacent-server proxies, and the [MCP Server](/MMGIS/mcp/) by binding **roles** to **subjects** at a **scope**:

- **Roles:** `superadmin`, `data_admin`, `mission_admin`, `layer_editor`, and `viewer` — mapped to fine-grained capabilities (such as `mission.view`, `mission.layer.edit`, `mission.config.edit`, `mission.create`, `draw.use`, `data.geodatasets.write`, and `accounts.manage`).
- **Subjects:** Individual `user` accounts, external IdP `group`s, or built-in `audience`s (`everyone`, `authenticated`).
- **Scopes:** `global` (entire instance), `mission:<uuid>` (a single mission), or `layer:<mission>:<layerUUID>` (individual layer).

Every API endpoint declares its required capability via `s.authorize()`, and MMGIS remains the final RBAC authority even when deployed behind an external reverse proxy or AI gateway.

## Further Reading

- [Users & Access Manager](/MMGIS/configure/managers/users-access/) — managing role bindings and groups in `/configure`.
- [Auth Providers](/MMGIS/auth-providers/) — configuring `local`, `oidc`, `proxy`, and `ldap`.
- [Permissions Architecture](/MMGIS/contributing/permissions/) — developer guide to `s.authorize()` and capability resolvers.
