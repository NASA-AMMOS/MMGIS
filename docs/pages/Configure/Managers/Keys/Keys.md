---
title: API Tokens (Keys)
slug: configure/managers/keys
description: "API Tokens (long-term tokens) authenticate scripts, CI pipelines, and external clients against MMGIS REST and MCP endpoints using the Authorization:..."
---

API Tokens (long-term tokens) authenticate scripts, CI pipelines, and external clients against MMGIS REST and MCP endpoints using the `Authorization: Bearer <token>` header.

## Creating and Scoping Tokens

- **Configure → API Tokens:** Admins who can open `/configure` can generate, list, and revoke tokens with optional capability scopes, mission restrictions, and expiration times.
- **Main-Site Account Menu:** When `AUTH_TOKENS=all` (the default), any signed-in non-admin account with a `userId` (`local`, `ldap`, or `oidc`; `proxy` accounts are excluded) can create and revoke up to 1 active token of their own from the main-site account menu (capped at a 90-day maximum lifetime).
- **Least Privilege:** Tokens are shown **once** at creation and stored hashed. A token never exceeds the capabilities or mission grants currently held by its creator; demoting, deleting, or resetting the creator's password narrows or revokes its tokens immediately.
- **Restrictions:** Long-term tokens cannot open the `/configure` UI (they are for API calls only), and `proxy` users cannot create long-term tokens.

## General Usage

Send the token in the `Authorization` header on API requests:

```bash
curl -H "Authorization: Bearer <token>" \
  "http://localhost:8888/api/configure/missions"
```

### Example: Uploading a CSV Dataset

```bash
curl -i -X POST \
  -H "Authorization: Bearer <token>" \
  -F "name={dataset_name}" \
  -F "upsert=true" \
  -F 'header=["File","Target","ShotNumber","Distance(m)"]' \
  -F "data=@{path/to.csv};type=text/csv" \
  http://localhost:8888/api/datasets/upload
```
