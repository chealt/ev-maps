import { expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";

// A charger's link (#590), as the admin's charger page builds it: the map
// opens on the charger, with its details. The query's cases are unit tested
// (charger-url.test.js); this checks the map reads it.
const linked = {
  id: "ocm:590",
  source: "ocm",
  name: "Linked charger",
  location: { lat: 47.4979, lng: 19.0402 },
  address: "",
  maxPowerKw: 50,
  connectors: [{ type: "ccs2", powerKw: 50, quantity: 1 }],
};

test.describe("map", () => {
  test("a charger's link opens the map on it, with its details", async ({ page }) => {
    await fakeGoogleMaps(page);
    await fakeAuthApi(page);
    await fakeChargersApi(page, { chargers: [linked] });

    await page.goto("/en/?charger=ocm%3A590&lat=47.49790&lng=19.04020");

    await expect(page.getByRole("complementary", { name: "Linked charger" })).toBeVisible();
    const center = await page.evaluate(() => window.__fakeMap.getCenter().toJSON());
    expect(center.lat).toBeCloseTo(47.4979, 3);
    expect(center.lng).toBeCloseTo(19.0402, 3);
    // The query is dropped, so a reload starts where the user left the map.
    await expect(page).toHaveURL(/\/en\/$/);
  });
});
