// Warms the development server before the tests: Vite compiles a page's
// server code and scripts the first time it's asked for them, which takes
// seconds on a CI runner, and answers the other requests only after it
// compiled that page. Without this, whichever @performance test reached a
// page first in its shard measured that compiling, not the page (e.g. a
// 3.4 s TTFB for the admin usage page that is 60 ms otherwise), and a test
// loading another page at that moment waited for it too (a 4.1 s TTFB for the
// legal page while an admin page compiled).
//
// Loading a page can also make Vite optimize a dependency it hadn't found
// yet ("optimized dependencies changed"), which reloads the program and
// leaves the pages warmed before it cold again; a dependency found by the
// last page can reload it just as the tests start (#636 warmed once, and
// /en/ still measured cold: a 5.2 s TTFB whose retry was 146 ms). So the
// setup warms in passes until one finds every page warm.
//
// Each page is loaded in a browser, so its scripts compile too; requests
// leaving the server (Google Maps, the API, which the tests fake) are
// stopped, as nothing here needs their answers. Admin pages are also loaded
// with page data when their @performance test uses it: without data they
// render only their "couldn't be loaded" state, leaving the tables, filters
// and formatting of the data view cold for the first test that opens it.
//
// Only shards running a @performance test need the warming: the others'
// tests wait for the page they open (Playwright's timeout), and compiling
// lazily costs a few seconds instead of the whole warm-up in every shard.

import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { gateDir } from "./src/gate.js";

// The usage page's days, as the tests fake them: 30 days up to a fixed day,
// so the warming renders the same chart and tables as the performance test.
const USAGE_DAYS = Array.from({ length: 30 }, (_, index) =>
  new Date(Date.UTC(2026, 9, 25 + index)).toISOString().slice(0, 10)
);
const USAGE_BY_DAY = Object.fromEntries(USAGE_DAYS.map((day) => [day, 0]));
USAGE_BY_DAY["2026-11-22"] = 10;
USAGE_BY_DAY["2026-11-23"] = 40;

// The page data the tests pass in the x-ev-maps-page-data header (the app's
// TEST_DATA_HEADER, src/lib/page-data.js) for a page whose data view the
// warming must reach.
const PAGE_DATA = {
  "/en/admin/errors/": {
    data: {
      groups: [
        {
          fingerprint: "00000000",
          source: "page",
          name: "TypeError",
          message: "Error number 0",
          url: "https://ev.chealt.com/en/",
          context: null,
          browser: "Chrome",
          os: "Windows",
          country: "HU",
          count: 1,
          users: 1,
          first_seen: Date.UTC(2026, 10, 2, 9, 30),
          last_seen: Date.UTC(2026, 10, 2, 9, 30),
        },
      ],
      page: 1,
      pages: 1,
      total: 1,
      sort: "last_seen",
      filters: {},
      facets: {
        sources: ["page"],
        countries: ["HU"],
        browsers: ["Chrome"],
        oss: ["Windows"],
      },
    },
  },
  "/en/admin/usage/": {
    data: {
      period: 30,
      days: USAGE_DAYS,
      events: {
        page_view: {
          total: 50,
          byDay: USAGE_BY_DAY,
          byDimension: { "hu:country": 30, "en:home": 20 },
        },
        visitor_country: {
          total: 50,
          byDay: USAGE_BY_DAY,
          byDimension: { HU: 45, PL: 5 },
        },
        sign_in: { total: 3, byDay: USAGE_BY_DAY, byDimension: {} },
        sign_in_started: {
          total: 4,
          byDay: USAGE_BY_DAY,
          byDimension: { passkey: 3, google: 1 },
        },
      },
      top: [
        { id: "ocm:1", name: "Downtown Supercharger", count: 2 },
        { id: "eipa:2", name: null, count: 1 },
      ],
    },
  },
};

// The extra headers to load a page with during warming, if any.
const warmHeaders = (path) => {
  const pageData = PAGE_DATA[path];
  return pageData ? { "x-ev-maps-page-data": JSON.stringify(pageData) } : null;
};

