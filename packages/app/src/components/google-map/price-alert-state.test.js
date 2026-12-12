import { describe, expect, test } from "bun:test";
import { chosenChannel, isAtLimit, isCheap } from "./price-alert-state.js";

// The panel that shows it all, and the Worker that keeps the alerts, are
// checked end to end (price-history.spec.js); these are its rules.

describe("isCheap", () => {
  const history = (current, min, max) => ({ current, min, max });

  test("the price now at the top 10% of the range above the lowest", () => {
    expect(isCheap(history(2, 2, 3))).toBe(true);
    expect(isCheap(history(2.1, 2, 3))).toBe(true);
    expect(isCheap(history(2.1001, 2, 3))).toBe(false);
    expect(isCheap(history(3, 2, 3))).toBe(false);
  });

  test("never a steady price, even a low one", () => {
    expect(isCheap(history(2.5, 2.5, 2.5))).toBe(false);
    expect(isCheap(history(0, 0, 0))).toBe(false);
  });

  test("never without a price now", () => {
    expect(isCheap(history(null, 2, 3))).toBe(false);
  });
});

describe("isAtLimit", () => {
  test("at the limit, when setting another", () => {
    expect(isAtLimit({ limit: 1, alerts: [{}], on: false })).toBe(true);
    expect(isAtLimit({ limit: 10, alerts: Array(10).fill({}), on: false })).toBe(true);
    expect(isAtLimit({ limit: 10, alerts: Array(9).fill({}), on: false })).toBe(false);
  });

  test("not when the alert is on: it can be turned off", () => {
    expect(isAtLimit({ limit: 1, alerts: [{}], on: true })).toBe(false);
  });

  test("not without a limit", () => {
    expect(isAtLimit({ limit: null, alerts: Array(50).fill({}), on: false })).toBe(false);
  });
});

describe("chosenChannel", () => {
  const both = { email: true, push: true };

  test("the alert's own channel, whatever was chosen last", () => {
    expect(chosenChannel({ alertChannel: "push", saved: "email", offered: both })).toBe("push");
    expect(chosenChannel({ alertChannel: "email", saved: "push", offered: both })).toBe("email");
  });

  test("else the channel chosen last here, when it's offered", () => {
    expect(chosenChannel({ alertChannel: undefined, saved: "push", offered: both })).toBe("push");
    expect(
      chosenChannel({ alertChannel: undefined, saved: "push", offered: { email: true } })
    ).toBe("email");
  });

  test("else email", () => {
    expect(chosenChannel({ alertChannel: undefined, saved: "email", offered: both })).toBe("email");
  });
});
