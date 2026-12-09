import { describe, expect, test } from "bun:test";
import { flakyOfSummary, flakyTests } from "./flaky-tests-parse.js";

const LEGAL = "src/components/legal-page/legal.spec.js:9:3 › legal › shows a legal page @ui";
const MAP = "src/map.spec.js:4:3 › map › pans";
// As Playwright's GitHub reporter leaves them on a Test shard job.
const summary = (...tests) => ({
  annotation_level: "notice",
  title: "🎭 Playwright Run Summary",
  message: `  ${tests.length} flaky\n${tests.map((t) => `    [chromium] › ${t} \n`).join("")}  41 passed (1.6m)`,
});
const failure = (name, message) => ({
  annotation_level: "failure",
  title: `[chromium] › ${name}`,
  message,
});

describe("flaky tests", () => {
  test("are the summary's tests under its flaky count", () => {
    expect(flakyOfSummary(summary(LEGAL, MAP).message)).toEqual([LEGAL, MAP]);
    expect(flakyOfSummary("  41 passed (1.6m)")).toEqual([]);
  });

  test("are tallied across runs, the flakiest first, with an error", () => {
    const run = (id) => ({ id, branch: "main", url: `https://github.com/runs/${id}` });
    const tests = flakyTests([
      { run: run(1), annotations: [summary(MAP), failure(MAP, "Error: timed out")] },
      { run: run(2), annotations: [summary(LEGAL, MAP), failure(LEGAL, "Error: Poor load")] },
      { run: run(3), annotations: [summary()] },
    ]);
    expect(tests).toEqual([
      { test: MAP, count: 2, runs: [run(1), run(2)], error: "Error: timed out" },
      { test: LEGAL, count: 1, runs: [run(2)], error: "Error: Poor load" },
    ]);
  });
});
