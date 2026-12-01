import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { CHARGERS_PAGE, fakePageData } from "@ev-maps/e2e/fixtures/page-data.js";

const GRACE = { id: "user-2", name: "Grace Hopper", email: "grace@chealt.com", image: null };

// As the Worker's searchChargers (packages/worker/src/charger-admin.js): a
// merged charger once, with its name from the duplicate that has one (#534).
const CHARGERS = [
  {
    id: "eipa:95424",
    ids: ["eipa:95424", "osm:way/1465662019"],
    sources: ["eipa", "osm"],
    name: "EKOEN CH Reduta",
    operator: "EKOEN",
    address: "ul. Reduta 1",
    location: { lat: 50.06, lng: 19.94 },
  },
];
const pageData = (url) => {
  const query = url.searchParams.get("q");
  return {
    data: { query, chargers: query && /reduta|ekoen/i.test(query) ? CHARGERS : [] },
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
    "admin finds a charger by its name and opens it",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakePageData(page, CHARGERS_PAGE, pageData);
      await page.goto("/en/admin/");
      await page.getByRole("link", { name: "Chargers", exact: true }).click();
      await expect(page.getByRole("heading", { level: 2, name: "Chargers" })).toBeVisible();
      await expect(
        page.getByText("Find a charger by its ID, name, operator or address.")
      ).toBeVisible();

      await page
        .getByRole("searchbox", { name: "Charger ID, name, operator or address" })
        .fill("Reduta");
      await page.getByRole("button", { name: "Search" }).click();
      await expect(page).toHaveURL(/\/en\/admin\/chargers\/\?q=Reduta$/);
      await expect(page.getByText("Chargers matching “Reduta”: 1")).toBeVisible();
      const row = page.getByRole("row", { name: /EKOEN CH Reduta/ });
      await expect(row).toContainText("eipa:95424, osm:way/1465662019");
      await expect(row).toContainText("ul. Reduta 1");
      await captureUi(page, testInfo, "admin searching the chargers");

      await expect(row.getByRole("link", { name: "EKOEN CH Reduta" })).toHaveAttribute(
        "href",
        "/en/admin/chargers/charger/?id=eipa%3A95424"
      );
    }
  );

  test("says when no charger matches", async ({ page }) => {
    await fakePageData(page, CHARGERS_PAGE, pageData);
    await page.goto("/en/admin/chargers/?q=nothing");
    await expect(page.getByText("No chargers match “nothing”.")).toBeVisible();
  });

  test("says when the chargers couldn't be loaded", async ({ page }) => {
    await fakePageData(page, CHARGERS_PAGE, { failed: true });
    await page.goto("/en/admin/chargers/?q=Reduta");
    await expect(page.getByText("The chargers couldn't be loaded. Try again.")).toBeVisible();
  });
});
