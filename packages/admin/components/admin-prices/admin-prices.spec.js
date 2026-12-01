import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { CHARGER_PAGE, PRICE_CHANGES_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

const GRACE = { id: "user-2", name: "Grace Hopper", email: "grace@chealt.com", image: null };
const HOUR = 60 * 60 * 1000;
const LAST_RUN = Date.UTC(2026, 10, 30, 11);

const RECENT = [
  {
    chargerId: "eipa:1",
    chargerName: "Rondo ONZ",
    unit: "PLN/kWh",
    recordedAt: LAST_RUN - 2 * HOUR,
    price: 3,
    previous: 2,
  },
  {
    chargerId: "eipa:2",
    chargerName: "Plac Unii",
    unit: "PLN/kWh",
    recordedAt: LAST_RUN - 3 * HOUR,
    price: 2.5,
    previous: 2.2,
  },
];

// As the Worker's ?q=: the charger with the ID, or those with it in a name.
const pageData = (url) => {
  const query = url.searchParams.get("q")?.trim() || null;
  const recent = query
    ? RECENT.filter(
        (change) =>
          change.chargerId === query ||
          change.chargerName.toLowerCase().includes(query.toLowerCase())
      )
    : RECENT;
  return {
    data: {
      tracked: 1234,
      changedToday: 56,
      runs: [{ source: "eipa", unit: "PLN/kWh", recordedAt: LAST_RUN }],
      recent,
      query,
    },
  };
};

const CHARGER_PAGE_URL = /\/en\/admin\/chargers\/charger\/\?id=eipa%3A1&tab=prices$/;

test.describe("admin", () => {
  test.beforeEach(async ({ page }) => {
    await fakeAuthApi(page, { signedIn: true, user: GRACE });
    await page.route("**/api/admin/me", (route) =>
      route.fulfill({ json: { admin: true, email: GRACE.email } })
    );
  });

  test(
    "admin sees what prices are gathered and opens a charger's page",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, PRICE_CHANGES_PAGE, pageData);
      await fakePageData(page, CHARGER_PAGE, {
        data: {
          chargerId: "eipa:1",
          charger: null,
          prices: { chargerId: "eipa:1", chargerName: "Rondo ONZ", charger: null },
          reports: { reports: [] },
          unavailability: { chargers: [] },
          alerts: { total: 0, byChannel: {}, users: 0, notifiedToday: 0, alerts: [] },
        },
      });
      await page.goto("/en/admin/chargers/changes/");

      await expect(page.getByRole("heading", { level: 2, name: "Price history" })).toBeVisible();
      await expect(page.getByText("1,234 chargers with a price, gathered hourly")).toBeVisible();
      await expect(page.getByText("Changes in the last day")).toBeVisible();
      const recent = page.getByRole("region", { name: "Latest changes" });
      await expect(recent.getByRole("row", { name: /Rondo ONZ/ })).toContainText("2.00 PLN/kWh");
      await captureUi(page, testInfo, "admin viewing the latest price changes");

      await recent.getByRole("link", { name: "Rondo ONZ" }).click();
      await expect(page).toHaveURL(CHARGER_PAGE_URL);
      await expect(page.getByText("No price history for eipa:1.")).toBeVisible();
    }
  );

  test("searches the changes by a charger's ID or name", async ({ page }) => {
    await fakePageData(page, PRICE_CHANGES_PAGE, pageData);
    await page.goto("/en/admin/chargers/changes/");
    const search = page.getByRole("searchbox", { name: "Charger ID or name" });
    const recent = page.getByRole("region", { name: "Latest changes" });
    await expect(recent.getByRole("link")).toHaveCount(2);

    await search.fill("eipa:2");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page).toHaveURL(/\?q=eipa%3A2$/);
    await expect(recent.getByRole("link")).toHaveText(["Plac Unii"]);

    await page.getByRole("searchbox", { name: "Charger ID or name" }).fill("rondo");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(recent.getByRole("link")).toHaveText(["Rondo ONZ"]);

    await page.getByRole("searchbox", { name: "Charger ID or name" }).fill("ocm:9");
    await page.getByRole("button", { name: "Show" }).click();
    await expect(page.getByText("No price changes for “ocm:9”.")).toBeVisible();
  });

  test("says when the prices couldn't be loaded", async ({ page }) => {
    await fakePageData(page, PRICE_CHANGES_PAGE, { failed: true });
    await page.goto("/en/admin/chargers/changes/");
    await expect(page.getByText("The price history couldn't be loaded. Try again.")).toBeVisible();
  });
});
