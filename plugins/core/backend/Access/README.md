---
title: Access
slug: backends/access
description: "Core RBAC backend plugin managing groups, group memberships, role bindings, and effective permissions."
---

The **Access** backend plugin (`plugins/core/backend/Access/`) implements MMGIS's Role-Based Access Control (RBAC) API for inspecting current permissions, managing groups and memberships, and assigning role bindings at site or mission scope.

- **Plugin ID:** `core-access` (`required: true`)
- **Mount Path:** `/api/access`
- **MCP Support:** Yes (exposes access inspection and RBAC management tools)

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/access/me` | Returns the authenticated principal, roles, and effective capabilities. |
| `GET /api/access/roles` | Lists built-in roles and their capability sets. |
| `GET /api/access/missions` | Lists missions visible to the caller with their effective access level. |
| `GET /api/access/effective` | Computes effective capabilities for a user or group on a target scope. |
| `GET /api/access/groups` | Lists RBAC groups and memberships. |
| `POST /api/access/groups/create` / `update` / `delete` | Creates, updates, or deletes RBAC groups. |
| `POST /api/access/groups/members/add` / `remove` | Adds or removes users from groups. |
| `GET /api/access/bindings` | Lists site- and mission-scoped role bindings. |
| `POST /api/access/bindings/add` / `remove` | Grants or revokes role bindings. |

## Related Documentation

- [Permissions & RBAC](/MMGIS/contributing/permissions/)
- [Configure → Users & Access](/MMGIS/configure/managers/users-access/)
- [MCP Tools](/MMGIS/mcp/tools/)
