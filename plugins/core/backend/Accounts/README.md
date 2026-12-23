---
title: Accounts
slug: backends/accounts
description: "Core backend plugin for site-admin user account lifecycle, defaults, password resets, and auth-provider relinking."
---

The **Accounts** backend plugin (`plugins/core/backend/Accounts/`) provides administrative endpoints for listing, updating, and removing user accounts, configuring default new-user settings, issuing password reset links, and managing external auth-provider account relinking.

- **Plugin ID:** `core-accounts` (`required: true`)
- **Mount Path:** `/api/accounts`
- **MCP Support:** No

## Key Routes

| Method & Path | Purpose |
| --- | --- |
| `GET /api/accounts/entries` | Lists all user accounts and their linked providers. |
| `POST /api/accounts/update` | Updates user profile or account status fields. |
| `DELETE /api/accounts/remove/:id` | Deletes a user account by ID. |
| `GET /api/accounts/defaults` / `POST /api/accounts/updateDefaults` | Reads or updates default settings applied to newly created accounts. |
| `POST /api/accounts/allowRelink` / `cancelRelink` / `recheckLinked` | Controls external auth-provider identity relinking workflows. |
| `POST /api/accounts/generateResetPasswordLink` | Generates a one-time password reset link for a local account. |

## Related Documentation

- [Auth Providers](/MMGIS/auth-providers/)
- [Configure → Users & Access](/MMGIS/configure/pages/users-access/)
