// The warming passes' rule (global-setup.js): Vite compiles a page on its
// first request and reloads the program when it optimizes a dependency,
// which can leave the pages warmed before it cold again, so a load that
// waited for the server means the setup warms once more.
import { describe, expect, test } from "bun:test";
import { WARM_TTFB, slowPages } from "./global-setup.js";

describe("warming the pages", () => {
  test("counts a page that waited for the server as not warmed", () => {
    expect(
      slowPages([
        { path: "/en/", ms: 80 },
        { path: "/en/terms/", ms: 4149 },
        { path: "/en/admin/usage/", ms: WARM_TTFB },
        { path: "/en/hu/", ms: WARM_TTFB + 1 },
      ])
    ).toEqual(["/en/terms/", "/en/hu/"]);
  });

  test("finds every page warm when they answered from their cache", () => {
    expect(slowPages([{ path: "/", ms: 120 }])).toEqual([]);
    expect(slowPages([])).toEqual([]);
  });
});
