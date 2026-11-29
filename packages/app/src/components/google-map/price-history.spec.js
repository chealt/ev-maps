import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi, fakeStatusApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";
import { fakeSettingsApi } from "@ev-maps/e2e/fixtures/settings-api.js";

const charger = (id, name, [lat, lng]) => ({
  id,
  source: id.split(":")[0],
  ids: [id],
  name,
  location: { lat, lng },
  address: "",
  maxPowerKw: 50,
  connectors: [{ type: "ccs2", powerKw: 50, quantity: 2 }],
});

const chargers = [
  charger("eipa:1", "Rondo station", [40.71, -74.0]),
  charger("ocm:4", "Station without prices", [40.68, -74.05]),
];

// As the Worker's history (packages/worker/src/charger-prices.js): cheaper
// at night, pricier in the evening and on Sundays, and pricier now.
const byHour = Array.from({ length: 24 }, (_, hour) => {
  if (hour >= 22 || hour < 6) {
    return 2;
  }
  return hour >= 17 && hour < 19 ? 3 : 2.5;
});
const history = {
  id: "eipa:1",
  unit: "PLN/kWh",
  timeZone: "Europe/Warsaw",
  from: Date.UTC(2026, 10, 1),
  to: Date.UTC(2026, 10, 30),
  hours: [],
  changes: [],
  usual: 2.5,
  min: 2,
  max: 3,
  current: 3,
  currentLevel: "higher",
  pricedHours: 720,
  byHour,
  byWeekday: [2.4, 2.4, 2.4, 2.4, 2.4, 2.4, 3],
  cheapHours: [{ from: 22, to: 6 }],
  expensiveHours: [{ from: 17, to: 19 }],
  cheapDays: [],
  expensiveDays: [6],
};

const fakePricesApi = async (page) => {
  const requests = [];
  await page.route("**/api/chargers/prices?*", (route) => {
    const ids = new URL(route.request().url()).searchParams.get("ids").split(",");
    requests.push(ids);
    return route.fulfill({ json: { history: ids.includes("eipa:1") ? history : null } });
  });
  return requests;
};

// The Worker's price alerts (packages/worker/src/price-alerts.js), in
// memory: `limit` alerts at most.
const fakePriceAlertsApi = async (page, { limit = 1, alerts = [] } = {}) => {
  const saved = [...alerts];
  await page.route("**/api/price-alerts**", async (route) => {
    const request = route.request();
    const id = decodeURIComponent(new URL(request.url()).pathname.split("/")[3] ?? "");
    if (request.method() === "GET") {
      return route.fulfill({ json: { alerts: saved, limit } });
    }
    if (request.method() === "DELETE") {
      saved.splice(
        saved.findIndex((alert) => alert.chargerId === id),
        1
      );
      return route.fulfill({ json: { removed: id } });
    }
    if (saved.length >= limit) {
      return route.fulfill({ status: 409, json: { error: "Limit", limit } });
    }
    saved.push({ chargerId: id, ...request.postDataJSON(), channel: "email" });
    return route.fulfill({ json: { saved: id, limit } });
  });
  return saved;
};

