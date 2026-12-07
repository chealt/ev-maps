import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONCURRENCY, uploadFolder } from "./report-storage.js";

const FILES = CONCURRENCY * 3;
const directory = await mkdtemp(join(tmpdir(), "report-storage-"));
await mkdir(join(directory, "data"));
await writeFile(join(directory, "index.html"), "<!doctype html>");
for (let index = 0; index < FILES - 1; index++) {
  await writeFile(join(directory, "data", `${index}.webm`), String(index));
}

afterAll(() => rm(directory, { recursive: true, force: true }));

// A bucket counting how many writes are in flight. A write waits one
// microtask, so the other workers start before it finishes; no real timer.
const bucket = () => {
  const state = { keys: [], inFlight: 0, mostInFlight: 0 };
  state.write = async (key) => {
    state.inFlight++;
    state.mostInFlight = Math.max(state.mostInFlight, state.inFlight);
    await Promise.resolve();
    state.keys.push(key);
    state.inFlight--;
  };
  return state;
};

describe("uploadFolder", () => {
  test("uploads every file under the prefix, keeping the folder's paths", async () => {
    const writes = bucket();
    expect(await uploadFolder(directory, "1-1/", writes)).toBe(FILES);
    expect(writes.keys).toHaveLength(FILES);
    expect(writes.keys).toContain("reports/1-1/index.html");
    expect(writes.keys).toContain("reports/1-1/data/0.webm");
  });

  // The upload waits on R2, not on bandwidth: CI's report took ~27 s 16 at
  // a time.
  test(`uploads ${CONCURRENCY} files at a time, no more`, async () => {
    const writes = bucket();
    await uploadFolder(directory, "1-1/", writes);
    expect(CONCURRENCY).toBeGreaterThanOrEqual(64);
    expect(writes.mostInFlight).toBe(CONCURRENCY);
  });
});
