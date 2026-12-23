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

MAX_DIM = 1024
SAFE_RASTER_DRIVERS = [
    "GTiff", "COG", "PNG", "JPEG", "JP2OpenJPEG", "JP2ECW", "JP2KAK", "JP2MrSID",
    "HFA", "ENVI", "EHdr", "ISIS2", "ISIS3", "PDS", "PDS4", "VICAR",
    "NetCDF", "HDF5", "HDF5Image", "BMP", "GIF", "WEBP", "AAIGrid", "USGSDEM",
    "GPKG", "MBTiles", "ERS", "NITF", "RPFTOC", "ECW", "MrSID", "KEA", "PCIDSK",
    "FIT", "FITS",
]


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"status": "failure", "message": "Missing raster path."}))
        sys.exit(1)

    raster_path = unquote(sys.argv[1])
    band_num = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    bins = int(sys.argv[3]) if len(sys.argv) > 3 else 20
    percentiles = json.loads(unquote(sys.argv[4])) if len(sys.argv) > 4 else [2, 5, 25, 50, 75, 95, 98]

    if bins < 2 or bins > 256:
        print(json.dumps({"status": "failure", "message": "bins must be between 2 and 256."}))
        sys.exit(1)

    ds = gdal.OpenEx(raster_path, gdal.OF_RASTER | gdal.OF_READONLY, allowed_drivers=SAFE_RASTER_DRIVERS)
    if ds is None:
        print(json.dumps({"status": "failure", "message": "Unable to open raster dataset."}))
        sys.exit(1)

    if band_num < 1 or band_num > ds.RasterCount:
        print(json.dumps({"status": "failure", "message": f"Band {band_num} out of range (1..{ds.RasterCount})."}))
        sys.exit(1)

    band = ds.GetRasterBand(band_num)
    width = ds.RasterXSize
    height = ds.RasterYSize
    scale = min(1.0, float(MAX_DIM) / max(width, height, 1))
    buf_x = max(1, int(round(width * scale)))
    buf_y = max(1, int(round(height * scale)))

    arr = band.ReadAsArray(0, 0, width, height, buf_xsize=buf_x, buf_ysize=buf_y).astype(np.float64)
    nodata = band.GetNoDataValue()

    valid_mask = np.isfinite(arr)
    if nodata is not None and not math.isnan(nodata):
        valid_mask &= ~np.isclose(arr, nodata, rtol=0.0, atol=1e-9)

    total_pixels = int(arr.size)
    valid_count = int(np.count_nonzero(valid_mask))
    nodata_count = total_pixels - valid_count

    valid_vals = arr[valid_mask]
    pct_out = {}
    hist_out = None
    stats = None
    footprint_native = None
    footprint_wgs84 = None

    if valid_count > 0:
        stats = {
            "min": float(np.min(valid_vals)),
            "max": float(np.max(valid_vals)),
            "mean": float(np.mean(valid_vals)),
            "std": float(np.std(valid_vals)),
        }
        for p in percentiles:
            pct_out[f"p{p}"] = float(np.percentile(valid_vals, p))
        counts, edges = np.histogram(valid_vals, bins=bins)
        hist_out = {
            "counts": [int(c) for c in counts],
            "edges": [float(e) for e in edges],
        }

        ys, xs = np.where(valid_mask)
        min_x_px = int(xs.min()) * (width / float(buf_x))
        max_x_px = (int(xs.max()) + 1) * (width / float(buf_x))
        min_y_px = int(ys.min()) * (height / float(buf_y))
        max_y_px = (int(ys.max()) + 1) * (height / float(buf_y))

        gt = ds.GetGeoTransform()
        if gt:
            corners = [
                (gt[0] + min_x_px * gt[1] + min_y_px * gt[2], gt[3] + min_x_px * gt[4] + min_y_px * gt[5]),
                (gt[0] + max_x_px * gt[1] + min_y_px * gt[2], gt[3] + max_x_px * gt[4] + min_y_px * gt[5]),
                (gt[0] + min_x_px * gt[1] + max_y_px * gt[2], gt[3] + min_x_px * gt[4] + max_y_px * gt[5]),
                (gt[0] + max_x_px * gt[1] + max_y_px * gt[2], gt[3] + max_x_px * gt[4] + max_y_px * gt[5]),
            ]
            nx = [c[0] for c in corners]
            ny = [c[1] for c in corners]
            footprint_native = [min(nx), min(ny), max(nx), max(ny)]

            proj_wkt = ds.GetProjection()
            if proj_wkt:
                try:
                    src_srs = osr.SpatialReference()
                    src_srs.ImportFromWkt(proj_wkt)
                    if hasattr(src_srs, "SetAxisMappingStrategy"):
                        src_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                    dst_srs = osr.SpatialReference()
                    dst_srs.ImportFromEPSG(4326)
                    if hasattr(dst_srs, "SetAxisMappingStrategy"):
                        dst_srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                    ct = osr.CoordinateTransformation(src_srs, dst_srs)
                    wgs_pts = [ct.TransformPoint(c[0], c[1]) for c in corners]
                    footprint_wgs84 = [
                        min(p[0] for p in wgs_pts),
                        min(p[1] for p in wgs_pts),
                        max(p[0] for p in wgs_pts),
                        max(p[1] for p in wgs_pts),
                    ]
                except Exception:
                    pass

    safe_nodata = (
        None
        if nodata is None
        or (isinstance(nodata, float) and (math.isnan(nodata) or math.isinf(nodata)))
        else nodata
    )
    print(
        json.dumps(
            {
                "status": "success",
                "body": {
                    "band": band_num,
                    "bandCount": ds.RasterCount,
                    "nativeDimensions": {"width": width, "height": height},
                    "sampledDimensions": {"width": buf_x, "height": buf_y},
                    "downsampled": bool(buf_x < width or buf_y < height),
                    "nodataValue": safe_nodata,
                    "validPixelCount": valid_count,
                    "nodataPixelCount": nodata_count,
                    "validFraction": round(valid_count / float(total_pixels), 6) if total_pixels else 0.0,
                    "stats": stats,
                    "percentiles": pct_out,
                    "histogram": hist_out,
                    "validFootprintNative": footprint_native,
                    "validFootprintWgs84": footprint_wgs84,
                },
            }
        )
    )


if __name__ == "__main__":
    main()
