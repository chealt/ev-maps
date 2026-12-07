import { describe, expect, test } from "bun:test";
import { CURRENCIES, convert } from "./currency.js";

describe("convert", () => {
  const rates = { PLN: 4, EUR: 1, USD: 0.25 };

  test("keeps an amount in its own currency", () => {
    expect(convert(2, "PLN", "PLN", rates)).toBe(2);
  });

  test("converts with the rates per US dollar", () => {
    expect(convert(2, "PLN", "EUR", rates)).toBe(0.5);
    expect(convert(2, "EUR", "PLN", rates)).toBe(8);
  });

  test("gives null without both rates", () => {
    expect(convert(2, "PLN", "GBP", rates)).toBeNull();
    expect(convert(2, "PLN", "EUR", null)).toBeNull();
    expect(convert(2, "PLN", "EUR", { PLN: 0, EUR: 1 })).toBeNull();
  });

  test("lists the currencies the account menu offers", () => {
    expect(CURRENCIES).toContain("EUR");
    expect(CURRENCIES).toContain("PLN");
  });
});
