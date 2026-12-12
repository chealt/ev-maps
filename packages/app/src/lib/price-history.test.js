import { describe, expect, test } from "bun:test";
import {
  convertHistory,
  formatDays,
  formatHourRanges,
  formatPrice,
  hourIn,
  percentFromUsual,
  priceHistoryIds,
  priceLevel,
  weekdayIn,
  weekdayName,
} from "./price-history.js";

describe("price history formatting", () => {
  test("formats a price with its unit", () => {
    expect(formatPrice("en", 2.5, "PLN/kWh")).toBe("2.50 PLN/kWh");
    expect(formatPrice("pl", 2.5, "PLN/kWh")).toBe("2,50 PLN/kWh");
  });

  test("formats hour ranges", () => {
    expect(formatHourRanges("en", [{ from: 22, to: 6 }])).toBe("22:00–06:00");
    expect(
      formatHourRanges("en", [
        { from: 1, to: 3 },
        { from: 17, to: 24 },
      ])
    ).toBe("01:00–03:00 and 17:00–00:00");
  });

  test("names weekdays from Monday", () => {
    expect(weekdayName("en", 0)).toBe("Monday");
    expect(formatDays("en", [5, 6])).toBe("Saturday and Sunday");
  });

  test("says how far the price is from the usual", () => {
    expect(percentFromUsual({ current: 3, usual: 2.5 })).toBe(20);
    expect(percentFromUsual({ current: 2, usual: 2.5 })).toBe(20);
  });
});

describe("priceHistoryIds", () => {
  test("only the ids the Worker has live prices of", () => {
    expect(priceHistoryIds({ id: "ocm:1" })).toEqual([]);
    expect(priceHistoryIds({ id: "eipa:1" })).toEqual(["eipa:1"]);
    expect(priceHistoryIds({ id: "irve:FR2" })).toEqual(["irve:FR2"]);
  });

  test("every merged id, with the oldest source's first", () => {
    expect(priceHistoryIds({ id: "eipa:1", ids: ["ocm:4", "eipa:1", "irve:FR2"] })).toEqual([
      "eipa:1",
      "irve:FR2",
    ]);
  });
});

describe("priceLevel", () => {
  test("higher from 10% above the usual, lower to 10% below it, usual between", () => {
    expect(priceLevel(2.5, 2.5)).toBe("usual");
    expect(priceLevel(2.75, 2.5)).toBe("higher");
    expect(priceLevel(2.74, 2.5)).toBe("usual");
    expect(priceLevel(2.25, 2.5)).toBe("lower");
    expect(priceLevel(2.26, 2.5)).toBe("usual");
    expect(priceLevel(0, 2.5)).toBe("lower");
  });

  test("no price at all is none", () => {
    expect(priceLevel(null, 2.5)).toBe("none");
    expect(priceLevel(undefined, 2.5)).toBe("none");
  });
});

describe("the day and hour where the charger is", () => {
  // Monday 23:30 and Sunday 10:00, in UTC.
  const mondayLate = new Date(Date.UTC(2026, 10, 2, 23, 30));
  const sundayMorning = new Date(Date.UTC(2026, 10, 1, 10));

  test("the day of the week, 0 being Monday", () => {
    expect(weekdayIn("UTC", mondayLate)).toBe(0);
    expect(weekdayIn("UTC", sundayMorning)).toBe(6);
    // Poland is an hour ahead: it's Tuesday there.
    expect(weekdayIn("Europe/Warsaw", mondayLate)).toBe(1);
  });

  test("the hour of the day, 0 to 23", () => {
    expect(hourIn("UTC", mondayLate)).toBe(23);
    expect(hourIn("Europe/Warsaw", mondayLate)).toBe(0);
    expect(hourIn("Europe/Warsaw", sundayMorning)).toBe(11);
  });

  test("the browser's own time zone without a usable one", () => {
    // Falls back to the date's local day and hour rather than throwing.
    expect(weekdayIn("Not/AZone", mondayLate)).toBe((mondayLate.getDay() + 6) % 7);
    expect(hourIn("Not/AZone", mondayLate)).toBe(mondayLate.getHours());
  });
});

describe("convertHistory", () => {
  const history = {
    unit: "PLN/kWh",
    current: 2,
    usual: 4,
    min: 1,
    max: 8,
    byHour: [2, null],
    byWeekday: null,
    byWeekdayHour: [[2, null]],
    timeZone: "Europe/Warsaw",
  };
  const rates = { PLN: 4, EUR: 1 };

  test("converts every price into the currency", () => {
    expect(convertHistory(history, "EUR", rates)).toEqual({
      ...history,
      unit: "EUR/kWh",
      current: 0.5,
      usual: 1,
      min: 0.25,
      max: 2,
      byHour: [0.5, null],
      byWeekdayHour: [[0.5, null]],
    });
  });

  test("keeps the source's currency without a choice or the rates", () => {
    expect(convertHistory(history, null, rates)).toBe(history);
    expect(convertHistory(history, "EUR", null)).toBe(history);
    expect(convertHistory(history, "GBP", rates)).toBe(history);
    expect(convertHistory(history, "PLN", rates)).toBe(history);
  });
});
