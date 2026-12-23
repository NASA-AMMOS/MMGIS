import { test, expect } from "@playwright/test";
const fs = require("fs");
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
          operations: ["slow_echo", "stream_lines"],
        },
      })
    );
    fs.writeFileSync(
      path.join(pluginDir, "scripts", "handlers.py"),
      [
        "import os, time",
        "def handle_slow_echo(payload):",
        "    time.sleep(0.15)",
        "    return {'echo': payload.get('v'), 'pid': os.getpid(), 'omp': os.environ.get('OMP_NUM_THREADS')}",
        "def handle_stream_lines(payload):",
        "    for i in range(int(payload.get('count', 3))):",
        "        yield {'frame': i}",
      ].join("\n")
    );

    const port = 18885 + Math.floor(Math.random() * 1000);
    const baseUrl = `http://127.0.0.1:${port}`;
    const proc = await startComputeServer(tmpRoot, port, { MMGIS_COMPUTE_CACHE_TTL: "30" });

    try {
      const health = await computeClient.health({ baseUrl });
      expect(health.status).toBe("ok");
      expect(health.operations).toEqual(["core-echo:slow_echo", "core-echo:stream_lines"]);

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

      // Subsequent identical call hits TTL cache
      const r3 = await computeClient.call("core-echo:slow_echo", { v: "mars" }, { baseUrl });
      expect(r3.headers["x-compute-cache"]).toBe("HIT");

      // Streaming NDJSON
      const streamRes = await computeClient.stream("core-echo:stream_lines", { count: 3 }, { baseUrl });
      const chunks = [];
      for await (const c of streamRes) chunks.push(c);
      const lines = Buffer.concat(chunks).toString("utf8").trim().split("\n").map((l) => JSON.parse(l));
      expect(lines).toEqual([{ frame: 0 }, { frame: 1 }, { frame: 2 }]);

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
    } finally {
      proc.kill("SIGTERM");
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