// Every page of src/pages, once each: the language and the dynamic segments
// (a country, a section, a charger's id) don't change the modules, so /en
// and one value each warm every page's. The other languages' home pages the
// tests open are here too.
const PAGES = [
  "/",
  "/en/",
  "/pl/",
  "/hu/",
  "/es/",
  "/en/hu/",
  "/en/pl/",
  "/en/places/",
  "/en/privacy/",
  "/en/suggestions/",
  "/en/terms/",
  "/en/admin/",
  "/en/admin/chargers/",
  "/en/admin/chargers/alerts/",
  "/en/admin/chargers/changes/",
  "/en/admin/chargers/charger/",
  "/en/admin/chargers/prices/",
  "/en/admin/chargers/reports/",
  "/en/admin/chargers/suggestions/",
  "/en/admin/chargers/unavailability/",
  "/en/admin/errors/",
  "/en/admin/performance/",
  "/en/admin/reports/",
  "/en/admin/sponsors/",
  "/en/admin/usage/",
  "/en/admin/usage/filters/",
];

// A warmed page answers in about 100 ms: a load that waited more than this
// waited for the server (Vite compiling or optimizing), not for the page.
// It's under the @performance tests' poor TTFB (1.8 s), so a page slower than
// this in the last pass could still be measured cold.
const WARM_TTFB = 1500;
// Two passes at least: the dependency Vite optimizes at the end of one can
// reload the program as the next warms. The third is the safety net.
const PASSES = 3;

// The paths whose load in a pass still waited for the server.
const slowPages = (loads) => loads.filter(({ ms }) => ms > WARM_TTFB).map(({ path }) => path);

// The page's time to first byte, in the browser.
const ttfb = (page) =>
  page.evaluate(() => {
    const [navigation] = performance.getEntriesByType("navigation");
    return Math.round(navigation?.responseStart ?? 0);
  });

// Playwright's JSON report lists a spec's tags without the leading "@".
const hasPerformanceTest = (suites) =>
  suites.some(
    (suite) =>
      suite.specs?.some((spec) =>
        spec.tags?.some((tag) => tag === "performance" || tag === "@performance")
      ) || hasPerformanceTest(suite.suites ?? [])
  );

// Whether this shard's selected tests include a @performance test: lists
// them with the same arguments (--grep, --shard, ...), without starting the
// server. Warming anyway is the safe default, so a listing error can't hide
// the performance tests' warming.
const hasSelectedPerformanceTest = (config) => {
  const list = spawnSync(config.argv[0], [...config.argv.slice(1), "--list", "--reporter=json"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (list.status !== 0) {
    return true;
  }
  try {
    return hasPerformanceTest(JSON.parse(list.stdout).suites ?? []);
  } catch {
    return true;
  }
};

const globalSetup = async (config) => {
  const gate = gateDir(config);
  rmSync(gate, { recursive: true, force: true });
  if (!hasSelectedPerformanceTest(config)) {
    return;
  }
  // Lets the page fixture hold the other tests back while a @performance test
  // loads its page: the dev server serves one render at a time, and the other
  // workers' axe runs and screenshots starve it (src/gate.js).
  mkdirSync(join(gate, "active"), { recursive: true });
  const { baseURL } = config.projects[0].use;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(baseURL).origin || url.pathname.startsWith("/api/")) {
      return route.abort();
    }
    const headers = warmHeaders(url.pathname);
    return headers
      ? route.continue({ headers: { ...route.request().headers(), ...headers } })
      : route.continue();
  });
  let slow = [];
  for (let pass = 1; pass <= PASSES; pass++) {
    const loads = [];
    for (const path of PAGES) {
      const response = await page
        .goto(new URL(path, baseURL).href, { waitUntil: "load" })
        .catch((error) => {
          // A page that doesn't load here fails its own tests, with a
          // clearer message.
          console.warn(`Could not warm ${path}: ${error.message}`);
          return null;
        });
      if (response) {
        loads.push({ path, ms: await ttfb(page) });
      }
    }
    slow = slowPages(loads);
    // One fast pass doesn't say the next page won't make Vite optimize a
    // dependency, so the first pass isn't the last; after it, a pass that
    // leaves every page warm is.
    if (pass > 1 && slow.length === 0) {
      break;
    }
    if (slow.length && pass < PASSES) {
      console.warn(
        `Pass ${pass} left pages waiting for the server, warming again: ${slow.join(", ")}`
      );
    }
  }
  if (slow.length) {
    console.warn(`Still cold after ${PASSES} passes: ${slow.join(", ")}`);
  }
  await browser.close();
  return () => rmSync(gate, { recursive: true, force: true });
};

export { WARM_TTFB, hasPerformanceTest, slowPages, warmHeaders };

export default globalSetup;
