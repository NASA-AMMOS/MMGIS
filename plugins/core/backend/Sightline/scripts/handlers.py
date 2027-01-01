"""Warm mmgis-compute handlers for the core Sightline backend plugin."""

import contextlib
import io
import json
import math
import os
import re
from datetime import datetime, timedelta
from urllib.parse import unquote, urlparse

_MISSIONS_ROOT = os.path.realpath(
    os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "..",
        "..",
        "..",
        "..",
        "..",
        "Missions",
    )
)
_VSI_PREFIX_RE = re.compile(r"^/vsi[a-z0-9_]+/", re.IGNORECASE)
_REMOTE_SCHEME_RE = re.compile(r"^https?://", re.IGNORECASE)
_UNSAFE_GDAL_EXT_RE = re.compile(r"\.(vrt|xml|json|geojson)($|[?#])", re.IGNORECASE)
_UNSAFE_GDAL_XML_RE = re.compile(
    r"<vrtdataset\b|<gdal_wms\b|<gdal_wmts\b|<wcs_gdal\b", re.IGNORECASE
)
_MAX_MERGE_DEMS = 8


def _is_unsafe_gdal_indirect_file(path_or_url, local_fs_path=None):
    if isinstance(path_or_url, str):
        decoded = unquote(path_or_url)
        if _UNSAFE_GDAL_EXT_RE.search(decoded) or _UNSAFE_GDAL_EXT_RE.search(path_or_url):
            return True
    if isinstance(local_fs_path, str) and local_fs_path:
        try:
            if os.path.isfile(local_fs_path):
                with open(local_fs_path, "rb") as fh:
                    head = fh.read(1024).decode("utf-8", errors="ignore").lstrip("\ufeff")
                trimmed = head.lstrip()
                if (
                    trimmed.startswith("<")
                    or trimmed.startswith("{")
                    or _UNSAFE_GDAL_XML_RE.search(head)
                ):
                    return True
        except OSError:
            pass
    return False


def _allowed_remote_prefixes():
    raw = os.environ.get("GDAL_ALLOWED_REMOTE_PREFIXES", "")
    out = []
    for entry in raw.split(","):
        p = entry.strip()
        if not p:
            continue
        # Require a host/bucket name after the scheme/vsi prefix
        rest = p
        while _VSI_PREFIX_RE.match(rest):
            rest = _VSI_PREFIX_RE.sub("", rest, count=1)
        if _REMOTE_SCHEME_RE.match(rest):
            parsed = urlparse(rest)
            if not parsed.hostname:
                continue
        else:
            if not rest or rest.startswith("/"):
                continue
        out.append(p)
    return out


def _validate_dem_path(dem_path):
    if not isinstance(dem_path, str) or not dem_path.strip():
        raise ValueError("Invalid DEM path")
    if "\x00" in dem_path or "<" in dem_path or "\r" in dem_path or "\n" in dem_path:
        raise ValueError("Invalid DEM path")

    if _VSI_PREFIX_RE.match(dem_path) or _REMOTE_SCHEME_RE.match(dem_path):
        if ".." in dem_path or "file://" in dem_path.lower():
            raise ValueError("Disallowed remote DEM path")
        if _is_unsafe_gdal_indirect_file(dem_path):
            raise ValueError("VRT and XML GDAL descriptors are not permitted")
        for prefix in _allowed_remote_prefixes():
            boundary = prefix if prefix.endswith("/") else prefix + "/"
            if dem_path == prefix or dem_path.startswith(boundary):
                return dem_path
        raise ValueError("Remote DEM path is not allowlisted")

    resolved = os.path.realpath(dem_path)
    try:
        common = os.path.commonpath([_MISSIONS_ROOT, resolved])
    except ValueError:
        raise ValueError("DEM path must be inside Missions/")
    if common != _MISSIONS_ROOT or resolved == _MISSIONS_ROOT:
        raise ValueError("DEM path must be inside Missions/")
    if _is_unsafe_gdal_indirect_file(dem_path, resolved):
        raise ValueError("VRT and XML GDAL descriptors are not permitted")
    return resolved


def _validate_merge_dems(payload):
    merge_dems = payload.get("mergeDems") or []
    if not isinstance(merge_dems, list) or len(merge_dems) > _MAX_MERGE_DEMS:
        raise ValueError("Invalid mergeDems")
    return [_validate_dem_path(p) for p in merge_dems]


def _report_terrain_errors(compute):
    """Return merged-terrain errors as a payload, as the scripts do; raised
    errors reach the client only as a generic message."""
    from merged_terrain import TerrainError

    try:
        return compute()
    except TerrainError as exc:
        return {"error": True, "message": str(exc)}


