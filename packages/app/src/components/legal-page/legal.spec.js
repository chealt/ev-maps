import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";

test.describe("legal", () => {
  test(
    "has a privacy policy and terms of use in every language, with the terms Google requires",
    { tag: "@performance" },
    async ({ page }) => {
      for (const { path, heading, updated } of [
        {
          path: "/pl/privacy/",
          heading: "Polityka prywatności",
          updated: /^Ostatnia aktualizacja:/,
        },
        { path: "/pl/terms/", heading: "Regulamin", updated: /^Ostatnia aktualizacja:/ },
        { path: "/hu/privacy/", heading: "Adatvédelmi tájékoztató", updated: /^Utolsó frissítés:/ },
        { path: "/hu/terms/", heading: "Felhasználási feltételek", updated: /^Utolsó frissítés:/ },
        {
          path: "/en/privacy/",
          heading: "Privacy policy",
          updated: "Last updated: November 29, 2026",
        },
        { path: "/en/terms/", heading: "Terms of use", updated: "Last updated: November 21, 2026" },
      ]) {
        await page.goto(path);
        await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
        await expect(page.getByText(updated)).toBeVisible();
      }

      // The English terms, last: what Google requires for its maps.
      await expect(
        page.getByRole("link", { name: "Google Maps/Google Earth Additional Terms of Service" })
      ).toHaveAttribute("href", "https://maps.google.com/help/terms_maps/");
      await expect(
        page.getByRole("heading", { name: "No crawling, scraping or AI use" })
      ).toBeVisible();
    }
  );

  test(
    "shows a legal page with a link back to the map",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await page.goto("/en/terms/");
      await expect(page.getByRole("heading", { level: 1, name: "Terms of use" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Back to the map" })).toHaveAttribute(
        "href",
        "/en/"
      );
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
