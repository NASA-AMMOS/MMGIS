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
| `OIDC_CLIENT_ID` | OAuth 2.0 client ID registered with your identity provider (required for browser SSO; optional for JWT-only mode if `OIDC_AUDIENCE` is set). |
| `OIDC_CLIENT_SECRET` | OAuth 2.0 client secret (for confidential browser SSO flows). |
| `OIDC_REDIRECT_URI` | Full redirect URI pointing to `${ROOT_PATH}/api/auth/oidc/callback`. |
| `OIDC_AUDIENCE` | Expected `aud` claim for Bearer JWT validation (required in JWT-only mode when `OIDC_CLIENT_ID` is unset). |
| `OIDC_USERNAME_CLAIM` | Token claim used as the MMGIS username (default fallback order: `preferred_username` → `email` → `sub`). |
| `OIDC_GROUPS_CLAIM` | Token claim containing group memberships mapped to MMGIS role bindings. |
| `OIDC_JWT_MCP_ONLY` | When `true`, restricts OIDC Bearer JWTs to `/api/mcp` only (rejecting them on browser/REST API routes). |
| `OIDC_JWT_ALLOWED_AZP` | Optional JSON array of allowed `azp` (authorized party) client IDs for Bearer JWTs. |

See [Environment Variables](/MMGIS/setup/envs/) for the complete set of `OIDC_*` options including JWKS and audience verification.

## Bearer JWTs & MCP

When `oidc` is enabled, MMGIS verifies incoming Bearer JWTs against the issuer's JWKS on every request and resolves the caller's MMGIS principal and group role bindings automatically. To restrict `/api/mcp` exclusively to OIDC JWTs, set `MCP_ALLOWED_AUTH_PROVIDERS=["oidc"]`.
