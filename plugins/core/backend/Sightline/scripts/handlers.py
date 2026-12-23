"""Warm mmgis-compute handlers for the core Sightline backend plugin."""

import contextlib
import io
import math
from datetime import datetime, timedelta


def _parse_sightmap_args(payload):
    dem_path = payload["dem"]
    obs_lat = float(payload["lat"])
    obs_lng = float(payload["lng"])
    obs_height = float(payload.get("height", 0))
    target = payload["target"]
    obs_ref_frame = payload.get("obsRefFrame", "IAU_MOON")
    obs_body = payload.get("obsBody", "MOON")
    planet_radius = float(payload.get("planetRadius", 0))
    max_output_dim = int(payload.get("maxOutputDim", 400))
    is_custom = payload.get("isCustom", "false")
    custom_az = float(payload.get("customAz", 0))
    custom_el = float(payload.get("customEl", 0))

    shadow_reach = float(payload.get("shadowReach", 0)) * 1000.0
    if shadow_reach > 0 and planet_radius > 0:
        max_terrain_height = 10000.0
        curvature_limit = math.sqrt(2.0 * planet_radius * max_terrain_height)
        shadow_reach = min(shadow_reach, curvature_limit)

    vp_raw = payload.get("viewportBounds", None)
    viewport_bounds = None
    if vp_raw:
        try:
            parts = [float(v) for v in str(vp_raw).split(",")]
            if len(parts) == 4:
                viewport_bounds = parts
        except (ValueError, TypeError):
            pass

    return (
        dem_path,
        obs_lat,
        obs_lng,
        obs_height,
        target,
        obs_ref_frame,
        obs_body,
        planet_radius,
        max_output_dim,
        is_custom,
        custom_az,
        custom_el,
        viewport_bounds,
        shadow_reach,
    )


def handle_sightmap(payload):
    import sightmap as sm

    (
        dem_path,
        obs_lat,
        obs_lng,
        obs_height,
        target,
        obs_ref_frame,
        obs_body,
        planet_radius,
        max_output_dim,
        is_custom,
        custom_az,
        custom_el,
        viewport_bounds,
        shadow_reach,
    ) = _parse_sightmap_args(payload)

    return sm.compute_sightmap(
        dem_path,
        obs_lat,
        obs_lng,
        obs_height,
        target,
        payload["time"],
        obs_ref_frame,
        obs_body,
        planet_radius,
        max_output_dim,
        is_custom,
        custom_az,
        custom_el,
        viewport_bounds=viewport_bounds,
        shadow_reach=shadow_reach,
    )


def handle_sightmap_batch(payload):
    import sightmap as sm

    (
        dem_path,
        obs_lat,
        obs_lng,
        obs_height,
        target,
        obs_ref_frame,
        obs_body,
        planet_radius,
        max_output_dim,
        is_custom,
        custom_az,
        custom_el,
        viewport_bounds,
        shadow_reach,
    ) = _parse_sightmap_args(payload)

    st = str(payload["startTime"]).replace("Z", "+00:00")
    et = str(payload["endTime"]).replace("Z", "+00:00")
    dt_start = datetime.fromisoformat(st)
    dt_end = datetime.fromisoformat(et)
    step_td = timedelta(seconds=float(payload["stepSeconds"]))
    times = []
    dt = dt_start
    while dt <= dt_end:
        times.append(dt.strftime("%Y-%m-%d %H:%M:%S") + " UTC")
        dt += step_td

    # compute_sightmap_batch writes NDJSON lines to stdout; capture & yield line-by-line
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        sm.compute_sightmap_batch(
            dem_path,
            obs_lat,
            obs_lng,
            obs_height,
            target,
            times,
            obs_ref_frame,
            obs_body,
            planet_radius,
            max_output_dim,
            is_custom,
            custom_az,
            custom_el,
            viewport_bounds=viewport_bounds,
            shadow_reach=shadow_reach,
        )
    for line in buf.getvalue().splitlines():
        if line:
            yield line + "\n"


def handle_visibility(payload):
    import visibility as vis

    st = str(payload["startTime"]).replace("Z", "+00:00")
    et = str(payload["endTime"]).replace("Z", "+00:00")
    dt_start = datetime.fromisoformat(st)
    dt_end = datetime.fromisoformat(et)
    step_td = timedelta(seconds=float(payload["stepSeconds"]))

    times_spice = []
    times_iso = []
    dt = dt_start
    while dt <= dt_end:
        ms = dt.microsecond // 1000
        base = dt.strftime("%Y-%m-%d %H:%M:%S")
        base_iso = dt.strftime("%Y-%m-%dT%H:%M:%S")
        if ms:
            times_spice.append("%s.%03d UTC" % (base, ms))
            times_iso.append("%s.%03dZ" % (base_iso, ms))
        else:
            times_spice.append(base + " UTC")
            times_iso.append(base_iso + "Z")
        dt += step_td

    return vis.compute_visibility_batch(
        payload["dem"],
        float(payload["lat"]),
        float(payload["lng"]),
        float(payload.get("height", 0)),
        payload["target"],
        times_spice,
        times_iso,
        payload.get("obsRefFrame", "IAU_MOON"),
        payload.get("obsBody", "MOON"),
        float(payload.get("planetRadius", 0)),
        float(payload.get("maxRadius", 500000)),
        float(payload.get("minSkipRadius", 0)),
        payload.get("isCustom", "false"),
        float(payload.get("customAz", 0)),
        float(payload.get("customEl", 0)),
    )


def handle_horizonprofile(payload):
    from osgeo import gdal
    from osgeo.gdalconst import GA_ReadOnly
    import HorizonProfile as hp

    ds = gdal.Open(payload["path"], GA_ReadOnly)
    if ds is None:
        return {"error": True, "message": "Could not open raster"}
    band = ds.GetRasterBand(1)
    obs_px, obs_py = hp.latLonToPixel(ds, float(payload["lat"]), float(payload["lng"]))
    profile = hp.computeHorizonProfile(
        ds,
        band,
        obs_px,
        obs_py,
        float(payload.get("observerHeight", 0)),
        int(payload.get("numAzimuths", 360)),
        float(payload.get("maxRadius", 5000)),
        float(payload.get("minSkipRadius", 0)),
        float(payload.get("planetRadius", 0)),
    )
    return {"horizonProfile": profile}


HANDLERS = {
    "sightmap": handle_sightmap,
    "sightmap_batch": handle_sightmap_batch,
    "visibility": handle_visibility,
    "horizonprofile": handle_horizonprofile,
}
