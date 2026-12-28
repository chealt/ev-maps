import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  adminChargerPrices,
  chargerParam,
  cleanUpPrices,
  eipaPrices,
  hourRanges,
  hourlyPrices,
  isHourStart,
  listAdminPrices,
  priceHistory,
  pricePattern,
  pricesResponse,
  queryParam,
  recordPrices,
  recordSchedules,
} from "./charger-prices.js";
import { upsertChargers } from "./db.js";
import { testD1 } from "./test-d1.js";

const HOUR = 60 * 60 * 1000;
// Monday 2026-11-02 00:00 in Warsaw (UTC+1).
const MONDAY = Date.UTC(2026, 10, 1, 23);
const WEEK = MONDAY + 7 * 24 * HOUR;

afterEach(() => setSystemTime());

const createDb = () =>
  testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0002_auth.sql",
    "../migrations/0005_favorites.sql",
    "../migrations/0014_charger_prices.sql",
    "../migrations/0016_price_alerts.sql",
    "../migrations/0020_charger_price_schedules.sql"
  );

describe("eipaPrices", () => {
  test("takes each pool's cheapest price per kWh", () => {
    const data = [
      { point_id: 1, prices: [{ price: "2.89", unit: "kWh" }] },
      {
        point_id: 2,
        prices: [
          { price: "2.49", unit: "kWh" },
          { price: "0.5", unit: "min" },
        ],
      },
      { point_id: 3, prices: [{ price: "1.99", unit: "kWh" }] },
      { point_id: 4, prices: [{ price: "abc", unit: "kWh" }] },
      { point_id: 9, prices: [{ price: "1.00", unit: "kWh" }] },
    ];
    expect(eipaPrices(data, { 1: 10, 2: 10, 3: 11, 4: 12 })).toEqual({
      "eipa:10": 2.49,
      "eipa:11": 1.99,
    });
  });
});

describe("isHourStart", () => {
  test("is the first five minutes of an hour", () => {
    expect(isHourStart(Date.UTC(2026, 10, 1, 10, 0))).toBe(true);
    expect(isHourStart(Date.UTC(2026, 10, 1, 10, 5))).toBe(false);
    expect(isHourStart(undefined)).toBe(false);
  });
});

describe("recordPrices", () => {
  test("stores more prices than D1 binds in one statement", async () => {
    const db = createDb();
    const prices = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`eipa:${index}`, 2])
    );
    expect(await recordPrices(db, "eipa", prices, MONDAY)).toBe(101);
  });

  test("stores only changes, and a null for a price gone", async () => {
    const db = createDb();
    expect(await recordPrices(db, "eipa", { "eipa:1": 2, "eipa:2": 3 }, MONDAY)).toBe(2);
    expect(await recordPrices(db, "eipa", { "eipa:1": 2, "eipa:2": 3 }, MONDAY + HOUR)).toBe(0);
    expect(await recordPrices(db, "eipa", { "eipa:1": 2.5 }, MONDAY + 2 * HOUR)).toBe(2);
    expect(
      db.sqlite.query("SELECT * FROM charger_prices ORDER BY recorded_at, charger_id").all()
    ).toEqual([
      { charger_id: "eipa:1", recorded_at: MONDAY, price: 2 },
      { charger_id: "eipa:2", recorded_at: MONDAY, price: 3 },
      { charger_id: "eipa:1", recorded_at: MONDAY + 2 * HOUR, price: 2.5 },
      { charger_id: "eipa:2", recorded_at: MONDAY + 2 * HOUR, price: null },
    ]);
    expect(await recordPrices(db, "eipa", { "eipa:1": 2.5 }, MONDAY + 3 * HOUR)).toBe(0);
    expect(db.sqlite.query("SELECT recorded_at FROM charger_price_runs").get()).toEqual({
      recorded_at: MONDAY + 3 * HOUR,
    });
  });

  test("with a scope, leaves the prices outside it", async () => {
    const db = createDb();
    await recordPrices(db, "irve", { "irve:A": 0.5, "irve:B": 0.4 }, MONDAY);
    const inScope = (id) => id === "irve:A";
    expect(await recordPrices(db, "irve", {}, MONDAY + HOUR, { inScope })).toBe(1);
    expect(
      db.sqlite
        .query("SELECT charger_id, price FROM charger_price_latest ORDER BY charger_id")
        .all()
    ).toEqual([
      { charger_id: "irve:A", price: null },
      { charger_id: "irve:B", price: 0.4 },
    ]);
  });

  test("cleans up old changes but keeps each charger's latest", async () => {
    const db = createDb();
    const old = MONDAY - 400 * 24 * HOUR;
    await recordPrices(db, "eipa", { "eipa:1": 2, "eipa:2": 3 }, old);
    await recordPrices(db, "eipa", { "eipa:1": 2.5, "eipa:2": 3 }, old + HOUR);
    await cleanUpPrices(db, MONDAY);
    expect(
      db.sqlite.query("SELECT charger_id, price FROM charger_prices ORDER BY charger_id").all()
    ).toEqual([
      { charger_id: "eipa:1", price: 2.5 },
      { charger_id: "eipa:2", price: 3 },
    ]);
  });

  test("keeps changes for a year", async () => {
    const db = createDb();
    const old = MONDAY - 300 * 24 * HOUR;
    await recordPrices(db, "eipa", { "eipa:1": 2 }, old);
    await recordPrices(db, "eipa", { "eipa:1": 2.5 }, old + HOUR);
    await cleanUpPrices(db, MONDAY);
    expect(db.sqlite.query("SELECT price FROM charger_prices ORDER BY recorded_at").all()).toEqual([
      { price: 2 },
      { price: 2.5 },
    ]);
  });
});

