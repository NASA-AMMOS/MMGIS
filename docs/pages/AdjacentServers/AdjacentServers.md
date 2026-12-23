---
title: Adjacent Servers
slug: adjacent-servers
sidebar:
  order: 0
description: "Overview, proxy security model, and installation for MMGIS adjacent geospatial microservices (STAC, TiTiler, TiTiler-pgSTAC, TiPG, Veloserver, and custom proxies)."
---

MMGIS v4.0.0+ supports proxying packaged geospatial microservices alongside the main Express server so raster tiling, STAC catalogs, vector tile serving, and dynamic mosaics share MMGIS's authentication and RBAC layer.

## Packaged Adjacent Services

| Service | MMGIS Proxy Route | Enable Flag | Upstream Project |
| --- | --- | --- | --- |
| [STAC (`stac-fastapi`)](/MMGIS/adjacent-servers/stac/) | `https://{mmgis-domain}/stac` | `WITH_STAC=true` | [stac-utils/stac-fastapi](https://github.com/stac-utils/stac-fastapi) |
| [TiTiler](/MMGIS/adjacent-servers/titiler/) | `https://{mmgis-domain}/titiler` | `WITH_TITILER=true` | [developmentseed/titiler](https://github.com/developmentseed/titiler) |
| [TiTiler-pgSTAC](/MMGIS/adjacent-servers/titiler-pgstac/) | `https://{mmgis-domain}/titilerpgstac` | `WITH_TITILER_PGSTAC=true` | [stac-utils/titiler-pgstac](https://github.com/stac-utils/titiler-pgstac) |
| [TiPG](/MMGIS/adjacent-servers/tipg/) | `https://{mmgis-domain}/tipg` | `WITH_TIPG=true` | [developmentseed/tipg](https://github.com/developmentseed/tipg) |
| [Veloserver](/MMGIS/adjacent-servers/veloserver/) | `https://{mmgis-domain}/veloserver` | `WITH_VELOSERVER=true` | [NASA-AMMOS/Veloserver](https://github.com/NASA-AMMOS/Veloserver) |
| [Custom Adjacent Servers](/MMGIS/adjacent-servers/custom/) | `https://{mmgis-domain}/{custom-route}` | `ADJACENT_SERVER_CUSTOM_*` | User-defined upstream service |

:::danger[Network Isolation Requirement]
Adjacent services must **only** be reachable through MMGIS's proxy routes. Do **not** publish their container or host ports externally. MMGIS enforces RBAC capabilities (`data.stac.read` / `data.stac.write`, `data.geodatasets.read` / `data.geodatasets.write`, and site-access / admin gates) on the proxy routes, whereas the upstream microservices themselves have no knowledge of MMGIS site access or roles.
:::

## Installation

### With Docker (Recommended)

1. Fill out the `POSTGRES_*` environment variables in `docker-compose.sample.yml` (copied to `docker-compose.yml`).
2. Remove any adjacent service definitions you do not need.
3. Enable the matching `WITH_*` flags in `.env`.

### Without Docker (Local Python)

1. Use Python `>=3.10` and `<3.13` (Python 3.13 is not supported).
2. In the MMGIS repository root, run:
   ```bash
   python -m pip install -r python-requirements.txt
   ```
3. Copy each service's `.env.example` under `/adjacent-servers/<service>/` to `.env` and fill in your PostgreSQL credentials.
4. Set `PROJ_LIB` to your Python `pyproj` data directory (e.g. `.../site-packages/pyproj/proj_dir/share/proj`).

:::note[Feature Activation]
Enabling `WITH_STAC`, `WITH_TITILER`, and `WITH_TITILER_PGSTAC` automatically unlocks STAC manager and dynamic mosaic features inside MMGIS Configure. The other services can be enabled independently.
:::

## Persistent Python Compute Service (`mmgis-compute`)

For heavy Python/GDAL/SPICE workloads (such as Sightline), `docker-compose.sample.yml` includes an optional `compute` profile (`mmgis-compute`) built from the same `mmgis` Docker image:

```bash
docker compose --profile compute up -d
```

- Runs internal-only on port `8885` (never exposed to browsers; all authentication, RBAC, and path validation stay in MMGIS Express routes).
- Discovers backend plugin Python handlers declared in `plugin.json` (`"python": { "module", "operations" }`), keeps GDAL/NumPy/Numba/SPICE warm across requests, coalesces identical in-flight jobs, and supports incremental NDJSON streaming.
- Set `MMGIS_COMPUTE_URL=http://mmgis-compute:8885` in `.env` to enable it. When unset (or unreachable while `MMGIS_COMPUTE_FALLBACK=true`), MMGIS transparently falls back to local Python subprocesses.
