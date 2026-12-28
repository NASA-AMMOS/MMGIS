import json
import math
import os
import re
import sys

try:
    from urllib.parse import unquote
except ImportError:
    from urllib import unquote

SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
KERNEL_EXTS = (".bsp", ".tpc", ".tsc", ".tf", ".tls", ".bpc")
MAX_FILES = 100
MAX_SPAN_SECONDS = 31 * 86400  # 31 days
MIN_STEP_SECONDS = 60.0
MAX_STEPS = 5000
MAX_WINDOWS = 200


def load_kernels(spiceypy, body, target):
    package_dir = os.path.dirname(os.path.abspath(__file__))
    kernels_root = os.path.realpath(os.path.join(package_dir, "..", "..", "spice", "kernels"))
    if not os.path.isdir(kernels_root):
        return 0
    dirs = [kernels_root]
    for sub in [(body,), (body, target)]:
        d = os.path.realpath(os.path.join(kernels_root, *sub))
        if d.startswith(kernels_root + os.sep) and os.path.isdir(d):
            dirs.append(d)

    loaded = 0
    seen = set()
    for d in dirs:
        try:
            for name in sorted(os.listdir(d)):
                if loaded >= MAX_FILES:
                    return loaded
                if not name.lower().endswith(KERNEL_EXTS):
                    continue
                full = os.path.realpath(os.path.join(d, name))
                if full in seen or not full.startswith(kernels_root + os.sep) or not os.path.isfile(full):
                    continue
                seen.add(full)
                try:
                    spiceypy.furnsh(full)
                    loaded += 1
                except Exception:
                    pass
        except OSError:
            pass
    return loaded


def elevation_deg_at(spiceypy, et, target, body, ref_frame, spoint, normal):
    tgt_pos, _lt = spiceypy.spkpos(target, et, ref_frame, "LT+S", body)
    rel = [tgt_pos[0] - spoint[0], tgt_pos[1] - spoint[1], tgt_pos[2] - spoint[2]]
    norm_r = math.sqrt(rel[0] * rel[0] + rel[1] * rel[1] + rel[2] * rel[2])
    if norm_r == 0.0:
        return 90.0
    dot = (rel[0] * normal[0] + rel[1] * normal[1] + rel[2] * normal[2]) / norm_r
    dot = max(-1.0, min(1.0, dot))
    return math.degrees(math.asin(dot))


