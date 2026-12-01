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

// A bucket whose writes take a while, as R2's do, counting how many are in
// flight.
const slowBucket = () => {
  const bucket = { keys: [], inFlight: 0, mostInFlight: 0 };
  bucket.write = async (key) => {
    bucket.inFlight++;
    bucket.mostInFlight = Math.max(bucket.mostInFlight, bucket.inFlight);
    await Bun.sleep(5);
    bucket.keys.push(key);
    bucket.inFlight--;
  };
  return bucket;
};

describe("uploadFolder", () => {
  test("uploads every file under the prefix, keeping the folder's paths", async () => {
    const bucket = slowBucket();
    expect(await uploadFolder(directory, "1-1/", bucket)).toBe(FILES);
    expect(bucket.keys).toHaveLength(FILES);
    expect(bucket.keys).toContain("reports/1-1/index.html");
    expect(bucket.keys).toContain("reports/1-1/data/0.webm");
  });

  // The upload waits on R2, not on bandwidth: CI's report took ~27 s 16 at
  // a time.
  test(`uploads ${CONCURRENCY} files at a time, no more`, async () => {
    const bucket = slowBucket();
    await uploadFolder(directory, "1-1/", bucket);
    expect(CONCURRENCY).toBeGreaterThanOrEqual(64);
    expect(bucket.mostInFlight).toBe(CONCURRENCY);
  });
});
