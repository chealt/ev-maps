import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { CHARGER_PRICES_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

const GRACE = { id: "user-2", name: "Grace Hopper", email: "grace@chealt.com", image: null };
const HOUR = 60 * 60 * 1000;
const LAST_RUN = Date.UTC(2026, 10, 30, 11);

// As the Worker's history (packages/worker/src/charger-prices.js).
const history = {
  id: "eipa:1",
  unit: "PLN/kWh",
  timeZone: "Europe/Warsaw",
  from: LAST_RUN - 719 * HOUR,
  to: LAST_RUN,
  hours: [],
  changes: [
    { recordedAt: LAST_RUN - 48 * HOUR, price: 2 },
    { recordedAt: LAST_RUN - 2 * HOUR, price: 3 },
  ],
  usual: 2.5,
  min: 2,
  max: 3,
  current: 3,
  currentLevel: "higher",
  pricedHours: 720,
  byHour: Array.from({ length: 24 }, (_, hour) => (hour < 6 ? 2 : 2.5)),
  byWeekday: [2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 3],
  cheapHours: [{ from: 0, to: 6 }],
  expensiveHours: [],
  cheapDays: [],
  expensiveDays: [6],
};
// As the Worker's adminChargerPrices (packages/worker/src/charger-prices.js).
const pageData = (url) => {
  const chargerId = url.searchParams.get("charger");
  return {
    data: {
      chargerId,
      chargerName: chargerId === "eipa:1" ? "Rondo ONZ" : null,
      charger: chargerId === "eipa:1" ? history : null,
      users: {
        favorites: 7,
        alerts: 3,
        byChannel: chargerId === "eipa:1" ? { email: 2, push: 2 } : {},
      },
    },
  };
};

test.describe("admin", () => {
  test.beforeEach(async ({ page }) => {
    await fakeAuthApi(page, { signedIn: true, user: GRACE });
    await page.route("**/api/admin/me", (route) =>
      route.fulfill({ json: { admin: true, email: GRACE.email } })
    );
  });

  test(
    "admin sees a charger's price history on its own page",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, CHARGER_PRICES_PAGE, pageData);
      await page.goto("/en/admin/prices/charger/?charger=eipa%3A1");

      await expect(page.getByRole("heading", { level: 2, name: "Rondo ONZ" })).toBeVisible();
      await expect(page.getByText("eipa:1", { exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Latest changes" })).toHaveCount(0);
      const users = page.getByRole("region", { name: "Users" });
      await expect(users.getByText("Favorited by")).toBeVisible();
      await expect(users.getByText("7", { exact: true })).toBeVisible();
      await expect(users.getByText("Users with alerts")).toBeVisible();
      await expect(users.getByText("3", { exact: true })).toBeVisible();
      const charger = page.getByRole("region", { name: "eipa:1, last 30 days" });
      await expect(charger.getByText("2.50 PLN/kWh")).toBeVisible();
      const byHour = charger.getByRole("table", { name: "Average by hour of the day" });
      await expect(byHour.getByRole("row")).toHaveCount(25);
      await expect(byHour.getByRole("row", { name: /00:00/ })).toHaveAttribute(
        "data-level",
        "lower"
      );
      const byDay = charger.getByRole("table", { name: "Average by day of the week" });
      await expect(byDay.getByRole("row", { name: /Sunday/ })).toHaveAttribute(
        "data-level",
        "higher"
      );
      await expect(charger.getByRole("table", { name: "Changes" }).getByRole("row")).toHaveCount(3);
      await captureUi(page, testInfo, "admin viewing a charger's price history page");

      await expect(page.getByRole("link", { name: "All price changes" })).toHaveAttribute(
        "href",
        "/en/admin/prices/changes/"
      );
    }
  );

  test("says when a charger has no price history", async ({ page }) => {
    await fakePageData(page, CHARGER_PRICES_PAGE, pageData);
    await page.goto("/en/admin/prices/charger/?charger=ocm%3A9");
    await expect(page.getByRole("heading", { level: 2, name: "ocm:9" })).toBeVisible();
    await expect(page.getByText("No price history for ocm:9.")).toBeVisible();
  });

  test("says when the history couldn't be loaded", async ({ page }) => {
    await fakePageData(page, CHARGER_PRICES_PAGE, { failed: true });
    await page.goto("/en/admin/prices/charger/?charger=eipa%3A1");
    await expect(page.getByText("The price history couldn't be loaded. Try again.")).toBeVisible();
  });
});
