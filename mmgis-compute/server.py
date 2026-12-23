#!/usr/bin/env python3
"""mmgis-compute: Persistent warm Python worker service for MMGIS compute plugins.

Uses only the Python standard library so it runs with zero extra pip/conda
dependencies across Docker, micromamba, and native Python 3.10+ installs.

Endpoints:
  GET  /health               -> JSON status, worker stats, discovered operations
  POST /run/<operation>      -> JSON payload -> JSON response (supports coalescing + TTL cache)
  POST /stream/<operation>   -> JSON payload -> chunked application/x-ndjson stream
"""

import argparse
import hashlib
import inspect
import json
import multiprocessing
import os
import queue
import select
import signal
import socket
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote

# Ensure mmgis-compute/ and repo root are importable
COMPUTE_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(COMPUTE_DIR)
if COMPUTE_DIR not in sys.path:
    sys.path.insert(0, COMPUTE_DIR)
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

from discovery import discover_operations, load_handler  # noqa: E402


def _parse_int(env_key, default, minimum=0):
    raw = os.environ.get(env_key, "")
    try:
        val = int(raw)
        return val if val >= minimum else default
    except (TypeError, ValueError):
        return default


def _worker_main(root_dir, req_q, res_q):
    """Persistent worker process loop: keeps GDAL/NumPy/Numba/SPICE warm across jobs."""
    os.chdir(root_dir)
    os.environ.setdefault("OMP_NUM_THREADS", "1")
    os.environ.setdefault("MKL_NUM_THREADS", "1")
    os.environ.setdefault("OPENBLAS_NUM_THREADS", "1")
    os.environ.setdefault("NUMBA_NUM_THREADS", "1")

    while True:
        job = req_q.get()
        if job is None:
            break
        entry, payload, stream = job
        try:
            handler = load_handler(entry)
            result = handler(payload)
            if stream:
                if inspect.isgenerator(result) or hasattr(result, "__iter__") and not isinstance(result, (dict, list, str, bytes)):
                    for item in result:
                        line = item if isinstance(item, (str, bytes)) else json.dumps(item)
                        if isinstance(line, str):
                            if not line.endswith("\n"):
                                line += "\n"
                            line = line.encode("utf-8")
                        elif not line.endswith(b"\n"):
                            line += b"\n"
                        res_q.put(("chunk", line))
                else:
                    line = (
                        result
                        if isinstance(result, bytes)
                        else (result if isinstance(result, str) else json.dumps(result)).encode("utf-8")
                    )
                    if not line.endswith(b"\n"):
                        line += b"\n"
                    res_q.put(("chunk", line))
                res_q.put(("end", None))
            else:
                if isinstance(result, bytes):
                    body = result
                elif isinstance(result, str):
                    body = result.encode("utf-8")
                else:
                    body = json.dumps(result).encode("utf-8")
                res_q.put(("ok", body))
        except Exception as exc:
            tb = traceback.format_exc()
            res_q.put(("error", (str(exc), tb)))


class ClientDisconnectedError(Exception):
    """Raised when the HTTP client closes its socket while queued or running."""


class _WorkerSlot:
    """One persistent child process with task-count recycling and kill-on-cancel."""

    def __init__(self, root_dir, max_tasks):
        self._ctx = multiprocessing.get_context("spawn")
        self._root_dir = root_dir
        self._max_tasks = max_tasks
        self._tasks_done = 0
        self._proc = None
        self._req_q = None
        self._res_q = None
        self._start()

    def _start(self):
        self._req_q = self._ctx.Queue()
        self._res_q = self._ctx.Queue()
        self._proc = self._ctx.Process(
            target=_worker_main,
            args=(self._root_dir, self._req_q, self._res_q),
            daemon=True,
        )
        self._proc.start()
        self._tasks_done = 0

    def ensure_alive(self):
        if self._proc is None or not self._proc.is_alive():
            self.restart()

    def restart(self):
        self.terminate()
        self._start()

    def terminate(self):
        if self._proc is not None:
            try:
                if self._proc.is_alive():
                    self._proc.terminate()
                    self._proc.join(timeout=1.0)
                if self._proc.is_alive():
                    self._proc.kill()
                    self._proc.join(timeout=1.0)
            except Exception:
                pass
        for q in (self._req_q, self._res_q):
            if q is not None:
                try:
                    q.close()
                except Exception:
                    pass
        self._proc = None
        self._req_q = None
        self._res_q = None

    def run(self, entry, payload, timeout_s=180.0, is_disconnected=None):
        self.ensure_alive()
        self._req_q.put((entry, payload, False))
        deadline = time.monotonic() + timeout_s
        while True:
            if is_disconnected is not None and is_disconnected():
                self.restart()
                raise ClientDisconnectedError("Client disconnected")
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                self.restart()
                raise TimeoutError(f"Compute job timed out after {timeout_s:.1f}s")
            try:
                kind, data = self._res_q.get(timeout=min(0.15, remaining))
                break
            except queue.Empty:
                continue
        self._tasks_done += 1
        if self._max_tasks > 0 and self._tasks_done >= self._max_tasks:
            self.restart()
        if kind == "error":
            msg, _tb = data
            raise RuntimeError(msg)
        return data

    def stream(self, entry, payload, on_chunk, timeout_s=300.0, is_disconnected=None):
        self.ensure_alive()
        self._req_q.put((entry, payload, True))
        deadline = time.monotonic() + timeout_s
        try:
            while True:
                if is_disconnected is not None and is_disconnected():
                    raise ClientDisconnectedError("Client disconnected")
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise TimeoutError(f"Streaming compute job timed out after {timeout_s:.1f}s")
                try:
                    kind, data = self._res_q.get(timeout=min(0.15, remaining))
                except queue.Empty:
                    continue
                if kind == "chunk":
                    on_chunk(data)
                elif kind == "end":
                    break
                elif kind == "error":
                    msg, _tb = data
                    raise RuntimeError(msg)
        except Exception:
            # If client disconnected mid-stream or timed out, recycle worker so no stale chunks remain
            self.restart()
            raise
        self._tasks_done += 1
        if self._max_tasks > 0 and self._tasks_done >= self._max_tasks:
            self.restart()


