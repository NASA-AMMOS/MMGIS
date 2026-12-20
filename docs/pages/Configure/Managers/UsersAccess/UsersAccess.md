---
title: "Users & Access"
slug: configure/managers/users-access
description: "The Users & Access page (configure/src/pages/UsersAccess/, SuperAdmin-only) is the central RBAC administration console for MMGIS."
---

The **Users & Access** page (`configure/src/pages/UsersAccess/`, SuperAdmin-only) is the central RBAC administration console for MMGIS.

## Key Capabilities

- **People:** View and manage local, LDAP, proxy, and OIDC identities, inspect their effective permissions, and relink external accounts (such as LDAP identities).
- **Groups:** Create manual MMGIS groups or map external provider groups (e.g., proxy, LDAP, or OIDC group claims) to MMGIS roles.
- **Audiences:** Manage site-wide `everyone` (including unauthenticated guests when `SITE_ACCESS` is `public` or `optional`) and `authenticated` (all signed-in users) viewer grants.
- **Role Bindings:** Assign built-in roles globally, per mission, or per layer subtree:
  - `superadmin` (global; user-only; last SuperAdmin cannot be demoted or removed)
  - `data_admin` (GeoDatasets, Datasets, STAC, and diagnostic utilities)
  - `mission_admin` (full configuration and layer management for granted missions)
  - `layer_editor` (in-place layer edits within a granted header subtree via `/api/configure/updateLayer` and `/api/configure/removeLayer`)
  - `viewer` (read access to granted missions)
- **Check a Person's Access:** Inspect a user's resolved capabilities and trace exactly which direct, group, or audience role bindings granted them.
- **Connections Status:** Review configured external service connections (see [Connections](/MMGIS/contributing/connections)).

See [Migrating to v5.5 (Site Access & Roles)](/MMGIS/migration/auth-access/) and [Backend Permissions](/MMGIS/contributing/permissions/) for the underlying RBAC model.