def refine_crossing(spiceypy, t0, t1, above0, min_el, target, body, ref_frame, spoint, normal):
    lo, hi = t0, t1
    for _ in range(12):
        mid = 0.5 * (lo + hi)
        el = elevation_deg_at(spiceypy, mid, target, body, ref_frame, spoint, normal)
        if (el >= min_el) == above0:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def main():
    if len(sys.argv) < 8:
        print(json.dumps({"status": "failure", "message": "Missing required arguments."}))
        sys.exit(1)

    body = unquote(sys.argv[1]).strip()
    ref_frame = unquote(sys.argv[2]).strip()
    target = unquote(sys.argv[3]).strip()
    lat = float(sys.argv[4])
    lng = float(sys.argv[5])
    start_utc = unquote(sys.argv[6]).strip()
    end_utc = unquote(sys.argv[7]).strip()
    min_el = float(sys.argv[8]) if len(sys.argv) > 8 else 0.0
    step_s = float(sys.argv[9]) if len(sys.argv) > 9 else 600.0

    for label, val in [("body", body), ("refFrame", ref_frame), ("target", target)]:
        if not SAFE_NAME_RE.match(val):
            print(json.dumps({"status": "failure", "message": f"Invalid {label}."}))
            sys.exit(1)
    if not (-90.0 <= lat <= 90.0) or not (-360.0 <= lng <= 360.0):
        print(json.dumps({"status": "failure", "message": "Invalid latitude or longitude."}))
        sys.exit(1)
    if not (-90.0 <= min_el <= 90.0):
        print(json.dumps({"status": "failure", "message": "minElevationDeg must be between -90 and 90."}))
        sys.exit(1)
    if step_s < MIN_STEP_SECONDS:
        print(json.dumps({"status": "failure", "message": f"stepSeconds must be >= {int(MIN_STEP_SECONDS)}."}))
        sys.exit(1)

    try:
        import spiceypy
    except Exception:
        print(json.dumps({"status": "failure", "message": "spiceypy is not available."}))
        sys.exit(1)

    try:
        load_kernels(spiceypy, body, target)
        start_et = spiceypy.str2et(start_utc)
        end_et = spiceypy.str2et(end_utc)
        if end_et <= start_et:
            print(json.dumps({"status": "failure", "message": "endUtc must be after startUtc."}))
            sys.exit(1)
        span = end_et - start_et
        if span > MAX_SPAN_SECONDS:
            print(json.dumps({"status": "failure", "message": "Time window cannot exceed 31 days."}))
            sys.exit(1)

        effective_step = max(step_s, span / MAX_STEPS)
        body_id = spiceypy.bodn2c(body)
        radii = spiceypy.bodvrd(body, "RADII", 3)[1]
        spoint = spiceypy.srfrec(body_id, math.radians(lng), math.radians(lat))
        normal = spiceypy.surfnm(radii[0], radii[1], radii[2], spoint)

        windows = []
        t = start_et
        prev_t = t
        prev_el = elevation_deg_at(spiceypy, t, target, body, ref_frame, spoint, normal)
        prev_above = prev_el >= min_el
        cur_start = start_et if prev_above else None
        cur_max_el = prev_el if prev_above else -90.0

        while t < end_et:
            t = min(end_et, t + effective_step)
            el = elevation_deg_at(spiceypy, t, target, body, ref_frame, spoint, normal)
            above = el >= min_el
            if not prev_above and above:
                cur_start = refine_crossing(
                    spiceypy, prev_t, t, False, min_el, target, body, ref_frame, spoint, normal
                )
                cur_max_el = el
            elif prev_above and above:
                if el > cur_max_el:
                    cur_max_el = el
            elif prev_above and not above:
                end_cross = refine_crossing(
                    spiceypy, prev_t, t, True, min_el, target, body, ref_frame, spoint, normal
                )
                windows.append(
                    {
                        "startUtc": spiceypy.et2utc(cur_start, "ISOC", 0),
                        "endUtc": spiceypy.et2utc(end_cross, "ISOC", 0),
                        "durationSeconds": round(end_cross - cur_start, 1),
                        "maxElevationDeg": round(cur_max_el, 3),
                    }
                )
                cur_start = None
                if len(windows) >= MAX_WINDOWS:
                    break
            prev_t = t
            prev_el = el
            prev_above = above

        if cur_start is not None and len(windows) < MAX_WINDOWS:
            windows.append(
                {
                    "startUtc": spiceypy.et2utc(cur_start, "ISOC", 0),
                    "endUtc": spiceypy.et2utc(end_et, "ISOC", 0),
                    "durationSeconds": round(end_et - cur_start, 1),
                    "maxElevationDeg": round(cur_max_el, 3),
                }
            )

        print(
            json.dumps(
                {
                    "status": "success",
                    "body": {
                        "body": body,
                        "refFrame": ref_frame,
                        "target": target,
                        "point": {"lat": lat, "lng": lng},
                        "startUtc": start_utc,
                        "endUtc": end_utc,
                        "minElevationDeg": min_el,
                        "effectiveStepSeconds": round(effective_step, 2),
                        "windowCount": len(windows),
                        "windows": windows,
                    },
                }
            )
        )
    except Exception as exc:
        print(
            json.dumps(
                {
                    "status": "failure",
                    "message": f"SPICE visibility window computation failed: {type(exc).__name__}",
                }
            )
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
