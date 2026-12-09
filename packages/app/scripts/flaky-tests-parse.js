// Tallies the flaky tests in Playwright's GitHub annotations
// (./flaky-tests.js): each job's "Run Summary" notice lists them under
// "N flaky", and a failure annotation, titled with the test, has each failed
// attempt's error.

const SUMMARY_TITLE = "Playwright Run Summary";
const MAX_ERROR_LENGTH = 2000;

// "[chromium] › src/a.spec.js:9:3 › legal › shows … @ui" → "src/a.spec.js:9:3 › legal › shows … @ui"
const testOf = (line) => line.trim().replace(/^\[[^\]]+\] › /, "");

// The tests under the summary's "N flaky" line, up to the next count line.
const flakyOfSummary = (message) => {
  const lines = message.split("\n");
  const start = lines.findIndex((line) => /^\s*\d+ flaky\s*$/.test(line));
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) =>
    /^\s*\d+ (passed|failed|skipped|did not run|interrupted)/.test(line)
  );
  return (end === -1 ? rest : rest.slice(0, end)).map(testOf).filter(Boolean);
};

// jobs: [{ run: { id, branch, url }, annotations: [GitHub's check run annotations] }]
// → [{ test, count, runs: [{ id, branch, url }], error }], the most often flaky first.
const flakyTests = (jobs) => {
  const byTest = new Map();
  for (const { run, annotations } of jobs) {
    const summaries = annotations.filter((annotation) => annotation.title?.includes(SUMMARY_TITLE));
    for (const test of summaries.flatMap((summary) => flakyOfSummary(summary.message ?? ""))) {
      const entry = byTest.get(test) ?? { test, count: 0, runs: [], error: null };
      entry.count += 1;
      entry.runs.push(run);
      const failure = annotations.find(
        (annotation) =>
          annotation.annotation_level === "failure" && testOf(annotation.title ?? "") === test
      );
      entry.error ??= failure?.message?.slice(0, MAX_ERROR_LENGTH) ?? null;
      byTest.set(test, entry);
    }
  }
  return [...byTest.values()].sort((a, b) => b.count - a.count || a.test.localeCompare(b.test));
};

export { flakyOfSummary, flakyTests };
