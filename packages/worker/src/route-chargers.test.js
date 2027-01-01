import { describe, expect, test } from "bun:test";
import { upsertChargers } from "./db.js";
import {
  MAX_CHARGERS,
  MAX_CHARGERS_PER_CHUNK,
  chargersAlongRoute,
  routeChargersResponse,
} from "./route-chargers.js";
import { cumulativeMeters } from "./route.js";
import { testD1 } from "./test-d1.js";

// The chargers database, with D1's batch().
const chargersDb = () => {
  const db = testD1("../migrations/0001_chargers.sql", "../migrations/0006_charger_amenities.sql");
  // As D1 answers: each statement's { results }.
  return { ...db, batch: async (statements) => Promise.all(statements.map((s) => s.all())) };
};

const charger = (sourceId, lat, lng) => ({
  source: "ocm",
  sourceId,
  country: "HU",
  name: `Charger ${sourceId}`,
  lat,
  lng,
  address: "",
  connectors: [],
});

// A straight route east along the equator, ~44.5 km: 0.1° is ~11.1 km.
const path = [0, 0.1, 0.2, 0.3, 0.4].map((lng) => ({ lat: 0, lng }));
const ROUTE_METERS = cumulativeMeters(path).at(-1);
// When the chargers were last seen in an import: any fixed time.
const SEEN_AT = Date.UTC(2026, 10, 24, 12);

describe("chargersAlongRoute", () => {
  test("says how far each charger is from the start, to the end and off the route", async () => {
    const db = chargersDb();
    // 1/4 of the way along, ~1.1 km north of it; and 3/4 of the way, on it.
    await upsertChargers(db, [charger("1", 0.01, 0.1), charger("2", 0, 0.3)], SEEN_AT);

    const { chargers } = await chargersAlongRoute(db, { path, corridorMeters: 5000 });

    expect(chargers.map(({ name, route }) => [name, route])).toEqual([
      [
        "Charger 1",
        {
          distanceFromStartMeters: Math.round(ROUTE_METERS / 4),
          distanceToEndMeters: Math.round((ROUTE_METERS * 3) / 4),
          distanceFromRouteMeters: 1113,
        },
      ],
      [
        "Charger 2",
        {
          distanceFromStartMeters: Math.round((ROUTE_METERS * 3) / 4),
          distanceToEndMeters: Math.round(ROUTE_METERS / 4),
          distanceFromRouteMeters: 0,
        },
      ],
    ]);
  });

  test("leaves out chargers outside the corridor", async () => {
    const db = chargersDb();
    await upsertChargers(db, [charger("1", 0.2, 0.2)], SEEN_AT);
    expect((await chargersAlongRoute(db, { path, corridorMeters: 5000 })).chargers).toEqual([]);
  });
});

describe("route limits", () => {
  test("refuses a route longer than the maximum", async () => {
    const response = await routeChargersResponse(
      new Request("https://ev.chealt.com/api/chargers/route", {
        method: "POST",
        body: JSON.stringify({
          path: [
            [0, 0],
            [0, 60],
          ],
          corridorKm: 5,
        }),
      }),
      { DB: null }
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "path must be at most 5000 km long" });
  });

  test("stops querying once it has a full answer instead of reading every chunk", async () => {
    const batches = [];
    let nextRid = 0;
    const statement = { bind: () => statement };
    const fakeDb = {
      prepare: () => statement,
      batch: async (statements) => {
        batches.push(statements.length);
        return statements.map(() => {
          const rows = Array.from({ length: MAX_CHARGERS_PER_CHUNK }, () => {
            const rid = nextRid++;
            return {
              rid,
              source: "ocm",
              source_id: String(rid),
              name: `Charger ${rid}`,
              lat: 0,
              lng: 0,
              connectors: "[]",
            };
          });
          return { results: rows };
        });
      },
    };
    const longPath = Array.from({ length: 10 }, (_, index) => ({ lat: 0, lng: index / 10 }));

    const result = await chargersAlongRoute(fakeDb, { path: longPath, corridorMeters: 5000 });

    // Ten points ~100 km apart make five chunks; the first batch of four
    // already has more than MAX_CHARGERS rows, so the fifth isn't queried.
    expect(batches).toEqual([4]);
    expect(result.full).toBe(true);
    expect(result.chargers).toHaveLength(MAX_CHARGERS);
  });
});
