# Usage: sampleRasterPoints.py <encoded_path> <encoded_points_json> <band_number>
# Samples single-pixel raster values at a list of [lng, lat] points (WGS84 / geographic).

import os
import sys
import json
import math

os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"

from osgeo import gdal, osr

try:
    from urllib.parse import unquote
except ImportError:
    from urllib import unquote

gdal.UseExceptions()

SAFE_RASTER_DRIVERS = [
    "GTiff", "COG", "PNG", "JPEG", "JP2OpenJPEG", "JP2ECW", "JP2KAK", "JP2MrSID",
    "HFA", "ENVI", "EHdr", "ISIS2", "ISIS3", "PDS", "PDS4", "VICAR",
    "NetCDF", "HDF5", "HDF5Image", "BMP", "GIF", "WEBP", "AAIGrid", "USGSDEM",
    "GPKG", "MBTiles", "ERS", "NITF", "RPFTOC", "ECW", "MrSID", "KEA", "PCIDSK",
    "FIT", "FITS",
]


def main():
    if len(sys.argv) < 4:
        print(json.dumps({"status": "failure", "message": "Missing arguments."}))
        sys.exit(1)

    raster_path = unquote(sys.argv[1]).strip()
    points = json.loads(unquote(sys.argv[2]))
    band_idx = int(sys.argv[3])

    ds = gdal.OpenEx(raster_path, gdal.OF_RASTER | gdal.OF_READONLY, allowed_drivers=SAFE_RASTER_DRIVERS)
    if ds is None:
        print(json.dumps({"status": "failure", "message": "Could not open raster dataset."}))
        sys.exit(1)

    if band_idx < 1 or band_idx > ds.RasterCount:
        print(json.dumps({
            "status": "failure",
            "message": f"Band {band_idx} out of range (1..{ds.RasterCount}).",
        }))
        sys.exit(1)

    gt = ds.GetGeoTransform(can_return_null=True)
    if gt is None:
        print(json.dumps({"status": "failure", "message": "Raster has no GeoTransform."}))
        sys.exit(1)

    inv_gt = gdal.InvGeoTransform(gt)
    if inv_gt is None:
        print(json.dumps({"status": "failure", "message": "Could not invert GeoTransform."}))
        sys.exit(1)

    ct = None
    proj_wkt = ds.GetProjection()
    if proj_wkt:
        try:
            dst_srs = osr.SpatialReference()
            dst_srs.ImportFromWkt(proj_wkt)
            if not dst_srs.IsGeographic():
                is_earth = False
                try:
                    is_earth = abs(float(dst_srs.GetSemiMajor()) - 6378137.0) < 10000.0
                except Exception:
                    is_earth = False
                src_srs = None if is_earth else dst_srs.CloneGeogCS()
                if src_srs is None:
                    src_srs = osr.SpatialReference()
                    src_srs.ImportFromEPSG(4326)
                if hasattr(src_srs, "SetAxisMappingStrategy"):
                    src_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                    dst_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                ct = osr.CoordinateTransformation(src_srs, dst_srs)
        except Exception:
            ct = None

    band = ds.GetRasterBand(band_idx)
    nodata = band.GetNoDataValue()
    width = ds.RasterXSize
    height = ds.RasterYSize

    samples = []
    for pt in points:
        lng = float(pt[0])
        lat = float(pt[1])
        x, y = lng, lat
        if ct is not None:
            tx, ty, _ = ct.TransformPoint(lng, lat)
            x, y = tx, ty
        px = int(math.floor(inv_gt[0] + inv_gt[1] * x + inv_gt[2] * y))
        py = int(math.floor(inv_gt[3] + inv_gt[4] * x + inv_gt[5] * y))
        if px < 0 or py < 0 or px >= width or py >= height:
            samples.append({
                "lng": lng,
                "lat": lat,
                "value": None,
                "isNodata": False,
                "outOfBounds": True,
            })
            continue
        arr = band.ReadAsArray(px, py, 1, 1)
        val = float(arr[0][0]) if arr is not None else None
        is_nodata = (
            val is None
            or math.isnan(val)
            or (nodata is not None and val == nodata)
        )
        samples.append({
            "lng": lng,
            "lat": lat,
            "value": None if is_nodata else val,
            "isNodata": is_nodata,
            "outOfBounds": False,
        })

    safe_nodata = (
        None
        if nodata is None
        or (isinstance(nodata, float) and (math.isnan(nodata) or math.isinf(nodata)))
        else nodata
    )
    print(json.dumps({
        "status": "success",
        "body": {
            "band": band_idx,
            "nodata": safe_nodata,
            "samples": samples,
        },
    }))


if __name__ == "__main__":
    main()