describe("hourlyPrices", () => {
  test("expands changes to one price per hour", () => {
    const changes = [
      { recorded_at: 2 * HOUR, price: 3 },
      { recorded_at: 4 * HOUR, price: null },
    ];
    expect(hourlyPrices(changes, { price: 1 }, HOUR, 5 * HOUR)).toEqual([1, 3, 3, null, null]);
    expect(hourlyPrices(changes, null, HOUR, 3 * HOUR)).toEqual([null, 3, 3]);
  });
});

describe("hourRanges", () => {
  test("joins hours, across midnight too", () => {
    const levels = Array.from({ length: 24 }, (_, hour) =>
      hour >= 22 || hour < 6 ? "lower" : hour >= 17 && hour < 19 ? "higher" : "usual"
    );
    expect(hourRanges(levels, "lower")).toEqual([{ from: 22, to: 6 }]);
    expect(hourRanges(levels, "higher")).toEqual([{ from: 17, to: 19 }]);
  });
});

// A week, hourly: 2 at night (22-6 Warsaw), 3 in the evening (17-19),
// otherwise 2.5, and 3 all Sunday.
const week = () =>
  Array.from({ length: 7 * 24 }, (_, index) => {
    const hour = index % 24;
    if (index >= 6 * 24) {
      return 3;
    }
    if (hour >= 22 || hour < 6) {
      return 2;
    }
    return hour >= 17 && hour < 19 ? 3 : 2.5;
  });

describe("pricePattern", () => {
  test("finds the cheap and pricey hours and days, in the source's time zone", () => {
    const pattern = pricePattern(week(), MONDAY, "Europe/Warsaw");
    expect(pattern.cheapHours).toEqual([{ from: 22, to: 6 }]);
    expect(pattern.expensiveHours).toEqual([{ from: 17, to: 19 }]);
    expect(pattern.expensiveDays).toEqual([6]);
    expect(pattern.cheapDays).toEqual([]);
    expect(pattern.min).toBe(2);
    expect(pattern.max).toBe(3);
    expect(pattern.current).toBe(3);
    expect(pattern.currentLevel).toBe("higher");
    expect(pattern.byHour).toHaveLength(24);
    expect(pattern.byWeekdayHour).toHaveLength(7);
    expect(pattern.byWeekdayHour[0][0]).toBe(2);
    expect(pattern.byWeekdayHour[6][0]).toBe(3);
  });

  test("a steady price has no highlights", () => {
    const pattern = pricePattern(Array(100).fill(2), MONDAY, "Europe/Warsaw");
    expect(pattern.usual).toBe(2);
    expect(pattern.currentLevel).toBe("usual");
    expect(pattern.cheapHours).toEqual([]);
    expect(pattern.expensiveDays).toEqual([]);
  });

  test("needs a few days for a pattern, and a price at all", () => {
    const short = pricePattern(Array(10).fill(2), MONDAY, "Europe/Warsaw");
    expect(short.byHour).toBeNull();
    expect(short.byWeekdayHour).toBeNull();
    expect(pricePattern([null, null], MONDAY, "Europe/Warsaw")).toBeNull();
  });
});

describe("recordSchedules", () => {
  test("stores changes and drops schedules gone in scope", async () => {
    const db = createDb();
    const day = Array.from({ length: 24 }, (_, hour) => (hour < 8 ? 0.2 : 0.4));
    const flat = Array.from({ length: 24 }, () => 0.3);
    expect(await recordSchedules(db, "irve", { "irve:A": day, "irve:B": day }, MONDAY)).toBe(2);
    expect(await recordSchedules(db, "irve", { "irve:A": day, "irve:B": day }, MONDAY)).toBe(0);
    const inScope = (id) => id !== "irve:B";
    expect(await recordSchedules(db, "irve", { "irve:A": flat }, MONDAY, { inScope })).toBe(1);
    expect(await recordSchedules(db, "irve", {}, MONDAY)).toBe(2);
  });
});

