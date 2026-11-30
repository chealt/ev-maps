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
});
