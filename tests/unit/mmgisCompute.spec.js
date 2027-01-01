import { test, expect } from "@playwright/test";
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const computeClient = require("../../API/computeClient");
const { validatePluginConfig } = require("../../API/pluginValidation");

function startComputeServer(rootDir, port, extraEnv = {}) {
  const serverScript = path.resolve(__dirname, "../../mmgis-compute/server.py");
  return new Promise((resolve, reject) => {
    const proc = spawn(
      "python3",
      [serverScript, "--host", "127.0.0.1", "--port", String(port), "--workers", "2", "--root", rootDir],
      { env: { ...process.env, ...extraEnv } }
    );
    let stderr = "";
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error("mmgis-compute failed to start: " + stderr));
    }, 10000);
    proc.stdout.on("data", (d) => {
      if (d.toString().includes("listening on")) {
        clearTimeout(timer);
        resolve(proc);
      }
    });
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
    });
    proc.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test.describe("mmgis-compute server & computeClient", () => {
  test("validates optional python field in backend plugin.json", () => {
    const valid = validatePluginConfig(
      {
        uuid: "f37ec932-34a2-4eaa-bf0b-9f7eb6c9c143",
        id: "core-sightline",
        name: "Sightline",
        type: "backend",
        python: {
          module: "scripts/handlers.py",
          operations: ["sightmap"],
        },
      },
      "Sightline",
      "backend"
    );
    expect(valid).toEqual([]);

    const invalid = validatePluginConfig(
      {
        uuid: "f37ec932-34a2-4eaa-bf0b-9f7eb6c9c143",
        id: "core-sightline",
        name: "Sightline",
        type: "backend",
        python: { module: "", operations: [] },
      },
      "Sightline",
      "backend"
    );
    expect(invalid.length).toBeGreaterThan(0);
  });

  test("discovers plugins, executes warm ops, coalesces in-flight, caches TTL, streams NDJSON, and handles fallback errors", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "mmgis-compute-test-"));
    const pluginDir = path.join(tmpRoot, "plugins", "core", "backend", "Echo");
    fs.mkdirSync(path.join(pluginDir, "scripts"), { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, "plugin.json"),
      JSON.stringify({
        id: "core-echo",
        name: "Echo",
        type: "backend",
        python: {
          module: "scripts/handlers.py",
          operations: ["slow_echo", "stream_lines", "err_echo"],
        },
      })
    );
    fs.writeFileSync(
      path.join(pluginDir, "scripts", "handlers.py"),
      [
        "import os, time",
        "def handle_slow_echo(payload):",
        "    time.sleep(float(payload.get('sleep', 0.15)))",
        "    return {'echo': payload.get('v'), 'pid': os.getpid(), 'omp': os.environ.get('OMP_NUM_THREADS')}",
        "def handle_stream_lines(payload):",
        "    delay = float(payload.get('delay', 0))",
        "    for i in range(int(payload.get('count', 3))):",
        "        if delay > 0:",
        "            time.sleep(delay)",
        "        yield {'frame': i}",
        "def handle_err_echo(payload):",
        "    return {'error': True, 'message': 'bad input'}",
      ].join("\n")
    );

    const port = 18885 + Math.floor(Math.random() * 1000);
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = await startComputeServer(tmpRoot, port, {
      MMGIS_COMPUTE_CACHE_TTL: "30",
      MMGIS_COMPUTE_MAX_QUEUE: "1",
      MMGIS_COMPUTE_IDLE_TIMEOUT: "2",
    });

    try {
      const health = await computeClient.health({ baseUrl });
      expect(health.status).toBe("ok");
      expect(health.aliveWorkers).toBe(0);
      expect(health.idleTimeoutSeconds).toBe(2);
      expect(health.operations).toEqual([
        "core-echo:err_echo",
        "core-echo:slow_echo",
        "core-echo:stream_lines",
      ]);

      // In-flight coalescing: two identical simultaneous calls run once
      const [r1, r2] = await Promise.all([
        computeClient.call("core-echo:slow_echo", { v: "mars" }, { baseUrl }),
        computeClient.call("core-echo:slow_echo", { v: "mars" }, { baseUrl }),
      ]);
      const statuses = [r1.headers["x-compute-cache"], r2.headers["x-compute-cache"]].sort();
      expect(statuses).toEqual(["COALESCED", "MISS"]);
      const parsed1 = JSON.parse(r1.body.toString("utf8"));
      expect(parsed1.echo).toBe("mars");
      expect(parsed1.omp).toBe("1");
      expect((await computeClient.health({ baseUrl })).aliveWorkers).toBe(1);

      // Subsequent identical call hits TTL cache quickly (TCP_NODELAY avoids 40 ms delayed-ACK)
      const hitStart = Date.now();
      const r3 = await computeClient.call("core-echo:slow_echo", { v: "mars" }, { baseUrl });
      const hitMs = Date.now() - hitStart;
      expect(r3.headers["x-compute-cache"]).toBe("HIT");
      expect(hitMs).toBeLessThan(30);

      // Streaming NDJSON
      const streamRes = await computeClient.stream("core-echo:stream_lines", { count: 3 }, { baseUrl });
      const chunks = [];
      for await (const c of streamRes) chunks.push(c);
      const lines = Buffer.concat(chunks).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
      expect(lines).toEqual([{ frame: 0 }, { frame: 1 }, { frame: 2 }]);

      // Error payloads must not be cached across calls
      const e1 = await computeClient.call("core-echo:err_echo", { k: 1 }, { baseUrl });
      const e2 = await computeClient.call("core-echo:err_echo", { k: 1 }, { baseUrl });
      expect(e1.headers["x-compute-cache"]).toBe("MISS");
      expect(e2.headers["x-compute-cache"]).toBe("MISS");

      // /stream/ returns HTTP 503 when all workers + queue are saturated
      const busy = [
        computeClient.stream("core-echo:stream_lines", { count: 2, delay: 0.25 }, { baseUrl }),
        computeClient.stream("core-echo:stream_lines", { count: 2, delay: 0.25 }, { baseUrl }),
        computeClient.stream("core-echo:stream_lines", { count: 2, delay: 0.25 }, { baseUrl }),
        computeClient.stream("core-echo:stream_lines", { count: 2, delay: 0.25 }, { baseUrl }),
      ];
      const settled = await Promise.allSettled(busy);
      const rejected503 = settled.filter(
        (s) => s.status === "rejected" && s.reason && s.reason.status === 503
      );
      expect(rejected503.length).toBeGreaterThanOrEqual(1);
      // Drain fulfilled streams so workers release cleanly
      for (const s of settled) {
        if (s.status === "fulfilled") {
          for await (const _c of s.value) {
            // drain
          }
        }
      }

      // Aborting queued/running /run requests frees the queue & workers well before job completion
      const ac1 = new AbortController();
      const ac2 = new AbortController();
      const ac3 = new AbortController();
      const slowCalls = [
        computeClient.call("core-echo:slow_echo", { v: "d1", sleep: 3.0 }, { baseUrl, signal: ac1.signal }).catch(() => "aborted"),
        computeClient.call("core-echo:slow_echo", { v: "d2", sleep: 3.0 }, { baseUrl, signal: ac2.signal }).catch(() => "aborted"),
        computeClient.call("core-echo:slow_echo", { v: "d3", sleep: 3.0 }, { baseUrl, signal: ac3.signal }).catch(() => "aborted"),
      ];
      setTimeout(() => { ac1.abort(); ac2.abort(); ac3.abort(); }, 60);
      await Promise.all(slowCalls);
      await new Promise((r) => setTimeout(r, 350));
      const t0 = Date.now();
      const afterAbort = await computeClient.call("core-echo:slow_echo", { v: "alive" }, { baseUrl });
      expect(JSON.parse(afterAbort.body.toString("utf8")).echo).toBe("alive");
      expect(Date.now() - t0).toBeLessThan(1500);

      // Unknown operation returns 404 which triggers fallback check
      let caught = null;
      try {
        await computeClient.call("core-echo:does_not_exist", {}, { baseUrl });
      } catch (err) {
        caught = err;
      }
      expect(caught).not.toBeNull();
      expect(caught.status).toBe(404);
      expect(computeClient.isFallbackError(caught)).toBe(true);

      // Input hardening: unsupported method -> 405 JSON, non-dict JSON -> 400, oversized body -> 413
      const putRes = await fetch(`${baseUrl}/health`, { method: "PUT" });
      expect(putRes.status).toBe(405);
      expect(putRes.headers.get("content-type")).toContain("application/json");
      expect(putRes.headers.get("server")).not.toContain("Python");

      const arrRes = await fetch(`${baseUrl}/run/core-echo%3Aslow_echo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "[1,2,3]",
      });
      expect(arrRes.status).toBe(400);

      const bigStatus = await new Promise((resolve, reject) => {
        const req = http.request(
          `${baseUrl}/run/core-echo%3Aslow_echo`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Content-Length": String(5 * 1024 * 1024),
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on("error", reject);
        req.end();
      });
      expect(bigStatus).toBe(413);

      // Idle scale-to-zero: after MMGIS_COMPUTE_IDLE_TIMEOUT (2s), workers exit and respawn on next call
      await new Promise((r) => setTimeout(r, 3200));
      expect((await computeClient.health({ baseUrl })).aliveWorkers).toBe(0);
      const afterIdle = await computeClient.call("core-echo:slow_echo", { v: "woke", sleep: 0.01 }, { baseUrl });
      expect(JSON.parse(afterIdle.body.toString("utf8")).echo).toBe("woke");
      expect((await computeClient.health({ baseUrl })).aliveWorkers).toBe(1);
    } finally {
      proc.kill("SIGTERM");
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
