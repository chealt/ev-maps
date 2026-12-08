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
  const query = url.searchParams.get("q") || null;
  const filters = {
    country: url.searchParams.get("country") || null,
    power: url.searchParams.get("power") || null,
    connector: url.searchParams.get("connector") || null,
    nearby: url.searchParams.get("nearby") || null,
    operator: url.searchParams.get("operator") || null,
  };
  const matches =
    (!query || /reduta|ekoen/i.test(query)) &&
    [null, "PL"].includes(filters.country) &&
    [null, "50-150"].includes(filters.power) &&
    [null, "ccs"].includes(filters.connector) &&
    (query || Object.values(filters).some(Boolean));
  return { data: { query, filters, countries: ["DE", "PL"], chargers: matches ? CHARGERS : [] } };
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
      await expect(page).toHaveURL(/\/en\/admin\/chargers\/\?q=Reduta&/);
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

  test("filters the chargers as the map does", async ({ page }) => {
    await fakePageData(page, CHARGERS_PAGE, pageData);
    await page.goto("/en/admin/chargers/");
    const search = page.getByRole("search", { name: "Search" });
    const country = search.getByRole("combobox", { name: "Country" });
    await country.fill("Pol");
    await search.getByRole("option", { name: /Poland/ }).click();
    await search.getByLabel("Charging power").selectOption("50-150");
    await search.getByLabel("Connectors").selectOption("ccs");
    await search.getByRole("combobox", { name: "Nearby" }).selectOption("coffee");
    await search.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/country=PL&power=50-150&connector=ccs&nearby=coffee/);
    await expect(page.getByText("Chargers matching: 1")).toBeVisible();
    await expect(page.getByRole("link", { name: "EKOEN CH Reduta" })).toBeVisible();
    await expect(country).toHaveValue("Poland");
    await expect(search.getByLabel("Charging power")).toHaveValue("50-150");

    await country.fill("Ger");
    await search.getByRole("option", { name: /Germany/ }).click();
    await search.getByRole("button", { name: "Search" }).click();
    await expect(page.getByText("No chargers match these filters.")).toBeVisible();

    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/en\/admin\/chargers\/$/);
  });

  test("pages through many matches", { tag: "@ui" }, async ({ page }, testInfo) => {
    // 120 matches, 50 to a page, as the Worker's searchChargers (#582).
    await fakePageData(page, CHARGERS_PAGE, (url) => {
      const number = Number(url.searchParams.get("page") ?? 1);
      return {
        data: {
          query: "EKOEN",
          filters: {},
          countries: ["PL"],
          chargers: [{ ...CHARGERS[0], name: `EKOEN page ${number}` }],
          total: 120,
          page: number,
          pages: 3,
        },
      };
    });
    await page.goto("/en/admin/chargers/?q=EKOEN");
    await expect(page.getByText("Chargers matching “EKOEN”: 120")).toBeVisible();
    const pager = page.getByRole("navigation", { name: "Pages" });
    await expect(pager).toContainText("Page 1 of 3");
    await captureUi(page, testInfo, "admin paging through the chargers");

    await pager.getByRole("link", { name: "Next" }).click();
    await expect(page).toHaveURL(/\?q=EKOEN&page=2$/);
    await expect(page.getByRole("link", { name: "EKOEN page 2" })).toBeVisible();
    await pager.getByRole("link", { name: "Previous" }).click();
    await expect(page).toHaveURL(/\?q=EKOEN$/);
    await expect(page.getByRole("link", { name: "EKOEN page 1" })).toBeVisible();
  });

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
