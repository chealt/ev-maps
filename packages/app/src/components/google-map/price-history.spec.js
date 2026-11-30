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
// memory: `limit` alerts at most; `pushKey` offers Web Push, `sms` SMS and
// `whatsapp` WhatsApp to the confirmed `phone`.
const fakePriceAlertsApi = async (
  page,
  { limit = 1, alerts = [], pushKey = null, sms = false, whatsapp = false, phone = null } = {}
) => {
  const saved = [...alerts];
  await page.route("**/api/price-alerts**", async (route) => {
    const request = route.request();
    const id = decodeURIComponent(new URL(request.url()).pathname.split("/")[3] ?? "");
    if (request.method() === "GET") {
      return route.fulfill({ json: { alerts: saved, limit, pushKey, sms, whatsapp, phone } });
    }
    if (request.method() === "DELETE") {
      saved.splice(
        saved.findIndex((alert) => alert.chargerId === id),
        1
      );
      return route.fulfill({ json: { removed: id } });
    }
    const index = saved.findIndex((alert) => alert.chargerId === id);
    if (index === -1 && saved.length >= limit) {
      return route.fulfill({ status: 409, json: { error: "Limit", limit } });
    }
    const alert = { chargerId: id, channel: "email", ...request.postDataJSON() };
    saved.splice(index === -1 ? saved.length : index, index === -1 ? 0 : 1, alert);
    return route.fulfill({ json: { saved: id, limit } });
  });
  return saved;
};

// The browser's Web Push, with the notification permission it answers:
// the service workers are blocked in the tests, so their registration is
// faked. Returns the subscriptions sent to the Worker.
const fakePush = async (page, permission = "granted") => {
  await page.addInitScript((permission) => {
    const subscription = {
      endpoint: "https://push.example/device",
      toJSON: () => ({
        endpoint: "https://push.example/device",
        keys: { p256dh: "BFakeP256dhKeyForTheTests", auth: "FakeAuthSecret12" },
      }),
    };
    Notification.requestPermission = async () => permission;
    Object.defineProperty(navigator.serviceWorker, "ready", {
      value: Promise.resolve({
        pushManager: { getSubscription: async () => null, subscribe: async () => subscription },
      }),
    });
  }, permission);
  const subscriptions = [];
  await page.route("**/api/push-subscriptions", (route) => {
    subscriptions.push(route.request().postDataJSON());
    return route.fulfill({ json: { saved: true } });
  });
  return subscriptions;
};

