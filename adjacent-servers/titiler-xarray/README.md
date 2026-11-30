# titiler-xarray adjacent server (titiler-multidim)

This adjacent server serves NetCDF and Zarr tiles for the **NetCDF** and **Stac** layer
types and the **Spectral** tool. It runs [titiler-multidim](https://github.com/developmentseed/titiler-multidim)
(the app `titiler.multidim.main:app`) on port `8885`, and MMGIS proxies it at
`{ROOT_PATH}/titilerxarray`.

It is optional. If you do not use NetCDF layers, stac scene tiles or the Spectral tool, leave
`WITH_TITILER_XARRAY` unset and skip this page.

The code is not part of the MMGIS repository: you clone it into this folder.

## 1. Clone titiler-multidim into this folder

From the MMGIS root:

```bash
cd adjacent-servers/titiler-xarray
git clone https://github.com/ac-61/titiler-multidim.git titiler-multidim
```

This is a fork of [developmentseed/titiler-multidim](https://github.com/developmentseed/titiler-multidim)
that adds the NetCDF/EMIT routes MMGIS uses (`/netcdf/info`, `/netcdf/point`, `/netcdf/tiles/...`). Its
default branch, `main`, is the one to use.

> **Note:** clone the fork above, not the original `developmentseed/titiler-multidim`. The original does
> **not** have those routes: it starts a server, but NetCDF layers, stac scene tiles and the Spectral tool
> will not work with it.

The folder must end up named `titiler-multidim`, so that this path exists:

```
adjacent-servers/titiler-xarray/titiler-multidim/src/titiler/multidim/
```

## 2. Install its requirements in the MMGIS python environment

The server runs in the same `mmgis` mamba environment as the other adjacent servers, so it must
agree with the versions `python-environment.yml` pins. Use the add-on file in the clone, which
lists only the packages that environment does not already provide:

```bash
mamba env create -f python-environment.yml     # from the MMGIS root, if you have not already
mamba activate mmgis
pip install -r adjacent-servers/titiler-xarray/titiler-multidim/python-requirements.txt
```

Do **not** run `pip install -e .` (or `pip install titiler-multidim`) in this environment.
titiler-multidim declares `titiler-core`, `titiler-xarray` and `titiler-mosaic` 2.4 or newer, and
pip would then change the `titiler` 2.2.x packages that `titiler-pgstac` and `tipg` need. The start
script runs the code straight from the clone, so no install of the package itself is needed.

One side effect to expect: `aiobotocore` needs `python-dateutil` below 3, so `python-dateutil` in
the environment is replaced by 2.9.x.

## 3. Enable it in `.env`

```bash
WITH_TITILER_XARRAY=true
TITILER_XARRAY_PORT=8885
```

Both are in `sample.env`. `npm start` then launches `start-titiler-xarray.sh`
(`start-titiler-xarray.bat` on Windows) with the `mmgis` environment active. The script:

- puts `titiler-multidim/src` on `PYTHONPATH`;
- clears `PROJ_LIB`, `PROJ_DATA` and `GDAL_DATA`, so a stale system PROJ database does not clash
  with the one bundled with `rasterio`;
- runs `python -m dotenv run python -m uvicorn titiler.multidim.main:app --port <port>` from this
  folder.

Keep the working directory at `adjacent-servers/titiler-xarray/`. Layers send local files as
`../../Missions/...`, and the server opens them relative to where it runs.

## 4. Allow the file URLs (only if you restrict them)

If `TITILER_ALLOWED_URL_PATTERNS` is set in `.env`, every `url=` the proxy forwards must match one
of its patterns. Local Mission files are sent as `../../Missions/...` in development and
`/Missions/...` under Docker. For development add:

```
"^\\.\\./\\.\\./Missions/(?!.*\\.\\.).*$"
```

See `TITILER_ALLOWED_URL_PATTERNS` in `docs/pages/Setup/ENVs/ENVs.md` for the full list of patterns.

## 5. Credentials for remote data (optional)

Local files in `Missions/` need nothing. Remote data needs credentials in the **server's**
environment:

| Data | What to set |
|---|---|
| NASA Earthdata `https://` links (for example EMIT scenes from CMR) | `EARTHDATA_TOKEN` (an Earthdata Login bearer token), or a `~/.netrc` entry for `urs.earthdata.nasa.gov`. Set `EARTHDATA_USE_NETRC=false` to ignore `~/.netrc`. |
| `s3://` files | `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and, if used, `AWS_SESSION_TOKEN`. NASA's `lp-prod-protected` bucket only works from a host inside AWS `us-west-2`. |

Put them in the shell you start MMGIS from, or in `adjacent-servers/titiler-xarray/.env` (which
`dotenv` loads for this server only). Do not commit a token. Earthdata tokens expire, so renew
them when `https` requests start failing.

## 6. Check that it works

Start MMGIS (`npm start`), then:

```bash
curl http://localhost:8885/healthz
curl "http://localhost:8885/netcdf/info?url=../../Missions/<mission>/<file>.nc"
```

The first should return `200`. The second returns the file's grid type and bounds. Through MMGIS
the same server is at `http://localhost:8888/titilerxarray/healthz`.

## Docker

`docker-compose.sample.yml` builds the `titiler-xarray` service from the clone you made in step 1, using
the `Dockerfile` in `titiler-multidim/`. Clone it first (step 1), then:

```bash
docker compose build titiler-xarray
docker compose up -d titiler-xarray
```

- The image is `python:3.14-slim` with the environment installed from titiler-multidim's `uv.lock`, so it does
  not use the MMGIS mamba environment or `python-requirements.txt`. It runs one `uvicorn` worker as a
  non-root user on port `8885`.
- `./Missions` is mounted at `/Missions`, and layers send local files as `/Missions/...` under Docker, so
  no change is needed there. If you restrict URLs, the `^/Missions/...` pattern in
  `TITILER_ALLOWED_URL_PATTERNS` is the one that matches (not the `../../Missions` one from step 4).
- Pass `EARTHDATA_TOKEN` (and the `AWS_*` variables) through your `.env` or the shell that runs
  `docker compose`; the compose file forwards them.
- The service is pinned to `linux/amd64`. **On Apple silicon Macs this is an Apple-specific problem, not a
  titiler-multidim one:** Docker has to emulate x86, and QEMU-based emulation exposes a CPU without the
  `sse4_2` and `popcnt` instructions that the `numpy`, `scipy` and `h5py` wheels need. The server then
  crashes on start with `Illegal instruction`. It works when the x86 containers run under **Rosetta**, which
  Apple provides and which does expose those instructions. Turn on your Docker setup's Rosetta option.
  Intel Macs and Linux x86 hosts are not affected. A native `linux/arm64` build (removing the `platform:`
  line) has not been tested.
- Set `WITH_TITILER_XARRAY=true` and `TITILER_XARRAY_PORT=8885` in `.env` as in step 3. The proxy reaches the
  container at `http://titiler-xarray:8885`.
- The build context is the clone only; MMGIS's own image does not include it.

