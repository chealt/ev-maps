import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi, fakeRouteChargersApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";

test.describe("routes", () => {
  test.beforeEach(async ({ page }) => {
    await fakeGoogleMaps(page);
    await fakeAuthApi(page, { signedIn: true });
    await fakeChargersApi(page);
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText("2 EV chargers found");
  });

  // On a phone: the dialog sits in the map's toolbar, whose button styles
  // stay off its close button and actions (#337).
  test(
    "searches for a place and moves the map there",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole("button", { name: "Search" }).click();
      const dialog = page.getByRole("dialog", { name: "Search" });
      const showButton = dialog.getByRole("button", { name: "Show on map" });
      await expect(showButton).toBeDisabled();

      await dialog.getByRole("combobox", { name: "Search" }).fill("Buda");
      await expect(dialog.getByRole("option", { name: "Budapest, Hungary" })).toBeVisible();
      await captureUi(page, testInfo, "place suggestions dropdown");
      await dialog.getByRole("option", { name: "Budapest, Hungary" }).click();
      await expect(showButton).toBeEnabled();
      await captureUi(page, testInfo, "search dialog");

      await showButton.click();
      await expect(dialog).toBeHidden();
      const center = await page.evaluate(() => window.__fakeMap?.getCenter().toJSON());
      expect(center).toEqual({ lat: 47.4979, lng: 19.0402 });
    }
  );

  test("searches for a place and adds it as the route's destination", async ({ page }) => {
    await fakeRouteChargersApi(page);
    await page.getByRole("button", { name: "Search" }).click();
    const dialog = page.getByRole("dialog", { name: "Search" });

    await dialog.getByRole("combobox", { name: "Search" }).fill("Vie");
    await dialog.getByRole("option", { name: "Vienna, Austria" }).click();
    await dialog.getByRole("button", { name: "Navigate" }).click();

    await expect(dialog).toBeHidden();
    const planner = page.getByRole("dialog", { name: "Plan a route" });
    await expect(planner).toBeVisible();
    await expect(planner.getByRole("combobox", { name: "To" })).toHaveValue("Vienna, Austria");

    await planner.getByRole("combobox", { name: "From" }).fill("Buda");
    await planner.getByRole("option", { name: "Budapest, Hungary" }).click();
    await planner.getByRole("button", { name: "Show route" }).click();
    await expect(page.getByRole("status")).toHaveText("2 EV chargers along the route");
  });
});
