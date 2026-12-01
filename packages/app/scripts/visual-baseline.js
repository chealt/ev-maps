// The baselines of the @ui tests' visual comparison (#309, docs/CI.md): the
// screenshots captureUi matches with Playwright's toHaveScreenshot, per main
// commit, in the reports bucket under reports/ui-baseline/{sha}/. A pull
// request compares with the main commit it's tested on, not main's last run,
// which can be older or newer (#395).
//
//   bun scripts/visual-baseline.js download {sha} {shards}
//     (a pull request's shard, first: writes found=true or found=false to
//     $GITHUB_OUTPUT; false while not every one of the commit's shards has
//     uploaded, e.g. its run hasn't finished. A commit that changed nothing
//     in the app's CI filter skips its shards and uploads none, so the
//     nearest first-parent ancestor with the same app files stands in for
//     it: its screenshots are the same.)
//   bun scripts/visual-baseline.js upload {sha} {shard}
//     (a main shard, after its tests)
//
// From the environment: report-storage.js's R2 settings.

import { spawnSync } from "node:child_process";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { file as bunFile } from "bun";
import { filesIn, reportBucket } from "./report-storage.js";

const DIR = "visual-baseline";
const PREFIX = "reports/ui-baseline/";
const SHA = /^[0-9a-f]{40}$/;

const keysUnder = async (bucket, prefix) => {
  const keys = [];
  let startAfter;
  for (;;) {
    const page = await bucket.list({ prefix, startAfter, maxKeys: 1000 });
    const found = (page.contents ?? []).map(({ key }) => key);
    keys.push(...found);
    if (!page.isTruncated || !found.length) {
      return keys;
    }
    startAfter = found.at(-1);
  }
};

const commitPrefix = (sha) => {
  if (!SHA.test(sha ?? "")) {
    throw new Error(`Not a commit: ${sha}`);
  }
  return `${PREFIX}${sha}/`;
};

// A shard's marker, uploaded after its screenshots: the commit's baselines
// are complete when every shard's is there.
const markerKey = (prefix, shard) => `${prefix}shards/${shard}`;

const output = (line) =>
  process.env.GITHUB_OUTPUT ? appendFile(process.env.GITHUB_OUTPUT, `${line}\n`) : null;

// How far back to look for an ancestor with the same app files.
const MAX_ANCESTORS = 30;

const git = (...args) => spawnSync("git", args, { encoding: "utf8" });

// The paths of app.yml's `app` filter, as git pathspecs: a commit that
// changed none of them skipped its test shards.
const appPathspecs = async () => {
  const workflow = Bun.YAML.parse(
    await bunFile(new URL("../../../.github/workflows/app.yml", import.meta.url)).text()
  );
  const filter = workflow.jobs.changes.steps.find(({ id }) => id === "filter");
  return Bun.YAML.parse(filter.with.filters).app.map((path) => `:(top,glob)${path}`);
};

// `sha`, then its first-parent ancestors while the app's files are the same
// as at `sha`.
const sameAppCommits = async (sha) => {
  const pathspecs = await appPathspecs();
  const log = git("rev-list", "--first-parent", `--max-count=${MAX_ANCESTORS}`, sha);
  const ancestors = log.status === 0 ? log.stdout.split("\n").filter(Boolean) : [sha];
  const commits = [];
  for (const ancestor of ancestors) {
    if (
      ancestor !== sha &&
      git("diff", "--quiet", ancestor, sha, "--", ...pathspecs).status !== 0
    ) {
      break;
    }
    commits.push(ancestor);
  }
  return commits.length ? commits : [sha];
};

const completeKeys = async (bucket, sha, total) => {
  const prefix = commitPrefix(sha);
  const keys = await keysUnder(bucket, prefix);
  const complete = Array.from({ length: total }, (_, index) =>
    keys.includes(markerKey(prefix, index + 1))
  ).every(Boolean);
  return complete ? keys : null;
};

const download = async (base, shards) => {
  commitPrefix(base);
  const bucket = reportBucket();
  const total = Number(shards);
  let sha;
  let keys;
  for (const candidate of total ? await sameAppCommits(base) : []) {
    keys = await completeKeys(bucket, candidate, total);
    if (keys) {
      sha = candidate;
      break;
    }
  }
  if (!keys) {
    console.log(`main's ${base} has no complete baselines yet.`);
    await output("found=false");
    return;
  }
  if (sha !== base) {
    console.log(`main's ${base} changed nothing in the app since ${sha}: using its baselines.`);
  }
  const prefix = commitPrefix(sha);
  await mkdir(DIR, { recursive: true });
  const screenshots = keys.filter((key) => !key.startsWith(`${prefix}shards/`));
  await Promise.all(
    screenshots.map(async (key) =>
      writeFile(join(DIR, basename(key)), new Uint8Array(await bucket.file(key).arrayBuffer()))
    )
  );
  console.log(`Downloaded main's ${sha} ${screenshots.length} baseline screenshots.`);
  await output("found=true");
};

// Each shard uploads the ones its tests wrote, then its marker; together,
// every @ui moment.
const upload = async (sha, shard) => {
  const bucket = reportBucket();
  const prefix = commitPrefix(sha);
  const files = await filesIn(DIR).catch(() => []);
  await Promise.all(files.map((file) => bucket.write(`${prefix}${basename(file)}`, bunFile(file))));
  await bucket.write(markerKey(prefix, shard), String(files.length));
  console.log(`Uploaded ${files.length} baseline screenshots of ${sha}.`);
};

const commands = { download, upload };
const command = commands[process.argv[2]];
if (!command) {
  console.error(
    "Usage: bun scripts/visual-baseline.js download {sha} {shards} | upload {sha} {shard}"
  );
  process.exit(1);
}
await command(...process.argv.slice(3));