class ComputePool:
    """Bounded pool of warm _WorkerSlot processes with in-flight coalescing and TTL result cache."""

    def __init__(self, root_dir, workers, max_queue, max_tasks_per_worker, cache_ttl_s, cache_max_entries):
        self.root_dir = root_dir
        self.workers_count = workers
        self.max_queue = max_queue
        self.cache_ttl_s = cache_ttl_s
        self.cache_max_entries = cache_max_entries
        self.operations = discover_operations(root_dir)

        self._slots = queue.Queue()
        for _ in range(workers):
            self._slots.put(_WorkerSlot(root_dir, max_tasks_per_worker))

        self._lock = threading.Lock()
        self._active = 0
        self._queued = 0
        self._cache = {}       # key -> (ts, bytes)
        self._inflight = {}    # key -> {"event": Event, "body": bytes|None, "error": Exception|None}
        self._cache_hits = 0
        self._cache_misses = 0
        self._coalesced = 0

    def _cache_key(self, op_key, payload):
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return op_key + ":" + hashlib.sha256(canonical).hexdigest()

    def _acquire_slot(self, is_disconnected=None):
        with self._lock:
            if self._queued >= self.max_queue and self._slots.empty():
                return None
            self._queued += 1
        while True:
            if is_disconnected is not None and is_disconnected():
                with self._lock:
                    self._queued = max(0, self._queued - 1)
                raise ClientDisconnectedError("Client disconnected while queued")
            try:
                slot = self._slots.get(timeout=0.1)
                break
            except queue.Empty:
                continue
        with self._lock:
            self._queued = max(0, self._queued - 1)
            self._active += 1
        return slot

    def _release_slot(self, slot):
        with self._lock:
            self._active = max(0, self._active - 1)
        self._slots.put(slot)

    def execute(self, op_key, payload, timeout_s=180.0, use_cache=True, is_disconnected=None):
        entry = self.operations.get(op_key)
        if entry is None:
            raise KeyError(f"Unknown compute operation: {op_key}")

        key = self._cache_key(op_key, payload) if (use_cache and self.cache_ttl_s > 0) else None
        inflight_entry = None
        is_leader = False

        if key is not None:
            now = time.monotonic()
            with self._lock:
                cached = self._cache.get(key)
                if cached and (now - cached[0]) < self.cache_ttl_s:
                    self._cache_hits += 1
                    return cached[1], "HIT"
                existing = self._inflight.get(key)
                if existing is not None:
                    self._coalesced += 1
                    existing["waiters"] += 1
                    inflight_entry = existing
                else:
                    inflight_entry = {"event": threading.Event(), "body": None, "error": None, "waiters": 0}
                    self._inflight[key] = inflight_entry
                    self._cache_misses += 1
                    is_leader = True

        if inflight_entry is not None and not is_leader:
            try:
                deadline = time.monotonic() + timeout_s
                while not inflight_entry["event"].wait(timeout=0.15):
                    if is_disconnected is not None and is_disconnected():
                        raise ClientDisconnectedError("Client disconnected while waiting on coalesced job")
                    if time.monotonic() >= deadline:
                        raise TimeoutError("Coalesced compute request timed out")
                if inflight_entry["error"] is not None:
                    raise inflight_entry["error"]
                if inflight_entry["body"] is None:
                    raise TimeoutError("Coalesced compute request timed out")
                return inflight_entry["body"], "COALESCED"
            finally:
                with self._lock:
                    inflight_entry["waiters"] = max(0, inflight_entry["waiters"] - 1)

        def leader_should_cancel():
            if is_disconnected is None or not is_disconnected():
                return False
            if inflight_entry is not None:
                with self._lock:
                    if inflight_entry["waiters"] > 0:
                        return False
            return True

        try:
            slot = self._acquire_slot(is_disconnected=leader_should_cancel)
        except Exception as exc:
            if is_leader:
                with self._lock:
                    inflight_entry["error"] = exc
                    inflight_entry["event"].set()
                    self._inflight.pop(key, None)
            raise
        if slot is None:
            err = OverflowError("Compute queue is full")
            if is_leader:
                with self._lock:
                    inflight_entry["error"] = err
                    inflight_entry["event"].set()
                    self._inflight.pop(key, None)
            raise err

        try:
            body = slot.run(entry, payload, timeout_s=timeout_s, is_disconnected=leader_should_cancel)
            is_error_payload = False
            if len(body) < 4096 and b'"error"' in body:
                try:
                    parsed = json.loads(body.decode("utf-8"))
                    is_error_payload = isinstance(parsed, dict) and bool(parsed.get("error"))
                except Exception:
                    pass
            if key is not None:
                with self._lock:
                    if not is_error_payload:
                        if len(self._cache) >= self.cache_max_entries:
                            self._cache.clear()
                        self._cache[key] = (time.monotonic(), body)
                    inflight_entry["body"] = body
                    inflight_entry["event"].set()
                    self._inflight.pop(key, None)
            return body, "MISS"
        except Exception as exc:
            if is_leader:
                with self._lock:
                    inflight_entry["error"] = exc
                    inflight_entry["event"].set()
                    self._inflight.pop(key, None)
            raise
        finally:
            self._release_slot(slot)

    def execute_stream(self, op_key, payload, on_chunk, timeout_s=300.0, on_ready=None, is_disconnected=None):
        entry = self.operations.get(op_key)
        if entry is None:
            raise KeyError(f"Unknown compute operation: {op_key}")
        slot = self._acquire_slot(is_disconnected=is_disconnected)
        if slot is None:
            raise OverflowError("Compute queue is full")
        try:
            if on_ready is not None:
                on_ready()
            slot.stream(entry, payload, on_chunk, timeout_s=timeout_s, is_disconnected=is_disconnected)
        finally:
            self._release_slot(slot)

    def health(self):
        with self._lock:
            return {
                "status": "ok",
                "workers": self.workers_count,
                "active": self._active,
                "queued": self._queued,
                "maxQueue": self.max_queue,
                "operations": sorted(self.operations.keys()),
                "cache": {
                    "ttlSeconds": self.cache_ttl_s,
                    "entries": len(self._cache),
                    "hits": self._cache_hits,
                    "misses": self._cache_misses,
                    "coalesced": self._coalesced,
                },
            }

    def shutdown(self):
        while not self._slots.empty():
            try:
                slot = self._slots.get_nowait()
                slot.terminate()
            except Exception:
                break


