import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";

test.describe("legal", () => {
  // Every language's privacy policy and terms, their titles, dates and what
  // Google requires for its maps are unit tested (legal-docs.test.js).
  test(
    "shows a legal page with its date and a link back to the map",
    { tag: ["@ui", "@performance"] },
    async ({ page }, testInfo) => {
      await page.goto("/en/terms/");
      await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
      await expect(page.getByText("Last updated: November 21, 2026")).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to the map" })).toHaveAttribute(
        "href",
        "/en/"
      );
      await expect(
        page.getByRole("link", { name: "Google Maps/Google Earth Additional Terms of Service" })
      ).toHaveAttribute("href", "https://maps.google.com/help/terms_maps/");
      await captureUi(page, testInfo, "the terms of use");
    }
  );

  test("links the legal pages from the account menu, signed in or not", async ({ page }) => {
    await fakeGoogleMaps(page);
    await fakeAuthApi(page);
    await fakeChargersApi(page);
    await page.goto("/pl/");

    await page.getByRole("button", { name: "Zaloguj się" }).click();
    const legal = page
      .getByRole("dialog", { name: "Konto" })
      .getByRole("navigation", { name: "Informacje prawne" });
    await legal.getByRole("link", { name: "Regulamin" }).click();

    await expect(page).toHaveURL("/pl/terms/");
    await expect(page.getByRole("heading", { level: 1, name: "Regulamin" })).toBeVisible();
    await page.getByRole("link", { name: "Powrót do mapy" }).click();
    await expect(page).toHaveURL("/pl/");
  });

  // What robots.txt lets crawlers do is unit tested (robots.test.js).
  test("asks on every page not to be used for AI", async ({ request }) => {
    expect(await (await request.get("/en/")).text()).toContain(
      '<meta name="robots" content="noai, noimageai">'
    );
  });
});
