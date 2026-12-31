// The @ui tests write main's visual baselines into packages/app during a run.
// The dev server must not watch them: each new screenshot would trigger a
// file-add event, invalidating Astro's component metadata (and running HMR)
// while the @performance tests are measuring page loads.
import { describe, expect, test } from "bun:test";
import config from "../astro.config.mjs";

describe("the dev server's file watcher", () => {
  test("ignores the visual baselines the end-to-end tests write", () => {
    expect(config.vite.server.watch.ignored).toContain("**/visual-baseline/**");
  });
});