def make_handler(pool):
    class ComputeRequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format, *args):
            if os.environ.get("MMGIS_COMPUTE_VERBOSE") == "true":
                super().log_message(format, *args)

        def _send_json(self, status, obj, extra_headers=None):
            body = json.dumps(obj).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path == "/health":
                self._send_json(200, pool.health())
                return
            self._send_json(404, {"error": True, "message": "Not found"})

        def _read_json_body(self):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            return json.loads(raw.decode("utf-8"))

        def do_POST(self):
            path = self.path.split("?", 1)[0]
            timeout_hdr = self.headers.get("X-Compute-Timeout-Ms")
            try:
                timeout_s = max(1.0, min(float(timeout_hdr) / 1000.0, 600.0)) if timeout_hdr else 180.0
            except ValueError:
                timeout_s = 180.0

            def _is_disconnected():
                try:
                    sock = self.connection
                    if sock is None or sock.fileno() < 0:
                        return True
                    r, _, _ = select.select([sock], [], [], 0)
                    if not r:
                        return False
                    data = sock.recv(1, socket.MSG_PEEK | socket.MSG_DONTWAIT)
                    return len(data) == 0
                except BlockingIOError:
                    return False
                except OSError:
                    return True

            if path.startswith("/run/"):
                op_key = unquote(path[len("/run/"):])
                try:
                    payload = self._read_json_body()
                except Exception as exc:
                    self._send_json(400, {"error": True, "message": f"Invalid JSON body: {exc}"})
                    return
                no_cache = self.headers.get("X-Compute-No-Cache") == "1"
                try:
                    body, cache_status = pool.execute(
                        op_key,
                        payload,
                        timeout_s=timeout_s,
                        use_cache=not no_cache,
                        is_disconnected=_is_disconnected,
                    )
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.send_header("X-Compute-Cache", cache_status)
                    self.end_headers()
                    self.wfile.write(body)
                except ClientDisconnectedError:
                    return
                except KeyError as exc:
                    self._send_json(404, {"error": True, "message": str(exc)})
                except OverflowError as exc:
                    self._send_json(503, {"error": True, "message": str(exc)}, {"Retry-After": "5"})
                except TimeoutError as exc:
                    self._send_json(504, {"error": True, "message": str(exc)})
                except Exception as exc:
                    self._send_json(500, {"error": True, "message": str(exc)})
                return

            if path.startswith("/stream/"):
                op_key = unquote(path[len("/stream/"):])
                try:
                    payload = self._read_json_body()
                except Exception as exc:
                    self._send_json(400, {"error": True, "message": f"Invalid JSON body: {exc}"})
                    return
                if op_key not in pool.operations:
                    self._send_json(404, {"error": True, "message": f"Unknown compute operation: {op_key}"})
                    return

                headers_sent = False

                def start_stream():
                    nonlocal headers_sent
                    self.send_response(200)
                    self.send_header("Content-Type", "application/x-ndjson")
                    self.send_header("Transfer-Encoding", "chunked")
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    headers_sent = True

                def send_chunk(chunk_bytes):
                    if not chunk_bytes:
                        return
                    header = f"{len(chunk_bytes):x}\r\n".encode("ascii")
                    self.wfile.write(header + chunk_bytes + b"\r\n")
                    self.wfile.flush()

                try:
                    pool.execute_stream(
                        op_key,
                        payload,
                        send_chunk,
                        timeout_s=timeout_s,
                        on_ready=start_stream,
                        is_disconnected=_is_disconnected,
                    )
                except ClientDisconnectedError:
                    return
                except KeyError as exc:
                    if not headers_sent:
                        self._send_json(404, {"error": True, "message": str(exc)})
                        return
                except OverflowError as exc:
                    if not headers_sent:
                        self._send_json(503, {"error": True, "message": str(exc)}, {"Retry-After": "5"})
                        return
                except Exception as exc:
                    if not headers_sent:
                        self._send_json(500, {"error": True, "message": str(exc)})
                        return
                    try:
                        err_line = (json.dumps({"error": True, "message": str(exc)}) + "\n").encode("utf-8")
                        send_chunk(err_line)
                    except Exception:
                        pass
                finally:
                    if headers_sent:
                        try:
                            self.wfile.write(b"0\r\n\r\n")
                            self.wfile.flush()
                        except Exception:
                            pass
                return

            self._send_json(404, {"error": True, "message": "Not found"})

    return ComputeRequestHandler


