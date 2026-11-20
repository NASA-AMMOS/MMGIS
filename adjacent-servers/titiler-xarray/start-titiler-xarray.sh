#!/bin/bash
###############################################################################
# TiTiler-Multidim - NetCDF/Zarr Tile Server (S3 + Earthdata HTTPS auth, GLT)
# Runs titiler-multidim from the active MMGIS python environment, like the other
# adjacent servers. To install it there:
#   pip install -r <titiler-multidim>/python-requirements.txt
#   pip install --no-deps -e <titiler-multidim>
# Keep the working directory at adjacent-servers/titiler-xarray/: layers send local
# files as ../../Missions/..., which the server opens relative to where it runs.
# PROJ_LIB/PROJ_DATA/GDAL_DATA are unset so a stale system PROJ db does not clash
# with the one bundled with rasterio/pyproj.
env -u PROJ_LIB -u PROJ_DATA -u GDAL_DATA \
  python -m dotenv run python -m uvicorn titiler.multidim.main:app --port $1
