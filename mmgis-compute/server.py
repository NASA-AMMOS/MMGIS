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
import collections
import hashlib
import hmac
import inspect
import io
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


class PayloadTooLargeError(Exception):
    """Raised when a request body exceeds the configured maximum size."""


class BadRequestError(Exception):
    """Raised when a request has an invalid Content-Length or non-object JSON."""


class _ComputeHTTPServer(ThreadingHTTPServer):
    request_queue_size = 64
    daemon_threads = True
    max_connections = 64

    def __init__(self, server_address, *args, **kwargs):
        if isinstance(server_address, tuple) and ":" in str(server_address[0]):
            self.address_family = socket.AF_INET6
        self._conn_sem = threading.BoundedSemaphore(self.max_connections)
        super().__init__(server_address, *args, **kwargs)

    def process_request(self, request, client_address):
        if not self._conn_sem.acquire(blocking=False):
            try:
                request.sendall(
                    b"HTTP/1.1 503 Service Unavailable\r\n"
                    b"Content-Type: application/json\r\n"
                    b"Connection: close\r\n"
                    b"Retry-After: 5\r\n"
                    b"Content-Length: 55\r\n\r\n"
                    b'{"error":true,"message":"Too many concurrent requests"}'
                )
            except Exception:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._conn_sem.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._conn_sem.release()


class _WorkerSlot:
    """One persistent child process with lazy start, task-count recycling, and kill-on-cancel."""

    def __init__(self, root_dir, max_tasks, lazy=True):
        self._ctx = multiprocessing.get_context("spawn")
        self._root_dir = root_dir
        self._max_tasks = max_tasks
        self._tasks_done = 0
        self._proc = None
        self._req_q = None
        self._res_q = None
        self.last_used = 0.0
        if not lazy:
            self._start()

    def is_alive(self):
        return self._proc is not None and self._proc.is_alive()

    def _start(self):
        self._req_q = self._ctx.Queue()
        self._res_q = self._ctx.Queue()
        self._proc = self._ctx.Process(
            target=_worker_main,
            args=(self._root_dir, self._req_q, self._res_q),
            daemon=True,
        )
        self._proc.start()
        # Close parent's write end of the result pipe so if the worker crashes mid-transfer
        # (e.g. SIGKILL/OOM while streaming a large result), parent reads get EOFError immediately.
        try:
            if hasattr(self._res_q, "_writer") and self._res_q._writer is not None:
                self._res_q._writer.close()
        except Exception:
            pass
        self._tasks_done = 0
        self.last_used = time.monotonic()

    def ensure_alive(self):
        if not self.is_alive():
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
        self._tasks_done = 0

    def run(self, entry, payload, timeout_s=180.0, is_disconnected=None):
        self.ensure_alive()
        self._req_q.put((entry, payload, False))
        deadline = time.monotonic() + timeout_s
        while True:
            if is_disconnected is not None and is_disconnected():
                self.terminate()
                raise ClientDisconnectedError("Client disconnected")
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                self.terminate()
                raise TimeoutError(f"Compute job timed out after {timeout_s:.1f}s")
            try:
                kind, data = self._res_q.get(timeout=min(0.15, remaining))
                break
            except queue.Empty:
                if not self.is_alive():
                    self.terminate()
                    raise RuntimeError("Compute worker exited unexpectedly")
                continue
            except (EOFError, OSError):
                self.terminate()
                raise RuntimeError("Compute worker exited unexpectedly")
        self._tasks_done += 1
        self.last_used = time.monotonic()
        if self._max_tasks > 0 and self._tasks_done >= self._max_tasks:
            self.terminate()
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
                    if not self.is_alive():
                        raise RuntimeError("Compute worker exited unexpectedly")
                    continue
                except (EOFError, OSError):
                    raise RuntimeError("Compute worker exited unexpectedly")
                if kind == "chunk":
                    on_chunk(data)
                elif kind == "end":
                    break
                elif kind == "error":
                    msg, _tb = data
                    raise RuntimeError(msg)
        except Exception:
            # If client disconnected mid-stream or timed out, terminate worker so no stale chunks remain
            self.terminate()
            raise
        self._tasks_done += 1
        self.last_used = time.monotonic()
        if self._max_tasks > 0 and self._tasks_done >= self._max_tasks:
            self.terminate()


