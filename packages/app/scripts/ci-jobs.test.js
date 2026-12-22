// The app's CI (.github/workflows/app.yml) wires its jobs together by name:
// `needs`, the outputs of those jobs, and the outputs of the steps they read.
// GitHub accepts a reference to a job, an output or a step that doesn't exist
// and holds an empty string for it, with no error anywhere: a release loses
// its report links, and a visual approval waits for nothing. Moving a job's
// outputs to another job (as the test report's moved to `report`) is then
// easy to leave half done. These checks catch that here instead.
import { describe, expect, test } from "bun:test";

const workflow = await Bun.file(
  new URL("../../../.github/workflows/app.yml", import.meta.url)
).text();
const jobs = Bun.YAML.parse(workflow).jobs;

/** A job's own `needs`: one name or a list of them. */
const needsOf = (job) => (Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : []);

/** The `needs.<job>.` expressions of a job: its outputs, result or outcome. */
const referencesOf = (job) =>
  [...JSON.stringify(job).matchAll(/needs\.([\w-]+)\.(?:outputs|result|outcome)/g)].map(
    ([, name]) => name
  );

/** The outputs a job reads from the job it needs (`needs.<job>.outputs.<name>`). */
const outputsOf = (job) =>
  [...JSON.stringify(job).matchAll(/needs\.([\w-]+)\.outputs\.([\w-]+)/g)].map(
    ([, name, output]) => ({ name, output })
  );

/** The step ids a job reads outputs from (`steps.<id>.outputs.<name>`). */
const stepIdsOf = (job) =>
  [...JSON.stringify(job).matchAll(/steps\.([\w-]+)\.outputs\./g)].map(([, id]) => id);

describe("the app workflow's jobs", () => {
  test("need jobs that exist", () => {
    const missing = Object.entries(jobs).flatMap(([name, job]) =>
      [...needsOf(job), ...referencesOf(job)]
        .filter((needed) => !jobs[needed])
        .map((needed) => `${name} needs ${needed}`)
    );
    expect(missing).toEqual([]);
  });

  test("read outputs of a job that exists, and that defines them", () => {
    const missing = Object.entries(jobs).flatMap(([name, job]) =>
      outputsOf(job)
        .filter(({ name: needed, output }) => !jobs[needed]?.outputs?.[output])
        .map(({ name: needed, output }) => `${name} reads ${needed}'s ${output}`)
    );
    expect(missing).toEqual([]);
  });

  test("read outputs of steps their own job defines", () => {
    const missing = Object.entries(jobs).flatMap(([name, job]) => {
      const ids = new Set((job.steps ?? []).map((step) => step.id).filter(Boolean));
      return stepIdsOf(job)
        .filter((id) => !ids.has(id))
        .map((id) => `${name} reads step ${id}`);
    });
    expect(missing).toEqual([]);
  });

  // Playwright's --shard is 1-based and needs every number from 1 to the
  // total: a matrix like [1, 3, 5] would run two thirds of the tests twice
  // and the rest never. The baselines' markers (scripts/visual-baseline.js)
  // count on each shard uploading.
  test("split the tests into shards numbered 1..N", () => {
    const shards = jobs["test-shard"].strategy.matrix.shard;
    expect(shards).toEqual(Array.from({ length: shards.length }, (_, index) => index + 1));
  });

  // Each shard reads the total from its job, so changing the matrix above
  // changes the slice it runs too.
  test("run each shard of the job's total, not a fixed number", () => {
    const job = JSON.stringify(jobs["test-shard"]);
    expect(job).toContain("--shard=${{ matrix.shard }}/${{ strategy.job-total }}");
    expect(job).not.toMatch(/--shard=\$\{\{ matrix\.shard \}\}\/\d/);
  });

  // docs/CI.md had a stale shard count when the matrix changed (#334), and
  // it's where a reader learns how many shards run.
  test("say in docs/CI.md how many shards run", async () => {
    const shards = jobs["test-shard"].strategy.matrix.shard.length;
    const docs = await Bun.file(new URL("../../../docs/CI.md", import.meta.url)).text();
    expect(docs).toContain(`run in ${shards} shards in parallel`);
    expect(docs).toContain(`--shard=1/${shards}`);
  });
});
