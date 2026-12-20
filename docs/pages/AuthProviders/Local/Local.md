---
title: Local Auth
slug: auth-providers/local
sidebar:
  order: 1
description: "Built-in MMGIS username and password authentication stored in PostgreSQL."
---

The **`local`** auth provider (`plugins/core/auth/Local/`) authenticates users against MMGIS's built-in PostgreSQL `users` table using hashed passwords and session cookies.

## Configuration

Enable `local` in `.env`:

```bash
AUTH_PROVIDERS=["local"]
# Optional: restrict local password logins to accounts with an admin role
AUTH_LOCAL_LOGIN=all        # "all" (default) or "admins"
```

## First-Time SuperAdmin Setup

On a fresh database with no SuperAdmin account, MMGIS prints a one-time setup code to the server log (or accepts `SETUP_CODE` from `.env`) when creating the initial administrator at `/configure`.

## Long-Term API Tokens

Signed-in local accounts can generate scoped Long-Term Tokens (`AUTH_TOKENS=all` by default) for scripts and automation. Tokens never exceed the capabilities currently held by the account that created them, and password resets automatically revoke all of the account's tokens.
