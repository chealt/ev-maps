// A reader-writer lock shared by a Playwright run's workers, so the tests
// tagged @performance load their page while no other test in the run is
// using the dev server or the CPU (axe, screenshots, videos): a @performance
// test takes it exclusively, the others share it. The lock is a directory in
// the OS temp directory, keyed by the config file; global-setup.js creates it
// (with the "active" directory the shared owners register in) only when the
// run has a @performance test, and removes it after the run.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const MUTEX_STALE_MS = 5000;
const WAIT_MS = 10;

// The same directory in the main process (global-setup.js) and in every
// worker: keyed by the config file, which both see.
const gateDir = (config) =>
  join(
    tmpdir(),
    `ev-maps-e2e-gate-${createHash("sha256")
      .update(config.configFile ?? config.rootDir)
      .digest("hex")
      .slice(0, 16)}`
  );

const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== "ESRCH";
  }
};

// Run a short synchronous check-and-write with no other worker doing one.
// The mutex is a directory because mkdir is atomic, and is only held for
// synchronous filesystem calls (microseconds).
const withMutex = async (dir, run) => {
  const mutex = join(dir, "mutex");
  for (;;) {
    try {
      mkdirSync(mutex);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") {
        throw error;
      }
      try {
        if (Date.now() - statSync(mutex).mtimeMs > MUTEX_STALE_MS) {
          rmSync(mutex, { recursive: true, force: true });
        }
      } catch {
        // Released between the check and the stat: try again.
      }
      await sleep(WAIT_MS);
    }
  }
  try {
    return run();
  } finally {
    rmSync(mutex, { recursive: true, force: true });
  }
};

const createGate = (dir) => {
  const active = join(dir, "active");
  const exclusive = join(dir, "exclusive");
  const owner = String(process.pid);

  // Remove the marks of workers that died holding them, so a crashed worker
  // doesn't block the others forever.
  const liveOwners = () => {
    for (const name of readdirSync(active)) {
      const file = join(active, name);
      let pid = Number.NaN;
      try {
        pid = Number.parseInt(readFileSync(file, "utf8"), 10);
      } catch {
        // Gone already.
        continue;
      }
      if (!alive(pid)) {
        rmSync(file, { force: true });
      }
    }
    return readdirSync(active).length;
  };

  const exclusiveAlive = () => {
    if (!existsSync(exclusive)) {
      return false;
    }
    let pid = Number.NaN;
    try {
      pid = Number.parseInt(readFileSync(exclusive, "utf8"), 10);
    } catch {
      return false;
    }
    if (alive(pid)) {
      return true;
    }
    rmSync(exclusive, { force: true });
    return false;
  };

  const releaseFile = (file) => {
    try {
      rmSync(file, { force: true });
    } catch {
      // Already removed.
    }
  };

  return {
    // A normal test: wait while a @performance test is running or waiting to.
    async enterShared(token) {
      const file = join(active, token);
      for (;;) {
        const entered = await withMutex(dir, () => {
          if (exclusiveAlive()) {
            return false;
          }
          mkdirSync(active, { recursive: true });
          writeFileSync(file, owner);
          return true;
        });
        if (entered) {
          return () => releaseFile(file);
        }
        await sleep(WAIT_MS);
      }
    },
    // A @performance test: claim the exclusive place (blocking new shared
    // tests), then wait for the running shared tests to finish.
    async enterExclusive() {
      for (;;) {
        const claimed = await withMutex(dir, () => {
          if (exclusiveAlive()) {
            return false;
          }
          writeFileSync(exclusive, owner);
          return true;
        });
        if (claimed) {
          break;
        }
        await sleep(WAIT_MS);
      }
      try {
        for (;;) {
          const empty = await withMutex(dir, () => liveOwners() === 0);
          if (empty) {
            return () => releaseFile(exclusive);
          }
          await sleep(WAIT_MS);
        }
      } catch (error) {
        releaseFile(exclusive);
        throw error;
      }
    },
  };
};

// The run's lock, or null when it doesn't gate its tests (no @performance
// test was selected, so global-setup.js didn't create the "active" directory).
const gateFor = (config) => {
  const dir = gateDir(config);
  return existsSync(join(dir, "active")) ? createGate(dir) : null;
};

export { createGate, gateDir, gateFor };