// The Worker's phone API (packages/worker/src/sms.js): the code is
// "123456". Returns the requests' bodies.
const fakePhoneApi = async (page) => {
  const requests = [];
  await page.route("**/api/phone", (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (route.request().method() === "POST" && body.code !== "123456") {
      return route.fulfill({ status: 400, json: { error: "Wrong code" } });
    }
    return route.fulfill({ json: body.code ? { phone: body.phone } : { sent: true } });
  });
  return requests;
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
      const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
      await expect(toggle).not.toBeChecked();
      // Without the Worker's VAPID key, email is the only channel.
      await expect(prices.getByRole("group", { name: "Notify by" })).toBeHidden();
      await captureUi(page, testInfo, "the cheap price alert off");
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect
        .poll(() => saved)
        .toEqual([
          { chargerId: "eipa:1", chargerName: "Rondo station", lang: "en", channel: "email" },
        ]);
      await captureUi(page, testInfo, "the cheap price alert on");
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await expect.poll(() => saved).toEqual([]);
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
      await expect(prices.getByRole("switch", { name: "Notify me when it's cheap" })).toBeHidden();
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
      const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
      await expect(toggle).toBeChecked();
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
    const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
    await expect(toggle).toBeDisabled();
    await expect(prices.getByRole("status")).toHaveText(
      "You can have 1 price alert. Monthly sponsors can have up to 10."
    );
    await expect(toggle).not.toBeChecked();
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
        prices.getByRole("switch", { name: "Notify me when it's cheap" })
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
    const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
    await toggle.click();
    await expect(prices.getByRole("status")).toHaveText("Could not save the price alert.");
    await expect(toggle).not.toBeChecked();
    await captureUi(page, testInfo, "the cheap price alert failed");
  });

  test("sets an alert by push notification", { tag: "@ui" }, async ({ page }, testInfo) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakePricesApi(page);
    const subscriptions = await fakePush(page);
    const saved = await fakePriceAlertsApi(page, { pushKey: "BPushKey" });
    await page.goto("/");
    const prices = await priceSection(page);
    const channels = prices.getByRole("group", { name: "Notify by" });
    await expect(channels.getByRole("radio", { name: "Email" })).toBeChecked();
    await captureUi(page, testInfo, "the cheap price alert's channels");
    await channels.getByText("Push notification").click();
    const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect
      .poll(() => saved)
      .toEqual([
        { chargerId: "eipa:1", chargerName: "Rondo station", lang: "en", channel: "push" },
      ]);
    expect(subscriptions).toEqual([
      {
        endpoint: "https://push.example/device",
        keys: { p256dh: "BFakeP256dhKeyForTheTests", auth: "FakeAuthSecret12" },
      },
    ]);
    await captureUi(page, testInfo, "the cheap price alert by push");
    // Back to email, the alert stays on.
    await channels.getByText("Email").click();
    await expect.poll(() => saved.map((alert) => alert.channel)).toEqual(["email"]);
    await expect(toggle).toBeChecked();
  });

  test(
    "sets an alert by SMS once the phone is confirmed",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await fakePricesApi(page);
      const phoneRequests = await fakePhoneApi(page);
      const saved = await fakePriceAlertsApi(page, { sms: true });
      await page.goto("/");
      const prices = await priceSection(page);
      const channels = prices.getByRole("group", { name: "Notify by" });
      await expect(channels.getByRole("radio", { name: "Push notification" })).toBeHidden();
      await channels.getByText("SMS").click();
      const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await prices.getByRole("textbox", { name: "Phone number" }).fill("+48 123 456 789");
      await captureUi(page, testInfo, "the cheap price alert's phone number");
      await prices.getByRole("button", { name: "Send code" }).click();
      await expect(prices.getByRole("status")).toHaveText("We texted a code to +48123456789.");
      const code = prices.getByRole("textbox", { name: "Code from the text" });
      await code.fill("000000");
      await prices.getByRole("button", { name: "Confirm" }).click();
      await expect(prices.getByRole("status")).toHaveText("That code isn't right, or it expired.");
      await captureUi(page, testInfo, "the cheap price alert's wrong code");
      expect(saved).toEqual([]);
      await code.fill("123456");
      await prices.getByRole("button", { name: "Confirm" }).click();
      await expect(toggle).toBeChecked();
      await expect(prices.getByRole("status")).toHaveText("Texts go to +48123456789.");
      expect(saved).toEqual([
        { chargerId: "eipa:1", chargerName: "Rondo station", lang: "en", channel: "sms" },
      ]);
      expect(phoneRequests).toEqual([
        { phone: "+48123456789" },
        { phone: "+48123456789", code: "000000" },
        { phone: "+48123456789", code: "123456" },
      ]);
      await captureUi(page, testInfo, "the cheap price alert by SMS");
    }
  );

  test(
    "sets an alert by WhatsApp, asking for the phone first",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeAuthApi(page, { signedIn: true });
      await fakePricesApi(page);
      const phoneRequests = await fakePhoneApi(page);
      const saved = await fakePriceAlertsApi(page, { whatsapp: true });
      await page.goto("/");
      const prices = await priceSection(page);
      const channels = prices.getByRole("group", { name: "Notify by" });
      await expect(channels.getByRole("radio", { name: "SMS" })).toBeHidden();
      await channels.getByText("WhatsApp").click();
      const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
      await toggle.click();
      await prices.getByRole("textbox", { name: "Phone number" }).fill("+48123456789");
      await prices.getByRole("button", { name: "Send code" }).click();
      await prices.getByRole("textbox", { name: "Code from the text" }).fill("123456");
      await prices.getByRole("button", { name: "Confirm" }).click();
      await expect(toggle).toBeChecked();
      await expect(prices.getByRole("status")).toHaveText("WhatsApp messages go to +48123456789.");
      expect(saved).toEqual([
        { chargerId: "eipa:1", chargerName: "Rondo station", lang: "en", channel: "whatsapp" },
      ]);
      expect(phoneRequests).toHaveLength(2);
      await captureUi(page, testInfo, "the cheap price alert by WhatsApp");
    }
  );

  test("uses the number confirmed for SMS for WhatsApp too", async ({ page }) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakePricesApi(page);
    const saved = await fakePriceAlertsApi(page, {
      sms: true,
      whatsapp: true,
      phone: "+48123456789",
    });
    await page.goto("/");
    const prices = await priceSection(page);
    await prices.getByRole("group", { name: "Notify by" }).getByText("WhatsApp").click();
    const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(prices.getByRole("textbox", { name: "Phone number" })).toBeHidden();
    await expect(prices.getByRole("status")).toHaveText("WhatsApp messages go to +48123456789.");
    expect(saved.map((alert) => alert.channel)).toEqual(["whatsapp"]);
  });

  test("says when notifications are blocked", { tag: "@ui" }, async ({ page }, testInfo) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakePricesApi(page);
    await fakePush(page, "denied");
    const saved = await fakePriceAlertsApi(page, { pushKey: "BPushKey" });
    await page.goto("/");
    const prices = await priceSection(page);
    await prices.getByRole("group", { name: "Notify by" }).getByText("Push notification").click();
    const toggle = prices.getByRole("switch", { name: "Notify me when it's cheap" });
    await toggle.click();
    await expect(prices.getByRole("status")).toHaveText(
      "Notifications are blocked for this site in your browser."
    );
    await expect(toggle).not.toBeChecked();
    expect(saved).toEqual([]);
    await captureUi(page, testInfo, "the cheap price alert's push blocked");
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