def _clear_spice_kernels():
    try:
        import spiceypy

        spiceypy.kclear()
    except Exception:
        pass


def _parse_sightmap_args(payload):
    dem_path = _validate_dem_path(payload["dem"])
    merge_paths = _validate_merge_dems(payload)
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
    viewport_is_geographic = bool(
        merge_paths and not vp_raw and payload.get("viewportGeoBounds")
    )
    if viewport_is_geographic:
        vp_raw = payload["viewportGeoBounds"]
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
        merge_paths,
        viewport_is_geographic,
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
        merge_paths,
        viewport_is_geographic,
    ) = _parse_sightmap_args(payload)

    _clear_spice_kernels()
    try:
        return _report_terrain_errors(
            lambda: sm.compute_sightmap(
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
                merge_paths=merge_paths,
                viewport_is_geographic=viewport_is_geographic,
            )
        )
    finally:
        _clear_spice_kernels()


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
        merge_paths,
        viewport_is_geographic,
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

    # compute_sightmap_batch writes NDJSON lines to stdout as each frame finishes.
    # Stream lines incrementally via a background thread + Queue so the first frame
    # arrives immediately instead of buffering the entire sweep.
    import queue
    import threading

    line_q = queue.Queue()
    stop_evt = threading.Event()
    err_box = [None]

    class _StreamingStdout:
        def __init__(self):
            self._buf = ""

        def write(self, s):
            if stop_evt.is_set():
                raise BrokenPipeError("Client disconnected")
            if not s:
                return 0
            self._buf += s
            while "\n" in self._buf:
                line, self._buf = self._buf.split("\n", 1)
                if line:
                    line_q.put(line + "\n")
            return len(s)

        def flush(self):
            pass

    def _run_batch():
        stream = _StreamingStdout()
        _clear_spice_kernels()
        try:
            with contextlib.redirect_stdout(stream):
                error = _report_terrain_errors(
                    lambda: sm.compute_sightmap_batch(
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
                        merge_paths=merge_paths,
                        viewport_is_geographic=viewport_is_geographic,
                    )
                )
            if error is not None:
                line_q.put(json.dumps(error) + "\n")
            if stream._buf:
                line_q.put(stream._buf + "\n")
        except BrokenPipeError:
            pass
        except Exception as exc:
            err_box[0] = exc
        finally:
            _clear_spice_kernels()
            line_q.put(None)

    t = threading.Thread(target=_run_batch, daemon=True)
    t.start()
    try:
        while True:
            item = line_q.get()
            if item is None:
                break
            yield item
        if err_box[0] is not None:
            raise err_box[0]
    finally:
        stop_evt.set()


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

    dem_path = _validate_dem_path(payload["dem"])
    merge_paths = _validate_merge_dems(payload)
    args = (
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
    _clear_spice_kernels()
    try:
        if merge_paths:
            return _report_terrain_errors(
                lambda: vis.compute_merged_visibility_batch(
                    [dem_path] + merge_paths, *args
                )
            )
        return vis.compute_visibility_batch(dem_path, *args)
    finally:
        _clear_spice_kernels()


def handle_horizonprofile(payload):
    from osgeo import gdal
    from osgeo.gdalconst import GA_ReadOnly
    import HorizonProfile as hp

    dem_path = _validate_dem_path(payload["path"])
    merge_paths = _validate_merge_dems(payload)
    lat = float(payload["lat"])
    lng = float(payload["lng"])
    args = (
        float(payload.get("observerHeight", 0)),
        int(payload.get("numAzimuths", 360)),
        float(payload.get("maxRadius", 5000)),
        float(payload.get("minSkipRadius", 0)),
        float(payload.get("planetRadius", 0)),
    )
    if merge_paths:
        return _report_terrain_errors(
            lambda: hp.computeMergedHorizonProfile(
                [dem_path] + merge_paths, lat, lng, *args
            )
        )

    ds = gdal.Open(dem_path, GA_ReadOnly)
    if ds is None:
        raise ValueError("Could not open raster")
    band = ds.GetRasterBand(1)
    obs_px, obs_py = hp.latLonToPixel(ds, lat, lng)
    profile = hp.computeHorizonProfile(ds, band, obs_px, obs_py, *args)
    return {"horizonProfile": profile}


HANDLERS = {
    "sightmap": handle_sightmap,
    "sightmap_batch": handle_sightmap_batch,
    "visibility": handle_visibility,
    "horizonprofile": handle_horizonprofile,
}
