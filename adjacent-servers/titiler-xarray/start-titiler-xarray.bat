@echo off
REM ###############################################################################
REM TiTiler XArray - NetCDF/Zarr Tile Server
python -m dotenv run python -m uvicorn titiler_xarray_server.main:app --port %1
