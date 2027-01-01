---
title: ENVs
slug: setup/envs
sidebar:
  order: 2
description: "Environment variables are set within MMGIS/.env. A sample file MMGIS/sample.env is provided. On startup, erroneous .env setups are logged."
---

Environment variables are configured in `MMGIS/.env` (copy from `MMGIS/sample.env`). Invalid or conflicting settings are logged on startup.

:::caution[Legacy `AUTH` Variable Removed in v5.5]
MMGIS refuses to start while the legacy `AUTH` variable is set. Use `SITE_ACCESS` and `AUTH_PROVIDERS` instead — see [Migrating to v5.5](/MMGIS/migration/auth-access/).
:::

:::caution[Mission-Scoped `/Missions` Access & Shared Data Directory]
Static files, compute routes (`/api/utils/*`, `/api/sightline/*`), and local TiTiler paths under `/Missions/<Mission>/` enforce per-mission `mission.view` permissions by default. Place files shared across multiple missions in `Missions/shared/` (readable by any signed-in user, or by guests who can view at least one mission). For legacy deployments where multiple missions point into another mission's directory and moving data is impractical, set `BYPASS_MISSION_ACCESS_RESTRICTIONS=true` (defaults to `false`).
:::

## Required Variables

Core variables that must be set in `.env` before starting MMGIS.

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| [`SERVER`](#server) | string enum | `''` | The kind of server running (apache is deprecated) |
| [`SITE_ACCESS`](#site_access) | string enum | no default (required) | Who can view the main site |
| [`AUTH_PROVIDERS`](#auth_providers) | string[] | `["local"]` | Login methods, as a JSON array or comma-separated list |
| [`NODE_ENV`](#node_env) | string enum | `production` | Instance type |
| [`TRUST_PROXY`](#trust_proxy) | string | `1` | Which proxies in front of MMGIS to trust for the client's IP address (`X-Forwarded-For`), used by rate limits and logs. A number trusts that many proxies, `false` trusts none and uses the direct connection's address, and other values (such as `loopback` or a list of addresses) are passed to Express's `trust proxy` setting. Set it to `false` when browsers reach MMGIS directly, or a client can pick its own IP and get around per-IP rate limits. Everyone behind one NAT, VPN or proxy shares an address, and so shares its failed-login budget: 10 wrong passwords per 15 minutes on the local form, and 10 × `AUTH_MAX_FAILED_LOGINS` on a provider's. |
| [`SECRET`](#secret) | string | — | **Required.** A cryptographically random string used to sign session cookies. This secret ensures that session IDs cannot be forged by attackers. |
| `DB_HOST` | string | `null` | URL of Postgres database |
| `DB_PORT` | string | `5432` | Port for Postgres database |
| `DB_NAME` | string | `null` | Name of Postgres database |
| `DB_USER` | string | `null` | User of Postgres database |
| `DB_PASS` | string | `null` | Password of Postgres database |

### `SERVER`

- _node:_ A node express server running NodeJS v26.12.1+
- _apache (deprecated):_ Served through Apache. Some or all functionality may not work

### `SITE_ACCESS`

- _public:_ Anyone can view. There is no end-user login on the main site; only admins log in at `/configure`.
- _optional:_ Anyone can view. Users can sign up and log in from within MMGIS (e.g. to save Draw files).
- _required:_ Visitors must log in to see anything. The Admin must log in, create accounts and pass out the credentials or set `AUTH_LOCAL_ALLOW_SIGNUP=true`.

The old `AUTH` variable has been removed. MMGIS refuses to start while `AUTH` is set and prints its replacement:

| Old | New |
|---|---|
| `AUTH=off` | `SITE_ACCESS=public` `AUTH_PROVIDERS=["local"]` |
| `AUTH=none` | `SITE_ACCESS=optional` `AUTH_PROVIDERS=["local"]` |
| `AUTH=local` | `SITE_ACCESS=required` `AUTH_PROVIDERS=["local"]` |
| `AUTH=csso` | `SITE_ACCESS=required` `AUTH_PROVIDERS=["proxy","local"]` `PROXY_TRUST=network` (or `PROXY_SECRET`) |

The `csso` provider is now `proxy`, and its ENVs were renamed: `CSSO_GROUPS` → `PROXY_GROUPS`, `CSSO_LEAD_GROUP` → `PROXY_LEAD_GROUP`, `CSSO_PROXY_SECRET` → `PROXY_SECRET`. MMGIS refuses to start while an old name is set. A proxy that sends `X-Sub`, `X-Groups` and `X-Session` keeps working unchanged with the defaults below plus `PROXY_TRUST=network`, which is how `AUTH=csso` trusted it.

### `AUTH_PROVIDERS`

- _local:_ MMGIS username/password accounts. Keep it listed so `/configure` admins can always log in.
- _proxy:_ An authenticating reverse proxy in front of MMGIS (such as Cloud Single Sign On) that sends the user's identity in request headers. See `PROXY_TRUST`.
- _ldap:_ Username and password checked against an LDAP directory (OpenLDAP, Active Directory, ...). See `LDAP_URL` and [LDAP Login](/MMGIS/auth-providers/ldap/).
- _oidc:_ OpenID Connect browser SSO (Authorization Code + PKCE) and per-request Bearer JWT/JWKS authentication. See `OIDC_ISSUER_URL`.

When more than one listed provider takes a username and password (`local`, `ldap`), the login page, Configure sign-in and the in-app login modal show a switch above the form; the first one listed is selected by default. With `AUTH_LOCAL_LOGIN=admins`, local accounts are only offered at Configure sign-in.

Each provider is a core auth provider plugin under `plugins/core/auth/`. To add one, see [Writing an Auth Provider](/MMGIS/contributing/auth-providers).

### `NODE_ENV`

- _production:_
- _development:_ Shows configure and documentation links on the landing page for convenience

### `TRUST_PROXY`

**Type**: number, boolean or string | **Default**: `1`

### `SECRET`

**Type**: string (minimum 24 characters) | **Default**: None (application will fail to start if not set)

**Important**: This value must be kept confidential. Use a long, random string (e.g., 64+ characters generated with `openssl rand -hex 64` or `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`) . Do not use the sample value from `sample.env` in production. If this variable is not set or is shorter than 24 characters, the server will refuse to start. Connection tokens are encrypted with a key derived from it, so changing it removes every stored connection, and users connect again.

## Server, Networking & Security Headers

HTTP/HTTPS binding, URL prefixes, cookies, CORS, and Content Security Policy settings.

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `PORT` | positive integer | `8888` | Port to run on |
| `SITE_NAME` | string | `""` | Optional human-readable label for this MMGIS instance (e.g. `Mars Ops Staging`). Surfaced in MCP `serverInfo`, server instructions, and `whoami` (alongside `EXTERNAL_URL`) so AI clients connected to multiple MMGIS instances can distinguish them |
| `HTTPS` | boolean | false | If true, MMGIS will use an https server with the, now required, `HTTPS_KEY` and `HTTPS_CERT` envs. If false, use a wrapping https proxy server instead and block `PORT` from being public |
| `HTTPS_KEY` | string | — | Relative path to key. If using docker, make sure the key is mounted. Everything under './ssl/' is gitignored and './ssl/' is mounted into docker. |
| `HTTPS_CERT` | string | — | Relative path to cert. If using docker, make sure the cert is mounted. Everything under './ssl/' is gitignored and './ssl/' is mounted into docker. |
| `VERBOSE_LOGGING` | bool | `false` | Potentially logs a bunch of extra stuff for development purposes |
| `FRAME_ANCESTORS` | string[] | `null` | Sets the `Content-Security-Policy: frame-ancestors` header to allow embedding MMGIS in the specified external sites (e.g. `FRAME_ANCESTORS='["http://localhost:8888"]'`) |
| `FRAME_SRC` | string[] | `null` | Sets the `Content-Security-Policy: frame-src` header to allow embedding iframes from external origins into MMGIS (e.g. `FRAME_SRC='["http://localhost:8888"]'`) |
| `THIRD_PARTY_COOKIES` | boolean | `false` | Sets "SameSite=None; Secure" on the login cookie. Useful when using SITE_ACCESS=required as an iframe within a cross-origin page. |
| [`CORS_ORIGINS`](#cors_origins) | comma-separated origins | `""` | Comma-separated origins allowed for cross-origin HTTP requests and websockets. When unset, only same-origin requests are allowed. These origins may also post MMGIS's login and sign-up forms, which refuse other sites. |
| [`SESSION_COOKIE_SECURE`](#session_cookie_secure) | boolean | `HTTPS=true \|\| THIRD_PARTY_COOKIES=true` | Controls the session cookie `Secure` flag. Set to `true` or `false`; when unset, it defaults to `true` if `HTTPS=true` or `THIRD_PARTY_COOKIES=true`. `THIRD_PARTY_COOKIES=true` requires this to remain enabled. |
| `ROOT_PATH` | string | `""` | Set MMGIS to be deployed under a subpath. For example if serving at the subpath 'https://{domain}/path/where/I/serve/mmgis' is desired, set `ROOT_PATH=/path/where/I/serve/mmgis`. Should always begin with a `/`. If no subpath, leave blank. |
| `EXTERNAL_ROOT_PATH` | string | `""` | Tell MMGIS that it's already deployed under a subpath. For example if already proxying to the subpath 'https://{domain}/path/where/I/serve/mmgis' is desired, set `EXTERNAL_ROOT_PATH=/path/where/I/serve/mmgis`. This differs from ROOT_PATH in that MMGIS will not place any of its endpoints under this path but will still query as if it did. Should always begin with a `/`. If `ROOT_PATH` is also set, requests will use `EXTERNAL_ROOT_PATH` + `ROOT_PATH`. If no external subpath, leave blank. |
| `WEBSOCKET_ROOT_PATH` | string | `""` | Overrides ROOT_PATH's use when the client connects via websocket. Websocket url: `${ws_protocol}://${window.location.host}${WEBSOCKET_ROOT_PATH \|\| ROOT_PATH \|\| ''}/` |
| `MMGIS_BIND_HOST` | string | `0.0.0.0` | Host bind address for Docker Compose port `8888`. Set to `127.0.0.1` when fronting MMGIS with `--profile nginx` so port `8888` is not directly reachable externally |
| `MMGIS_UPSTREAM_SCHEME` | string | `http` | Upstream protocol used by the optional Nginx Compose profile (`http` or `https` when MMGIS runs with `HTTPS=true`) |
| `NGINX_SSL_CERT` | string | `server.crt` | Certificate filename inside `./ssl` used by `nginx/https.conf.template` when Nginx terminates TLS |
| `NGINX_SSL_KEY` | string | `server.key` | Private key filename inside `./ssl` used by `nginx/https.conf.template` when Nginx terminates TLS |
| `NGINX_AUTH_SECRET` | string | `""` | Optional shared secret forwarded in `X-MMGIS-Internal-Auth` by Nginx `/_mmgis_auth` subrequests and verified by `/_internal/nginx-auth` |
| `MAX_COMPUTE_CONCURRENCY` | integer | `max(1, CPUs - 1)` | Maximum simultaneous Python/GDAL/SPICE subprocesses allowed by MMGIS's compute queue |
| `MAX_COMPUTE_QUEUE` | integer | `32` | Maximum waiting requests queued behind `MAX_COMPUTE_CONCURRENCY` before returning HTTP `503` with `Retry-After: 5` |
| `COMPUTE_TIMEOUT_MS` | integer | `180000` (3 min) | Per-job subprocess timeout in milliseconds for compute-queued Python/GDAL/SPICE tools |
| `MMGIS_COMPUTE_URL` | string | `""` | Optional base URL of the persistent `mmgis-compute` Python worker service (e.g. `http://mmgis-compute:8885` when using `--profile compute`). When unset, plugins execute Python locally via subprocesses |
| `MMGIS_COMPUTE_FALLBACK` | boolean | `true` | When `true`, automatically fall back to local Python subprocesses if `mmgis-compute` is unreachable or does not register an operation; set `false` to fail fast |
| `MMGIS_COMPUTE_HOST` | string | `127.0.0.1` (`0.0.0.0` in Compose) | Bind address for the `mmgis-compute` HTTP server |
| `MMGIS_COMPUTE_PORT` | integer | `8885` | Internal HTTP port for `mmgis-compute` (not published to the host) |
| `MMGIS_COMPUTE_SECRET` | string | `""` | Optional shared secret sent via `X-Compute-Secret` by MMGIS and required on `mmgis-compute` `/run/*` and `/stream/*` requests when set |
| `MMGIS_COMPUTE_WORKERS` | integer | `max(2, CPUs - 1)` (`4` in Compose) | Number of warm single-threaded Python worker processes managed by `mmgis-compute` (~300–500 MB RAM per worker when warm) |
| `MMGIS_COMPUTE_MAX_QUEUE` | integer | `max(16, workers * 4)` | Maximum queued jobs inside `mmgis-compute` before returning HTTP `503` with `Retry-After: 5` |
| `MMGIS_COMPUTE_MAX_TASKS_PER_WORKER` | integer | `200` | Recycle each `mmgis-compute` worker after N tasks to bound native GDAL/C-extension memory growth (`0` disables recycling) |
| `MMGIS_COMPUTE_IDLE_TIMEOUT` | integer | `1800` (30 min) | Terminate idle `mmgis-compute` workers after N seconds to release RAM (workers start lazily on demand and scale to `0` when unused; set `0` to keep all workers warm indefinitely) |
| `MMGIS_COMPUTE_CACHE_TTL` | integer | `30` | Result cache TTL in seconds for identical `/run/<op>` calls inside `mmgis-compute` (`0` disables caching) |
| `MMGIS_COMPUTE_CACHE_MAX_ENTRIES` | integer | `256` | Maximum LRU entries kept in `mmgis-compute`'s in-memory result cache |
| `MMGIS_COMPUTE_VERBOSE` | boolean | `false` | Set `true` to enable per-request HTTP access logs inside `mmgis-compute` |

### `CORS_ORIGINS`

**Upgrade note:** Cross-origin browser clients that previously relied on wildcard CORS must set this to a comma-separated list of their allowed origins.

### `SESSION_COOKIE_SECURE`

**Upgrade note:** Deployments with `HTTPS=true` now receive `Secure` session cookies by default. Set `SESSION_COOKIE_SECURE=false` only when TLS is intentionally not used.

## Database & Connection Pool

PostgreSQL/PostGIS pooling, TLS, and dedicated test database credentials.

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `DB_POOL_MAX` | integer | `10` | Max number connections in the database's pool. CPUs \* 4 is a good number |
| `DB_POOL_TIMEOUT` | integer | `30000` (30 sec) | Maps to Sequelize `pool.acquire`: maximum milliseconds an incoming request waits to acquire a DB connection from the pool before timing out |
| `DB_POOL_IDLE` | integer | `10000` (10 sec) | Maps to Sequelize `pool.idle`: maximum milliseconds an unused DB connection may remain idle in the pool before being released |
| `DB_SSL` | boolean | `false` | If the Postgres DB instance is enforcing SSL, set to true to have MMGIS connect to it via SSL |
| `DB_SSL_CERT` | string | `null` | If `DB_SSL=true` and if needed, the path to a certificate for ssl |
| `DB_SSL_CERT_BASE64` | string | `null` | Alternatively, if `DB_SSL=true` and if needed, a base64 encoded certificate for ssl. `DB_SSL_CERT_BASE64` will take priority over `DB_SSL_CERT` |
| `DB_USER_TEST` | string | `null` | Test-specific database user. Required by test infrastructure (`tests/global-setup.js`, `tests/test-db-clean.js`) for least-privilege separation. No fallback — tests will not run without this |
| `DB_PASS_TEST` | string | `null` | Test-specific database password. Required by test infrastructure for least-privilege separation. No fallback — tests will not run without this |

## Authentication — General & Tokens

Shared authentication behavior, local sign-up, and service connection callbacks. See [Auth Providers](/MMGIS/auth-providers/).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `AUTH_LOCAL_ALLOW_SIGNUP` | boolean | `false` | Whether visitors may create their own local accounts. With `SITE_ACCESS=required`, only when this is true. With `SITE_ACCESS=optional`, visitors may always sign up while `local` is the only provider; once another provider such as `ldap` or `proxy` is enabled, or any account is linked to one (even while it's out of `AUTH_PROVIDERS`; it reopens once the last such account is deleted), only when this is true, so nobody can register a directory user's username before that person first signs in |
| `AUTH_PROVIDER_NEW_ACCOUNTS` | boolean | `true` | Whether a first sign-in through a login provider such as `ldap` or `proxy` creates an MMGIS account. When `false`, only accounts that already sign in with that provider, or have a relink allowed, can sign in; everyone else is refused and told to ask an administrator, and the server log says to allow a relink or create their account first. Set it to `false` while moving to a new directory, so people whose directory username changed don't get new, empty accounts before their relink. Any value other than `true` or `false` stops startup |
| `AUTH_MAX_FAILED_LOGINS` | number | `5` | Failed logins allowed for one account on one login form (local, or a username/password provider such as LDAP) per 15 minutes. Provider forms count across all addresses, so MMGIS stops before the directory locks the person's account everywhere; the cost is that anyone who knows a username can keep that person off the provider form for 15 minutes with this many wrong passwords, so set it as high as the directory's lockout threshold allows (see the per-process note below). The local form counts per address, with a ceiling of 10 times this across all addresses (50 by default), so locking a local SuperAdmin out of the local form for 15 minutes takes that many wrong passwords; sessions already signed in are unaffected. Only wrong usernames or passwords count; an unreachable directory or a refused account link doesn't. A sign-in counts while it's in progress and stops counting once it succeeds, so this many simultaneous sign-ins for one account (e.g. a script signing in in parallel) can get "too many failed sign-ins" even with the right password. Further attempts for that account on that form are refused until the window passes, so directory failures never lock out a local account. Usernames are compared ignoring case, Unicode look-alikes and `DOMAIN\` (and `@domain` on the local form). LDAP also counts wrong passwords per directory entry, so every name that reaches one entry (uid, mail, UPN) shares one allowance and nobody else's typos count against it; once it's used up, that entry gets the same "invalid username or password" answer as a wrong password (its password isn't tried), so the limit doesn't reveal which names exist. Counts are kept in each server process, so with several processes (replicas behind a load balancer, pm2 or Kubernetes) the limit applies per process, and the directory can see that many times as many wrong passwords. With a directory behind MMGIS, keep this times the number of processes below the directory's account lockout threshold (e.g. at most 2 for 3 processes and a threshold of 7), so typos and password guessing are stopped by MMGIS before the directory locks the account. Separately, each address is limited to 10 × this many wrong usernames or passwords per 15 minutes on each provider's form |
| `AUTH_RECHECK_MINUTES` | number | `15` | How often MMGIS rereads a provider-linked account (for example LDAP) from its provider while that account has a session or uses an API token. Directory group changes then update the person's roles, and a person deleted or disabled in the directory loses their sessions and tokens, within this many minutes instead of at their next login. If the directory can't be reached, access stays as it was until a later check: accounts already found gone stay refused. LDAP needs `LDAP_BIND_DN` and `LDAP_USER_SEARCH_BASE` for this; without them, changes apply at the next login. `0` turns rechecking off; **Check linked accounts** in Users & Access > People then still applies group changes, and an account it finds gone loses its sessions and tokens, until the person signs in again or a later check finds them |
| `AUTH_LOCAL_LOGIN` | string | `all` | Which local accounts may log in with a username and password. `all`: any local account. `admins`: only accounts holding an editing or admin role (Layer Editor, Mission Admin, Data Admin or SuperAdmin), for sites such as `AUTH_PROVIDERS=["proxy","local"]` where everyone else logs in through the external provider. `admins` also turns off visitor sign-up, whatever `AUTH_LOCAL_ALLOW_SIGNUP` says. Any other value stops startup |
| `AUTH_TOKENS` | string | `all` | Who may create API (long-term) tokens, from the account menu on the main site or Configure > API Tokens. `all`: any signed-in account. `admins`: only accounts holding an editing or admin role (Layer Editor, Mission Admin, Data Admin or SuperAdmin); other accounts' existing tokens stop working, without being deleted, until the setting allows them again. They can still see and revoke them from the account menu. Either way, an account without an admin role may hold one unexpired token lasting at most 90 days, while admins may hold any number of any length. A token never has more access than its owner has at the time it's used. Any other value stops startup |
| `SETUP_CODE` | string | `null` | While the site has no SuperAdmin, creating the first (SuperAdmin) account on `/configure` requires a one-time setup code. If unset, the server generates a random code on each start and prints it in its log (not in the log files); the code works once. Set this to choose the code yourself, for scripted installs or several replicas behind one URL. It has no effect once a SuperAdmin exists, so accounts created earlier by a login provider such as LDAP don't close setup |
| `CONNECTIONS_CALLBACK_BASE_URL` | string | from the request | Public URL of this site, including any `ROOT_PATH`, used to build the address an outside service sends people back to after they connect it (`<url>/api/connections/<id>/callback`). Set it whenever MMGIS runs behind a reverse proxy that changes the host, port or protocol; without it MMGIS uses the request's `X-Forwarded-Host` or `Host`, which a client can spoof. It must be a full `http(s)://` URL ending with `ROOT_PATH`; MMGIS warns at startup otherwise. See [Connections](/MMGIS/contributing/connections) |
| `LEADS` | string[] | `[]` | For local accounts, this is a list of usernames to be treated as leads (users with elevated permissions) |
| `BYPASS_MISSION_ACCESS_RESTRICTIONS` | boolean | `false` | When `true`, skips per-mission `mission.view` checks on `/Missions` static files, compute routes (`/api/utils/*`, `/api/sightline/*`), and local TiTiler paths for legacy deployments where multiple missions share another mission's folder. Prefer placing shared data in `Missions/shared/`. Does not bypass `SITE_ACCESS=required` or dataset/geodataset mission restrictions. Any value other than `true` or `false` stops startup |
| `SKIP_CLIENT_INITIAL_LOGIN` | boolean | `false` | If true, MMGIS will not auto-login returning users. This can be useful when login is managed someplace else. The initial login process can be manually triggered with `mmgisAPI.initialLogin()` |

## Authentication — Proxy Provider

Settings for authenticating reverse-proxy deployments (`AUTH_PROVIDERS=proxy`).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `PROXY_GROUPS` | string[] | `[]` | With the `proxy` login provider, a list of proxy groups whose members may open the map and `/configure`. Replaces `CSSO_GROUPS` |
| `PROXY_TRUST` | string enum | `secret` | How MMGIS knows a request's identity headers came from the `proxy` login provider's proxy. `secret`: the request must carry `PROXY_SECRET` in the `PROXY_SECRET_HEADER` header. `ips`: the request must come straight from an address in `PROXY_TRUSTED_IPS`. `network`: trust the headers on every request, as `AUTH=csso` did; MMGIS must then be reachable only through the proxy, and the proxy must remove those headers from what clients send. MMGIS refuses to start when `secret` has no `PROXY_SECRET` or `ips` has no valid `PROXY_TRUSTED_IPS` |
| `PROXY_SECRET` | string | `''` | The shared secret the proxy adds to every request it forwards, in the `PROXY_SECRET_HEADER` header. Required when `PROXY_TRUST=secret`. Replaces `CSSO_PROXY_SECRET` |
| `PROXY_SECRET_HEADER` | string | `X-MMGIS-Proxy-Secret` | Header that carries `PROXY_SECRET` |
| `PROXY_TRUSTED_IPS` | string[] | `[]` | With `PROXY_TRUST=ips`, the proxy's addresses or CIDR ranges, as a JSON array or comma list, e.g. `["10.0.0.5","10.1.0.0/16"]`. Checked against the connecting address, never `X-Forwarded-For` |
| `PROXY_USER_HEADER` | string | `X-Sub` | Header with the signed-in user's name. A request without it is not signed in by the proxy |
| `PROXY_GROUPS_HEADER` | string | `X-Groups` | Header with the user's groups. A request without it is signed in with no groups; one whose groups can't be read is not signed in. As with `AUTH=csso`, any truthy value counts as membership, but the lead group (`PROXY_LEAD_GROUP`) needs exactly `true` |
| `PROXY_GROUPS_FORMAT` | string enum | `base64-json` | How `PROXY_GROUPS_HEADER` is written. `base64-json`: base64 of a JSON object whose `true` keys are the groups, as CSSO sends. `json`: the same object, or an array of group names, not base64-encoded. `list`: comma-separated names |
| `PROXY_SESSION_HEADER` | string | `X-Session` | Optional header with the proxy's session id, used as `sessionID` in MMGIS logs |
| `PROXY_STATUS_URL` | string | `/ssostatus` | Where the map checks every few minutes that the proxy session is still valid (POST); a failed check signs the user out through `PROXY_LOGOUT_URL`. `off` turns the check off, for proxies without such an endpoint |
| `PROXY_LOGOUT_URL` | string | `/ssologoutredirect` | Where Sign out and the "not allowed" page send users signed in by the proxy. Sign out also ends any local MMGIS sign-in made behind the proxy |
| `PROXY_LOGIN_URL` | string | `/ssologinredirect` | The proxy's sign-in redirect the map can send users to (`?redirect=<current page>` is appended) |
| `PROXY_REFRESH_URL` | string | `/ssorefreshtimeout` | Where the map POSTs to extend the proxy session when it is about to time out |
| `PROXY_LEAD_GROUP` | string | `''` | With the `proxy` login provider, the proxy group of leads (users with elevated permissions). Replaces `CSSO_LEAD_GROUP` |

## Authentication — LDAP Provider

Settings for OpenLDAP / Active Directory authentication (`AUTH_PROVIDERS=ldap`). See [LDAP Login](/MMGIS/auth-providers/ldap/).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `LDAP_URL` | string | `''` | With the `ldap` login provider, the directory's address: `ldaps://host:636`, or `ldap://host:389` with `LDAP_STARTTLS=true`. MMGIS refuses to start with a plain `ldap://` URL unless `LDAP_STARTTLS` or `LDAP_ALLOW_INSECURE` is `true`. The certificate must match the host name in the URL |
| `LDAP_STARTTLS` | boolean | `false` | Upgrade an `ldap://` connection to TLS before sending anything. If the upgrade fails, the login fails |
| `LDAP_TLS_CA` | string | `''` | Path of a PEM file with the CA certificate(s) that signed the directory's certificate, for directories with an internal CA. Without it, Node's bundled public CAs are trusted. Certificate checks are never turned off |
| `LDAP_ALLOW_INSECURE` | boolean | `false` | Allow `ldap://` without StartTLS, so passwords cross the network unencrypted. Only for local testing; MMGIS warns at startup while it is set |
| `LDAP_BIND_DN` | string | `''` | DN of a read-only service account MMGIS signs in as to search for people (and groups), e.g. `cn=mmgis-svc,ou=services,dc=example,dc=org`. On Active Directory a UPN (`mmgis-svc@corp.example.org`) or `CORP\mmgis-svc` works too. Nobody can sign in to MMGIS as this account, in any of those forms, so wrong passwords sent to it can't lock it. Leave empty to search anonymously, or when using `LDAP_USER_DN_TEMPLATE` |
| `LDAP_BIND_PASSWORD` | string | `''` | Password of `LDAP_BIND_DN`. Required with it |
| `LDAP_USER_SEARCH_BASE` | string | `''` | Where people's entries are searched for (whole subtree), e.g. `ou=people,dc=example,dc=org`. Either this or `LDAP_USER_DN_TEMPLATE` is required. The search must match exactly one entry |
| `LDAP_USER_SEARCH_FILTER` | string | `(uid={{username}})` | Filter that finds a person by the username they typed, which replaces `{{username}}` (escaped). Active Directory: `(sAMAccountName={{username}})`, or `(\|(sAMAccountName={{username}})(userPrincipalName={{username}}))` to also accept `alice@corp.example.org` |
| `LDAP_USER_DN_TEMPLATE` | string | `''` | Sign in as the person directly, without a service account or search: their DN with `{{username}}`, e.g. `uid={{username}},ou=people,dc=example,dc=org`, or an Active Directory `{{username}}@corp.example.org` (then also set `LDAP_USER_SEARCH_BASE` so MMGIS can read their entry) |
| `LDAP_USERNAME_DOMAIN` | string | `''` | Active Directory NetBIOS domain, e.g. `CORP`. A leading `CORP\` is then removed from what people type (any case), so `CORP\alice` signs in as `alice`. Other domains are left as typed |
| `LDAP_SUBJECT_ATTRIBUTE` | string | `entryUUID` | Attribute with a permanent id for the person; MMGIS links accounts by it, so renames and moves keep the same account. Active Directory: `objectGUID`. `dn` uses the DN, which changes on renames. Don't use an attribute that can change, such as `uid`, `sAMAccountName`, `userPrincipalName` or `mail`: when it changes, that person's next sign-in creates a new, empty account, so MMGIS warns at startup about anything but a permanent ID. Anything but a permanent ID also needs `LDAP_USER_SEARCH_BASE`, and a sign-in whose value another entry shares is refused, so anyone who can set that attribute on another entry (e.g. a directory admin for one OU) can lock a person out. And a newcomer given a leaver's value (in any letter case, since directories usually compare these without case) signs in to the leaver's account. Prefer `entryUUID` or `objectGUID`. Changing this setting (e.g. between `entryUUID`/`objectGUID` and `dn`) on a site with LDAP accounts signs them all out and stops their API tokens until each is relinked; startup logs how many, so keep a local SuperAdmin for this |
| `LDAP_USERNAME_ATTRIBUTE` | string | `uid` | Attribute used as the MMGIS username of a new account. Active Directory: `sAMAccountName`. Falls back to what the person typed |
| `LDAP_EMAIL_ATTRIBUTE` | string | `mail` | Attribute with the person's email |
| `LDAP_GROUPS_ATTRIBUTE` | string | `memberOf` | Attribute on the person listing their groups as DNs (Active Directory, or OpenLDAP with the memberof overlay). Each group is reported by its full DN in lowercase, e.g. `cn=science-team,ou=groups,dc=example,dc=org`; enter that as the group DN of groups made with **New group** > **From a LDAP group**. Ignored when `LDAP_GROUP_SEARCH_BASE` is set |
| `LDAP_GROUP_SEARCH_BASE` | string | `''` | Find groups by searching here instead of reading `LDAP_GROUPS_ATTRIBUTE`, e.g. `ou=groups,dc=example,dc=org` |
| `LDAP_GROUP_SEARCH_FILTER` | string | `(member={{dn}})` | Filter for `LDAP_GROUP_SEARCH_BASE`; `{{dn}}` is the person's DN and `{{username}}` the person's `LDAP_USERNAME_ATTRIBUTE` value (not what they typed, so `alice@corp` and `alice` get the same groups). posixGroup groups: `(memberUid={{username}})`. Active Directory with nested groups: `(&(objectClass=group)(member:1.2.840.113556.1.4.1941:={{dn}}))` |
| `LDAP_GROUP_NAME_ATTRIBUTE` | string | `''` (the DN) | Report groups found under `LDAP_GROUP_SEARCH_BASE` by this attribute (e.g. `cn`) instead of their DN. Only use it when nobody untrusted can create groups under that base, since groups with the same name become one MMGIS group. Groups without this attribute are left out (the login log names them), and `dn` means the DN. Has no effect without `LDAP_GROUP_SEARCH_BASE` (groups read from `LDAP_GROUPS_ATTRIBUTE` are always full DNs) |
| `LDAP_TIMEOUT_MS` | number | `5000` | How long to wait for the directory to connect and for each operation before the login fails with "unavailable". A recheck between logins may take up to 5 times this; a person's request waits at most 5 s for it (1 s while the directory has just been found unreachable), and a slower one applies once it ends |
| `LDAP_DISPLAY_NAME` | string | `LDAP` | What the login form calls the directory, e.g. `Example Directory`: the switch tab or banner, error messages and the account menu's "Signed in with …" |
| `LDAP_USERNAME_LABEL` | string | `Username` | Label of the username field when signing in with LDAP, e.g. `Example username` |
| `LDAP_LOGIN_HINT` | string | `''` | Short hint shown with the LDAP form, e.g. `Use the same username and password as your email.` |

## Authentication — OIDC Provider

Settings for OpenID Connect browser SSO and Bearer JWT validation (`AUTH_PROVIDERS=oidc`).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `OIDC_ISSUER_URL` | string | `''` | OpenID Connect issuer URL (required when `AUTH_PROVIDERS` includes `oidc`), e.g. `https://idp.example.org/realms/mmgis`. Must use `https://` unless `OIDC_ALLOW_INSECURE_HTTP=true` |
| `OIDC_CLIENT_ID` | string | `''` | OIDC client ID for browser Authorization Code + PKCE login. May be omitted when using `oidc` purely for per-request JWT verification (with `OIDC_AUDIENCE` set) |
| `OIDC_CLIENT_SECRET` | string | `''` | OIDC client secret for confidential clients. Leave empty for public PKCE clients |
| `OIDC_REDIRECT_URI` | string | `''` | Exact callback URL registered at the OIDC provider, e.g. `https://mmgis.example.org/api/auth/oidc/callback`. Required when `OIDC_CLIENT_ID` is set |
| `OIDC_SCOPES` | string | `openid profile email` | Space-separated scopes requested during browser OIDC login |
| `OIDC_JWT_ENABLED` | boolean | `true` | Enable per-request Bearer JWT verification via JWKS (`identify(req)`). Verified `(provider, subject)` identities resolve to their linked MMGIS account when present, or fall back to an external group principal |
| `OIDC_JWT_MCP_ONLY` | boolean | `false` | When `true`, `oidc` Bearer JWTs are only accepted on `${ROOT_PATH}/api/mcp` and rejected on non-MCP REST routes (such as `/api/configure/*`), while browser OIDC session cookies continue working everywhere. Useful when MMGIS is internet-accessible and gateway-minted JWTs should never bypass `MCP_READ_ONLY` or MCP ceilings |
| `OIDC_JWT_ALLOWED_AZP` | string \\| string[] | `''` | Optional comma-separated list or JSON array of allowed OAuth `azp` (or `client_id`) claim values on per-request Bearer JWTs, cryptographically pinning JWT auth to specific gateway OAuth client IDs |
| `OIDC_AUDIENCE` | string \\| string[] | `OIDC_CLIENT_ID` | Accepted `aud` claim value(s) for per-request JWTs (string, comma list, or JSON array). Defaults to `OIDC_CLIENT_ID`. Required when `OIDC_JWT_ENABLED=true` |
| `OIDC_JWKS_URI` | string | `''` | Optional JWKS endpoint URL override (e.g., an internal container URL when `OIDC_ISSUER_URL` is a public hostname). Discovered from `<OIDC_ISSUER_URL>/.well-known/openid-configuration` when unset |
| `OIDC_JWT_HEADER` | string | `Authorization` | HTTP header carrying the JWT for per-request verification |
| `OIDC_JWT_ALGORITHMS` | string \\| string[] | `RS256,RS384,RS512,ES256,ES384,ES512,PS256,PS384,PS512,EdDSA` | Comma list or JSON array of permitted asymmetric JWS algorithms (`none` and symmetric `HS*` are always rejected) |
| `OIDC_CLOCK_TOLERANCE_SECONDS` | number | `5` | Clock skew tolerance in seconds when checking JWT `exp`/`nbf` |
| `OIDC_USERNAME_CLAIM` | string | `preferred_username` | Claim name for the MMGIS username (falls back to email, then `sub`) |
| `OIDC_EMAIL_CLAIM` | string | `email` | Claim name for the user's email |
| `OIDC_GROUPS_CLAIM` | string | `groups` | Claim name or dotted path (e.g. `realm_access.roles`) for provider group membership |
| `OIDC_DISPLAY_NAME` | string | `OIDC` | Display name for the OIDC provider |
| `OIDC_LOGOUT_URL` | string | `''` | Optional IdP logout URL |
| `OIDC_ALLOW_INSECURE_HTTP` | boolean | `false` | Local testing only: allow `http://` OIDC issuer, JWKS, and redirect URLs |

## MCP Server

Native Streamable HTTP `/api/mcp` settings and security ceilings. See [MCP Configuration](/MMGIS/mcp/configuration/).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `MCP_ENABLED` | boolean | `false` | Enable the stateless Streamable HTTP Model Context Protocol (MCP) endpoint at `${ROOT_PATH}/api/mcp` for AI-assisted mission administration. Disabled by default |
| `MCP_READ_ONLY` | boolean | `true` | Hard ceiling blocking all mutating MCP tools regardless of the caller's MMGIS role (including SuperAdmin) |
| `MCP_ALLOWED_CAPABILITIES` | string \\| string[] | role preset | Optional ceiling (JSON array or comma-separated list of MMGIS `CAPABILITIES` names) intersected with every caller's grants on `/api/mcp`. Defaults to `["site.view","mission.view"]` when `MCP_READ_ONLY=true` and `["site.view","mission.view","mission.config.edit","mission.layer.edit"]` when `MCP_READ_ONLY=false`. Keeps `mission.create`, `mission.manage`, `accounts.manage`, `groups.manage`, and `tokens.manage` off over MCP unless explicitly listed |
| `MCP_ALLOWED_MISSIONS` | string \\| string[] | `''` | Optional JSON array or comma-separated list of mission names that `/api/mcp` may read or modify (empty means all missions the caller can access) |
| `MCP_ALLOWED_AUTH_PROVIDERS` | string \\| string[] | `''` | Optional JSON array or comma-separated list of authentication sources permitted on `/api/mcp` (e.g. `["oidc"]` or `["proxy"]`; recognized values: `oidc`, `proxy`, `token`/`ltt`, `session`, `anonymous`). When set, browser session cookies, Long-Term Tokens, or other providers not listed are rejected with HTTP `401` on `/api/mcp`. Useful for locking `/api/mcp` to gateway-only access on internet-exposed deployments |
| `MCP_RATE_LIMIT_MAX` | number | `120` | Maximum MCP JSON-RPC requests per IP per minute on `/api/mcp` |
| `MCP_MAX_BODY_SIZE` | string | `2mb` | Maximum JSON request body size accepted by `/api/mcp` |
| `MCP_MISSION_FILES_ALLOWED_EXTENSIONS` | string \| string[] | `''` | Optional file extension allowlist (comma-separated or JSON array, e.g. `.tif,.tiff,.cog,.geojson`) enforced by the MCP-only `list_mission_files` tool. Empty allows all non-hidden files; requires the `mission.files.list` capability (SuperAdmin-only, off by default in `MCP_ALLOWED_CAPABILITIES`) |

## Application, WebSockets & Data Processing

UI branding, WebSockets, SPICE kernel scheduling, and GDAL/tiling options.

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `CLEARANCE_NUMBER` | string | `CL##-####` | Sets a clearance for the website |
| `CONTACT_INFO` | string | `None Provided` | A string of text for contact information on the bottom right corner of the login pages |
| `LINK_PREVIEW_TITLE` | string | `MMGIS` | Initial HTML page title. When sharing a link to MMGIS in an application that supports link previews, the title to be used |
| `LINK_PREVIEW_DESCRIPTION` | string | `A web-based mapping and localization solution for science operation on planetary missions.` | Initial HTML page description. When sharing a link to MMGIS in an application that supports link previews, the description to be used |
| `DISABLE_LINK_SHORTENER` | bool | `false` | If true, users that use the 'Copy Link' feature will receive a full-length deep link. Writing new short links will be disabled but expanding existing ones will still work. |
| `HIDE_CONFIG` | bool | `false` | Make the configure page inaccessible to everyone |
| `FORCE_CONFIG_PATH` | string | `''` | The path to a json config file that acts as the only configured mission for the instance |
| `ENABLE_MMGIS_WEBSOCKETS` | boolean | `false` | If true, enables the backend MMGIS websockets to tell clients to update layers. Also enables `POST /api/broadcast/layerUpdate`, which lets an admin push a re-query of specific layers to connected clients (time-enabled layers and non-time vector layers only). |
| `ENABLE_CONFIG_WEBSOCKETS` | boolean | `false` | If true, notifications are sent to /configure users whenever the current mission's configuration object changes out from under them and thne puts (overridable) limits on saving |
| `ENABLE_CONFIG_OVERRIDE` | boolean | `false` | For use when `ENABLE_CONFIG_WEBSOCKETS=true` (if `ENABLE_CONFIG_WEBSOCKETS=false`, all saves will freely overwrite already). If true, gives /configure users the ability to override changes made to the configuration while they were working on it with their own. |
| `MAIN_MISSION` | string | `''` | If the new MAIN_MISSION ENV is set to a valid mission, skip the landing page and go straight to that mission. Other missions will still be accessible by either forcing the landing page (clicking the top-left M logo) or by going to a link directly. |
| `GENERATE_SOURCEMAP` | boolean | `false` | If true at build-time, JavaScript source maps will also be built |
| `SPICE_SCHEDULED_KERNEL_DOWNLOAD` | boolean | `false` | If true, then at every other midnight, MMGIS will read /Missions/spice-kernels-conf.json and re/download all the specified kernels. See /Missions/spice-kernels-conf.example.json |
| `SPICE_SCHEDULED_KERNEL_DOWNLOAD_ON_START` | boolean | `false` | If true, then also triggers the kernel download when MMGIS starts |
| `SPICE_SCHEDULED_KERNEL_CRON_EXPR` | string | `"0 0 */2 * *"` (every other day) | A cron schedule expression for use in the [node-schedule npm library](https://www.npmjs.com/package/node-schedule) |
| `GDAL_ALLOWED_REMOTE_PREFIXES` | string | `""` (no remote datasets) | Comma-separated list of remote GDAL dataset prefixes that `/api/utils/getprofile`, `/api/utils/getbands` and `/api/utils/getminmax` are allowed to open — for instance `/vsis3/my-bucket/,https://my-cdn.example.gov/dems/`. Recognized prefixes are the network-backed GDAL virtual file systems (`/vsicurl/`, `/vsis3/`, `/vsigs/`, `/vsiaz/`, `/vsiadls/`, `/vsioss/`, `/vsiswift/`, `/vsihdfs/`, `/vsiwebhdfs/`, including their `_streaming` variants) plus `http://`, `https://` and `ftp://` urls; entries that are not one of these, or that name no host or bucket (`/vsicurl/`, `https://`), are ignored. When empty, those endpoints only accept rasters under `/Missions`. MMGIS' server fetches these datasets itself and returns their contents as pixel values, so only list locations you trust — a broad entry lets any user of the site read from hosts the server can reach. Local virtual file systems such as `/vsizip/` and `/vsisubfile/` are always rejected. |
| `COMPOSITE_TILE_DIR_STORE_MAX_AGE_MS` | number | `1800000` | When using composited time tiles, MMGIS queries the tileset's folder for existing time folders. It caches the results of the these folder listings every COMPOSITE_TILE_DIR_STORE_MAX_AGE_MS milliseconds. Defaults to requerying every 30 minutes. If 0, no caching. If null or NaN, uses default. |

## Adjacent Servers

Enable flags, ports, and security allowlists for proxied microservices. See [Adjacent Servers](/MMGIS/adjacent-servers/).

| Variable | Type | Default | Description |
| --- | --- | --- | --- |
| `WITH_STAC` | boolean | `false` | STAC Catalogs - https://github.com/stac-utils/stac-fastapi-pgstac |
| `STAC_PORT` | integer | `8881` | Port to proxy stac on |
| `WITH_TIPG` | boolean | `false` | TiTiler PG Vectors - https://github.com/developmentseed/tipg |
| `TIPG_PORT` | integer | `8882` | Port to proxy tipg on |
| `WITH_TITILER` | boolean | `false` | TiTiler - https://developmentseed.org/titiler |
| `TITILER_PORT` | integer | `8883` | Port to proxy titiler on |
| [`TITILER_ALLOWED_URL_PATTERNS`](#titiler_allowed_url_patterns) | string[] | `[]` | **Security Feature**: URL validation for TiTiler proxy to prevent Server-Side Request Forgery (SSRF) attacks. |
| `WITH_TITILER_PGSTAC` | boolean | `false` | TiTiler Mosaicking - https://github.com/stac-utils/titiler-pgstac |
| `TITILER_PGSTAC_PORT` | integer | `8884` | Port to proxy titiler-pgstac on |
| `WITH_VELOSERVER` | boolean | `false` | Veloserver - Velocity and Wind Data Visualization Server - https://github.com/NASA-AMMOS/Veloserver |
| `VELOSERVER_PORT` | integer | `8104` | Port to proxy veloserver on |
| [`ADJACENT_SERVER_CUSTOM_X`](#adjacent_server_custom_x) | JSON array | `null` | Custom adjacent server configuration where X is a number (0, 1, 2, etc.) |

### `TITILER_ALLOWED_URL_PATTERNS`

A JSON array of regular expression patterns that define allowed URLs for TiTiler requests. When configured, any URL passed to TiTiler (via `?url=` parameter) must match at least one pattern or the request will be blocked with HTTP 403 Forbidden.

**Format**: JSON array of regex strings | **Type**: string[] | **Default**: `[]` (allow all)

**Behavior**:
- **Unset or empty array `[]`**: Allow all URLs (backward compatible with existing deployments)
- **Non-empty array**: URL must match at least one regex pattern to be proxied
- **Invalid JSON or regex**: Logs error, disables validation (allows all URLs)
- **Important**: To allow TiTiler to read from the local `/Missions` directory, include a relative path pattern such as `^/Missions/(?!.*\.\.).*$` in your configuration (see examples below).

**Security Recommendations**:
- Always configure this in production environments
- Use the most restrictive patterns possible for your use case
- Regularly review logs for blocked requests

**Common Patterns**:

1. **Recommended for Production** (HTTPS + local Missions files):
   ```bash
   TITILER_ALLOWED_URL_PATTERNS='["^https://(?!.*\\.\\.)(?!.*\\x00).*$", "^/Missions/(?!.*\\.\\.).*$"]'
   ```
   - Requires HTTPS protocol for remote URLs
   - Allows local `/Missions` directory files as relative paths (e.g., `/Missions/Test/data.tif`)
   - Blocks path traversal (`..`) in both remote and local paths
   - Blocks null byte injection

2. **Specific Trusted Domains**:
   ```bash
   TITILER_ALLOWED_URL_PATTERNS='["^https://tiles\\.example\\.com/.*", "^https://data\\.nasa\\.gov/.*"]'
   ```
   - Only allows specific trusted domains

3. **S3 Buckets**:
   ```bash
   TITILER_ALLOWED_URL_PATTERNS='["^https://[^/]*\\.s3\\.[^/]*\\.amazonaws\\.com/.*"]'
   ```
   - Allows any S3 bucket URL

4. **Multiple Patterns** (OR logic):
   ```bash
   TITILER_ALLOWED_URL_PATTERNS='["^https://tiles\\.example\\.com/.*", "^https://.*\\.s3\\.amazonaws\\.com/.*", "^https://data\\.nasa\\.gov/.*", "^/Missions/.*"]'
   ```
   - URLs matching ANY pattern are allowed
   - Includes local Missions directory access

**Regex Syntax Notes**:
- Use `\\.` to match literal dots (escape backslash in JSON: `\\\\.`)
- Use `.*` to match any characters (zero or more)
- Use `^` to anchor at start, `$` to anchor at end
- Use `(?!...)` for negative lookahead (e.g., block patterns)
- Test patterns before deployment (invalid regex will be logged and skipped)

**Error Response** (when URL blocked):
```json
{
  "error": "Forbidden",
  "message": "The requested URL does not match allowed patterns",
  "detail": "URL parameter must match one of the configured TITILER_ALLOWED_URL_PATTERNS"
}
```

**Logging**: Blocked requests are logged at `warn` level with the blocked URL, request details, and user session for security auditing.

**Note**: Changes to this ENV variable require server restart to take effect.

**See Also**: [Adjacent Servers Security](/MMGIS/adjacent-servers/titiler/#security-hardening)

### `ADJACENT_SERVER_CUSTOM_X`

**Format:** `["isEnabled", "routeName", "serviceName", "port"]`

**Parameters:**

- `isEnabled` - String "true" or "false" to enable/disable this server
- `routeName` - URL path name (will be accessible at `/routeName`)
- `serviceName` - Docker service name or "localhost" for non-containerized deployments
- `port` - Port number the service runs on

**Examples:**

```bash
ADJACENT_SERVER_CUSTOM_0=["true", "my_api", "my_api_service", "8105"]
ADJACENT_SERVER_CUSTOM_1=["true", "data_service", "data_service_container", "9000"]
ADJACENT_SERVER_CUSTOM_2=["false", "disabled_service", "disabled_service", "8106"]
```

**Access Pattern:**
Custom servers will be accessible at `{ROOT_PATH}/{routeName}` where `ROOT_PATH` is your configured root path (if any) and `routeName` is the route name specified in the configuration.

**Note:**

- Enforces adjacent-server authentication (`GET` and `HEAD` follow `SITE_ACCESS`, requiring `site.view` for API tokens; all other methods including `OPTIONS` require an admin session or an unrestricted API token). Unlike `stac`, `titiler-pgstac`, and `tipg`, custom adjacent servers do not have a dedicated `*.read`/`*.write` capability family. Unauthenticated `GET` requests are rejected when `SITE_ACCESS=required`.
