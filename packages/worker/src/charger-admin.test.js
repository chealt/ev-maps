import { describe, expect, test } from "bun:test";
import {
  adminCharger,
  idParam,
  pageParam,
  searchChargers,
  searchFilters,
  searchParam,
} from "./charger-admin.js";
import { upsertChargers } from "./db.js";
import { mergedChargers, withMergedNames } from "./merged-chargers.js";
import { testD1 } from "./test-d1.js";

const NOW = Date.UTC(2026, 10, 2, 12);

// EIPA's record has no name (its importer drops address-like names); the
// OpenStreetMap record of the same charger, 20 m away, has one (#534).
const createDb = async () => {
  const db = testD1(
    "../migrations/0001_chargers.sql",
    "../migrations/0002_auth.sql",
    "../migrations/0006_charger_amenities.sql",
    "../migrations/0005_favorites.sql",
    "../migrations/0008_charger_suggestions.sql",
    "../migrations/0009_charger_suggestions_photos.sql",
    "../migrations/0010_charger_reports.sql",
    "../migrations/0011_charger_unavailability.sql",
    "../migrations/0014_charger_prices.sql",
    "../migrations/0016_price_alerts.sql",
    "../migrations/0020_charger_price_schedules.sql"
  );
  await upsertChargers(
    db,
    [
      {
        source: "eipa",
        sourceId: "95424",
        country: "PL",
        lat: 50.06,
        lng: 19.94,
        operator: "EKOEN",
        address: "ul. Reduta 1",
        maxPowerKw: 50,
        connectors: [{ type: "IEC-62196-T2-COMBO", powerKw: 50 }],
      },
      {
        source: "osm",
        sourceId: "way/1465662019",
        country: "PL",
        name: "EKOEN CH Reduta",
        lat: 50.06018,
        lng: 19.94,
        connectors: [],
      },
      {
        source: "osm",
        sourceId: "node/9",
        country: "DE",
        name: "Far away",
        lat: 51,
        lng: 20,
        connectors: [],
      },
    ],
    NOW
  );
  return db;
};

describe("merged chargers", () => {
  test("have the name the map shows, from their duplicates", async () => {
    const db = await createDb();
    const merged = await mergedChargers(db, ["eipa:95424", "osm:way/1465662019", "osm:node/9"]);
    expect(merged.get("eipa:95424")).toMatchObject({
      id: "eipa:95424",
      name: "EKOEN CH Reduta",
      operator: "EKOEN",
      ids: ["eipa:95424", "osm:way/1465662019"],
      sources: ["eipa", "osm"],
    });
    expect(merged.get("osm:way/1465662019").id).toBe("eipa:95424");
    expect(merged.get("osm:node/9")).toMatchObject({ ids: ["osm:node/9"], sources: ["osm"] });
  });

  test("name list items, keeping theirs when the charger is gone", async () => {
    const db = await createDb();
    expect(
      await withMergedNames(db, [
        { chargerId: "eipa:95424", chargerName: "" },
        { chargerId: "eipa:1", chargerName: "Gone" },
      ])
    ).toEqual([
      { chargerId: "eipa:95424", chargerName: "EKOEN CH Reduta" },
      { chargerId: "eipa:1", chargerName: "Gone" },
    ]);
  });
});

