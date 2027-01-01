// The reader-writer lock that keeps a @performance test's page load clear of
// the other tests running in the same Playwright run (gate.js).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, test } from "bun:test";
import { createGate } from "./gate.js";

const withGate = () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-test-"));
  mkdirSync(join(dir, "active"));
  return {
    dir,
    gate: createGate(dir),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
};

describe("the test gate", () => {
  test("lets the shared tests run together and keeps a performance test alone", async () => {
    const { gate, cleanup } = withGate();
    try {
      const releaseFirst = await gate.enterShared("first");
      const releaseSecond = await gate.enterShared("second");
      let exclusive = false;
      const pendingExclusive = gate.enterExclusive().then((release) => {
        exclusive = true;
        return release;
      });
      let third = false;
      const pendingThird = gate.enterShared("third").then((release) => {
        third = true;
        return release;
      });

      await sleep(30);
      expect(exclusive).toBe(false);
      expect(third).toBe(false);

      releaseFirst();
      await sleep(30);
      expect(exclusive).toBe(false);

      releaseSecond();
      const releaseExclusive = await pendingExclusive;
      expect(exclusive).toBe(true);
      expect(third).toBe(false);

      releaseExclusive();
      const releaseThird = await pendingThird;
      expect(third).toBe(true);
      releaseThird();
    } finally {
      cleanup();
    }
  });

  test("ignores a mark left by a worker that died", async () => {
    const { dir, gate, cleanup } = withGate();
    try {
      writeFileSync(join(dir, "exclusive"), "999999");
      writeFileSync(join(dir, "active", "dead"), "999999");
      const release = await gate.enterShared("live");
      release();
      const releaseExclusive = await gate.enterExclusive();
      releaseExclusive();
    } finally {
      cleanup();
    }
  });
});
