import { test, expect } from "@playwright/test";
const { EventEmitter } = require("events");
const { createComputeQueue, computeEnv } = require("../../API/computeQueue");

test.describe("API/computeQueue", () => {
  test("enforces maxConcurrency and drains queued requests in FIFO order", async () => {
    const q = createComputeQueue({ maxConcurrency: 2, maxQueue: 4 });
    const order = [];

    const r1 = await q.acquire();
    const r2 = await q.acquire();
    expect(q.stats()).toMatchObject({ active: 2, queued: 0 });

    const p3 = q.acquire().then((rel) => {
      order.push(3);
      return rel;
    });
    const p4 = q.acquire().then((rel) => {
      order.push(4);
      return rel;
    });
    expect(q.stats()).toMatchObject({ active: 2, queued: 2 });

    r1();
    const r3 = await p3;
    expect(order).toEqual([3]);
    expect(q.stats()).toMatchObject({ active: 2, queued: 1 });

    // Double release is idempotent
    r1();
    expect(q.stats()).toMatchObject({ active: 2, queued: 1 });

    r2();
    const r4 = await p4;
    expect(order).toEqual([3, 4]);

    r3();
    r4();
    expect(q.stats()).toMatchObject({ active: 0, queued: 0 });
  });

  test("rejects with QUEUE_FULL when queue capacity is exceeded", async () => {
    const q = createComputeQueue({ maxConcurrency: 1, maxQueue: 1 });
    const r1 = await q.acquire();
    const p2 = q.acquire();

    await expect(q.acquire()).rejects.toMatchObject({ code: "QUEUE_FULL" });

    r1();
    const r2 = await p2;
    r2();
  });

  test("evicts queued request immediately when AbortSignal fires", async () => {
    const q = createComputeQueue({ maxConcurrency: 1, maxQueue: 2 });
    const r1 = await q.acquire();

    const ac = new AbortController();
    const p2 = q.acquire(ac.signal);
    expect(q.stats()).toMatchObject({ active: 1, queued: 1 });

    ac.abort();
    await expect(p2).rejects.toMatchObject({ code: "ABORTED" });
    expect(q.stats()).toMatchObject({ active: 1, queued: 0 });

    r1();
    expect(q.stats()).toMatchObject({ active: 0, queued: 0 });
  });

  test("runWithSlot returns 503 Retry-After when queue is full and drops on close", async () => {
    const q = createComputeQueue({ maxConcurrency: 1, maxQueue: 1 });

    const makeRes = () => {
      const ee = new EventEmitter();
      ee.headers = {};
      ee.headersSent = false;
      ee.writableEnded = false;
      ee.statusCode = 200;
      ee.body = null;
      ee.set = (k, v) => {
        ee.headers[k] = v;
        return ee;
      };
      ee.status = (code) => {
        ee.statusCode = code;
        return ee;
      };
      ee.json = (b) => {
        ee.body = b;
        ee.headersSent = true;
        ee.writableEnded = true;
        return ee;
      };
      return ee;
    };

    let releaseFirst;
    q.runWithSlot({}, makeRes(), (rel) => {
      releaseFirst = rel;
    });
    await new Promise((r) => setImmediate(r));
    expect(typeof releaseFirst).toBe("function");

    const queuedRes = makeRes();
    let queuedRan = false;
    q.runWithSlot({}, queuedRes, (rel) => {
      queuedRan = true;
      rel();
    });

    const overflowRes = makeRes();
    q.runWithSlot({}, overflowRes, (rel) => rel());
    await new Promise((r) => setImmediate(r));

    expect(overflowRes.statusCode).toBe(503);
    expect(overflowRes.headers["Retry-After"]).toBe("5");
    expect(overflowRes.body).toMatchObject({ error: true });

    // Disconnect queued client before first finishes
    queuedRes.emit("close");
    await new Promise((r) => setImmediate(r));
    releaseFirst();
    await new Promise((r) => setImmediate(r));
    expect(queuedRan).toBe(false);
    expect(q.stats()).toMatchObject({ active: 0, queued: 0 });
  });

  test("computeEnv defaults native math thread counts to 1", () => {
    const env = computeEnv({ CUSTOM_VAR: "ok" });
    expect(env.OMP_NUM_THREADS).toBe("1");
    expect(env.MKL_NUM_THREADS).toBe("1");
    expect(env.OPENBLAS_NUM_THREADS).toBe("1");
    expect(env.NUMBA_NUM_THREADS).toBe("1");
    expect(env.CUSTOM_VAR).toBe("ok");
  });
});
