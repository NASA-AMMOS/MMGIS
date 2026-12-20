---
title: OIDC / JWT
slug: auth-providers/oidc
sidebar:
  order: 2
description: "OpenID Connect browser SSO and per-request Bearer JWT validation for APIs and /api/mcp."
---

The **`oidc`** auth provider (`plugins/core/auth/Oidc/`) supports both browser-based OpenID Connect SSO (Keycloak, Okta, Auth0, Cognito, etc.) and stateless per-request `Authorization: Bearer <jwt>` validation for API and [MCP Server](/MMGIS/mcp/) clients.

## Key Environment Variables

| Variable | Description |
| --- | --- |
| `AUTH_PROVIDERS` | Include `"oidc"`, e.g. `AUTH_PROVIDERS=["oidc","local"]`. |
| `OIDC_ISSUER_URL` | OIDC issuer URL used for discovery and `iss` claim verification. |
| `OIDC_CLIENT_ID` | OAuth 2.0 client ID registered with your identity provider. |
| `OIDC_CLIENT_SECRET` | OAuth 2.0 client secret (for confidential browser SSO flows). |
| `OIDC_CALLBACK_URL` | Full redirect URI pointing to `${ROOT_PATH}/api/auth/oidc/callback`. |
| `OIDC_USERNAME_CLAIM` | Token claim used as the MMGIS username (default `preferred_username` / `sub`). |
| `OIDC_GROUPS_CLAIM` | Token claim containing group memberships mapped to MMGIS role bindings. |

See [Environment Variables](/MMGIS/setup/envs/) for the complete set of `OIDC_*` options including JWKS and audience verification.

## Bearer JWTs & MCP

When `oidc` is enabled, MMGIS verifies incoming Bearer JWTs against the issuer's JWKS on every request and resolves the caller's MMGIS principal and group role bindings automatically. To restrict `/api/mcp` exclusively to OIDC JWTs, set `MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]`.
