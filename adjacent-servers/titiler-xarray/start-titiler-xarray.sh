#!/bin/bash
###############################################################################
# TiTiler-Multidim - NetCDF/Zarr Tile Server (S3 + Earthdata HTTPS auth, GLT)
# Expects titiler-multidim cloned into this folder:
#   adjacent-servers/titiler-xarray/titiler-multidim
# and its extra requirements installed in the active MMGIS python environment:
#   pip install -r titiler-multidim/python-requirements.txt
# titiler-multidim/src is put on PYTHONPATH below, so it runs from the clone and
# no `pip install -e` is needed (an editable install pointing elsewhere is ignored).
# Keep the working directory at adjacent-servers/titiler-xarray/: layers send local
# files as ../../Missions/..., which the server opens relative to where it runs.
# PROJ_LIB/PROJ_DATA/GDAL_DATA are unset so a stale system PROJ db does not clash
# with the one bundled with rasterio/pyproj.
HERE="$(cd "$(dirname "$0")" && pwd)"
export PYTHONPATH="$HERE/titiler-multidim/src${PYTHONPATH:+:$PYTHONPATH}"
env -u PROJ_LIB -u PROJ_DATA -u GDAL_DATA \
  python -m dotenv run python -m uvicorn titiler.multidim.main:app --port $1
