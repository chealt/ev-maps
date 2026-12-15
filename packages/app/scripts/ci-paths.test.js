// The app's CI (.github/workflows/app.yml) runs only when a path in its
// `app` filter changed. A workspace package the app builds from but the
// filter misses (as packages/admin was) changes the app with no tests and
// no visual review, so every package the app depends on must be listed.
import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";

const root = new URL("../../../", import.meta.url);
const packagesDir = new URL("packages/", root);

const packages = new Map();
for (const dir of readdirSync(packagesDir)) {
  const file = Bun.file(new URL(`${dir}/package.json`, packagesDir));
  if (await file.exists()) {
    const json = await file.json();
    packages.set(json.name, { dir, json });
  }
}

/** The workspace packages `name` depends on, itself included. */
const workspaceDependencies = (name, seen = new Set()) => {
  if (seen.has(name) || !packages.has(name)) {
    return seen;
  }
  seen.add(name);
  const { json } = packages.get(name);
  for (const dependency of Object.keys({ ...json.dependencies, ...json.devDependencies })) {
    workspaceDependencies(dependency, seen);
  }
  return seen;
};

describe("the app's CI paths", () => {
  test("cover every workspace package the app depends on", async () => {
    const workflow = await Bun.file(new URL(".github/workflows/app.yml", root)).text();
    const filtered = new Set(
      [...workflow.matchAll(/^\s*- "packages\/([^/"]+)\/\*\*"/gm)].map(([, dir]) => dir)
    );
    const missing = [...workspaceDependencies("@ev-maps/app")]
      .map((name) => packages.get(name).dir)
      .filter((dir) => !filtered.has(dir));
    expect(missing).toEqual([]);
  });

  // The app's checks and build read the `build` filter; `app` adds the Worker
  // packages it's only deployed with, which run the Playwright tests and, on
  // main, the build. A path in the one but not the other would either skip
  // the checks of a change to it, or run them when nothing they check changed.
  test("build what the app is built and checked from, without the Worker packages", async () => {
    const workflow = await Bun.file(new URL(".github/workflows/app.yml", root)).text();
    const step = Bun.YAML.parse(workflow).jobs.changes.steps.find(({ id }) => id === "filter");
    const { app, build } = Bun.YAML.parse(step.with.filters);
    const worker = ["packages/worker/**", "packages/notifications-worker/**"];

    // The app is deployed with the Worker packages, so `app` keeps them.
    expect(worker.filter((path) => !app.includes(path))).toEqual([]);
    // Its own checks and build are `app` without them.
    expect(build).toEqual(app.filter((path) => !worker.includes(path)));
  });
});
