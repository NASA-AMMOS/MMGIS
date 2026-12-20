---
title: Quick Start
slug: setup/quick-start
description: Deploy MMGIS quickly with Docker Compose and the pre-built GitHub Container Registry image.
sidebar:
  order: 0
---

The recommended way to deploy MMGIS is with Docker Compose and the pre-built GitHub Container Registry image ([`ghcr.io/nasa-ammos/mmgis`](https://github.com/NASA-AMMOS/MMGIS/pkgs/container/mmgis)).

## Docker Deployment

1. Copy `docker-compose.sample.yml` to `docker-compose.yml` and fill out your services/volumes, pointing the `mmgis` service image to the pre-built GitHub Docker image (`ghcr.io/nasa-ammos/mmgis:latest` or a pinned release tag).
2. Copy `sample.env` to `.env` and fill in your environment variables (`DB_NAME`, `DB_USER`, `DB_PASS`, `SECRET`, `SITE_ACCESS`, `AUTH_PROVIDERS`, etc. — see [Environment Variables](/MMGIS/setup/envs/)).
3. Start the stack:

```bash
cp docker-compose.sample.yml docker-compose.yml
cp sample.env .env
# Edit docker-compose.yml (set image: ghcr.io/nasa-ammos/mmgis:latest) and .env
docker compose up -d
```

## Endpoints

Once running, MMGIS exposes:

- **Map & Viewer:** `http://localhost:8888`
- **Configure CMS:** `http://localhost:8888/configure`
- **OpenAPI / Swagger:** `http://localhost:8888/api/docs`
- **MCP Endpoint (optional):** `http://localhost:8888/api/mcp`

## Next Steps

- See [Installation](/MMGIS/setup/installation/) for building custom images (required when installing external [Plugins](/MMGIS/plugins/cli/)), local Node.js / PostGIS development setup, and Reference Mission blueprints.
- See [Environment Variables](/MMGIS/setup/envs/) for full configuration options and [Production Deployment](/MMGIS/setup/production/) for hardening, TLS, and backups.
