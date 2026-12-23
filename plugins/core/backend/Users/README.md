---
title: Users
slug: backends/users
description: "Core backend plugin defining user and user-defaults Sequelize models and session status/logout endpoints."
---

The **Users** backend plugin (`plugins/core/backend/Users/`) owns the `users` and `user_defaults` Sequelize models and provides session inspection and logout endpoints shared across all configured [Auth Providers](/MMGIS/auth-providers/).

- **Plugin ID:** `core-users` (`required: true`)
- **Mount Path:** `/api/users`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/users/logged_in` | Returns the current authenticated session user, roles, and site access status. |
| `POST /api/users/logout` | Destroys the active session and triggers provider-specific logout cleanup. |

## Related Documentation

- [Auth Providers](/MMGIS/auth-providers/)
- [Accounts Backend](/MMGIS/backends/accounts/)
