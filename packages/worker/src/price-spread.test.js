import { describe, expect, test } from "bun:test";
import { recordPrices } from "./charger-prices.js";
import { upsertChargers } from "./db.js";
import { priceSpread, spreadFilters } from "./price-spread.js";
import { testD1 } from "./test-d1.js";

const HOUR = 60 * 60 * 1000;
// Monday 2026-11-02 00:00 in Warsaw (UTC+1).
const MONDAY = Date.UTC(2026, 10, 1, 23);

const createDb = () =>
  testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0014_charger_prices.sql",
    "../migrations/0020_charger_price_schedules.sql"
  );

const filtersOf = (query) => spreadFilters(new URL(`https://ev-maps.test/?${query}`));

const seed = async () => {
  const db = createDb();
  await upsertChargers(
    db,
    [
      {
        source: "eipa",
        sourceId: "1",
        country: "PL",
        name: "Rondo",
        operator: "GreenWay",
        maxPowerKw: 150,
        lat: 52,
        lng: 21,
        connectors: [{ type: "IEC-62196-T2-COMBO", powerKw: 150, quantity: 2 }],
      },
      {
        source: "eipa",
        sourceId: "2",
        country: "PL",
        name: "Mall",
        operator: "Orlen",
        maxPowerKw: 22,
        lat: 52,
        lng: 21,
        connectors: [{ type: "IEC-62196-T2-F-NOCABLE", powerKw: 22, quantity: 2 }],
      },
    ],
    MONDAY
  );
  // Rondo is 2 until 06:00, then 3; Mall is 1.5 all along.
  await recordPrices(db, "eipa", { "eipa:1": 2, "eipa:2": 1.5 }, MONDAY);
  await recordPrices(db, "eipa", { "eipa:1": 3, "eipa:2": 1.5 }, MONDAY + 6 * HOUR);
  await recordPrices(db, "eipa", { "eipa:1": 3, "eipa:2": 1.5 }, MONDAY + 9 * HOUR);
  return db;
};

describe("spreadFilters", () => {
  test("keeps the valid filters, with a month by the hour by default", () => {
    expect(filtersOf("country=pl&power=50-150&connector=ccs&ids=eipa:1, bad&days=7")).toEqual({
      country: "PL",
      power: "50-150",
      connector: "ccs",
      operator: null,
      ids: ["eipa:1"],
      days: 7,
      axis: "hour",
    });
    expect(filtersOf("power=fast&days=3&axis=week")).toMatchObject({
      power: null,
      days: 30,
      axis: "week",
    });
  });
});

describe("priceSpread", () => {
  test("dots each charger's hourly prices by the local hour", async () => {
    const db = await seed();
    const data = await priceSpread(db, filtersOf("days=1"), MONDAY + 9 * HOUR);
    expect(data.countries).toEqual(["PL"]);
    expect(data.matching).toBe(2);
    expect(data.charts).toHaveLength(1);
    const [chart] = data.charts;
    expect(chart).toMatchObject({ unit: "PLN/kWh", chargers: 2, hours: 20, min: 1.5, max: 3 });
    expect(chart.points.filter(({ x }) => x === 0)).toEqual([
      { x: 0, price: 1.5, count: 1 },
      { x: 0, price: 2, count: 1 },
    ]);
    expect(chart.points.find(({ x, price }) => x === 7 && price === 3)).toEqual({
      x: 7,
      price: 3,
      count: 1,
    });
  });

  test("keeps only the chargers that pass the filters", async () => {
    const db = await seed();
    const fast = await priceSpread(db, filtersOf("days=1&power=150-300"), MONDAY + 9 * HOUR);
    expect(fast.matching).toBe(1);
    expect(fast.charts[0].min).toBe(2);
    const type2 = await priceSpread(db, filtersOf("days=1&connector=type2"), MONDAY + 9 * HOUR);
    expect(type2.charts[0].max).toBe(1.5);
    const orlen = await priceSpread(db, filtersOf("days=1&operator=orl"), MONDAY + 9 * HOUR);
    expect(orlen.matching).toBe(1);
    const picked = await priceSpread(db, filtersOf("days=1&ids=eipa:1"), MONDAY + 9 * HOUR);
    expect(picked.charts[0].chargers).toBe(1);
    const none = await priceSpread(db, filtersOf("country=FR"), MONDAY + 9 * HOUR);
    expect(none.charts).toEqual([]);
  });

  test("by the hour of the week, Monday 00:00 first", async () => {
    const db = await seed();
    const data = await priceSpread(db, filtersOf("days=1&axis=week"), MONDAY + 9 * HOUR);
    expect(data.charts[0].points[0]).toMatchObject({ x: 0 });
  });
});
