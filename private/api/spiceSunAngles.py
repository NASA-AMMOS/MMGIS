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
ALLOWED_ABCORR = {"NONE", "LT", "LT+S"}
KERNEL_EXTS = (".bsp", ".tpc", ".tsc", ".tf", ".tls", ".bpc")
MAX_FILES = 100
AU_KM = 149597870.7


def load_body_kernels(spiceypy, body):
    package_dir = os.path.dirname(os.path.abspath(__file__))
    kernels_root = os.path.realpath(os.path.join(package_dir, "..", "..", "spice", "kernels"))
    if not os.path.isdir(kernels_root):
        return 0
    dirs = [kernels_root]
    body_dir = os.path.realpath(os.path.join(kernels_root, body))
    if body_dir.startswith(kernels_root + os.sep) and os.path.isdir(body_dir):
        dirs.append(body_dir)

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


def main():
    if len(sys.argv) < 6:
        print(json.dumps({"status": "failure", "message": "Missing required arguments."}))
        sys.exit(1)

    body = unquote(sys.argv[1]).strip()
    ref_frame = unquote(sys.argv[2]).strip()
    lat = float(sys.argv[3])
    lng = float(sys.argv[4])
    utc = unquote(sys.argv[5]).strip()
    abcorr = unquote(sys.argv[6]).strip().upper() if len(sys.argv) > 6 else "LT+S"

    if not SAFE_NAME_RE.match(body) or not SAFE_NAME_RE.match(ref_frame):
        print(json.dumps({"status": "failure", "message": "Invalid body or reference frame."}))
        sys.exit(1)
    if abcorr not in ALLOWED_ABCORR:
        print(json.dumps({"status": "failure", "message": "Invalid abcorr value."}))
        sys.exit(1)
    if not (-90.0 <= lat <= 90.0) or not (-360.0 <= lng <= 360.0):
        print(json.dumps({"status": "failure", "message": "Invalid latitude or longitude."}))
        sys.exit(1)

    try:
        import spiceypy
    except Exception:
        print(json.dumps({"status": "failure", "message": "spiceypy is not available."}))
        sys.exit(1)

    try:
        load_body_kernels(spiceypy, body)
        et = spiceypy.str2et(utc)
        body_id = spiceypy.bodn2c(body)

        # Surface point in body-fixed rectangular coordinates
        spoint = spiceypy.srfrec(body_id, math.radians(lng), math.radians(lat))

        # Illumination angles at surface point (Sun as source, Sun as observer for incidence)
        _trgepc, _srfvec, phase, solar_inc, emissn = spiceypy.ilumin(
            "ELLIPSOID", body, et, ref_frame, abcorr, "SUN", spoint
        )
        incidence_deg = math.degrees(solar_inc)
        solar_elevation_deg = 90.0 - incidence_deg

        # Subsolar point on body at exact epoch et (abcorr="NONE" avoids shifting target time by Sun light time)
        sub_pt, _sub_epc, _sub_vec = spiceypy.subslr(
            "NEAR POINT/ELLIPSOID", body, et, ref_frame, "NONE", "SUN"
        )
        _sub_r, sub_lon_rad, sub_lat_rad = spiceypy.reclat(sub_pt)

        # Sun vector from body center for distance
        sun_pos, _lt = spiceypy.spkpos("SUN", et, ref_frame, abcorr, body)
        sun_dist_km = float(math.sqrt(sum(c * c for c in sun_pos)))

        print(
            json.dumps(
                {
                    "status": "success",
                    "body": {
                        "body": body,
                        "refFrame": ref_frame,
                        "utc": utc,
                        "et": float(et),
                        "abcorr": abcorr,
                        "point": {"lat": lat, "lng": lng},
                        "solarElevationDeg": round(solar_elevation_deg, 4),
                        "solarIncidenceDeg": round(incidence_deg, 4),
                        "phaseDeg": round(math.degrees(phase), 4),
                        "emissionDeg": round(math.degrees(emissn), 4),
                        "illuminated": bool(solar_elevation_deg > 0.0),
                        "subsolarPoint": {
                            "lat": round(math.degrees(sub_lat_rad), 6),
                            "lng": round(math.degrees(sub_lon_rad), 6),
                        },
                        "sunDistanceKm": round(sun_dist_km, 3),
                        "sunDistanceAu": round(sun_dist_km / AU_KM, 6),
                    },
                }
            )
        )
    except Exception as exc:
        print(
            json.dumps(
                {
                    "status": "failure",
                    "message": f"SPICE sun angle computation failed: {type(exc).__name__}",
                }
            )
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