describe("searchChargers", () => {
  test("finds chargers by ID, name, operator or address, a merged one once", async () => {
    const db = await createDb();
    for (const query of ["eipa:95424", "Reduta", "ekoen"]) {
      const { chargers } = await searchChargers(db, query);
      expect(chargers.map(({ id, name }) => [id, name])).toEqual([
        ["eipa:95424", "EKOEN CH Reduta"],
      ]);
    }
    expect((await searchChargers(db, "nothing")).chargers).toEqual([]);
    expect((await searchChargers(db, null)).chargers).toEqual([]);
  });

  test("filters as the map does, with or without a search", async () => {
    const db = await createDb();
    await db.prepare("UPDATE chargers SET amenities = 1 WHERE source = 'eipa'").run();
    const filters = { country: null, power: null, connector: null, nearby: null, operator: null };
    const names = async (query, filter) =>
      (await searchChargers(db, query, { ...filters, ...filter })).chargers.map(({ name }) => name);
    expect((await searchChargers(db, null)).countries).toEqual(["DE", "PL"]);
    expect(await names(null, { country: "PL" })).toEqual(["EKOEN CH Reduta"]);
    expect(await names(null, { country: "DE" })).toEqual(["Far away"]);
    expect(await names(null, { country: "FR" })).toEqual([]);
    expect(await names(null, { power: "50-150" })).toEqual(["EKOEN CH Reduta"]);
    expect(await names(null, { power: "300-plus" })).toEqual([]);
    expect(await names(null, { connector: "ccs" })).toEqual(["EKOEN CH Reduta"]);
    expect(await names(null, { connector: "chademo" })).toEqual([]);
    expect(await names(null, { nearby: "coffee" })).toEqual(["EKOEN CH Reduta"]);
    expect(await names(null, { nearby: "toilets" })).toEqual([]);
    expect(await names(null, { operator: "far" })).toEqual(["Far away"]);
    expect(await names("Reduta", { operator: "far" })).toEqual([]);
  });

  test("sorts chargers alphabetically, case-insensitively, with unnamed last (#591)", async () => {
    const db = await createDb();
    await upsertChargers(
      db,
      [
        { source: "osm", sourceId: "node/1", country: "HU", name: "Zeta", lat: 47.1, lng: 19.1 },
        { source: "osm", sourceId: "node/2", country: "HU", name: "alpha", lat: 47.2, lng: 19.2 },
        {
          source: "osm",
          sourceId: "node/3",
          country: "HU",
          operator: "Beta",
          lat: 47.3,
          lng: 19.3,
        },
        { source: "osm", sourceId: "node/4", country: "HU", lat: 47.4, lng: 19.4 },
        { source: "osm", sourceId: "node/5", country: "HU", name: "   ", lat: 47.5, lng: 19.5 },
        { source: "osm", sourceId: "node/6", country: "HU", name: "  Gamma", lat: 47.6, lng: 19.6 },
      ],
      NOW
    );
    const { chargers } = await searchChargers(db, null, { ...NO_FILTERS, country: "HU" });
    expect(chargers.map(({ name }) => name)).toEqual([
      "alpha",
      "Beta",
      "  Gamma",
      "Zeta",
      null,
      "   ",
    ]);
  });
});

const NO_FILTERS = { country: null, power: null, connector: null, nearby: null, operator: null };

describe("search pages", () => {
  test("pages through the matches, a page at a time", async () => {
    const db = await createDb();
    const names = async (filters, page) => {
      const data = await searchChargers(db, null, { ...NO_FILTERS, ...filters }, page, 1);
      return [data.chargers.map(({ name }) => name), data.page, data.pages, data.total];
    };
    expect(await names({ country: "PL" }, 1)).toEqual([["EKOEN CH Reduta"], 1, 2, 2]);
    expect(await names({ country: "PL" }, 2)).toEqual([["EKOEN CH Reduta"], 2, 2, 2]);
    expect(await names({ power: "50-150" }, 1)).toEqual([["EKOEN CH Reduta"], 1, 1, 1]);
    // Past the last page, the last.
    expect(await names({ connector: "ccs" }, 5)).toEqual([["EKOEN CH Reduta"], 1, 1, 1]);
    expect(await names({ operator: "nothing" }, 3)).toEqual([[], 1, 0, 0]);
  });

  test("reads ?page=, the first when not a page number", () => {
    const page = (search) => pageParam(new URL(`https://ev-maps.test/${search}`));
    expect(page("?page=3")).toBe(3);
    expect(page("")).toBe(1);
    expect(page("?page=0")).toBe(1);
    expect(page("?page=x")).toBe(1);
  });
});

