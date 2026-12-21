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
// stopped, as nothing here needs their answers.

import { chromium } from "@playwright/test";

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

const globalSetup = async (config) => {
  const { baseURL } = config.projects[0].use;
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return url.origin === new URL(baseURL).origin && !url.pathname.startsWith("/api/")
      ? route.continue()
      : route.abort();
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
};

export { WARM_TTFB, slowPages };

export default globalSetup;
