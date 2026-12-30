// The warming passes' rule (global-setup.js): Vite compiles a page on its
// first request and reloads the program when it optimizes a dependency,
// which can leave the pages warmed before it cold again, so a load that
// waited for the server means the setup warms once more.
import { describe, expect, test } from "bun:test";
import { WARM_TTFB, hasPerformanceTest, slowPages, warmHeaders } from "./global-setup.js";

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

  test("loads the admin errors page with data so its data view is warmed", () => {
    const headers = warmHeaders("/en/admin/errors/");
    expect(Object.keys(headers)).toEqual(["x-ev-maps-page-data"]);
    const { data } = JSON.parse(headers["x-ev-maps-page-data"]);
    expect(data.groups.length).toBeGreaterThan(0);
    expect(data.facets.sources.length).toBeGreaterThan(0);
    expect(warmHeaders("/en/")).toBeNull();
  });

  test("loads the admin usage page with data so its chart and tables are warmed", () => {
    const headers = warmHeaders("/en/admin/usage/");
    expect(Object.keys(headers)).toEqual(["x-ev-maps-page-data"]);
    const { data } = JSON.parse(headers["x-ev-maps-page-data"]);
    expect(data.days).toHaveLength(30);
    expect(Object.keys(data.events)).toContain("page_view");
    expect(data.events.page_view.byDimension["hu:country"]).toBeGreaterThan(0);
    expect(data.top.length).toBeGreaterThan(0);
  });
});

describe("deciding whether a shard needs the warming", () => {
  test("finds a @performance test in any nested suite", () => {
    expect(
      hasPerformanceTest([
        {
          specs: [{ tags: ["ui"] }],
          suites: [{ specs: [{ tags: ["performance", "regression"] }] }],
        },
      ])
    ).toBe(true);
  });

  test("doesn't find one when the shard only has other tests, or none", () => {
    expect(hasPerformanceTest([{ specs: [{ tags: ["ui", "regression"] }] }])).toBe(false);
    expect(hasPerformanceTest([])).toBe(false);
    expect(hasPerformanceTest([{ specs: [] }])).toBe(false);
  });
});