describe("adminCharger", () => {
  test("has the merged charger and the data of each of its IDs", async () => {
    const db = await createDb();
    db.sqlite.exec(`
      INSERT INTO "user" VALUES ('u1', 'Ada', 'ada@example.com', 1, NULL, 0, 0);
      INSERT INTO charger_reports (user_id, user_email, charger_id, availability, device_lat,
        device_lng, distance_m, trust_score, status, created_at)
      VALUES ('u1', 'ada@example.com', 'osm:way/1465662019', 'operational', 50.06, 19.94, 5, 80,
        'approved', 1);
      INSERT INTO charger_reports (user_id, user_email, charger_id, availability, device_lat,
        device_lng, distance_m, trust_score, status, created_at)
      VALUES ('u1', 'ada@example.com', 'osm:node/9', 'operational', 51, 20, 5, 80, 'pending', 2);
      INSERT INTO charger_unavailability (user_id, charger_id, status, created_at)
      VALUES ('u1', 'eipa:95424', 'pending', 3);
      INSERT INTO price_alerts (user_id, charger_id, channel, created_at)
      VALUES ('u1', 'eipa:95424', 'email', 4);
    `);
    for (const id of ["eipa:95424", "osm:way/1465662019"]) {
      const data = await adminCharger(db, id, NOW);
      expect(data.chargerId).toBe(id);
      expect(data.charger).toMatchObject({ id: "eipa:95424", name: "EKOEN CH Reduta" });
      expect(data.reports.reports.map((report) => report.chargerName)).toEqual(["EKOEN CH Reduta"]);
      expect(data.unavailability.chargers.map((charger) => charger.chargerId)).toEqual([
        "eipa:95424",
      ]);
      expect(data.alerts).toMatchObject({ total: 1, users: 1 });
      expect(data.prices).toMatchObject({ chargerId: "eipa:95424", charger: null });
    }
    expect(await adminCharger(db, null)).toEqual({ chargerId: null, charger: null });
  });

  test("has the details of a charger without a name (#584)", async () => {
    const db = await createDb();
    await upsertChargers(
      db,
      [
        {
          source: "osm",
          sourceId: "node/584",
          country: "HU",
          lat: 47.5,
          lng: 19.05,
          usageType: "private",
          usageCost: "Free",
          numberOfPoints: 2,
          connectors: [{ type: "Type 2", powerKw: 22, quantity: 2 }],
        },
      ],
      NOW
    );
    const { charger } = await adminCharger(db, "osm:node/584", NOW);
    expect(charger).toMatchObject({
      name: null,
      access: "private",
      free: true,
      usageCost: null,
      numberOfPoints: 2,
      connectors: [{ type: "type2", powerKw: 22, quantity: 2 }],
    });
  });

  test("shows a gone charger's data under its ID", async () => {
    const db = await createDb();
    const data = await adminCharger(db, "ocm:1", NOW);
    expect(data).toMatchObject({ chargerId: "ocm:1", charger: null, prices: null });
    expect(data.reports.reports).toEqual([]);
  });
});

describe("params", () => {
  test("take a search and a charger ID", () => {
    expect(searchParam(new URL("https://x/?q=%20Reduta%20"))).toBe("Reduta");
    expect(searchParam(new URL("https://x/"))).toBeNull();
    expect(idParam(new URL("https://x/?id=osm:way/1"))).toBe("osm:way/1");
    expect(idParam(new URL("https://x/?id=nope"))).toBeNull();
    expect(
      searchFilters(
        new URL("https://x/?country=pl&power=50-150&connector=ccs&nearby=coffee&operator=%20Orlen")
      )
    ).toEqual({
      country: "PL",
      power: "50-150",
      connector: "ccs",
      nearby: "coffee",
      operator: "Orlen",
    });
    expect(
      searchFilters(new URL("https://x/?country=poland&power=9&connector=x&nearby=zoo"))
    ).toEqual({
      country: null,
      power: null,
      connector: null,
      nearby: null,
      operator: null,
    });
  });
});
