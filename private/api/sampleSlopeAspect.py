import json
import math
import os
import sys

os.environ["GDAL_DISABLE_READDIR_ON_OPEN"] = "EMPTY_DIR"

try:
    from urllib.parse import unquote
except ImportError:
    from urllib import unquote

import numpy as np
from osgeo import gdal, osr

gdal.UseExceptions()

SAFE_RASTER_DRIVERS = [
    "GTiff", "COG", "PNG", "JPEG", "JP2OpenJPEG", "JP2ECW", "JP2KAK", "JP2MrSID",
    "HFA", "ENVI", "EHdr", "ISIS2", "ISIS3", "PDS", "PDS4", "VICAR",
    "NetCDF", "HDF5", "HDF5Image", "BMP", "GIF", "WEBP", "AAIGrid", "USGSDEM",
    "GPKG", "MBTiles", "ERS", "NITF", "RPFTOC", "ECW", "MrSID", "KEA", "PCIDSK",
    "FIT", "FITS",
]


def main():
    if len(sys.argv) < 3:
        print(json.dumps({"status": "failure", "message": "Missing required arguments."}))
        sys.exit(1)

    raster_path = unquote(sys.argv[1])
    points = json.loads(unquote(sys.argv[2]))
    band_num = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    z_scale = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0

    ds = gdal.OpenEx(raster_path, gdal.OF_RASTER | gdal.OF_READONLY, allowed_drivers=SAFE_RASTER_DRIVERS)
    if ds is None:
        print(json.dumps({"status": "failure", "message": "Unable to open raster dataset."}))
        sys.exit(1)
    if band_num < 1 or band_num > ds.RasterCount:
        print(json.dumps({"status": "failure", "message": f"Band {band_num} out of range (1..{ds.RasterCount})."}))
        sys.exit(1)

    gt = ds.GetGeoTransform()
    inv_gt = gdal.InvGeoTransform(gt)
    if not inv_gt:
        print(json.dumps({"status": "failure", "message": "Raster has no invertible GeoTransform."}))
        sys.exit(1)

    proj_wkt = ds.GetProjection()
    ct = None
    is_geographic = False
    semi_major = 6378137.0
    if proj_wkt:
        try:
            dst_srs = osr.SpatialReference()
            dst_srs.ImportFromWkt(proj_wkt)
            if hasattr(dst_srs, "SetAxisMappingStrategy"):
                dst_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
            is_geographic = bool(dst_srs.IsGeographic())
            try:
                semi_major = float(dst_srs.GetSemiMajor())
            except Exception:
                pass
            if not is_geographic:
                is_earth = abs(semi_major - 6378137.0) < 10000.0
                src_srs = None if is_earth else dst_srs.CloneGeogCS()
                if src_srs is None:
                    src_srs = osr.SpatialReference()
                    src_srs.ImportFromEPSG(4326)
                if hasattr(src_srs, "SetAxisMappingStrategy"):
                    src_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                ct = osr.CoordinateTransformation(src_srs, dst_srs)
        except Exception:
            ct = None

    band = ds.GetRasterBand(band_num)
    nodata = band.GetNoDataValue()
    width = ds.RasterXSize
    height = ds.RasterYSize

    samples = []
    warnings = []
    steep_count = 0

    for pt in points:
        lng, lat = float(pt[0]), float(pt[1])
        x, y = lng, lat
        if ct is not None:
            try:
                tx, ty, _ = ct.TransformPoint(lng, lat)
                x, y = tx, ty
            except Exception:
                samples.append({"lng": lng, "lat": lat, "outOfBounds": True, "slopeDeg": None, "aspectDeg": None})
                continue

        px = int(math.floor(inv_gt[0] + inv_gt[1] * x + inv_gt[2] * y))
        py = int(math.floor(inv_gt[3] + inv_gt[4] * x + inv_gt[5] * y))

        if px < 1 or py < 1 or px >= width - 1 or py >= height - 1:
            samples.append({"lng": lng, "lat": lat, "outOfBounds": True, "slopeDeg": None, "aspectDeg": None})
            continue

        win = band.ReadAsArray(px - 1, py - 1, 3, 3).astype(np.float64) * z_scale
        if not np.all(np.isfinite(win)) or (
            nodata is not None and not math.isnan(nodata) and np.any(np.isclose(win, nodata * z_scale, atol=1e-9))
        ):
            samples.append({"lng": lng, "lat": lat, "nodata": True, "slopeDeg": None, "aspectDeg": None})
            continue

        dx = abs(gt[1])
        dy = abs(gt[5])
        if is_geographic:
            meters_per_deg = (math.pi / 180.0) * semi_major
            dy = dy * meters_per_deg
            dx = max(1e-6, dx * meters_per_deg * max(math.cos(math.radians(lat)), 1e-4))

        # 3x3 Horn algorithm
        dz_dx = ((win[0, 2] + 2.0 * win[1, 2] + win[2, 2]) - (win[0, 0] + 2.0 * win[1, 0] + win[2, 0])) / (8.0 * dx)
        dz_dy = ((win[2, 0] + 2.0 * win[2, 1] + win[2, 2]) - (win[0, 0] + 2.0 * win[0, 1] + win[0, 2])) / (8.0 * dy)
        slope_rad = math.atan(math.sqrt(dz_dx * dz_dx + dz_dy * dz_dy))
        slope_deg = math.degrees(slope_rad)

        if dz_dx == 0.0 and dz_dy == 0.0:
            aspect_deg = None
        else:
            aspect_deg = math.degrees(math.atan2(-dz_dx, dz_dy)) % 360.0

        if slope_deg > 85.0:
            steep_count += 1

        samples.append(
            {
                "lng": lng,
                "lat": lat,
                "elevation": float(win[1, 1]),
                "slopeDeg": round(slope_deg, 3),
                "aspectDeg": round(aspect_deg, 2) if aspect_deg is not None else None,
            }
        )

    if steep_count > 0:
        warnings.append(
            f"{steep_count} sampled point(s) exceeded 85 deg slope — check DEM vertical units / CRS scaling."
        )

    print(
        json.dumps(
            {
                "status": "success",
                "body": {
                    "band": band_num,
                    "isGeographicCrs": is_geographic,
                    "zScale": z_scale,
                    "samples": samples,
                    "warnings": warnings,
                },
            }
        )
    )


if __name__ == "__main__":
    main()
