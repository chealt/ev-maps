import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { CHARGER_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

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
// As the Worker's adminCharger (packages/worker/src/charger-admin.js): EIPA's
// record has no name, its OpenStreetMap duplicate gives it one (#534).
const pageData = (url) => {
  const chargerId = url.searchParams.get("id");
  const known = chargerId === "eipa:1";
  return {
    data: {
      chargerId,
      charger: known
        ? {
            id: "eipa:1",
            ids: ["eipa:1", "osm:way/2"],
            sources: ["eipa", "osm"],
            name: "EKOEN CH Reduta",
            operator: "EKOEN",
            address: "ul. Reduta 1",
            location: { lat: 50.06, lng: 19.94 },
            status: "operational",
            maxPowerKw: 50,
            numberOfPoints: 2,
          }
        : null,
      prices: {
        chargerId,
        chargerName: known ? "EKOEN CH Reduta" : null,
        charger: known ? history : null,
        users: {
          favorites: 7,
          alerts: 3,
          byChannel: known ? { email: 2, push: 2 } : {},
        },
      },
      reports: { reports: [] },
      unavailability: {
        chargers: known
          ? [
              {
                chargerId: "eipa:1",
                chargerName: "EKOEN CH Reduta",
                currentStatus: "operational",
                reporters: 2,
                withPhoto: 0,
                lastReportedAt: LAST_RUN,
                flags: [
                  { id: 1, userEmail: "ada@example.com", createdAt: LAST_RUN, photoUrl: null },
                  { id: 2, userEmail: "alan@example.com", createdAt: LAST_RUN, photoUrl: null },
                ],
              },
            ]
          : [],
      },
      alerts: {
        total: known ? 1 : 0,
        byChannel: { email: known ? 1 : 0, push: 0 },
        users: known ? 1 : 0,
        notifiedToday: 0,
        alerts: known
          ? [
              {
                email: "ada@example.com",
                chargerId: "osm:way/2",
                chargerName: "EKOEN CH Reduta",
                channel: "email",
                lang: "pl",
                createdAt: LAST_RUN,
                notifiedAt: null,
              },
            ]
          : [],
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
    "admin sees a charger as the map shows it, its data a tab at a time",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, CHARGER_PAGE, pageData);
      await page.goto("/en/admin/chargers/charger/?id=eipa%3A1");

      await expect(page.getByRole("heading", { level: 2, name: "EKOEN CH Reduta" })).toBeVisible();
      await expect(page.getByText("eipa:1", { exact: true })).toBeVisible();
      await expect(page.getByText("osm:way/2", { exact: true })).toBeVisible();
      await expect(page.getByText("ul. Reduta 1")).toBeVisible();
      await expect(page.getByRole("link", { name: "Open on EV Maps" })).toHaveAttribute(
        "href",
        "/en/?charger=eipa%3A1&lat=50.06000&lng=19.94000"
      );
      const tabs = page.getByRole("navigation", { name: "The charger's data" });
      await expect(tabs.getByRole("link")).toHaveText([
        /Prices\s*2/,
        /Reports\s*0/,
        /Unavailability\s*2/,
        /Price alerts\s*1/,
      ]);
      await expect(tabs.getByRole("link", { name: /Prices/ })).toHaveAttribute(
        "aria-current",
        "page"
      );

      const users = page.getByRole("region", { name: "Users" });
      await expect(users.getByText("Favorited by")).toBeVisible();
      await expect(users.getByText("7", { exact: true })).toBeVisible();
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
      await captureUi(page, testInfo, "admin viewing a charger's price history");

      await tabs.getByRole("link", { name: /Unavailability/ }).click();
      await expect(page).toHaveURL(/\?id=eipa%3A1&tab=unavailability$/);
      await expect(page.getByText("2 people · 0 photos")).toBeVisible();
      await expect(page.getByText(/Reported by alan@example\.com/)).toBeVisible();
      await captureUi(page, testInfo, "admin viewing a charger's unavailability flags");

      await tabs.getByRole("link", { name: /Price alerts/ }).click();
      await expect(page.getByRole("row", { name: /ada@example\.com/ })).toContainText(
        "EKOEN CH Reduta"
      );

      await tabs.getByRole("link", { name: /Reports/ }).click();
      await expect(page.getByText("No reported changes found.")).toBeVisible();

      await page.getByRole("link", { name: "All chargers" }).click();
      await expect(page).toHaveURL(/\/en\/admin\/chargers\/$/);
    }
  );

  test("says when a charger is gone and has no price history", async ({ page }) => {
    await fakePageData(page, CHARGER_PAGE, pageData);
    await page.goto("/en/admin/chargers/charger/?id=ocm%3A9");
    await expect(page.getByRole("heading", { level: 2, name: "ocm:9" })).toBeVisible();
    await expect(page.getByText("No source lists this charger now")).toBeVisible();
    await expect(page.getByText("No price history for ocm:9.")).toBeVisible();
  });

  test(
    "admin sees the details of a charger without a name (#584)",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, CHARGER_PAGE, (url) => {
        const { data } = pageData(url);
        return {
          data: {
            ...data,
            chargerId: "osm:node/584",
            charger: {
              id: "osm:node/584",
              ids: ["osm:node/584"],
              sources: ["osm"],
              name: null,
              operator: null,
              address: null,
              location: { lat: 47.5, lng: 19.05 },
              status: null,
              maxPowerKw: 22,
              numberOfPoints: 2,
              access: "private",
              usageCost: null,
              free: true,
              connectors: [{ type: "type2", powerKw: 22, quantity: 2 }],
            },
          },
        };
      });
      await page.goto("/en/admin/chargers/charger/?id=osm%3Anode%2F584");

      await expect(page.getByRole("heading", { level: 2, name: "Unnamed charger" })).toBeVisible();
      await expect(page.getByText("osm:node/584", { exact: true })).toBeVisible();
      await expect(page.getByText("Type 2 22 kW × 2")).toBeVisible();
      await expect(page.getByText("Private", { exact: true })).toBeVisible();
      await expect(page.getByText("Free", { exact: true })).toBeVisible();
      await captureUi(page, testInfo, "admin viewing a charger without a name");
    }
  );

  test("says when the charger couldn't be loaded", async ({ page }) => {
    await fakePageData(page, CHARGER_PAGE, { failed: true });
    await page.goto("/en/admin/chargers/charger/?id=eipa%3A1");
    await expect(page.getByText("The chargers couldn't be loaded. Try again.")).toBeVisible();
  });
});