describe("priceHistory and the API", () => {
  const seed = async () => {
    const db = createDb();
    const hours = week();
    for (const [index, price] of hours.entries()) {
      await recordPrices(db, "eipa", { "eipa:1": price }, MONDAY + index * HOUR);
    }
    return db;
  };

  test("gives the last days hourly with the pattern", async () => {
    const db = await seed();
    const now = MONDAY + 7 * 24 * HOUR;
    const history = await priceHistory(db, "eipa:1", now);
    expect(history.from).toBe(MONDAY);
    expect(history.hours).toEqual(week());
    expect(history.unit).toBe("PLN/kWh");
    expect(history.cheapHours).toEqual([{ from: 22, to: 6 }]);
    expect(await priceHistory(db, "eipa:2", now)).toBeNull();
    expect(await priceHistory(db, "ocm:1", now)).toBeNull();
  });

  test("takes the hours of the day from a time-of-use schedule at once", async () => {
    const db = createDb();
    await recordPrices(db, "irve", { "irve:A": 0.2 }, MONDAY);
    const day = Array.from({ length: 24 }, (_, hour) => (hour < 8 ? 0.2 : 0.4));
    await recordSchedules(db, "irve", { "irve:A": day }, MONDAY);
    const history = await priceHistory(db, "irve:A", MONDAY + 2 * HOUR);
    expect(history.pricedHours).toBe(1);
    expect(history.byHour).toEqual(day);
    expect(history.cheapHours).toEqual([{ from: 0, to: 8 }]);
    expect(history.expensiveHours).toEqual([{ from: 8, to: 24 }]);
    expect(history.byWeekday).toBeNull();
  });

  test("answers the first ID with a history", async () => {
    const db = await seed();
    setSystemTime(new Date(WEEK));
    const response = await pricesResponse(
      new Request("https://ev.chealt.com/api/chargers/prices?ids=ocm:5,eipa:1"),
      { DB: db }
    );
    const { history } = await response.json();
    expect(history.id).toBe("eipa:1");
    const none = await pricesResponse(
      new Request("https://ev.chealt.com/api/chargers/prices?ids=ocm:5"),
      { DB: db }
    );
    expect((await none.json()).history).toBeNull();
  });

  test("lists the admins' summary and latest changes", async () => {
    const db = await seed();
    await upsertChargers(
      db,
      [{ source: "eipa", sourceId: "1", name: "Rondo", lat: 52, lng: 21, connectors: [] }],
      MONDAY
    );
    const data = await listAdminPrices(db, null, MONDAY + 7 * 24 * HOUR);
    expect(data.tracked).toBe(1);
    expect(data.runs).toEqual([
      { source: "eipa", unit: "PLN/kWh", recordedAt: MONDAY + (7 * 24 - 1) * HOUR },
    ]);
    expect(data.recent[0]).toMatchObject({ chargerId: "eipa:1", chargerName: "Rondo", price: 3 });
    const byName = await listAdminPrices(db, "ond", MONDAY + 7 * 24 * HOUR);
    expect(byName.recent.length).toBeGreaterThan(0);
    expect(byName.recent.every((change) => change.chargerId === "eipa:1")).toBe(true);
    expect(
      (await listAdminPrices(db, "eipa:1", MONDAY + 7 * 24 * HOUR)).recent.length
    ).toBeGreaterThan(0);
    expect((await listAdminPrices(db, "eipa:9", MONDAY + 7 * 24 * HOUR)).recent).toEqual([]);
    expect((await listAdminPrices(db, "%", MONDAY + 7 * 24 * HOUR)).recent).toEqual([]);
  });

  test("answers a charger's admin page with its name and history", async () => {
    const db = await seed();
    await upsertChargers(
      db,
      [{ source: "eipa", sourceId: "1", name: "Rondo", lat: 52, lng: 21, connectors: [] }],
      MONDAY
    );
    db.sqlite.exec(`
      INSERT INTO "user" VALUES ('u-ada', 'Ada', 'ada@example.com', 1, NULL, 0, 0);
      INSERT INTO "user" VALUES ('u-bob', 'Bob', 'bob@example.com', 1, NULL, 0, 0);
      INSERT INTO favorites VALUES ('u-ada', 'eipa:1', '{}', 0), ('u-bob', 'eipa:1', '{}', 0),
        ('u-ada', 'eipa:2', '{}', 0);
      INSERT INTO price_alerts (user_id, charger_id, channel, created_at)
        VALUES ('u-ada', 'eipa:1', 'email', 0), ('u-ada', 'eipa:1', 'push', 0),
        ('u-bob', 'eipa:2', 'email', 0);
    `);
    const data = await adminChargerPrices(db, "eipa:1", MONDAY + 7 * 24 * HOUR);
    expect(data).toMatchObject({ chargerId: "eipa:1", chargerName: "Rondo" });
    expect(data.users).toEqual({ favorites: 2, alerts: 1, byChannel: { email: 1, push: 1 } });
    expect(data.charger.id).toBe("eipa:1");
    expect((await adminChargerPrices(db, null, MONDAY + 7 * 24 * HOUR)).charger).toBeNull();
  });

  test("takes the changes page's ?q=", () => {
    expect(queryParam(new URL("https://x/?q=%20Rondo%20"))).toBe("Rondo");
    expect(queryParam(new URL("https://x/?q="))).toBeNull();
  });

  test("takes only a charger ID as ?charger=", () => {
    expect(chargerParam(new URL("https://x/?charger=eipa:1"))).toBe("eipa:1");
    expect(chargerParam(new URL("https://x/?charger=nope"))).toBeNull();
    expect(chargerParam(new URL("https://x/"))).toBeNull();
  });
});