class ComputePool:
    """Bounded pool of _WorkerSlot processes with on-demand scaling, idle scale-to-zero, coalescing, and TTL cache."""

    def __init__(
        self,
        root_dir,
        workers,
        max_queue,
        max_tasks_per_worker,
        cache_ttl_s,
        cache_max_entries,
        idle_timeout_s=1800,
    ):
        self.root_dir = root_dir
        self.workers_count = workers
        self.max_queue = max_queue
        self.cache_ttl_s = cache_ttl_s
        self.cache_max_entries = cache_max_entries
        self.idle_timeout_s = max(0, int(idle_timeout_s))
        self.operations = discover_operations(root_dir)

        lazy = self.idle_timeout_s > 0
        self._all_slots = [_WorkerSlot(root_dir, max_tasks_per_worker, lazy=lazy) for _ in range(workers)]
        self._idle_slots = collections.deque(self._all_slots)

        self._lock = threading.RLock()
        self._cond = threading.Condition(self._lock)
        self._active = 0
        self._queued = 0
        self._cache = collections.OrderedDict()  # key -> (ts, bytes)
        self._inflight = {}    # key -> {"event": Event, "body": bytes|None, "error": Exception|None}
        self._cache_hits = 0
        self._cache_misses = 0
        self._coalesced = 0
        self._stop_event = threading.Event()
        self._reaper_thread = None

        if self.idle_timeout_s > 0:
            self._reaper_thread = threading.Thread(target=self._reap_idle_loop, daemon=True)
            self._reaper_thread.start()

    def _reap_idle_loop(self):
        interval = min(30.0, max(0.2, self.idle_timeout_s / 2.0))
        while not self._stop_event.wait(interval):
            now = time.monotonic()
            to_reap = []
            with self._cond:
                remaining = collections.deque()
                while self._idle_slots:
                    slot = self._idle_slots.popleft()
                    if slot.is_alive() and (now - slot.last_used) >= self.idle_timeout_s:
                        to_reap.append(slot)
                    else:
                        remaining.append(slot)
                self._idle_slots = remaining
            for slot in to_reap:
                slot.terminate()
                with self._cond:
                    self._idle_slots.appendleft(slot)
                    self._cond.notify()

    def _cache_key(self, op_key, payload):
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return op_key + ":" + hashlib.sha256(canonical).hexdigest()

    def _acquire_slot(self, is_disconnected=None):
        with self._cond:
            if self._queued >= self.max_queue and not self._idle_slots:
                return None
            self._queued += 1
            try:
                while not self._idle_slots:
                    if is_disconnected is not None and is_disconnected():
                        raise ClientDisconnectedError("Client disconnected while queued")
                    self._cond.wait(timeout=0.1)
                # LIFO (pop right) reuses warm workers first so extra workers stay idle and scale down
                slot = self._idle_slots.pop()
                self._active += 1
                return slot
            finally:
                self._queued = max(0, self._queued - 1)

    def _release_slot(self, slot):
        with self._cond:
            self._active = max(0, self._active - 1)
            if slot.is_alive():
                self._idle_slots.append(slot)
            else:
                self._idle_slots.appendleft(slot)
            self._cond.notify()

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
                if cached:
                    if (now - cached[0]) < self.cache_ttl_s:
                        self._cache.move_to_end(key)
                        self._cache_hits += 1
                        return cached[1], "HIT"
                    self._cache.pop(key, None)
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
            if b'"error"' in body:
                try:
                    parsed = json.loads(body.decode("utf-8"))
                    is_error_payload = isinstance(parsed, dict) and bool(parsed.get("error"))
                except Exception:
                    pass
            if key is not None:
                with self._lock:
                    if not is_error_payload:
                        now = time.monotonic()
                        if key in self._cache:
                            self._cache.move_to_end(key)
                        self._cache[key] = (now, body)
                        if len(self._cache) > self.cache_max_entries:
                            expired = [
                                k for k, (ts, _) in self._cache.items()
                                if (now - ts) >= self.cache_ttl_s
                            ]
                            for k in expired:
                                self._cache.pop(k, None)
                            while len(self._cache) > self.cache_max_entries:
                                self._cache.popitem(last=False)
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
                "aliveWorkers": sum(1 for s in self._all_slots if s.is_alive()),
                "idleTimeoutSeconds": self.idle_timeout_s,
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
        self._stop_event.set()
        for slot in self._all_slots:
            try:
                slot.terminate()
            except Exception:
                pass


class _DeadlineRawIO(io.RawIOBase):
    """Raw socket reader that enforces an absolute per-request read deadline."""

    def __init__(self, sock, timeout_s):
        self._sock = sock
        self._timeout_s = timeout_s
        self.deadline = time.monotonic() + timeout_s

    def readable(self):
        return True

    def reset_deadline(self):
        self.deadline = time.monotonic() + self._timeout_s

    def readinto(self, b):
        rem = self.deadline - time.monotonic()
        if rem <= 0:
            raise socket.timeout("Request read deadline exceeded")
        self._sock.settimeout(rem)
        return self._sock.recv_into(b)


