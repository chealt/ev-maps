// Warms the development server before the tests: Vite compiles a page's
// server code and scripts the first time it's asked for them, which takes
// seconds on a CI runner, and answers the other requests only after it
// compiled that page. Without this, whichever @performance test reached a
// page first in its shard measured that compiling, not the page (e.g. a
// 3.4 s TTFB for the admin usage page that is 60 ms otherwise), and a test
// loading another page at that moment waited for it too (a 4.1 s TTFB for the
// legal page while an admin page compiled).
//
// Each page is loaded once in a browser, so its scripts compile too; requests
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
  for (const path of PAGES) {
    await page.goto(new URL(path, baseURL).href, { waitUntil: "load" }).catch((error) => {
      // A page that doesn't load here fails its own tests, with a clearer
      // message.
      console.warn(`Could not warm ${path}: ${error.message}`);
    });
  }
  await browser.close();
};

export default globalSetup;
