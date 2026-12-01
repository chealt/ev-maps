import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { PRICE_ALERTS_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

const GRACE = { id: "user-2", name: "Grace Hopper", email: "grace@chealt.com", image: null };
const HOUR = 60 * 60 * 1000;
const LAST_RUN = Date.UTC(2026, 10, 30, 11);

// As the Worker's listAdminPriceAlerts (packages/worker/src/price-alerts.js).
const alerts = {
  total: 2,
  byChannel: { email: 1, push: 1 },
  users: 1,
  notifiedToday: 1,
  alerts: [
    {
      email: "ada@example.com",
      chargerId: "eipa:1",
      chargerName: "Rondo ONZ",
      channel: "push",
      lang: "pl",
      createdAt: LAST_RUN - 24 * HOUR,
      notifiedAt: null,
    },
    {
      email: "ada@example.com",
      chargerId: "eipa:2",
      chargerName: null,
      channel: "email",
      lang: "en",
      createdAt: LAST_RUN - 48 * HOUR,
      notifiedAt: LAST_RUN,
    },
  ],
};

test.describe("admin", () => {
  test.beforeEach(async ({ page }) => {
    await fakeAuthApi(page, { signedIn: true, user: GRACE });
    await page.route("**/api/admin/me", (route) =>
      route.fulfill({ json: { admin: true, email: GRACE.email } })
    );
  });

  test(
    "admin sees who set price alerts, on which charger and channel",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, PRICE_ALERTS_PAGE, { data: alerts });
      await page.goto("/en/admin/chargers/alerts/");

      const section = page.getByRole("region", { name: "Price alerts" });
      await expect(section.getByText("Users with alerts")).toBeVisible();
      await expect(section.getByText("Notifications sent today")).toBeVisible();
      const push = section.getByRole("row", { name: /Rondo ONZ/ });
      await expect(push).toContainText("ada@example.com");
      await expect(push).toContainText("Push");
      await expect(push).toContainText("Never");
      await expect(section.getByRole("row", { name: /eipa:2/ })).toContainText("Email");
      await captureUi(page, testInfo, "admin viewing the price alerts");

      await expect(section.getByRole("link", { name: "Rondo ONZ" })).toHaveAttribute(
        "href",
        "/en/admin/chargers/charger/?id=eipa%3A1&tab=alerts"
      );
    }
  );

  test("says when there are no price alerts", async ({ page }) => {
    await fakePageData(page, PRICE_ALERTS_PAGE, { data: { ...alerts, alerts: [] } });
    await page.goto("/en/admin/chargers/alerts/");
    await expect(page.getByText("No price alerts yet.")).toBeVisible();
  });

  test("says when the alerts couldn't be loaded", async ({ page }) => {
    await fakePageData(page, PRICE_ALERTS_PAGE, { failed: true });
    await page.goto("/en/admin/chargers/alerts/");
    await expect(page.getByText("The price history couldn't be loaded. Try again.")).toBeVisible();
  });

  test("is a page of its own in the Prices section", async ({ page }) => {
    await fakePageData(page, PRICE_ALERTS_PAGE, { data: alerts });
    await page.goto("/en/admin/chargers/alerts/");
    await expect(page.getByRole("link", { name: "Price alerts" })).toHaveAttribute(
      "aria-current",
      "page"
    );
  });
});
