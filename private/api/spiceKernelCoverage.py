import json
import os
import re
import sys

try:
    from urllib.parse import unquote
except ImportError:
    from urllib import unquote

SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")
KERNEL_EXTS = (".bsp", ".bpc", ".bc", ".ck", ".tpc", ".tsc", ".tf", ".tls")
MAX_FILES = 100
MAX_COMMENT_BYTES = 4096


def safe_subdir(base_real, *parts):
    target = os.path.realpath(os.path.join(base_real, *parts))
    if target != base_real and not target.startswith(base_real + os.sep):
        return None
    return target


def collect_kernels(base_real, body, target):
    dirs = [base_real]
    if body:
        d = safe_subdir(base_real, body)
        if d and os.path.isdir(d):
            dirs.append(d)
        if target:
            d2 = safe_subdir(base_real, body, target)
            if d2 and os.path.isdir(d2):
                dirs.append(d2)

    files = []
    seen = set()
    for d in dirs:
        try:
            names = sorted(os.listdir(d))
        except OSError:
            continue
        for name in names:
            if not name.lower().endswith(KERNEL_EXTS):
                continue
            full = os.path.realpath(os.path.join(d, name))
            if not full.startswith(base_real + os.sep) or not os.path.isfile(full):
                continue
            if full in seen:
                continue
            seen.add(full)
            files.append((os.path.relpath(full, base_real).replace("\\", "/"), full))
            if len(files) >= MAX_FILES:
                return files
    return files


def read_comments(spiceypy, full_path):
    handle = None
    try:
        handle = spiceypy.dafopr(full_path)
        lines, _done = spiceypy.dafec(handle, 128, 256)
        text = "\n".join(str(line) for line in lines)
        if len(text) > MAX_COMMENT_BYTES:
            text = text[:MAX_COMMENT_BYTES] + "\n...[truncated]"
        return text
    except Exception:
        return None
    finally:
        if handle is not None:
            try:
                spiceypy.dafcls(handle)
            except Exception:
                pass


def main():
    body = unquote(sys.argv[1]).strip() if len(sys.argv) > 1 else ""
    target = unquote(sys.argv[2]).strip() if len(sys.argv) > 2 else ""
    include_comments = (
        len(sys.argv) > 3 and str(sys.argv[3]).strip().lower() == "true"
    )

    if body and not SAFE_NAME_RE.match(body):
        print(json.dumps({"status": "failure", "message": "Invalid body name."}))
        sys.exit(1)
    if target and not SAFE_NAME_RE.match(target):
        print(json.dumps({"status": "failure", "message": "Invalid target name."}))
        sys.exit(1)

    package_dir = os.path.dirname(os.path.abspath(__file__))
    kernels_root = os.path.realpath(os.path.join(package_dir, "..", "..", "spice", "kernels"))

    if not os.path.isdir(kernels_root):
        print(
            json.dumps(
                {
                    "status": "success",
                    "body": {
                        "kernelsRootPresent": False,
                        "availableBodies": [],
                        "kernels": [],
                        "coverage": [],
                    },
                }
            )
        )
        return

    available_bodies = []
    try:
        for entry in sorted(os.listdir(kernels_root)):
            full = os.path.realpath(os.path.join(kernels_root, entry))
            if full.startswith(kernels_root + os.sep) and os.path.isdir(full):
                available_bodies.append(entry)
    except OSError:
        pass

    files = collect_kernels(kernels_root, body, target)

    try:
        import spiceypy
    except Exception:
        print(
            json.dumps(
                {
                    "status": "failure",
                    "message": "spiceypy is not available in the Python environment.",
                }
            )
        )
        sys.exit(1)

    # Load leapsecond kernels first so et2utc works
    has_lsk = False
    for rel, full in files:
        if rel.lower().endswith(".tls"):
            try:
                spiceypy.furnsh(full)
                has_lsk = True
            except Exception:
                pass

    def fmt_et(et):
        if has_lsk:
            try:
                return spiceypy.et2utc(et, "ISOC", 0)
            except Exception:
                pass
        return None

    kernels_out = []
    coverage_out = []

    for rel, full in files:
        ext = os.path.splitext(rel)[1].lower()
        k_entry = {
            "relativePath": rel,
            "type": ext.lstrip("."),
            "sizeBytes": os.path.getsize(full),
        }
        if include_comments and ext in (".bsp", ".bpc", ".bc", ".ck"):
            comments = read_comments(spiceypy, full)
            if comments:
                k_entry["comments"] = comments
        kernels_out.append(k_entry)

        if ext == ".bsp":
            try:
                ids = spiceypy.spkobj(full)
                for obj_id in ids:
                    cov = spiceypy.spkcov(full, obj_id)
                    n_win = spiceypy.wncard(cov)
                    windows = []
                    for i in range(min(n_win, 20)):
                        start_et, end_et = spiceypy.wnfetd(cov, i)
                        windows.append(
                            {
                                "startEt": float(start_et),
                                "endEt": float(end_et),
                                "startUtc": fmt_et(start_et),
                                "endUtc": fmt_et(end_et),
                            }
                        )
                    try:
                        obj_name = spiceypy.bodc2n(int(obj_id))
                    except Exception:
                        obj_name = None
                    coverage_out.append(
                        {
                            "kernel": rel,
                            "kind": "spk",
                            "objectId": int(obj_id),
                            "objectName": obj_name,
                            "windowCount": int(n_win),
                            "windows": windows,
                        }
                    )
            except Exception:
                pass
        elif ext == ".bpc":
            try:
                ids = spiceypy.pckfrm(full)
                for frm_id in ids:
                    cov = spiceypy.pckcov(full, frm_id)
                    n_win = spiceypy.wncard(cov)
                    windows = []
                    for i in range(min(n_win, 20)):
                        start_et, end_et = spiceypy.wnfetd(cov, i)
                        windows.append(
                            {
                                "startEt": float(start_et),
                                "endEt": float(end_et),
                                "startUtc": fmt_et(start_et),
                                "endUtc": fmt_et(end_et),
                            }
                        )
                    coverage_out.append(
                        {
                            "kernel": rel,
                            "kind": "pck",
                            "frameId": int(frm_id),
                            "windowCount": int(n_win),
                            "windows": windows,
                        }
                    )
            except Exception:
                pass

    print(
        json.dumps(
            {
                "status": "success",
                "body": {
                    "kernelsRootPresent": True,
                    "hasLeapsecondKernel": has_lsk,
                    "availableBodies": available_bodies,
                    "kernelCount": len(kernels_out),
                    "kernels": kernels_out,
                    "coverage": coverage_out,
                },
            }
        )
    )


if __name__ == "__main__":
    main()
