import { captureUi, expect, test } from "@ev-maps/e2e/test.js";
import { fakeAuthApi } from "@ev-maps/e2e/fixtures/auth-api.js";
import { fakeChargersApi } from "@ev-maps/e2e/fixtures/chargers-api.js";
import { fakeGoogleMaps } from "@ev-maps/e2e/fixtures/google.js";
import { fakeSettingsApi } from "@ev-maps/e2e/fixtures/settings-api.js";

// Far enough apart that they aren't clustered at the default zoom.
const charger = (id, name, [lat, lng], operator) => ({
  id: `ocm:${id}`,
  source: "ocm",
  name,
  operator,
  location: { lat, lng },
  address: "",
  maxPowerKw: 50,
  connectors: [{ type: "ccs2", powerKw: 50, quantity: 1 }],
});

const chargers = [
  charger(1, "Ionity North", [40.71, -74.0], "Ionity"),
  charger(2, "Ionity South", [40.75, -73.95], "Ionity"),
  charger(3, "Tesla Mall", [40.79, -74.02], "Tesla"),
  charger(4, "Mystery post", [40.68, -74.05], undefined),
];

const openFilters = async (page) => {
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  return page.getByRole("dialog", { name: "Filters" });
};

test.describe("filters", () => {
  test.beforeEach(async ({ page }) => {
    await fakeGoogleMaps(page);
    await fakeAuthApi(page);
    await fakeChargersApi(page, { chargers });
  });

  test(
    "the operator in a charger's details lists the operator's chargers",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await page.goto("/");
      await expect(page.getByRole("status")).toHaveText("4 EV chargers found");
      const map = page.getByRole("region", { name: "EV charging station map" });
      await map.getByRole("button", { name: "Ionity North" }).click();
      const details = page.getByRole("complementary", { name: "Ionity North" });
      await expect(details.getByText("Operator: Ionity")).toBeVisible();

      await details.getByRole("button", { name: "Show the chargers by Ionity" }).click();
      const list = page.getByRole("dialog", { name: "2 EV chargers by Ionity" });
      await expect(list.getByRole("listitem")).toHaveCount(2);
      await expect(list.getByRole("button", { name: /Ionity North/ })).toBeVisible();
      await captureUi(page, testInfo, "an operator's chargers");

      // One of them opens its details.
      await list.getByRole("button", { name: /Ionity South/ }).click();
      await expect(list).toBeHidden();
      await expect(page.getByRole("complementary", { name: "Ionity South" })).toBeVisible();
    }
  );

  // Which chargers an operator turned off hides is unit tested in
  // charger-index.test.js.
  test("lists the operators, hides those turned off, shows them again, and keeps them in the account", async ({
    page,
  }) => {
    await fakeAuthApi(page, { signedIn: true });
    const saves = await fakeSettingsApi(page);
    await page.goto("/");
    await expect(page.getByRole("status")).toHaveText("4 EV chargers found");
    let dialog = await openFilters(page);
    const operators = dialog.getByRole("group", { name: "Operator" });

    // All of them, ticked. Which operators the list holds, in which order and
    // with which counts, is unit tested (charger-index.test.js's countOperators).
    await expect(operators.getByRole("checkbox", { name: "Ionity" })).toBeChecked();
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeChecked();
    await expect(operators.getByRole("checkbox", { name: "Unknown operator" })).toBeChecked();
    await expect(operators.getByRole("checkbox", { checked: false })).toHaveCount(0);
    await expect(operators.getByRole("button", { name: "Show all" })).toBeHidden();

    // Show all, or Clear filters, ticks them again.
    await operators.getByRole("checkbox", { name: "Tesla" }).uncheck();
    await operators.getByRole("button", { name: "Show all" }).click();
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeChecked();
    await operators.getByRole("checkbox", { name: "Tesla" }).uncheck();
    await dialog.getByRole("button", { name: "Clear filters" }).click();
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeChecked();
    await expect(page.getByRole("status")).toHaveText("4 EV chargers found");

    await operators.getByRole("checkbox", { name: "Ionity" }).uncheck();
    await operators.getByRole("checkbox", { name: "Unknown operator" }).uncheck();
    await expect(page.getByRole("status")).toHaveText("1 of 4 EV chargers match the filters");
    await dialog.getByRole("button", { name: "Done" }).click();
    // The operator filter counts once.
    await expect(
      page.getByRole("button", { name: "Filters", exact: true })
    ).toHaveAccessibleDescription("1 filter on");
    const map = page.getByRole("region", { name: "EV charging station map" });
    await expect(map.getByRole("button", { name: "Tesla Mall" })).toBeVisible();
    await expect(map.getByRole("button", { name: "Ionity North" })).toBeHidden();

    await expect
      .poll(() => [...(saves.at(-1)?.filters.excludedOperators ?? [])].sort())
      .toEqual(["", "Ionity"]);
    await page.reload();
    await expect(page.getByRole("status")).toHaveText("1 of 4 EV chargers match the filters");
    dialog = await openFilters(page);
    await expect(dialog.getByRole("checkbox", { name: "Ionity" })).not.toBeChecked();
  });

  test("keeps listed the operators turned off elsewhere, and those the other filters leave none of", async ({
    page,
  }) => {
    await fakeAuthApi(page, { signedIn: true });
    await fakeSettingsApi(page, {
      filters: { excludedOperators: ["Shell Recharge"], updatedAt: Date.now() },
    });
    // Tesla's only charger here has no CCS connector.
    await fakeChargersApi(page, {
      chargers: [
        ...chargers.filter((item) => item.operator !== "Tesla"),
        {
          ...charger(3, "Tesla Mall", [40.79, -74.02], "Tesla"),
          connectors: [{ type: "chademo", powerKw: 50, quantity: 1 }],
        },
      ],
    });
    await page.goto("/");
    const dialog = await openFilters(page);
    const operators = dialog.getByRole("group", { name: "Operator" });

    // Turned off on another device, though not on this map: listed, to turn
    // back on.
    const shell = operators.getByRole("checkbox", { name: "Shell Recharge" });
    await expect(shell).not.toBeChecked();
    await shell.check();
    await expect(operators.getByRole("button", { name: "Show all" })).toBeHidden();

    // None left by the other filters: still listed, so the list doesn't jump,
    // but not to pick.
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeEnabled();
    await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeEnabled();
    await dialog.getByRole("button", { name: "CCS" }).click();
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeDisabled();
    await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeDisabled();
    await expect(operators.getByRole("checkbox", { name: "Ionity" })).toBeEnabled();
    await dialog.getByRole("button", { name: "CCS" }).click();
    await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeEnabled();
    await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeEnabled();
  });

  test(
    "selects a single operator with Only and switches between them",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await page.goto("/");
      await expect(page.getByRole("status")).toHaveText("4 EV chargers found");
      const dialog = await openFilters(page);
      const operators = dialog.getByRole("group", { name: "Operator" });

      await operators.getByRole("button", { name: "Only Ionity" }).click();
      await expect(operators.getByRole("checkbox", { name: "Ionity" })).toBeChecked();
      await expect(operators.getByRole("checkbox", { name: "Tesla" })).not.toBeChecked();
      await expect(operators.getByRole("checkbox", { name: "Unknown operator" })).not.toBeChecked();
      await expect(operators.getByRole("button", { name: "Only Ionity" })).toBeDisabled();
      await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeEnabled();
      await expect(operators.getByRole("button", { name: "Show all" })).toBeVisible();
      await expect(page.getByRole("status")).toHaveText("2 of 4 EV chargers match the filters");
      // A click's scroll depends on its retries; the capture's shouldn't.
      await operators.evaluate((group) => group.scrollIntoView({ block: "center" }));
      await captureUi(page, testInfo, "single operator selected");

      // Switching directly to another operator with Only.
      await operators.getByRole("button", { name: "Only Tesla" }).click();
      await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeChecked();
      await expect(operators.getByRole("checkbox", { name: "Ionity" })).not.toBeChecked();
      await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeDisabled();
      await expect(operators.getByRole("button", { name: "Only Ionity" })).toBeEnabled();
      await expect(page.getByRole("status")).toHaveText("1 of 4 EV chargers match the filters");

      // Show all brings every operator back.
      await operators.getByRole("button", { name: "Show all" }).click();
      await expect(operators.getByRole("checkbox", { checked: false })).toHaveCount(0);
      await expect(operators.getByRole("button", { name: "Only Tesla" })).toBeEnabled();
      await expect(page.getByRole("status")).toHaveText("4 EV chargers found");
    }
  );

  test(
    "sorts operators alphabetically, filters them while searching, and clears the search",
    { tag: "@ui" },
    async ({ page }, testInfo) => {
      await fakeChargersApi(page, {
        chargers: [
          charger(1, "Tesla North", [40.71, -74.0], "Tesla"),
          charger(2, "Tesla South", [40.75, -73.95], "Tesla"),
          charger(3, "Ionity Mall", [40.79, -74.02], "Ionity"),
          charger(4, "Allego Plaza", [40.68, -74.05], "Allego"),
          charger(5, "Mystery post", [40.66, -74.08], undefined),
        ],
      });
      await page.goto("/");
      await expect(page.getByRole("status")).toHaveText("5 EV chargers found");
      const dialog = await openFilters(page);
      const operators = dialog.getByRole("group", { name: "Operator" });

      // Alphabetical regardless of charger count, unknown operator last, is
      // unit tested (charger-index.test.js's countOperators).
      await expect(operators.getByRole("checkbox", { name: "Allego" })).toBeVisible();
      await expect(operators.getByRole("checkbox", { name: "Ionity" })).toBeVisible();
      await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeVisible();
      await expect(operators.getByRole("checkbox", { name: "Unknown operator" })).toBeVisible();

      const search = operators.getByRole("textbox", { name: "Search operators" });
      const clear = operators.getByRole("button", { name: "Clear operator search" });
      await expect(clear).toBeHidden();

      // Typing hides non-matching operators and reveals the clear button.
      await search.fill("tes");
      await expect(clear).toBeVisible();
      await expect(operators.getByRole("checkbox", { name: "Tesla" })).toBeVisible();
      await expect(operators.getByRole("checkbox", { name: "Ionity" })).toBeHidden();
      await expect(operators.getByRole("checkbox", { name: "Allego" })).toBeHidden();
      await expect(operators.getByRole("checkbox", { name: "Unknown operator" })).toBeHidden();
      await expect(operators.getByText("No matching operators.")).toBeHidden();
      await captureUi(page, testInfo, "searching operators");

      // A query with no matches hides all items and shows the empty message.
      await search.fill("nonexistent");
      await expect(operators.getByRole("checkbox")).toHaveCount(0);
      await expect(operators.getByText("No matching operators.")).toBeVisible();

      // Clicking the clear button restores the full list and keeps focus in the field.
      await clear.click();
      await expect(search).toHaveValue("");
      await expect(search).toBeFocused();
      await expect(clear).toBeHidden();
      await expect(operators.getByText("No matching operators.")).toBeHidden();
      await expect(operators.getByRole("checkbox")).toHaveCount(4);
    }
  );
});
