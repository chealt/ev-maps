import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { PRICES_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

const GRACE = { id: "user-2", name: "Grace Hopper", email: "grace@chealt.com", image: null };
const HOUR = 60 * 60 * 1000;
const TO = Date.UTC(2026, 10, 30, 11);

// As the Worker's priceSpread (packages/worker/src/price-spread.js): a
// charger-hour count per price and hour, cheaper at night. By the week,
// fewer: the test's page data is a request header.
const pointsOf = (slots) =>
  Array.from({ length: slots }, (_, x) => {
    const night = x % 24 < 6;
    const dots = [{ x, price: night ? 1.9 : 2.5, count: 20 }];
    if (slots === 24 || night) {
      dots.push({ x, price: night ? 2.2 : 2.9, count: 4 });
    }
    if (slots === 24) {
      dots.push({ x, price: 3.4, count: 1 });
    }
    return dots;
  }).flat();

const pageData = (url) => {
  const params = url.searchParams;
  const axis = params.get("axis") ?? "hour";
  const country = params.get("country");
  return {
    data: {
      filters: {
        country,
        power: params.get("power"),
        connector: params.get("connector"),
        operator: params.get("operator"),
        ids: null,
        days: Number(params.get("days") ?? 30),
        axis,
      },
      countries: ["FR", "PL"],
      from: TO - 719 * HOUR,
      to: TO,
      matching: country === "FR" ? 0 : 42,
      charts:
        country === "FR"
          ? []
          : [
              {
                unit: "PLN/kWh",
                timeZone: "Europe/Warsaw",
                chargers: 40,
                hours: 28800,
                min: 1.9,
                max: 3.4,
                points: pointsOf(axis === "week" ? 168 : 24),
              },
            ],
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
    "admin filters chargers and sees the spread of their prices",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, PRICES_PAGE, pageData);
      await page.goto("/en/admin/");
      await page.getByRole("link", { name: "Chargers", exact: true }).click();
      await page.getByRole("link", { name: "Prices", exact: true }).click();

      await expect(page.getByRole("heading", { level: 2, name: "Chart" })).toBeVisible();
      await expect(page.getByText("Chargers matching: 42")).toBeVisible();
      const chart = page.getByRole("img", { name: /PLN\/kWh, Chargers: 40/ });
      await expect(chart).toBeVisible();
      await expect(chart.locator("circle")).toHaveCount(72);

      const filters = page.getByRole("form", { name: "Filter the chargers" });
      await filters.getByRole("combobox", { name: "Country" }).fill("Pol");
      await expect(filters.getByRole("option", { name: /Poland/ })).toBeVisible();
      await captureUi(page, testInfo, "admin filtering countries with the searchable dropdown");
      await filters.getByRole("option", { name: /Poland/ }).click();
      await filters.getByLabel("Charging power").selectOption("150-300");
      await filters.getByLabel("Connectors").selectOption("ccs");
      await filters.getByLabel("Spread by").selectOption("week");
      await filters.getByRole("button", { name: "Apply" }).click();
      await expect(page).toHaveURL(/country=PL&power=150-300&connector=ccs.*axis=week/);
      await expect(filters.getByLabel("Charging power")).toHaveValue("150-300");
      await expect(chart.locator("circle")).toHaveCount(168 + 7 * 6);
      await captureUi(page, testInfo, "admin viewing the spread of chargers' prices");
    }
  );

  test("says when no charger has prices for the filters", async ({ page }) => {
    await fakePageData(page, PRICES_PAGE, pageData);
    await page.goto("/en/admin/chargers/prices/?country=FR");
    await expect(page.getByText("No prices for these chargers in this period.")).toBeVisible();
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL(/\/admin\/chargers\/prices\/$/);
  });

  test("links to the price changes", async ({ page }) => {
    await fakePageData(page, PRICES_PAGE, pageData);
    await page.goto("/en/admin/chargers/prices/");
    await page.getByRole("link", { name: "Price changes", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/chargers\/changes\/$/);
  });
});
