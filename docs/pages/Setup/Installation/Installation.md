---
title: Installation
slug: setup/installation
sidebar:
  order: 1
description: "/ will always refer to the repo's root directory"
---

Install and run MMGIS locally with Docker Compose or Node.js + PostgreSQL/PostGIS, including Reference Mission blueprints.

## Installing with Docker

`/` will always refer to the repo's root directory

1. Clone the repo  
   `git clone https://github.com/NASA-AMMOS/MMGIS`

### Building

To build the Docker image, run:
`docker build -t <image tag> .`

Alternatively you can use a prebuilt image from [github here.](https://github.com/NASA-AMMOS/MMGIS/pkgs/container/mmgis)

### Preparing

#### .env

- Copy `/sample.env` to `.env`  
   `cp sample.env .env`
- Open `.env` and update the following:

  ```bash
  DB_HOST=<host>
  DB_NAME=<name>
  DB_USER=<user>
  DB_PASS=<password>
  SECRET=<random-string-at-least-24-chars>
  SITE_ACCESS=required   # or "optional" / "public"
  ```

  From the Docker Compose install example:

  ```bash
  DB_HOST=db
  DB_NAME=mmgis
  DB_USER=postgres
  DB_PASS=<POSTGRES_PASSWORD (see below)>
  SECRET=<random-string-at-least-24-chars>
  SITE_ACCESS=required
  ```

- Set all the ENV variables in `.env`. More information about the ENVs can be found [here](/MMGIS/setup/envs/).
  - If using the postgis/postgres image from within the `docker-compose.yml`, set the ENV `DB_HOST` to the name of the service (in this case `db`).

#### docker-compose.yml

This repo contains a `/docker-compose.sample.yml` file that defines a service for the application and a PostgreSQL database with PostGIS installed

- Copy this file to a `docker-compose.yml`.
- In the `db` service in `docker-compose.yml`, set the `POSTGRES_PASSWORD` environment variable and use this for MMGIS's `DB_PASS` ENV value.
- Fill out the other `environment` variables within the `docker-compose.yml` as well.
- To run MMGIS in a container, you need to create a directory on the host machine and map this to a directory in the container.
  - On the host machine, create a `Missions` directory and copy the contents of `./Missions` to your directory.
  - Via the docker-compose.yml, map this directory to `/usr/src/app/Missions` in the container. For example, if the host directory is `./Missions`, the volume mapping would be `- ./Missions:/usr/src/app/Missions`
- The MMGIS image runs as the unprivileged user `mmgis` with uid/gid `10001`, so the host `Missions` (and `ssl`) directories must be readable and writable by uid `10001`. To instead run as the existing host owner of your data, set `user: "<uid>:<gid>"` on the `mmgis` service using numeric ids (find them with `stat -c '%u:%g' ./Missions`). Names like `user: mmgis` are resolved against the container's `/etc/passwd`, not the host's. If that uid must also write inside the image (e.g. saving a mission back to its blueprint template, `SPICE_SCHEDULED_KERNEL_DOWNLOAD=true` without a bind-mounted `spice/kernels` writable by that uid, or file logs in `API/logs`), also add `group_add: ["0"]`. Stdout logging works either way.
- Note, the `/docker-compose.sample.yml` includes optional STAC and TiTiler services. If any of them are unwanted, they can be removed from the docker-compose-yml and their respective `.env` variable `WITH_{service}` can be set to false.

### Running

Run: `docker-compose up -d`

### Optional Nginx Caching & TLS Reverse Proxy

`docker-compose.sample.yml` includes an opt-in `nginx` profile that caches `/Missions`, `/titiler`, `/titilerpgstac`, `/build`, and `/configure/build` responses while enforcing full MMGIS authentication and per-mission RBAC via `auth_request` (`/_internal/nginx-auth`). MMGIS continues to work standalone (with or without `HTTPS=true`) when this profile is not enabled.

```bash
docker compose --profile nginx up -d
```

- **Restrict direct port access:** Set `MMGIS_BIND_HOST=127.0.0.1` and `TRUST_PROXY=true` in `.env` so clients connect through Nginx instead of port `8888` directly.
- **HTTPS with shared `./ssl` certs:** Uncomment port `443`, `nginx/https.conf.template`, and `./ssl:/etc/nginx/ssl:ro` on the `nginx` service in `docker-compose.yml`. Both MMGIS and Nginx accept standard PEM cert (`fullchain.pem` / `server.crt`) and key files from `./ssl`:
  - *Nginx TLS termination (recommended):* Leave `HTTPS` unset on MMGIS and keep `MMGIS_UPSTREAM_SCHEME=http`. Nginx terminates TLS on `:443` and forwards `X-Forwarded-Proto: https` so `MMGISSession` cookies are issued with `Secure`.
  - *End-to-end HTTPS:* Set `HTTPS=true` on MMGIS and `MMGIS_UPSTREAM_SCHEME=https` on Nginx (both can reference the same `./ssl` cert/key; ensure uid `10001` can read the key).

### First Time UI Setup

1. Setup the admin account:
   - In your browser, navigate to `http://localhost:8888/configure`
   - Sign up for a SuperAdmin account (you are prompted to create a SuperAdmin account while no SuperAdmin exists yet in the database)
   - Enter the one-time setup code. While no SuperAdmin exists, the server prints it in its log (`docker logs <container>` for Docker) as `MMGIS has no SuperAdmin yet ... one-time setup code: XXXX-XXXX-XXXX-XXXX`. A restart prints a new code; set `SETUP_CODE` to choose it yourself.

1. Now sign in with you Administrator credentials

1. Click `NEW MISSION`  
   Enter a new mission name and click `MAKE MISSION`, or create a sample mission from one of the built-in **Reference Mission blueprints** under `blueprints/Missions/` (such as Earth or Lunar South Pole) from the Configure page.

Navigate to `http://localhost:8888`.

See the [configuration documentation](/MMGIS/configure/) for more information on how to use the configure page to customize and add data to MMGIS.

## Installing Without Docker

### System Requirements

1. Install the latest version of [Node.js v26.12.1+](https://nodejs.org/en/download/).

1. Install [PostgreSQL v16+](https://www.enterprisedb.com/downloads/postgres-postgresql-downloads). Detailed [install instructions](https://www.postgresqltutorial.com/postgresql-getting-started/) for all platforms.
1. Install [PostGIS 3+](https://postgis.net/install/). From the above install, you can use the 'Application Stack Builder' to install PostGIS or the default [PostGIS install instructions](https://postgis.net/install/) for all platforms.
1. Make a new PostgreSQL database and remember the user, password and database name.
   Use 'psql' or the 'SQL Shell' to log into Postgres. It will prompt you for the username and password made during the install.

#### Python Environment

1. Install [micromamba 2+](https://mamba.readthedocs.io/en/latest/installation/micromamba-installation.html)

**Windows:**
   1. In PowerShell run:
      ```powershell
      Invoke-Expression ((Invoke-WebRequest -Uri https://micro.mamba.pm/install.ps1).Content)
      ```
   1. Initialize the shell with:
      ```powershell
      micromamba shell init --shell cmd.exe --root-prefix=your\path\to\mamba
      ```
   1. In a command window in the MMGIS root directory run:
      ```bash
      micromamba env create -y --name mmgis --file=python-environment.yml
      ```

      - If you encounter an error like: `..\mamba\condabin\micromamba"' is not recognized as an internal or external command, operable program or batch file.`, then copy the `mamba.bat` file in that directory to `micromamba.bat`
   1. Confirm the installation and initialization went well with:
      ```bash
      micromamba run -n mmgis gdalinfo --version
      ```
   1. Activate the environment before running `npm start`
      ```bash
      micromamba activate mmgis
      ```
   1. If any tool, component, or backend plugin declares Python dependencies in its `plugin.json`, install them now (see the [Setup steps](#setup) below for the exact commands). This is only needed for plugin-declared deps — the core `python-environment.yml` packages are already installed by the `env create` step above.

**Legacy (without micromamba):**
   - GDAL [3.4+](https://gdal.org/download.html) with Python bindings (Windows users may find [these](https://github.com/cgohlke/geospatial-wheels/releases) helpful)
   - Python [>=3.10 and <3.13](https://www.python.org/downloads/)
   - From root MMGIS directory: `python -m pip install -r python-requirements.txt`
   - Ensure your `PROJ_LIB` system ENV points to the proj.db install through python.
   - Note: MMGIS expects and uses the command `python` only and not `python3` or variations.

### Setup

`/` will always refer to the repo's root directory

1. Clone the repo  
   `git clone https://github.com/NASA-AMMOS/MMGIS`

1. From within `/`  
   `npm install`

1. Copy `/sample.env` to `.env`  
   `cp sample.env .env`

1. Open `.env` and update the following:

   ```bash
   DB_NAME=<name>
   DB_USER=<user>
   DB_PASS=<password>
   SECRET=<random-string-at-least-24-chars>
   SITE_ACCESS=required   # or "optional" / "public"
   ```

   From the install example:

   ```bash
   DB_NAME=mmgis
   DB_USER=postgres
   DB_PASS=<password>
   SECRET=<random-string-at-least-24-chars>
   SITE_ACCESS=required
   ```

1. Run `npm run build` to bundle up the code (first time or if there are any changes)

1. Go into /configure and run `npm install` followed by `npm run build` to build the configuration site.

1. Go back to the root `/` directory

1. Run `micromamba activate mmgis` or `python -m pip install -r python-requirements.txt` (if not using python environments)

1. If any plugin declares Python dependencies, install them on top of the activated environment. `npm run build` (step 5 above) writes `plugin-python-requirements.txt` and `plugin-conda-deps.txt` at the repo root — install whichever side(s) are non-empty:

   ```bash
   # pip-side plugin deps
   micromamba run -n mmgis pip install -r plugin-python-requirements.txt

   # conda-side plugin deps (only if any plugin declares them)
   micromamba install -n mmgis --file plugin-conda-deps.txt
   ```

   Plugin **npm** deps are installed automatically by `npm install` via a `postinstall` hook, so no separate command is needed for those. Re-run the two commands above after pulling new plugins or editing an existing plugin's Python deps. The Dockerfile already installs the pip-side plugin deps automatically, so this step only applies to non-Docker installs.

1. If using adjacent-servers (titiler, stac, ...) make `.env` files from the samples within the `/adjacent-servers/{servers}/` directory.

1. Run `npm run start:prod`

1. Setup the admin account:
   - In your browser, navigate to `http://localhost:8888/configure`
   - Sign up for a SuperAdmin account (you are prompted to create a SuperAdmin account while no SuperAdmin exists yet in the database)
   - Enter the one-time setup code. While no SuperAdmin exists, the server prints it in its log (`docker logs <container>` for Docker) as `MMGIS has no SuperAdmin yet ... one-time setup code: XXXX-XXXX-XXXX-XXXX`. A restart prints a new code; set `SETUP_CODE` to choose it yourself.

1. Now sign in with you Administrator credentials

1. Click `NEW MISSION`  
   Enter a new mission name and click `MAKE MISSION`, or create a sample mission from one of the built-in **Reference Mission blueprints** under `blueprints/Missions/` (such as Earth or Lunar South Pole) from the Configure page.

Go to `http://localhost:8888` to see your mission.

_Note:_ The development environment (`npm start`) and only the development environment uses two port numbers `8888` and `8889` (by default) — the latter for the main site and the former for the ancillary pages (such as `/configure` and `/docs`)

---

## Scripts

### Production

1. Run `npm run build` to bundle up the code (first time or if there are any changes)

1. Run `npm run start:prod`

### Development

1. Run `npm start`

### Test

1. Run `npm test` (Playwright E2E & unit test suites across API, auth, security, plugins, map, tools, Configure, and accessibility).
   - For fast unit-only tests without starting a browser/database: `npm run test:unit` and `npm run test:plugins:unit`.
