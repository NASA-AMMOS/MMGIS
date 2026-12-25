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

For heavy Python/GDAL/SPICE workloads (such as Sightline), `docker-compose.sample.yml` includes an optional `compute` profile (`mmgis-compute`):

```bash
docker compose --profile compute up -d
```

- **Completely optional (off by default):** Because `mmgis-compute` declares `profiles: ["compute"]`, plain `docker compose up` skips it and runs MMGIS standalone. When `MMGIS_COMPUTE_URL` is unset, MMGIS runs its existing local Python subprocesses through `computeQueue` (0 MB idle Python RAM).
- **Single Docker image download:** `mmgis-compute` reuses the exact same `mmgis` image tag (overriding the command to `python mmgis-compute/server.py`), so Docker pulls the image **once** and Python/GDAL/SpiceyPy + plugin scripts stay version-locked with Node. Mount `./Missions` (and `./spice/kernels` if using SPICE) into both services.
- **Internal-only & transparent failover:** Listens on internal port `8885` (never published to the host; all auth, RBAC, and path validation stay in MMGIS Express routes). Set `MMGIS_COMPUTE_URL=http://mmgis-compute:8885` in `.env` to enable dispatch. With `MMGIS_COMPUTE_FALLBACK=true` (default), MMGIS falls back to local Python subprocesses if `mmgis-compute` is down and resumes using it automatically when it recovers.
- **Workers, autoscaling & sizing:** Defaults to `MMGIS_COMPUTE_WORKERS=4` in Compose (`max(2, CPUs - 1)` when run directly). Each worker runs single-threaded (`OMP_NUM_THREADS=1`) and keeps ~300–500 MB RAM resident when warm (`2–3` workers fit a 4-vCPU host; `4–6` fit an 8-vCPU host). By default (`MMGIS_COMPUTE_IDLE_TIMEOUT=1800`, 30 min), workers start lazily on demand and scale back to `0` after 30 minutes of inactivity (dropping idle RAM to ~20 MB; the next call pays a one-time cold start). Set `MMGIS_COMPUTE_IDLE_TIMEOUT=0` to keep all workers pre-warmed indefinitely. See [Environment Variables](../Setup/ENVs/ENVs.md) for all `MMGIS_COMPUTE_*` tuning knobs.
- **Plugin opt-in:** `mmgis-compute` auto-discovers any backend plugin whose `plugin.json` declares `"python": { "module", "operations" }`, keeping GDAL/NumPy/Numba/SPICE warm, coalescing identical in-flight jobs, and supporting incremental NDJSON streaming. See `plugins/README.md` (Backend-Specific Fields) for the 3-step opt-in example.
