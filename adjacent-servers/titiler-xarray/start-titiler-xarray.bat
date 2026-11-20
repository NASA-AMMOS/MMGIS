@echo off
REM ###############################################################################
REM TiTiler-Multidim - NetCDF/Zarr Tile Server
REM Runs titiler-multidim from the active MMGIS python environment. To install it there:
REM   pip install -r <titiler-multidim>\python-requirements.txt
REM   pip install --no-deps -e <titiler-multidim>
set PROJ_LIB=
set PROJ_DATA=
set GDAL_DATA=
python -m dotenv run python -m uvicorn titiler.multidim.main:app --port %1
