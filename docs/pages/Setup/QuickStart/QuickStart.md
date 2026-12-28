---
title: Quick Start
slug: setup/quick-start
description: Deploy MMGIS quickly with Docker Compose and the pre-built GitHub Container Registry image.
sidebar:
  order: 0
---

The fastest way to run MMGIS is with Docker Compose and the pre-built GitHub Container Registry image ([`ghcr.io/nasa-ammos/mmgis`](https://github.com/NASA-AMMOS/MMGIS/pkgs/container/mmgis)).

## Prerequisites

- **Docker Engine** (or Docker Desktop) with **Docker Compose v2** (`docker compose`)
- **Git**

:::note[Apple Silicon (macOS ARM64)]
The MMGIS image is multi-arch (`amd64` + `arm64`), while the default `postgis/postgis:18-3.6-alpine` database image in `docker-compose.sample.yml` is `linux/amd64`. Enable Rosetta / x86 emulation in Docker Desktop when running on Apple Silicon.
:::

## 1. Clone and Copy Templates

```bash
git clone https://github.com/NASA-AMMOS/MMGIS.git
cd MMGIS
cp docker-compose.sample.yml docker-compose.yml
cp sample.env .env
```

## 2. Configure `.env`

Edit `.env` and set the required database, session, and authentication values (see [Environment Variables](/MMGIS/setup/envs/) for the full reference):

```dotenv
# Connect to the Docker Compose "db" service (sample.env defaults to localhost)
DB_HOST=db
DB_NAME=mmgis
DB_USER=postgres
DB_PASS=change-me-to-a-strong-password

# Session secret (minimum 24 characters — generate with: openssl rand -hex 32)
SECRET=replace-with-output-of-openssl-rand-hex-32

# Site visibility ("public", "optional", or "required") and login providers
SITE_ACCESS=optional
AUTH_PROVIDERS=["local"]

# Match your host UID/GID so the container can write to ./Missions (run: id -u / id -g)
MMGIS_UID=1000
MMGIS_GID=1000

# Optional: disable adjacent servers if starting only the core stack (db + mmgis)
WITH_STAC=false
WITH_TIPG=false
WITH_TITILER=false
WITH_TITILER_PGSTAC=false
WITH_VELOSERVER=false
```

## 3. Configure `docker-compose.yml`

Make three required edits in `docker-compose.yml` before starting:

1. **Pre-built MMGIS image:** Under `services.mmgis`, set `image: ghcr.io/nasa-ammos/mmgis:latest` (or a pinned release tag).
2. **Writable `./Missions` mount:** The container runs as `uid=10001` by default, which cannot write to a host-owned `./Missions` directory. Either uncomment `user: "${MMGIS_UID}:${MMGIS_GID}"` under `services.mmgis`, **or** run:
   ```bash
   chown -R 10001:10001 ./Missions ./ssl
   ```
3. **PostgreSQL superuser password:** Under `services.db.environment`, rename `POSTGRES_PASSWORD_OFF` to `POSTGRES_PASSWORD` and set its value to match `DB_PASS` in `.env` (for example, `POSTGRES_PASSWORD=${DB_PASS}`).

## 4. Start the Stack

Start the core stack (`db` + `mmgis`) first:

```bash
docker compose up -d db mmgis
```

:::tip[Running the Full Stack with Adjacent Servers]
To also run STAC, TiPG, TiTiler, TiTiler-pgSTAC, and Veloserver (`docker compose up -d`), keep `WITH_*=true` in `.env`, update the placeholder `username`/`password` database credentials in `stac-fastapi`, `tipg`, and `titiler-pgstac` inside `docker-compose.yml` to match `DB_USER`/`DB_PASS`, and ensure Docker has enough memory (`titiler-pgstac` reserves 8 GiB RAM by default).
:::

## 5. First-Run SuperAdmin Setup

On a fresh database, MMGIS prints a one-time SuperAdmin setup code to the server logs:

```bash
docker compose logs mmgis | grep -A3 "no SuperAdmin"
```

*(Alternatively, pre-set `SETUP_CODE` in `.env` before starting.)*

1. Open **`http://localhost:8888/configure`** and create the initial **SuperAdmin** account using the setup code.
2. Sign in to `/configure` and create your first mission — or import one of the built-in [Reference Mission Blueprints](/MMGIS/configure/blueprints/) to explore sample data immediately.

## Endpoints

Once running, MMGIS exposes:

- **Map & Viewer:** `http://localhost:8888`
- **Configure Admin UI:** `http://localhost:8888/configure`
- **OpenAPI / Swagger UI:** `http://localhost:8888/api/docs/`
- **MCP Endpoint (optional):** `POST http://localhost:8888/api/mcp` — JSON-RPC Streamable HTTP endpoint (not a browser page); disabled by default (`MCP_ENABLED=true` required, see [MCP Server](/MMGIS/mcp/)).

## Next Steps

- Read [Core Concepts](/MMGIS/core-concepts/missions/) to learn how missions, layers, planetary projections, and access control fit together.
- See [Installation](/MMGIS/setup/installation/) for building custom Docker images (required when installing external [Plugins](/MMGIS/plugins/cli/)) and local Node.js / PostGIS development setup.
- See [Environment Variables](/MMGIS/setup/envs/) for full server, TLS, database, and authentication configuration options.
