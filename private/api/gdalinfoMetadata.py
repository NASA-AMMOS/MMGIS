# Usage: gdalinfoMetadata.py <encoded_path>
# Returns JSON metadata for a GDAL raster dataset (dimensions, CRS, bbox, bands, overviews).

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
    if len(sys.argv) < 2:
        print(json.dumps({"status": "failure", "message": "Missing raster path."}))
        sys.exit(1)

    raster_path = unquote(sys.argv[1]).strip()
    ds = gdal.OpenEx(raster_path, gdal.OF_RASTER | gdal.OF_READONLY, allowed_drivers=SAFE_RASTER_DRIVERS)
    if ds is None:
        print(json.dumps({"status": "failure", "message": "Could not open raster dataset."}))
        sys.exit(1)

    width = ds.RasterXSize
    height = ds.RasterYSize
    band_count = ds.RasterCount
    driver = ds.GetDriver().ShortName if ds.GetDriver() else None
    gt = ds.GetGeoTransform(can_return_null=True)
    proj_wkt = ds.GetProjection() or ""

    bbox = None
    pixel_size = None
    if gt is not None:
        xs = [
            gt[0],
            gt[0] + width * gt[1],
            gt[0] + height * gt[2],
            gt[0] + width * gt[1] + height * gt[2],
        ]
        ys = [
            gt[3],
            gt[3] + width * gt[4],
            gt[3] + height * gt[5],
            gt[3] + width * gt[4] + height * gt[5],
        ]
        bbox = [min(xs), min(ys), max(xs), max(ys)]
        pixel_size = [abs(gt[1]), abs(gt[5])]

    proj4_str = None
    wgs84_bbox = None
    if proj_wkt:
        try:
            srs = osr.SpatialReference()
            srs.ImportFromWkt(proj_wkt)
            proj4_str = srs.ExportToProj4() or None
            if bbox is not None:
                dst = osr.SpatialReference()
                dst.ImportFromEPSG(4326)
                if hasattr(srs, "SetAxisMappingStrategy"):
                    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                    dst.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
                ct = osr.CoordinateTransformation(srs, dst)
                corners = [
                    ct.TransformPoint(bbox[0], bbox[1]),
                    ct.TransformPoint(bbox[2], bbox[1]),
                    ct.TransformPoint(bbox[2], bbox[3]),
                    ct.TransformPoint(bbox[0], bbox[3]),
                ]
                wgs84_bbox = [
                    min(c[0] for c in corners),
                    min(c[1] for c in corners),
                    max(c[0] for c in corners),
                    max(c[1] for c in corners),
                ]
        except Exception:
            pass

    bands = []
    has_overviews = False
    is_tiled = False
    for idx in range(1, band_count + 1):
        b = ds.GetRasterBand(idx)
        bx, by = b.GetBlockSize()
        ov_count = b.GetOverviewCount()
        if ov_count > 0:
            has_overviews = True
        if bx > 1 and by > 1 and bx < width and by < height:
            is_tiled = True
        raw_nodata = b.GetNoDataValue()
        nodata_val = (
            None
            if raw_nodata is None
            or (isinstance(raw_nodata, float) and (math.isnan(raw_nodata) or math.isinf(raw_nodata)))
            else raw_nodata
        )
        bands.append({
            "band": idx,
            "dataType": gdal.GetDataTypeName(b.DataType),
            "nodata": nodata_val,
            "blockSize": [bx, by],
            "overviewCount": ov_count,
            "colorInterpretation": gdal.GetColorInterpretationName(b.GetColorInterpretation()),
            "description": b.GetDescription() or None,
        })

    result = {
        "status": "success",
        "body": {
            "driver": driver,
            "width": width,
            "height": height,
            "bandCount": band_count,
            "geoTransform": list(gt) if gt is not None else None,
            "pixelSize": pixel_size,
            "bbox": bbox,
            "wgs84Bbox": wgs84_bbox,
            "proj4": proj4_str,
            "projectionWkt": proj_wkt or None,
            "hasOverviews": has_overviews,
            "isTiled": is_tiled,
            "bands": bands,
        },
    }
    print(json.dumps(result))


if __name__ == "__main__":
    main()