def main():
    parser = argparse.ArgumentParser(description="MMGIS persistent Python compute server")
    parser.add_argument("--host", default=os.environ.get("MMGIS_COMPUTE_HOST", "0.0.0.0"))
    parser.add_argument("--port", type=int, default=_parse_int("MMGIS_COMPUTE_PORT", 8885, 1))
    parser.add_argument(
        "--workers",
        type=int,
        default=_parse_int("MMGIS_COMPUTE_WORKERS", max(2, (os.cpu_count() or 2) - 1), 1),
    )
    parser.add_argument("--root", default=ROOT_DIR)
    args = parser.parse_args()

    max_queue = _parse_int("MMGIS_COMPUTE_MAX_QUEUE", max(16, args.workers * 4), 1)
    max_tasks = _parse_int("MMGIS_COMPUTE_MAX_TASKS_PER_WORKER", 200, 0)
    cache_ttl = _parse_int("MMGIS_COMPUTE_CACHE_TTL", 30, 0)
    cache_max = _parse_int("MMGIS_COMPUTE_CACHE_MAX_ENTRIES", 256, 1)

    pool = ComputePool(
        root_dir=os.path.abspath(args.root),
        workers=args.workers,
        max_queue=max_queue,
        max_tasks_per_worker=max_tasks,
        cache_ttl_s=cache_ttl,
        cache_max_entries=cache_max,
    )
    server = ThreadingHTTPServer((args.host, args.port), make_handler(pool))
    server.daemon_threads = True

    def _shutdown(_signum, _frame):
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _shutdown)
    signal.signal(signal.SIGINT, _shutdown)

    print(
        f"[mmgis-compute] listening on http://{args.host}:{args.port} "
        f"(workers={args.workers}, ops={len(pool.operations)})",
        flush=True,
    )
    try:
        server.serve_forever()
    finally:
        pool.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