class _HeaderInspectingReader:
    """Wraps a BufferedReader to detect bare CR in HTTP header lines."""

    def __init__(self, buf):
        self._buf = buf
        self.in_headers = True
        self.saw_bare_cr = False

    def reset(self):
        self.in_headers = True
        self.saw_bare_cr = False

    def readline(self, size=-1):
        line = self._buf.readline(size)
        if self.in_headers and line:
            if line in (b"\r\n", b"\n"):
                self.in_headers = False
            else:
                body = (
                    line[:-2]
                    if line.endswith(b"\r\n")
                    else line[:-1]
                    if line.endswith(b"\n")
                    else line
                )
                if b"\r" in body:
                    self.saw_bare_cr = True
        return line

    def read(self, size=-1):
        return self._buf.read(size)

    def close(self):
        return self._buf.close()

    def __getattr__(self, name):
        return getattr(self._buf, name)


def make_handler(pool, max_body_bytes=4 * 1024 * 1024, secret=""):
    class ComputeRequestHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        disable_nagle_algorithm = True
        timeout = 30
        server_version = "mmgis-compute"
        sys_version = ""

        def setup(self):
            super().setup()
            try:
                self.rfile.close()
            except Exception:
                pass
            self._raw_io = _DeadlineRawIO(self.connection, self.timeout)
            self._header_reader = _HeaderInspectingReader(
                io.BufferedReader(self._raw_io, buffer_size=8192)
            )
            self.rfile = self._header_reader

        def handle_one_request(self):
            self._raw_io.reset_deadline()
            self._header_reader.reset()
            return super().handle_one_request()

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

        def _method_not_allowed(self):
            self._send_json(
                405,
                {"error": True, "message": "Method not allowed"},
                {"Allow": "GET, POST", "Connection": "close"},
            )
            self.close_connection = True

        def do_HEAD(self):
            self.send_response(405)
            self.send_header("Allow", "GET, POST")
            self.send_header("Content-Length", "0")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True

        do_PUT = _method_not_allowed
        do_DELETE = _method_not_allowed
        do_PATCH = _method_not_allowed
        do_OPTIONS = _method_not_allowed

        def _reject_bad_framing(self, allow_body):
            # Reject malformed header blocks (e.g. "Transfer-Encoding : chunked" where
            # email.parser stops parsing headers, records a defect, and dumps trailing
            # headers into get_payload(), or bare CR inside header lines).
            if (
                getattr(self._header_reader, "saw_bare_cr", False)
                or getattr(self.headers, "defects", None)
                or self.headers.get_payload()
            ):
                self._send_json(
                    400,
                    {"error": True, "message": "Malformed HTTP headers"},
                    {"Connection": "close"},
                )
                self.close_connection = True
                return True
            for header_name, header_val in self.headers.items():
                if any(ch.isspace() for ch in header_name) or "\r" in header_val or "\n" in header_val:
                    self._send_json(
                        400,
                        {"error": True, "message": "Invalid header"},
                        {"Connection": "close"},
                    )
                    self.close_connection = True
                    return True
            if self.headers.get("Transfer-Encoding") is not None:
                self._send_json(
                    400,
                    {"error": True, "message": "Transfer-Encoding is not supported"},
                    {"Connection": "close"},
                )
                self.close_connection = True
                return True
            cl_values = self.headers.get_all("Content-Length") or []
            if len(cl_values) > 1:
                self._send_json(
                    400,
                    {"error": True, "message": "Duplicate Content-Length headers"},
                    {"Connection": "close"},
                )
                self.close_connection = True
                return True
            if cl_values:
                raw_cl = cl_values[0].strip(" \t")
                if not raw_cl.isdigit() or not raw_cl.isascii():
                    self._send_json(
                        400,
                        {"error": True, "message": "Invalid Content-Length header"},
                        {"Connection": "close"},
                    )
                    self.close_connection = True
                    return True
                if not allow_body and int(raw_cl) != 0:
                    self._send_json(
                        400,
                        {"error": True, "message": "GET requests must not include a body"},
                        {"Connection": "close"},
                    )
                    self.close_connection = True
                    return True
            return False

        def do_GET(self):
            if self._reject_bad_framing(allow_body=False):
                return
            path = self.path.split("?", 1)[0]
            if path == "/health":
                self._send_json(200, pool.health())
                return
            self._send_json(404, {"error": True, "message": "Not found"}, {"Connection": "close"})
            self.close_connection = True

        def _read_json_body(self):
            cl_values = self.headers.get_all("Content-Length") or []
            if len(cl_values) > 1:
                raise BadRequestError("Duplicate Content-Length headers")
            raw_len = cl_values[0].strip(" \t") if cl_values else "0"
            if not raw_len.isdigit() or not raw_len.isascii():
                raise BadRequestError("Invalid Content-Length header")
            length = int(raw_len)
            if length > max_body_bytes:
                raise PayloadTooLargeError(
                    f"Request body exceeds maximum size of {max_body_bytes} bytes"
                )
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception as exc:
                raise BadRequestError(f"Invalid JSON body: {exc}")
            if not isinstance(data, dict):
                raise BadRequestError("Request body must be a JSON object")
            # Enforce iterative nesting depth limit so deeply nested payloads cannot
            # trigger RecursionError during multiprocessing pickling.
            stack = [(data, 1)]
            while stack:
                node, depth = stack.pop()
                if depth > 64:
                    raise BadRequestError("JSON nesting depth exceeds maximum of 64")
                if isinstance(node, dict):
                    for v in node.values():
                        if isinstance(v, (dict, list)):
                            stack.append((v, depth + 1))
                elif isinstance(node, list):
                    for v in node:
                        if isinstance(v, (dict, list)):
                            stack.append((v, depth + 1))
            return data

        def _check_auth(self):
            if not secret:
                return True
            provided = self.headers.get("X-Compute-Secret") or ""
            if hmac.compare_digest(
                provided.encode("utf-8", "surrogateescape"),
                secret.encode("utf-8"),
            ):
                return True
            self._send_json(
                401,
                {"error": True, "message": "Unauthorized"},
                {"Connection": "close"},
            )
            self.close_connection = True
            return False

        def do_POST(self):
            if self._reject_bad_framing(allow_body=True):
                return
            if not self._check_auth():
                return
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
                if op_key not in pool.operations:
                    self._send_json(
                        404,
                        {"error": True, "message": f"Unknown compute operation: {op_key}"},
                        {"Connection": "close"},
                    )
                    self.close_connection = True
                    return
                try:
                    payload = self._read_json_body()
                except PayloadTooLargeError as exc:
                    self._send_json(413, {"error": True, "message": str(exc)}, {"Connection": "close"})
                    self.close_connection = True
                    return
                except BadRequestError as exc:
                    self._send_json(400, {"error": True, "message": str(exc)}, {"Connection": "close"})
                    self.close_connection = True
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
                    print(f"[mmgis-compute] /run/{op_key} error: {exc}", file=sys.stderr, flush=True)
                    self._send_json(500, {"error": True, "message": "Internal compute error"})
                return

            if path.startswith("/stream/"):
                op_key = unquote(path[len("/stream/"):])
                if op_key not in pool.operations:
                    self._send_json(
                        404,
                        {"error": True, "message": f"Unknown compute operation: {op_key}"},
                        {"Connection": "close"},
                    )
                    self.close_connection = True
                    return
                try:
                    payload = self._read_json_body()
                except PayloadTooLargeError as exc:
                    self._send_json(413, {"error": True, "message": str(exc)}, {"Connection": "close"})
                    self.close_connection = True
                    return
                except BadRequestError as exc:
                    self._send_json(400, {"error": True, "message": str(exc)}, {"Connection": "close"})
                    self.close_connection = True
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
                    print(f"[mmgis-compute] /stream/{op_key} error: {exc}", file=sys.stderr, flush=True)
                    if not headers_sent:
                        self._send_json(500, {"error": True, "message": "Internal compute error"})
                        return
                    try:
                        err_line = (json.dumps({"error": True, "message": "Internal compute error"}) + "\n").encode("utf-8")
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

            self._send_json(404, {"error": True, "message": "Not found"}, {"Connection": "close"})
            self.close_connection = True

    return ComputeRequestHandler


def main():
    parser = argparse.ArgumentParser(description="MMGIS persistent Python compute server")
    parser.add_argument("--host", default=os.environ.get("MMGIS_COMPUTE_HOST", "127.0.0.1"))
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
    idle_timeout = _parse_int("MMGIS_COMPUTE_IDLE_TIMEOUT", 1800, 0)

    pool = ComputePool(
        root_dir=os.path.abspath(args.root),
        workers=args.workers,
        max_queue=max_queue,
        max_tasks_per_worker=max_tasks,
        cache_ttl_s=cache_ttl,
        cache_max_entries=cache_max,
        idle_timeout_s=idle_timeout,
    )
    max_body_bytes = _parse_int("MMGIS_COMPUTE_MAX_BODY_BYTES", 4 * 1024 * 1024, 1024)
    compute_secret = (os.environ.get("MMGIS_COMPUTE_SECRET") or "").strip()
    server = _ComputeHTTPServer(
        (args.host, args.port),
        make_handler(pool, max_body_bytes=max_body_bytes, secret=compute_secret),
    )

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
