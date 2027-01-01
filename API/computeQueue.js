const os = require("os");

const DEFAULT_TIMEOUT_MS = 120000;

function parsePositiveInt(val, fallback) {
  if (val == null || val === "") return fallback;
  const n = parseInt(val, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function defaultMaxConcurrency() {
  const cpus = Math.max(1, (os.cpus() || []).length);
  return parsePositiveInt(
    process.env.MAX_COMPUTE_CONCURRENCY,
    Math.max(2, cpus - 1)
  );
}

function defaultMaxQueue(maxConcurrency) {
  return parsePositiveInt(
    process.env.MAX_COMPUTE_QUEUE,
    Math.max(16, maxConcurrency * 4)
  );
}

function computeEnv(extra = {}) {
  return {
    OMP_NUM_THREADS: "1",
    MKL_NUM_THREADS: "1",
    OPENBLAS_NUM_THREADS: "1",
    NUMBA_NUM_THREADS: "1",
    ...process.env,
    ...extra,
  };
}

function createComputeQueue(options = {}) {
  const maxConcurrency = parsePositiveInt(
    options.maxConcurrency,
    defaultMaxConcurrency()
  );
  const maxQueue = parsePositiveInt(
    options.maxQueue,
    defaultMaxQueue(maxConcurrency)
  );

  let active = 0;
  const waiting = [];

  function dispatch() {
    while (active < maxConcurrency && waiting.length > 0) {
      const next = waiting.shift();
      if (next.cancelled) continue;
      active++;
      next.resolve(makeRelease());
    }
  }

  function makeRelease() {
    let released = false;
    return function release() {
      if (released) return;
      released = true;
      active = Math.max(0, active - 1);
      dispatch();
    };
  }

  function acquire(signal) {
    if (signal && signal.aborted) {
      const err = new Error("Compute request aborted");
      err.code = "ABORTED";
      return Promise.reject(err);
    }
    if (active < maxConcurrency) {
      active++;
      return Promise.resolve(makeRelease());
    }
    if (waiting.length >= maxQueue) {
      const err = new Error("Compute queue is full");
      err.code = "QUEUE_FULL";
      return Promise.reject(err);
    }
    return new Promise((resolve, reject) => {
      const entry = { cancelled: false, resolve, reject };
      if (signal) {
        const onAbort = () => {
          if (entry.cancelled) return;
          entry.cancelled = true;
          const idx = waiting.indexOf(entry);
          if (idx !== -1) waiting.splice(idx, 1);
          const err = new Error("Compute request aborted");
          err.code = "ABORTED";
          reject(err);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        const origResolve = entry.resolve;
        entry.resolve = (release) => {
          signal.removeEventListener("abort", onAbort);
          origResolve(release);
        };
      }
      waiting.push(entry);
    });
  }

  function stats() {
    return {
      active,
      queued: waiting.length,
      maxConcurrency,
      maxQueue,
    };
  }

  /**
   * Acquires a compute slot tied to an Express request/response lifecycle.
   * Responds 503 Retry-After when the queue is full; drops cleanly if the
   * client disconnects while waiting.
   */
  function runWithSlot(req, res, fn) {
    if (res.writableEnded || res.destroyed || res.closed) {
      return;
    }
    const ac = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) ac.abort();
    };
    res.on("close", onClose);

    acquire(ac.signal)
      .then((release) => {
        res.removeListener("close", onClose);
        if (
          res.writableEnded ||
          res.destroyed ||
          res.closed ||
          ac.signal.aborted
        ) {
          release();
          return;
        }
        try {
          fn(release);
        } catch (err) {
          release();
          throw err;
        }
      })
      .catch((err) => {
        res.removeListener("close", onClose);
        if (err && err.code === "QUEUE_FULL") {
          if (!res.headersSent) {
            res
              .set("Retry-After", "5")
              .status(503)
              .json({
                error: true,
                message: "Server compute queue is full. Please retry shortly.",
              });
          }
          return;
        }
        if (err && err.code === "ABORTED") {
          // Client disconnected while queued; nothing to send
          return;
        }
        if (!res.headersSent) {
          res.status(500).json({
            error: true,
            message: "Internal compute error.",
          });
        }
      });
  }

  return { acquire, runWithSlot, stats };
}

const defaultQueue = createComputeQueue();

module.exports = {
  DEFAULT_TIMEOUT_MS,
  computeEnv,
  createComputeQueue,
  acquire: defaultQueue.acquire,
  runWithSlot: defaultQueue.runWithSlot,
  stats: defaultQueue.stats,
};
