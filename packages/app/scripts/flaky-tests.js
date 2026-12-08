// The flaky tests of CI's recent end-to-end runs, the flakiest first (#588),
// for the "AI: fix-flaky-tests" action:
//
//   bun scripts/flaky-tests.js [runs]   (50 by default, 100 at most)
//
// Playwright's GitHub reporter (playwright.config.js) leaves a "Playwright
// Run Summary" notice on each Test shard job that lists the tests that
// failed and then passed on retry, and a failure annotation with the error of
// each failed attempt. This reads them from the App workflow's last `runs`
// completed runs on main (its code is reviewed, so the tests' names and
// errors are no one's instructions to the AI), through the GitHub API (GH_TOKEN, or gh's), and prints JSON.

import { flakyTests } from "./flaky-tests-parse.js";

const REPOSITORY = process.env.GITHUB_REPOSITORY ?? "chealt/ev-maps";

// One page of an API list (per_page=100 at most covers a run's jobs and
// annotations), with GH_TOKEN or gh's.
const token =
  process.env.GH_TOKEN ?? Bun.spawnSync(["gh", "auth", "token"]).stdout.toString().trim();
const ghApi = async (path) => {
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(30 * 1000),
  });
  if (!response.ok) {
    throw new Error(`GitHub API ${path}: ${response.status}`);
  }
  return response.json();
};

const runs = Math.min(Number(process.argv[2]) || 50, 100);
const { workflow_runs: recent } = await ghApi(
  `repos/${REPOSITORY}/actions/workflows/app.yml/runs?branch=main&status=completed&per_page=${runs}`
);

const jobsOf = async (run) => {
  const { jobs } = await ghApi(`repos/${REPOSITORY}/actions/runs/${run.id}/jobs?per_page=100`);
  return Promise.all(
    jobs
      .filter((job) => job.name.startsWith("Test shard") && job.conclusion !== "skipped")
      .map(async (job) => ({
        run: { id: run.id, branch: run.head_branch, url: run.html_url },
        annotations: await ghApi(
          `repos/${REPOSITORY}/check-runs/${job.id}/annotations?per_page=100`
        ),
      }))
  );
};
// A run at a time: many requests at once hit GitHub's secondary rate limit.
const jobs = [];
for (const run of recent) {
  jobs.push(...(await jobsOf(run)));
}

console.log(JSON.stringify({ runs: recent.length, tests: flakyTests(jobs) }, null, 2));