test.describe("map", () => {
  test.beforeEach(async ({ page }) => {
    await fakeGoogleMaps(page);
    await fakeChargersApi(page, { chargers });
    await fakeStatusApi(page, {});
  });

  const openCharger = async (page, name) => {
    await page
      .getByRole("region", { name: "EV charging station map" })
      .getByRole("button", { name, exact: true })
      .click();
    return page.getByRole("complementary", { name });
  };

  test(
    "shows the charger's usual price and when it's cheaper or pricier",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      const requests = await fakePricesApi(page);
      await page.goto("/");
      const details = await openCharger(page, "Rondo station");
      const prices = details.getByRole("region", { name: "Price history" });
      await expect(prices).toContainText("Usually 2.50 PLN/kWh over the last 30 days");
      await expect(prices).toContainText("Between 2.00 PLN/kWh and 3.00 PLN/kWh");
      await expect(prices).toContainText("Now 3.00 PLN/kWh, 20% pricier than usual");
      // The price now, big, with a trend pill.
      await expect(prices.locator(".price-now-value")).toHaveText("3.00");
      await expect(prices.locator(".price-trend")).toHaveText("20%");
      await expect(prices.getByRole("listitem").filter({ hasText: "Cheaper at" })).toHaveText(
        "22:00–06:00Cheaper at 22:00–06:00"
      );
      await expect(prices).toContainText("Pricier at 17:00–19:00");
      const week = prices.getByRole("list", { name: "Price by day of the week" });
      await expect(week.getByRole("listitem")).toHaveCount(7);
      await expect(week.getByRole("listitem").last()).toHaveAttribute("data-level", "higher");
      await expect(week.getByRole("listitem").last()).toContainText("Sunday: 3.00 PLN/kWh");
      const bars = prices.getByRole("list", { name: "Average price by hour of the day" });
      await expect(bars.getByRole("listitem")).toHaveCount(24);
      await expect(bars.getByRole("listitem").first()).toHaveText("00:00: 2.00 PLN/kWh");
      expect(requests).toEqual([["eipa:1"]]);
      await captureUi(page, testInfo, "the charger's price history");
    }
  );

  test(
    "shows the prices in the currency chosen in the account menu",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await fakePricesApi(page);
      // Per US dollar: 1 PLN is 0.25 EUR.
      await page.route("**/api/exchange-rates", (route) =>
        route.fulfill({ json: { rates: { USD: 1, EUR: 1, PLN: 4 }, updatedAt: 1 } })
      );
      const saves = await fakeSettingsApi(page, {
        currency: { code: "EUR", updatedAt: Date.now() },
      });
      await page.goto("/");
      const details = await openCharger(page, "Rondo station");
      const prices = details.getByRole("region", { name: "Price history" });
      await expect(prices).toContainText("Now 0.75 EUR/kWh, 20% pricier than usual");
      await expect(prices).toContainText("Between 0.50 EUR/kWh and 0.75 EUR/kWh");
      await captureUi(page, testInfo, "the price history in euros");

      await page.getByRole("button", { name: "Account: Ada Lovelace" }).click();
      const currency = page.getByRole("dialog", { name: "Account" }).getByLabel("Currency");
      await expect(currency).toHaveValue("EUR");
      await captureUi(page, testInfo, "the currency picker");
      await currency.selectOption({ label: "Each charger's own" });
      await expect
        .poll(() => saves.filter((save) => save.currency).map((save) => save.currency.code))
        .toEqual([null]);
      // The open charger follows at once.
      await expect(prices).toContainText("Now 3.00 PLN/kWh, 20% pricier than usual");
    }
  );

  const priceSection = async (page, name = "Rondo station") =>
    (await openCharger(page, name)).getByRole("region", { name: "Price history" });

  test(
    "sets an alert for when the charger is cheap",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await fakePricesApi(page);
      const saved = await fakePriceAlertsApi(page);
      await page.goto("/");
      const prices = await priceSection(page);
      const toggle = prices.getByRole("button", { name: "Notify me when it's cheap" });
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await captureUi(page, testInfo, "the cheap price alert off");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(prices.getByRole("status")).toHaveText(
        "We'll email you when it's close to its lowest price."
      );
      expect(saved).toEqual([
        { chargerId: "eipa:1", chargerName: "Rondo station", lang: "en", channel: "email" },
      ]);
      await captureUi(page, testInfo, "the cheap price alert on");
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await expect(prices.getByRole("status")).toHaveText("Price alert off.");
      expect(saved).toEqual([]);
      await captureUi(page, testInfo, "the cheap price alert turned off");
    }
  );

  test(
    "offers no alert while the price is already cheap",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await page.route("**/api/chargers/prices?*", (route) =>
        route.fulfill({ json: { history: { ...history, current: 2, currentLevel: "lower" } } })
      );
      await fakePriceAlertsApi(page);
      await page.goto("/");
      const prices = await priceSection(page);
      await expect(prices).toContainText("Now 2.00 PLN/kWh");
      await expect(prices.getByRole("button", { name: "Notify me when it's cheap" })).toBeHidden();
      await captureUi(page, testInfo, "no cheap price alert while it's cheap");
    }
  );

  test(
    "keeps an alert that's on to turn off while the price is cheap",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await page.route("**/api/chargers/prices?*", (route) =>
        route.fulfill({ json: { history: { ...history, current: 2, currentLevel: "lower" } } })
      );
      await fakePriceAlertsApi(page, {
        alerts: [{ chargerId: "eipa:1", chargerName: "Rondo station", channel: "email" }],
      });
      await page.goto("/");
      const prices = await priceSection(page);
      const toggle = prices.getByRole("button", { name: "Notify me when it's cheap" });
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await captureUi(page, testInfo, "the cheap price alert on while it's cheap");
    }
  );

  test("says the limit when it's reached", { tag: "@ui" }, async ({ page }, testInfo) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakePricesApi(page);
    await fakePriceAlertsApi(page, {
      alerts: [{ chargerId: "eipa:9", chargerName: "Elsewhere", channel: "email" }],
    });
    await page.goto("/");
    const prices = await priceSection(page);
    const toggle = prices.getByRole("button", { name: "Notify me when it's cheap" });
    await expect(toggle).toBeDisabled();
    await expect(prices.getByRole("status")).toHaveText(
      "You can have 1 price alert. Monthly sponsors can have up to 10."
    );
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await captureUi(page, testInfo, "the cheap price alert limit");
  });

  test(
    "says a monthly sponsor's limit when it's reached",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await fakePricesApi(page);
      await fakePriceAlertsApi(page, {
        limit: 10,
        alerts: Array.from({ length: 10 }, (_, index) => ({
          chargerId: `eipa:${index + 10}`,
          chargerName: `Elsewhere ${index}`,
          channel: "email",
        })),
      });
      await page.goto("/");
      const prices = await priceSection(page);
      await expect(
        prices.getByRole("button", { name: "Notify me when it's cheap" })
      ).toBeDisabled();
      await expect(prices.getByRole("status")).toHaveText("You can have up to 10 price alerts.");
      await captureUi(page, testInfo, "the cheap price alert sponsor limit");
    }
  );

  test("says when the alert can't be saved", { tag: "@ui" }, async ({ page }, testInfo) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakePricesApi(page);
    await fakePriceAlertsApi(page);
    await page.route("**/api/price-alerts/*", (route) => route.fulfill({ status: 500 }));
    await page.goto("/");
    const prices = await priceSection(page);
    const toggle = prices.getByRole("button", { name: "Notify me when it's cheap" });
    await toggle.click();
    await expect(prices.getByRole("status")).toHaveText("Could not save the price alert.");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await captureUi(page, testInfo, "the cheap price alert failed");
  });

  test("shows no price history for chargers without live prices", async ({ page }) => {
    await fakeAuthApi(page, { signedIn: true });
    const requests = await fakePricesApi(page);
    await page.goto("/");
    const details = await openCharger(page, "Station without prices");
    await expect(details).toBeVisible();
    await expect(details.getByRole("region", { name: "Price history" })).toBeHidden();
    // Only sources with live prices are asked.
    expect(requests).toHaveLength(0);
  });

  test("asks nothing signed out", async ({ page }) => {
    await fakeAuthApi(page);
    const requests = await fakePricesApi(page);
    await page.goto("/");
    const details = await openCharger(page, "Rondo station");
    await expect(details).toBeVisible();
    await expect(details.getByRole("region", { name: "Price history" })).toBeHidden();
    expect(requests).toHaveLength(0);
  });
});
