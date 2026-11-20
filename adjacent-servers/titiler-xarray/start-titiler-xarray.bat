@echo off
REM ###############################################################################
REM TiTiler-Multidim - NetCDF/Zarr Tile Server
REM Expects titiler-multidim cloned into this folder (titiler-multidim\) and its extra
REM requirements installed in the active MMGIS python environment:
REM   pip install -r titiler-multidim\python-requirements.txt
REM titiler-multidim\src is put on PYTHONPATH below, so no pip install -e is needed.
set "PYTHONPATH=%~dp0titiler-multidim\src;%PYTHONPATH%"
set PROJ_LIB=
set PROJ_DATA=
set GDAL_DATA=
python -m dotenv run python -m uvicorn titiler.multidim.main:app --port %1
